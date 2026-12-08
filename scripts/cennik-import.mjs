#!/usr/bin/env node
// Cenniki producentów z plików skilla wycena-drzwi → crm.cennik_zrodla / crm.cennik_pozycje.
// 27.11.2026: KR Center, ulotka „Sierpień 2026”, drzwi wewnętrzne.
// 04.12.2026: + KR Center drzwi zewnętrzne (ulotka, katalog 2026), Bastion (katalog 2026 ed. 2), DRE (katalog 2026/1).
//
// Użycie:
//   node scripts/cennik-import.mjs <katalog skilla wycena-drzwi>                  podsumowanie, nic nie zapisuje
//   node scripts/cennik-import.mjs <katalog skilla> --wgraj [--tylko dre,bastion]  zapis do bazy kluczem serwisowym z .env
//
// Źródło = producent + grupa (rodzaj dokumentu). Nowa edycja: zmień `nazwa`/`edycja` w ZRODLA — import wyłącza poprzednie
// źródła tej samej pary producent+grupa i dodaje nowe. Ponowny import tej samej nazwy podmienia jej pozycje.
// Każdy wiersz CSV trafia w całości do `atrybuty` (bez ceny i strony), więc nic z pliku nie ginie.
//
// `aktywny`: stare crm-oferta-pdf (cennik.ts) bierze WSZYSTKIE aktywne źródła KR Center — nowe źródła KR wgrywamy jako
// nieaktywne, żeby nie zmienić działającego PDF-a; włączymy je razem z nowym liczeniem ofert. DRE stare liczenie pomija.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const skill = process.argv[2]
if (!skill || skill.startsWith('--')) {
  console.error('Podaj katalog skilla wycena-drzwi (ten z SKILL.md i dane/)')
  process.exit(1)
}

/** CSV z cudzysłowami (pola z przecinkami, "" = cudzysłów) → tablica obiektów */
export function parseCsv(tekst) {
  const wiersze = []
  let pole = ''
  let wiersz = []
  let wCudzyslowie = false
  for (let i = 0; i < tekst.length; i++) {
    const c = tekst[i]
    if (wCudzyslowie) {
      if (c === '"' && tekst[i + 1] === '"') { pole += '"'; i++ } else if (c === '"') wCudzyslowie = false
      else pole += c
    } else if (c === '"') wCudzyslowie = true
    else if (c === ',') { wiersz.push(pole); pole = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && tekst[i + 1] === '\n') i++
      wiersz.push(pole); pole = ''
      if (wiersz.some((x) => x !== '')) wiersze.push(wiersz)
      wiersz = []
    } else pole += c
  }
  if (pole !== '' || wiersz.length) { wiersz.push(pole); if (wiersz.some((x) => x !== '')) wiersze.push(wiersz) }
  const [naglowek, ...reszta] = wiersze
  return reszta.map((w) => Object.fromEntries(naglowek.map((k, i) => [k.replace(/^﻿/, '').trim(), (w[i] ?? '').trim()])))
}

