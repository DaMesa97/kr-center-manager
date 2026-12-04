// Oferta oficjalna Po Drzwi jako PDF (A4), rysowana pdf-lib bez zewnętrznego silnika HTML→PDF.
// Układ 1:1 wg szablonu wtyczki wycena-drzwi (szablon-oferty.html renderowany wkhtmltopdf): logo + „OFERTA HANDLOWA”,
// gruba kreska, metryka w dwóch kolumnach (Klient / Dotyczy | Zakres / Podstawa cen / Ważność), etykiety sekcji z czarną
// kreseczką, tabela pozycji z czarnym nagłówkiem, podsumowanie w prawej kolumnie z czarnym polem „RAZEM BRUTTO”,
// kontakt + akceptacja (linia na podpis), stopka w 4 kolumnach i drobny druk. Czcionka Poppins (Light/Regular/Medium/SemiBold).

import { PDFDocument, rgb, type PDFFont, type PDFPage, type PDFImage } from 'https://esm.sh/pdf-lib@1.17.1'
import fontkit from 'https://esm.sh/@pdf-lib/fontkit@1.1.1'
import { fmt, type Pozycja, type Usluga, type WynikVat } from './vat.ts'

export type Czcionki = { light: Uint8Array; regular: Uint8Array; medium: Uint8Array; semibold: Uint8Array }

export type DaneOferty = {
  numer: string; data: string; data_slownie: string; miejscowosc: string; wazna_do: string; waznosc_dni: number
  klient: { nazwa: string | null; telefon: string | null; email: string | null; miejscowosc: string | null }
  producent: string | null
  dotyczy: string | null          // „Dotyczy” w metryce (streszczenie konfiguracji)
  podstawa_cen: string | null     // „Podstawa cen” w metryce
  handlowiec: { imie: string; tel: string; email: string }
  pozycje: Pozycja[]; uslugi: Usluga[]
  sumy: { towar: number; uslugi: number; razem: number }
  /** 04.12 (nowe liczenie): rabat jedną linijką w sumach; razem = już po rabacie. Brak = układ jak dotąd. */
  rabat?: { etykieta: string; kwota: number } | null
  /** 04.12 (nowe liczenie, Etap 3): zdjęcia modeli pod podsumowaniem („Wybrane modele”), PNG/JPG. Brak = bez sekcji. */
  wizualizacja?: { bajty: Uint8Array; podpis: string }[]
  vat: WynikVat
  zakres: string | null
  uwagi: string[]
  firma: Record<string, string | null>
  logo: { bajty: Uint8Array; typ: 'png' | 'jpg' } | null
}

const A4: [number, number] = [595.28, 841.89]
const mm = (n: number) => n * 2.8346
const px = (n: number) => n * 0.75            // px z CSS szablonu → pt
const ML = mm(13), MT = mm(13), MB = mm(12)
const W = A4[0] - 2 * ML                        // 521.6
const INK = rgb(0.067, 0.067, 0.067)            // #111
const BIALY = rgb(1, 1, 1)
const G44 = rgb(0.27, 0.27, 0.27)
const G6B = rgb(0.42, 0.42, 0.42)
const G76 = rgb(0.46, 0.46, 0.46)
const G8A = rgb(0.54, 0.54, 0.54)
const G9A = rgb(0.6, 0.6, 0.6)
const GA5 = rgb(0.65, 0.65, 0.65)
const GB0 = rgb(0.69, 0.69, 0.69)
const GE8 = rgb(0.91, 0.91, 0.91)

