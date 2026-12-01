// @ts-nocheck
// Lekki parser xlsx/xlsm: rozpakowuje tylko potrzebne arkusze, czyta tylko wskazane kolumny (po nagłówku z wiersza 1).
import { unzipSync, strFromU8 } from "npm:fflate@0.8.2";

// 01.12 (Make: WORKER_RESOURCE_LIMIT / 546 „CPU Time exceeded” przy Bastionie 7,9 MB): skoroszyt był rozpakowywany
// 3 razy (inspectWorkbook — WSZYSTKIE arkusze w całości, readSheets, reklamacje) i 3 razy dekodowany sharedStrings.
// Teraz: jeden cache rozpakowanych plików i sharedStrings na bajty pliku; inspekcja tylko wskazanych arkuszy
// i tylko początku ich XML (do maxRows).
const ZIP = new WeakMap();
function pliki(bytes, nazwy) {
  let c = ZIP.get(bytes);
  if (!c) { c = new Map(); ZIP.set(bytes, c); }
  const brak = nazwy.filter((n) => !c.has(n));
  if (brak.length) {
    const chce = new Set(brak);
    const got = unzipSync(bytes, { filter: (f) => chce.has(f.name) });
    for (const n of brak) c.set(n, got[n] ?? null);
  }
  const out = {};
  for (const n of nazwy) if (c.get(n)) out[n] = c.get(n);
  return out;
}

const SS = new WeakMap();
function sharedStrings(bytes) {
  let s = SS.get(bytes);
  if (s) return s;
  const f = pliki(bytes, ["xl/sharedStrings.xml"])["xl/sharedStrings.xml"];
  const ssXml = f ? strFromU8(f) : "";
  const siPos = [];
  for (let i = ssXml.indexOf("<si"); i >= 0; i = ssXml.indexOf("<si", i + 3)) {
    const c = ssXml[i + 3];
    if (c === ">" || c === " " || c === "/") siPos.push(i);
  }
  const cache = new Map();
  const ss = (k) => {
    if (cache.has(k)) return cache.get(k);
    const a = siPos[k];
    if (a === undefined) return null;
    const head = ssXml.indexOf(">", a);
    if (ssXml[head - 1] === "/") { cache.set(k, ""); return ""; }
    const v = textOf(ssXml.slice(head + 1, ssXml.indexOf("</si>", head)));
    cache.set(k, v);
    return v;
  };
  SS.set(bytes, ss);
  return ss;
}

/** Arkusze skoroszytu: nazwa → ścieżka w zipie (+ ukryty). */
function arkusze(bytes) {
  const meta = pliki(bytes, ["xl/workbook.xml", "xl/_rels/workbook.xml.rels"]);
  const wbXml = strFromU8(meta["xl/workbook.xml"]);
  const relXml = strFromU8(meta["xl/_rels/workbook.xml.rels"]);
  const rels = {};
  for (const m of relXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1];
    let t = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
    if (!id || !t) continue;
    rels[id] = t.startsWith("/") ? t.slice(1) : "xl/" + t;
  }
  const out = [];
  for (const m of wbXml.matchAll(/<sheet\b[^>]*>/g)) {
    const name = unesc(/\bname="([^"]*)"/.exec(m[0])?.[1] ?? "");
    const rid = /\br:id="([^"]+)"/.exec(m[0])?.[1];
    const hidden = /\bstate="(hidden|veryHidden)"/.test(m[0]);
    if (rid && rels[rid]) out.push({ name, path: rels[rid], hidden });
  }
  return out;
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export const unesc = (s) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e]);

function textOf(xml) {
  // konkatenacja wszystkich <t>..</t> (także rich text)
  let out = "", i = 0;
  for (;;) {
    const a = xml.indexOf("<t", i);
    if (a < 0) break;
    const ch = xml[a + 2];
    if (ch !== ">" && ch !== " ") { i = a + 2; continue; }
    const gt = xml.indexOf(">", a);
    if (xml[gt - 1] === "/") { i = gt + 1; continue; }
    const b = xml.indexOf("</t>", gt);
    out += xml.slice(gt + 1, b);
    i = b + 4;
  }
  return unesc(out);
}

/**
 * @param bytes Uint8Array pliku
 * @param sheetNames nazwy arkuszy do odczytu
 * @param wantedHeaders nagłówki kolumn (UPPERCASE, trim) do odczytu
 * @returns { [sheetName]: { headers: {name: colLetters}, rows: Array<Record<headerName, value>> } | null }
 */