/** "1 234,50" → 1234.5; puste → null */
export const kwota = (s) => {
  const t = String(s ?? '').replace(/\s/g, '').replace(',', '.')
  return t === '' || Number.isNaN(Number(t)) ? null : Number(t)
}
const bezCudz = (s) => String(s ?? '').replace(/"/g, '').trim()
// DRE: pliki ze skilla mają miejscami w kolumnie opisu śmieci z nagłówka tabeli PDF („brutto”, „szerokość „90””, „i”) albo pusty typ.
// Takie wiersze wgrywamy, ale z uwagą — nowe liczenie nie bierze ich automatycznie, tylko pyta.
const SMIEC = /^(brutto|netto|cena|szeroko|wysoko|grupa$|i$|strona a)|cena netto/i   // kolumna opisu (wykończenie, wariant)
const PUSTY_TYTUL = /^$|^cen[ay]( cen[ay])?$/i                                          // kolumna tytułu tabeli (typ, tabela)
const DO_SPRAWDZENIA = 'DO SPRAWDZENIA W KATALOGU — opis wiersza nieczytelny w pliku'
const sprawdz = (p, tytul, opis) => {
  const zly = (tytul !== undefined && PUSTY_TYTUL.test(String(tytul ?? '').trim())) || (opis !== undefined && SMIEC.test(String(opis ?? '').trim()))
  return zly ? { ...p, uwaga: [p.uwaga, DO_SPRAWDZENIA].filter(Boolean).join('; ') } : p
}
const mur = (s) => { const [od, doo] = String(s ?? '').split('-').map((x) => Number(x) || null); return { mur_od_mm: od ?? null, mur_do_mm: doo ?? null } }

/** Wiersz CSV → pozycja; `pola` to kolumny tabeli, reszta wiersza (bez netto/brutto/strony) idzie do atrybuty */
function pozycja(kategoria, r, pola) {
  const { netto, brutto, strona, ...reszta } = r
  return { kategoria, netto: kwota(netto), brutto: kwota(brutto), strona: Number(strona) || null, uwaga: r.uwaga || null, ...pola, atrybuty: reszta }
}

const ZRODLA = [
  {
    producent: 'KR Center', grupa: 'wewnetrzne', nazwa: 'Ulotka Sierpień 2026 — drzwi wewnętrzne', edycja: '2026-08', wazny_od: '2026-08-01', aktywny: true,
    pliki: {
      'kr-center/skrzydla-wewnetrzne.csv': (r) => pozycja('skrzydlo', r, { symbol: r.model, okleina: r.okleina, kolor: r.kolor, dostepnosc: r.dostepnosc, wariant: r.zamek, szerokosci: bezCudz(r.szerokosci) }),
      'kr-center/oscieznice.csv': (r) => pozycja('oscieznica', r, { symbol: r.symbol, okleina: /PRO Line/i.test(r.wariant) ? 'PRO Line' : /TOP Decor/i.test(r.wariant) ? 'TOP Decor' : null, wariant: r.wariant, ...mur(r.zakres_mm) }),
      'kr-center/okucia.csv': (r) => pozycja('okucie', r, { symbol: `${r.marka} — ${r.element}`, kolor: r.kolor, wariant: r.szyld_ksztalt }),
      'kr-center/opcje.csv': (r) => pozycja('opcja', r, { symbol: r.opcja, wariant: r.grupa, dostepnosc: r.dostepnosc }),
    },
  },
  {
    producent: 'KR Center', grupa: 'zewnetrzne-ulotka', nazwa: 'Ulotka Sierpień 2026 — drzwi zewnętrzne', edycja: '2026-08', wazny_od: '2026-08-01', aktywny: false,
    pliki: {
      'kr-center/drzwi-zewnetrzne.csv': (r) => pozycja('drzwi_zewnetrzne', r, { symbol: r.model, wariant: r.system, kolor: r.kolory, szerokosci: bezCudz(r.rozmiary) }),
      'kr-center/okucia-zewnetrzne.csv': (r) => pozycja('okucie', r, { symbol: r.pozycja, wariant: r.wariant, dostepnosc: r.dotyczy }),
      'kr-center/opcje-zewnetrzne.csv': (r) => pozycja('opcja', r, { symbol: r.opcja, dostepnosc: r.dotyczy }),
    },
  },
  {
    producent: 'KR Center', grupa: 'zewnetrzne-katalog', nazwa: 'Katalog drzwi zewnętrznych 2026 (maj)', edycja: '2026-05', wazny_od: '2026-05-01', aktywny: false,
    pliki: {
      'kr-center/katalog-zewnetrzne-2026/drzwi.csv': (r) => pozycja('drzwi_zewnetrzne', r, { symbol: r.model, wariant: r.system }),
      'kr-center/katalog-zewnetrzne-2026/okucia.csv': (r) => pozycja('okucie', r, { symbol: r.pozycja, kolor: r.kolor, wariant: r.rozstaw, dostepnosc: r.dostepne_w_systemach }),
      'kr-center/katalog-zewnetrzne-2026/opcje.csv': (r) => pozycja('opcja', r, { symbol: r.opcja, wariant: r.grupa, dostepnosc: r.dostepne_w_systemach }),
      'kr-center/katalog-zewnetrzne-2026/dostawki-naswietla.csv': (r) => pozycja('dostawka', r, { symbol: r.element, wariant: r.szklenie, szerokosci: r.szerokosc, dostepnosc: r.dostepne_w_systemach }),
      'kr-center/katalog-zewnetrzne-2026/kolekcje.csv': (r) => pozycja('info', r, { symbol: r.kolekcja, wariant: 'kolekcja', dostepnosc: r.dostepne_systemy }),
      'kr-center/katalog-zewnetrzne-2026/systemy.csv': (r) => pozycja('info', r, { symbol: r.system, wariant: 'system', szerokosci: bezCudz(r.rozmiar) }),
    },
  },
  {
    producent: 'KR Center', grupa: 'bastion', nazwa: 'Katalog Bastion 2026 (ed. 2, czerwiec)', edycja: '2026-06', wazny_od: '2026-06-01', aktywny: false,
    pliki: {
      'kr-center/katalog-bastion-2026/drzwi-drewniane.csv': (r) => pozycja('drzwi_zewnetrzne', r, { symbol: `Bastion ${r.kolekcja}`, wariant: `${r.system} · ościeżnica ${r.oscieznica}` }),
      'kr-center/katalog-bastion-2026/titan.csv': (r) => pozycja('drzwi_zewnetrzne', r, { symbol: `Bastion Titan ${r.model}`, wariant: r.system }),
      'kr-center/katalog-bastion-2026/modele.csv': (r) => pozycja('model', r, { symbol: r.model, wariant: r.kolekcja }),
      'kr-center/katalog-bastion-2026/okucia.csv': (r) => pozycja('okucie', r, { symbol: r.pozycja, kolor: r.kolor, wariant: r.rozstaw, dostepnosc: r.dostepne_w_systemach }),
      'kr-center/katalog-bastion-2026/opcje.csv': (r) => pozycja('opcja', r, { symbol: r.opcja, wariant: r.grupa, dostepnosc: r.dostepne_w_systemach }),
      'kr-center/katalog-bastion-2026/systemy.csv': (r) => pozycja('info', r, { symbol: r.system, wariant: 'system', szerokosci: bezCudz(r.rozmiary) }),
    },
  },
  {
    producent: 'DRE', grupa: 'katalog', nazwa: 'Katalog DRE 2026/1', edycja: '2026/1', wazny_od: null, aktywny: true,
    pliki: {
      'dre/skrzydla.csv': (r) => sprawdz(pozycja('skrzydlo', r, { symbol: r.model, okleina: r.wykonczenie, wariant: r.wysokosc ? `wys. ${r.wysokosc}` : null }), undefined, r.wykonczenie),
      'dre/doplaty.csv': (r) => pozycja('opcja', r, { symbol: r.opcja, wariant: r.kolekcja }),
      'dre/oscieznice.csv': (r) => sprawdz(pozycja('oscieznica', r, { symbol: r.typ || `Ościeżnica DRE, str. ${r.strona}`, okleina: r.wykonczenie || null, mur_od_mm: Number(r.mur_min_mm) || null, mur_do_mm: Number(r.mur_max_mm) || null }), r.typ, r.wykonczenie),
      'dre/klamki.csv': (r) => pozycja('okucie', r, { symbol: `${r.nazwa} — ${r.grupa}`, wariant: r.wariant }),
      'dre/pozostale.csv': (r) => sprawdz(pozycja('inne', r, { symbol: r.pozycja, wariant: r.wariant }), r.tabela, r.wariant),
    },
  },
]

const tylko = (() => { const i = process.argv.indexOf('--tylko'); return i > 0 ? process.argv[i + 1].split(',').map((s) => s.trim()) : null })()
const wybrane = ZRODLA.filter((z) => !tylko || tylko.includes(z.grupa) || tylko.includes(z.producent.toLowerCase()))

const kol = ['kategoria', 'symbol', 'okleina', 'kolor', 'dostepnosc', 'wariant', 'szerokosci', 'mur_od_mm', 'mur_do_mm', 'netto', 'brutto', 'strona', 'uwaga']
const plan = wybrane.map((z) => {
  const pozycje = Object.entries(z.pliki).flatMap(([plik, f]) => parseCsv(readFileSync(join(skill, 'dane', plik), 'utf8')).map(f))
  const bezSymbolu = pozycje.filter((p) => !p.symbol)
  if (bezSymbolu.length) throw new Error(`${z.nazwa}: ${bezSymbolu.length} wierszy bez symbolu`)
  return { z, pozycje }
})

for (const { z, pozycje } of plan) {
  const ile = {}
  for (const p of pozycje) ile[p.kategoria] = (ile[p.kategoria] ?? 0) + 1
  const zCena = pozycje.filter((p) => p.netto != null).length
  const doSpr = pozycje.filter((p) => /DO SPRAWDZENIA|SPRAWDZ W KATALOGU/i.test(p.uwaga ?? '')).length
  console.error(`${z.producent} / ${z.grupa} — ${z.nazwa}: ${pozycje.length} pozycji (z ceną ${zCena}${doSpr ? `, do sprawdzenia ${doSpr}` : ''}) · ${Object.entries(ile).map(([k, v]) => `${k} ${v}`).join(', ')}${z.aktywny ? '' : ' · NIEAKTYWNE'}`)
}

if (!process.argv.includes('--wgraj')) {
  console.error('\nNic nie zapisano. Dodaj --wgraj, żeby wgrać do bazy.')
  process.exit(0)
}

const env = Object.fromEntries(readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')] }))
const { createClient } = await import('@supabase/supabase-js')
const db = createClient('https://vwlabgmilckfhtuerzio.supabase.co', env.SUPABASE_SERVICE_ROLE_KEY, { db: { schema: 'crm' } })
const ok = (r) => { if (r.error) throw new Error(r.error.message); return r.data }

for (const { z, pozycje } of plan) {
  const { pliki, ...meta } = z
  // poprzednie edycje tej grupy → nieaktywne; ta sama nazwa → podmiana (pozycje kasują się kaskadą)
  ok(await db.from('cennik_zrodla').update({ aktywny: false }).eq('producent', z.producent).eq('grupa', z.grupa).neq('nazwa', z.nazwa))
  ok(await db.from('cennik_zrodla').delete().eq('producent', z.producent).eq('nazwa', z.nazwa))
  const zr = ok(await db.from('cennik_zrodla').insert({ ...meta, uwagi: `import ze skilla wycena-drzwi (${Object.keys(pliki).join(', ')}), ${pozycje.length} pozycji` }).select('id').single())
  const wiersze = pozycje.map((p) => ({ zrodlo_id: zr.id, producent: z.producent, ...Object.fromEntries(kol.map((k) => [k, p[k] === '' ? null : p[k] ?? null])), atrybuty: p.atrybuty ?? {} }))
  for (let i = 0; i < wiersze.length; i += 500) ok(await db.from('cennik_pozycje').insert(wiersze.slice(i, i + 500)))
  console.error(`wgrano ${z.nazwa}: źródło ${zr.id}, ${wiersze.length} pozycji`)
}