export async function generujPdf(d: DaneOferty, cz: Czcionki): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const L = await doc.embedFont(cz.light, { subset: true })
  const R = await doc.embedFont(cz.regular, { subset: true })
  const M = await doc.embedFont(cz.medium, { subset: true })
  const SB = await doc.embedFont(cz.semibold, { subset: true })
  doc.setTitle(`Oferta handlowa ${d.numer} Po Drzwi`)
  doc.setAuthor(d.firma.firma_nazwa ?? 'Po Drzwi')
  let logo: PDFImage | null = null
  if (d.logo) {
    try { logo = d.logo.typ === 'png' ? await doc.embedPng(d.logo.bajty) : await doc.embedJpg(d.logo.bajty) } catch { logo = null }
  }

  const strony: PDFPage[] = []
  let page = nowaStrona()
  let y = A4[1] - MT                                   // górna krawędź następnego elementu

  function nowaStrona(): PDFPage { const p = doc.addPage(A4); strony.push(p); return p }
  function miejsce(h: number) { if (y - h < MB) { page = nowaStrona(); y = A4[1] - MT } }

  // ---- tekst z odstępem między literami (letter-spacing z szablonu)
  function szer(s: string, size: number, font: PDFFont, ls = 0): number {
    return font.widthOfTextAtSize(s, size) + (s.length > 1 ? ls * (s.length - 1) : 0)
  }
  function tx(s: string, x: number, base: number, size: number, font: PDFFont, color = INK, ls = 0) {
    if (!s) return
    if (!ls) { page.drawText(s, { x, y: base, size, font, color }); return }
    let xx = x
    for (const ch of s) { page.drawText(ch, { x: xx, y: base, size, font, color }); xx += font.widthOfTextAtSize(ch, size) + ls }
  }
  function txR(s: string, xPrawy: number, base: number, size: number, font: PDFFont, color = INK, ls = 0) { tx(s, xPrawy - szer(s, size, font, ls), base, size, font, color, ls) }
  function txC(s: string, xSrodek: number, base: number, size: number, font: PDFFont, color = INK, ls = 0) { tx(s, xSrodek - szer(s, size, font, ls) / 2, base, size, font, color, ls) }
  /** Linia bazowa dla wiersza o wysokości lh, którego górna krawędź jest w yTop. */
  const baza = (yTop: number, size: number, lh: number) => yTop - lh + (lh - size) / 2 + 0.23 * size
  /** Akapit: rysuje linie od yTop w dół, zwraca wysokość. */
  function akapit(s: string, x: number, maxW: number, size: number, font: PDFFont, color: Color, lh: number, yTop: number): number {
    const linie = zawijaj(font, size, s, maxW)
    linie.forEach((l, i) => tx(l, x, baza(yTop - i * lh, size, lh), size, font, color))
    return linie.length * lh
  }
  /** Etykieta sekcji „— SPECYFIKACJA I WYCENA” (.lbl): zwraca dolną krawędź. */
  function etykieta(s: string, x: number, yTop: number): number {
    const lh = 6.9 * 1.5
    const t = yTop - px(12)
    const b = baza(t, 6.9, lh)
    page.drawRectangle({ x, y: b + 6.9 * 0.3 - 0.75, width: px(11), height: px(2), color: INK })
    tx(s.toUpperCase(), x + px(11) + px(7), b, 6.9, SB, INK, px(1.9))
    return t - lh - px(6)
  }

  // ---------------------------------------------------------------- nagłówek (.top)
  const nazwaFirmy = d.firma.firma_nazwa ?? 'Po Drzwi Sp. z o.o.'
  const logoH = mm(12.5)
  if (logo) {
    const w = Math.min((logo.width / logo.height) * logoH, mm(60))
    page.drawImage(logo, { x: ML, y: y - logoH, width: w, height: logoH })
  } else {
    tx(nazwaFirmy, ML, y - logoH + 9, 15, SB)
  }
  const subBase = y - logoH + 1.5
  txR(`nr ${d.numer}  ·  ${d.miejscowosc}, ${d.data_slownie}`, ML + W, subBase, 7.4, L, G6B, px(0.3))
  txR('OFERTA HANDLOWA', ML + W, subBase + 7.4 + px(4) + 2, 13, SB, INK, px(2.2))
  y -= logoH + px(8)
  page.drawRectangle({ x: ML, y: y - px(3), width: W, height: px(3), color: INK })
  y -= px(3) + px(11)

  // ---------------------------------------------------------------- metryka (table.meta)
  type Segment = { t: string; f: PDFFont }
  const lblW = mm(30), lhV = 8.6 * 1.5, kolW = W / 2
  function metaKolumna(x: number, w: number, wiersze: { k: string; v: Segment[] }[], yTop: number): number {
    let yy = yTop
    for (const r of wiersze) {
      const t = yy - px(2.5)
      tx(r.k.toUpperCase(), x, baza(t - px(4), 6.9, 6.9 * 1.5), 6.9, L, G8A, px(1.1))
      let h = 0
      for (const seg of r.v) {
        for (const l of zawijaj(seg.f, 8.6, seg.t, w - lblW)) { tx(l, x + lblW, baza(t - h, 8.6, lhV), 8.6, seg.f); h += lhV }
      }
      yy = t - Math.max(h, lhV) - px(2.5)
    }
    return yy
  }
  const nazwaKlienta = d.klient.nazwa ? (/^(p\.|pan|pani|państwo|firma)\b/i.test(d.klient.nazwa) ? d.klient.nazwa : `p. ${d.klient.nazwa}`) : '—'
  const klientSeg: Segment[] = [{ t: nazwaKlienta, f: SB }]
  const kontakt = [d.klient.telefon, d.klient.email].filter(Boolean) as string[]
  if (kontakt.length) {
    const razem = kontakt.join('  ·  ')
    if (R.widthOfTextAtSize(razem, 8.6) <= kolW - mm(10) - lblW) klientSeg.push({ t: razem, f: R })
    else for (const k of kontakt) klientSeg.push({ t: k, f: R })
  }
  if (d.klient.miejscowosc) klientSeg.push({ t: d.klient.miejscowosc, f: R })
  const lewa = [{ k: 'Klient', v: klientSeg }, { k: 'Dotyczy', v: [{ t: d.dotyczy ?? '—', f: R }] }]
  const prawa = [
    { k: 'Zakres', v: [{ t: d.zakres ?? '—', f: R }] },
    { k: 'Podstawa cen', v: [{ t: d.podstawa_cen ?? 'Konfiguracja producenta', f: R }] },
    { k: 'Ważność', v: [{ t: `${d.waznosc_dni} dni od daty wystawienia, do ${d.wazna_do}`, f: R }] },
  ]
  const yL = metaKolumna(ML, kolW - mm(10), lewa, y)
  const yR = metaKolumna(ML + kolW, kolW, prawa, y)
  y = Math.min(yL, yR)

  // ---------------------------------------------------------------- tabela pozycji (table.pos)
  y = etykieta('Specyfikacja i wycena', ML, y)
  const KOL = { lp: 24, ilosc: 54, cena: 92, wart: 84 }
  const pozW = W - KOL.lp - KOL.ilosc - KOL.cena - KOL.wart
  const xLp = ML, xPoz = xLp + KOL.lp, xIl = xPoz + pozW, xCe = xIl + KOL.ilosc, xWa = xCe + KOL.cena
  const pad = px(7)
  function naglowekTabeli() {
    const h = 6.6 * 1.5 + 2 * px(6)
    miejsce(h + 30)
    page.drawRectangle({ x: ML, y: y - h, width: W, height: h, color: INK })
    const b = baza(y, 6.6, h)
    tx('LP.', xLp + pad, b, 6.6, M, BIALY, px(1.2))
    tx('POZYCJA', xPoz + pad, b, 6.6, M, BIALY, px(1.2))
    txC('ILOŚĆ', xIl + KOL.ilosc / 2, b, 6.6, M, BIALY, px(1.2))
    txR('CENA JEDN. NETTO', xCe + KOL.cena - pad, b, 6.6, M, BIALY, px(1.2))
    txR('WARTOŚĆ NETTO', xWa + KOL.wart - pad, b, 6.6, M, BIALY, px(1.2))
    y -= h
  }
  function wiersz(lp: string, nazwa: string, opis: string, ilosc: string, cena: string, wart: string) {
    const lhN = 8.4 * 1.5, lhO = 7.2 * 1.45
    const nLinie = zawijaj(M, 8.4, nazwa, pozW - 2 * pad)
    const oLinie = opis ? zawijaj(L, 7.2, opis, pozW - 2 * pad) : []
    const h = 2 * px(5.5) + nLinie.length * lhN + oLinie.length * lhO + (oLinie.length ? px(1) : 0) + 0.75
    if (y - h < MB) { page = nowaStrona(); y = A4[1] - MT; naglowekTabeli() }
    const t = y - px(5.5)
    const b1 = baza(t, 8.4, lhN)
    tx(lp, xLp + pad, b1, 8.4, M, GB0)
    nLinie.forEach((l, i) => tx(l, xPoz + pad, baza(t - i * lhN, 8.4, lhN), 8.4, M))
    const tO = t - nLinie.length * lhN - px(1)
    oLinie.forEach((l, i) => tx(l, xPoz + pad, baza(tO - i * lhO, 7.2, lhO), 7.2, L, G76))
    txC(ilosc, xIl + KOL.ilosc / 2, b1, 8.4, L)
    txR(cena, xCe + KOL.cena - pad, b1, 8.4, L)
    txR(wart, xWa + KOL.wart - pad, b1, 8.4, L)
    y -= h
    page.drawLine({ start: { x: ML, y: y + 0.4 }, end: { x: ML + W, y: y + 0.4 }, thickness: 0.75, color: GE8 })
  }
  naglowekTabeli()
  let lp = 0
  for (const p of d.pozycje) wiersz(String(++lp), p.nazwa, p.opis, `${formatIlosc(p.ilosc)} ${p.jm || 'szt.'}`.trim(), fmt(p.netto_szt), fmt(p.netto))
  for (const u of d.uslugi) wiersz(String(++lp), u.nazwa, '', '1 usł.', fmt(u.netto), fmt(u.netto))

  // ---------------------------------------------------------------- podsumowanie (.totals)
  y -= px(12)
  const boxW = mm(82), bx = ML + W - boxW
  function sumaWiersz(et: string, kw: string) {
    const h = 8.6 * 1.5 + 2 * px(3)
    miejsce(h)
    const b = baza(y - px(3), 8.6, 8.6 * 1.5)
    tx(et, bx + px(9), b, 8.6, L, G6B)
    txR(kw, bx + boxW - px(9), b, 8.6, R)
    y -= h
  }
  if (d.uslugi.length || d.rabat) {
    sumaWiersz('Towar netto', `${fmt(d.sumy.towar)} zł`)
    if (d.uslugi.length) sumaWiersz('Usługi netto', `${fmt(d.sumy.uslugi)} zł`)
  }
  if (d.rabat && d.rabat.kwota > 0) sumaWiersz(d.rabat.etykieta, `-${fmt(d.rabat.kwota)} zł`)
  sumaWiersz('Wartość netto', `${fmt(d.sumy.razem)} zł`)
  if (d.vat.stawka === '8% / 23%') {
    sumaWiersz(`VAT 8% (od ${fmt(d.vat.podstawa8)} zł)`, `${fmt(d.vat.vat8)} zł`)
    sumaWiersz(`VAT 23% (od ${fmt(d.vat.podstawa23)} zł)`, `${fmt(d.vat.vat23)} zł`)
  } else {
    sumaWiersz(`VAT ${d.vat.stawka}`, `${fmt(d.vat.vat)} zł`)
  }
  {
    y -= px(5)
    const h = 2 * px(8) + 14 * 1.2
    miejsce(h)
    page.drawRectangle({ x: bx, y: y - h, width: boxW, height: h, color: INK })
    const b = y - h + px(8) + 14 * 0.23
    tx('RAZEM BRUTTO', bx + px(9), b, 6.9, M, BIALY, px(1.9))
    txR(`${fmt(d.vat.brutto)} zł`, bx + boxW - px(9), b, 14, SB, BIALY, px(0.2))
    y -= h
  }

  // ---------------------------------------------------------------- wizualizacja: „Wybrane modele” (zdjęcia ze skilla wycena-drzwi)
  if (d.wizualizacja?.length) {
    const obrazy: { img: PDFImage; podpis: string }[] = []
    for (const z of d.wizualizacja) {
      try {
        const png = z.bajty[0] === 0x89 && z.bajty[1] === 0x50
        obrazy.push({ img: png ? await doc.embedPng(z.bajty) : await doc.embedJpg(z.bajty), podpis: z.podpis })
      } catch { /* uszkodzony plik — pomijamy bez słowa (zasada skilla: nie piszemy klientowi o braku zdjęcia) */ }
    }
    if (obrazy.length) {
      const H = mm(34), odstep = px(14), lhP = 6.6 * 1.4
      const fig = obrazy.map((o) => {
        const w = Math.min(Math.max((o.img.width / o.img.height) * H, mm(14)), mm(40))
        const kolW = Math.max(w, mm(24))
        return { ...o, w, kolW, linie: zawijaj(L, 6.6, o.podpis, kolW).slice(0, 2) }
      })
      // wiersze figur, żeby się zmieściły w szerokości strony
      const rzedy: typeof fig[] = [[]]
      let szerR = 0
      for (const f of fig) {
        if (rzedy[rzedy.length - 1].length && szerR + odstep + f.kolW > W) { rzedy.push([]); szerR = 0 }
        szerR += (rzedy[rzedy.length - 1].length ? odstep : 0) + f.kolW
        rzedy[rzedy.length - 1].push(f)
      }
      y -= px(10)
      miejsce(px(30) + H + 2 * lhP)
      y = etykieta('Wybrane modele', ML, y)
      for (const rz of rzedy) {
        const hR = H + px(4) + Math.max(...rz.map((f) => f.linie.length)) * lhP
        miejsce(hR)
        let x = ML
        for (const f of rz) {
          page.drawImage(f.img, { x: x + (f.kolW - f.w) / 2, y: y - H, width: f.w, height: H })
          f.linie.forEach((l, i) => txC(l, x + f.kolW / 2, baza(y - H - px(4) - i * lhP, 6.6, lhP), 6.6, L, G6B))
          x += f.kolW + odstep
        }
        y -= hR + px(6)
      }
    }
  }

  // ---------------------------------------------------------------- uwagi (warunek VAT 8% itp.) — drobnym drukiem
  const uwagi = [...(d.vat.warunek8 ? [d.vat.warunek8] : []), ...(d.vat.uwaga && d.vat.stawka === '8% / 23%' ? [d.vat.uwaga] : []), ...d.uwagi]
  if (uwagi.length) {
    y -= px(8)
    for (const u of uwagi) {
      const h = zawijaj(L, 7.2, u, W).length * 7.2 * 1.45
      miejsce(h)
      y -= akapit(u, ML, W, 7.2, L, G76, 7.2 * 1.45, y)
    }
  }

  // ---------------------------------------------------------------- kontakt + akceptacja (.signrow) i stopka (.foot) — razem na jednej stronie
  miejsce(190)
  y -= px(4)
  const sW = kolW - mm(8)
  const lhS = 7.9 * 1.6
  // lewa: kontakt
  let yK = etykieta('Kontakt w sprawie oferty', ML, y)
  const salon = (d.firma.firma_salon ?? '').replace(/^Showroom:\s*/i, '')
  const linieK: Segment[] = [
    { t: `${d.handlowiec.imie}  ·  ${nazwaFirmy}`, f: M },
    { t: `tel. ${d.handlowiec.tel}  ·  ${d.handlowiec.email}`, f: L },
    ...(salon ? [{ t: `Showroom: ${salon}`, f: L }] : []),
  ]
  for (const s of linieK) {
    for (const l of zawijaj(s.f, 7.9, s.t, sW)) { tx(l, ML, baza(yK, 7.9, lhS), 7.9, s.f, s.f === M ? INK : G44); yK -= lhS }
  }
  // prawa: akceptacja
  const xA = ML + kolW
  let yA = etykieta('Akceptacja oferty', xA, y)
  yA -= mm(13)
  page.drawLine({ start: { x: xA, y: yA }, end: { x: xA + sW, y: yA }, thickness: 0.75, color: INK })
  yA -= px(3)
  tx('data i podpis klienta', xA, baza(yA, 6.6, 6.6 * 1.5), 6.6, L, G9A, px(0.6))
  yA -= 6.6 * 1.5
  y = Math.min(yK, yA)

  // stopka
  y -= px(16)
  page.drawLine({ start: { x: ML, y }, end: { x: ML + W, y }, thickness: 0.75, color: INK })
  const udzialy = [0.26, 0.25, 0.22, 0.27]
  const adres = (d.firma.firma_adres ?? '').split(/,\s*/).filter(Boolean)
  const salonCz = salon.split(/,\s*/).filter(Boolean)
  const kolumny: { h: string; l: string[] }[] = [
    { h: 'Siedziba', l: [nazwaFirmy, ...adres] },
    { h: 'Showroom', l: salonCz },
    { h: 'Kontakt', l: [d.firma.firma_tel ? `tel. ${d.firma.firma_tel}` : '', d.firma.firma_www ?? '', d.firma.firma_email ?? ''].filter(Boolean) },
    { h: 'Dane rejestrowe', l: [
      [d.firma.firma_nip ? `NIP ${d.firma.firma_nip}` : '', d.firma.firma_regon ? `REGON ${d.firma.firma_regon}` : ''].filter(Boolean).join('  ·  '),
      d.firma.firma_krs ? `KRS ${d.firma.firma_krs}` : '',
      d.firma.firma_kapital ? `Kapitał zakładowy ${d.firma.firma_kapital}` : '',
    ].filter(Boolean) },
  ]
  let xF = ML, yFmin = y
  kolumny.forEach((k, i) => {
    const w = W * udzialy[i]
    let yy = y - px(7)
    tx(k.h.toUpperCase(), xF, baza(yy, 6.4, 6.4 * 1.5), 6.4, SB, INK, px(1.3))
    yy -= 6.4 * 1.5 + px(2)
    for (const l of k.l) for (const z of zawijaj(L, 7, l, w - mm(6))) { tx(z, xF, baza(yy, 7, 7 * 1.5), 7, L, G6B); yy -= 7 * 1.5 }
    yFmin = Math.min(yFmin, yy)
    xF += w
  })
  y = yFmin - px(7)
  y -= akapit('Niniejsza oferta ma charakter informacyjny i nie stanowi oferty handlowej w rozumieniu art. 66 § 1 Kodeksu cywilnego.', ML, W, 6.4, L, GA5, 6.4 * 1.5, y)

  // numeracja tylko przy wielu stronach
  if (strony.length > 1) {
    strony.forEach((p, i) => {
      const s = `Oferta ${d.numer}  ·  strona ${i + 1}/${strony.length}`
      p.drawText(s, { x: ML + W - L.widthOfTextAtSize(s, 6.4), y: MB - 12, size: 6.4, font: L, color: GA5 })
    })
  }

  return await doc.save()
}

type Color = ReturnType<typeof rgb>

function formatIlosc(n: number): string {
  return Number.isInteger(n) ? String(n) : String(n).replace('.', ',')
}

/** Łamanie tekstu do szerokości (po spacjach; bardzo długie słowa dzielone na siłę). */
export function zawijaj(font: PDFFont, size: number, s: string, maxW: number): string[] {
  const out: string[] = []
  for (const para of String(s ?? '').replace(/\r/g, '').split('\n')) {
    const slowa = para.split(/\s+/).filter(Boolean)
    let linia = ''
    for (let w of slowa) {
      while (font.widthOfTextAtSize(w, size) > maxW) {
        let i = w.length
        while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > maxW) i--
        if (linia) { out.push(linia); linia = '' }
        out.push(w.slice(0, i))
        w = w.slice(i)
      }
      const proba = linia ? `${linia} ${w}` : w
      if (font.widthOfTextAtSize(proba, size) <= maxW) linia = proba
      else { if (linia) out.push(linia); linia = w }
    }
    out.push(linia)
  }
  return out.length ? out : ['']
}