export function readSheets(bytes, sheetNames, wantedHeaders) {
  const paths = {};
  for (const s of arkusze(bytes)) if (sheetNames.includes(s.name) && !(s.name in paths)) paths[s.name] = s.path;
  const files = pliki(bytes, Object.values(paths));
  // shared strings: indeks pozycji <si>, dekodowanie leniwe (wspólne dla wszystkich odczytów tego pliku)
  const ss = sharedStrings(bytes);

  const out = {};
  for (const name of sheetNames) {
    const p = paths[name];
    if (!p || !files[p]) { out[name] = null; continue; }
    const xml = strFromU8(files[p]);
    const cellRe = /<c r="([A-Z]+)(\d+)"([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g;
    const rowsByNum = new Map();
    let headerCols = null; // letters -> headerName
    let wantedLetters = null;
    const headerRow = new Map();
    let m;
    while ((m = cellRe.exec(xml))) {
      const col = m[1], rowNum = +m[2];
      if (rowNum === 1) {
        // nagłówek
      } else {
        if (!wantedLetters) {
          // zbuduj mapę nagłówków po wierszu 1
          headerCols = {};
          for (const [letters, val] of headerRow) {
            const h = String(val ?? "").trim().toUpperCase();
            if (wantedHeaders.includes(h) && !Object.values(headerCols).includes(h)) headerCols[letters] = h;
          }
          wantedLetters = new Set(Object.keys(headerCols));
        }
        if (!wantedLetters.has(col)) continue;
      }
      const attrs = m[3];
      const inner = m[5];
      let v = null;
      if (inner !== undefined) {
        const t = /\bt="([^"]+)"/.exec(attrs)?.[1];
        if (t === "inlineStr") v = textOf(inner);
        else {
          const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
          if (vm) {
            const raw = vm[1];
            if (t === "s") v = ss(+raw);
            else if (t === "str" || t === "e") v = unesc(raw);
            else if (t === "b") v = raw === "1";
            else { const n = Number(raw); v = Number.isFinite(n) ? n : unesc(raw); }
          }
        }
      }
      if (rowNum === 1) { headerRow.set(col, v); continue; }
      if (v === null || v === "") continue;
      let r = rowsByNum.get(rowNum);
      if (!r) { r = {}; rowsByNum.set(rowNum, r); }
      r[headerCols[col]] = v;
    }
    if (!headerCols) {
      headerCols = {};
      for (const [letters, val] of headerRow) {
        const h = String(val ?? "").trim().toUpperCase();
        if (wantedHeaders.includes(h)) headerCols[letters] = h;
      }
    }
    out[name] = { headers: headerCols, rows: [...rowsByNum.values()] };
  }
  return out;
}

/** Inspekcja: nagłówek + kilka pierwszych wierszy każdego arkusza (do mapowania kolumn). */
export function inspectWorkbook(bytes, maxRows = 4, onlySheets = null) {
  const sheets = arkusze(bytes).filter((s) => !onlySheets || onlySheets.includes(s.name));
  const files = pliki(bytes, sheets.map((s) => s.path));
  const ss = sharedStrings(bytes);
  // XML do wiersza maxRows: dekodujemy tylko początek (arkusz z tysiącami wierszy to kilka MB tekstu)
  const poczatek = (u8) => {
    const znacznik = new TextEncoder().encode(`<row r="${maxRows + 1}"`);
    let koniec = u8.length;
    outer: for (let i = 0; i + znacznik.length <= u8.length; i++) {
      for (let j = 0; j < znacznik.length; j++) if (u8[i + j] !== znacznik[j]) continue outer;
      koniec = i;
      break;
    }
    return strFromU8(u8.subarray(0, koniec));
  };
  const out = [];
  for (const s of sheets) {
    const xml = files[s.path] ? poczatek(files[s.path]) : "";
    const dim = /<dimension ref="([^"]+)"/.exec(xml)?.[1] ?? null;
    const rows = {};
    const cellRe = /<c r="([A-Z]+)(\d+)"([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g;
    let m;
    while ((m = cellRe.exec(xml))) {
      const rowNum = +m[2];
      if (rowNum > maxRows) break;
      const inner = m[5];
      if (inner === undefined) continue;
      const t = /\bt="([^"]+)"/.exec(m[3])?.[1];
      let v = null;
      if (t === "inlineStr") v = textOf(inner);
      else {
        const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
        if (vm) v = t === "s" ? ss(+vm[1]) : unesc(vm[1]);
      }
      if (v === null || v === "") continue;
      // nagłówki (wiersz 1) bez ucinania — excel-sync rozpoznaje po nich kolumny etapów (24.11)
      (rows[rowNum] ??= {})[m[1]] = typeof v === "string" && v.length > 60 && rowNum > 1 ? v.slice(0, 60) + "…" : v;
    }
    out.push({ name: s.name, hidden: s.hidden, dim, rows });
  }
  return out;
}
