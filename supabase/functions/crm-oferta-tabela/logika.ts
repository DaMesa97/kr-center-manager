// Nowe liczenie ofert (04.12.2026) — czysta logika kroku 2/3, wspólna dla funkcji crm-oferta-tabela i ekranu w aplikacji
// (aplikacja importuje ten plik wprost, więc pytania, sumy i rabat liczą się w obu miejscach tak samo).
// Bez Deno i bez bazy. Zasady (makieta MSvPzEFyoxTW2bWGuHv5JE, ustalenia z Tymkiem 04.12):
//   * krok 2 wygląda tak samo dla PDF / cennika / sklepu: tabela pozycji, pytania, suma; różni się tylko źródło cen;
//   * pytania liczy KOD: brak ceny pozycji, stawka VAT (nie zakładamy 23% po cichu), cena montażu, zakres montażu;
//   * rabat: domyślnie ceny przed rabatem + rabat jedną linijką w sumach; przełącznik „ceny od razu po rabacie” w kroku 3;
//     PDF z cenami już po rabacie → bierzemy jak są (rabat.z_pliku tylko informacyjnie), linijką idzie wyłącznie rabat dopisany;
//   * bez wtrąceń o źródle w PDF i na ekranach (źródło pozycji tylko w danych: zrodlo).

import { zaokr, fmt, policzVat, policzVatZPliku, type Pozycja, type Usluga, type WarunkiVat, type Limity, type WynikVat } from '../crm-oferta-pdf/vat.ts'

export type ZrodloPozycji = 'pdf' | 'wiadomosc' | 'recznie' | 'cennik' | 'sklep'
/** Rodzaj „Sklep”: produkt sklepu podrzwi.pl z wyborami Barn2 (po nazwach pól) — z tego powstaje koszyk; brutto_szt = cena sklepu przy odczycie.
 *  doplata = produkt „Dopłata” #48122 (kwota brutto w wybory['Dopłata']). Wiersz bez `sklep` trafia do koszyka jako dopłata. */
export type SklepPozycji = { product_id: number; wybory: Record<string, string | number>; brutto_szt: number | null; doplata?: boolean }
export type PozycjaT = Pozycja & { zrodlo?: ZrodloPozycji; sklep?: SklepPozycji }
export type UslugaT = Usluga & { zrodlo?: ZrodloPozycji }
export type StawkaVat = '8%' | '23%' | '8% / 23%'

export type Liczenie = {
  tryb: 'pdf' | 'cennik' | 'sklep'
  stan: 'czyta' | 'tabela' | 'generuje' | 'gotowa' | 'blad'
  blad?: string | null
  /** odpowiedź na pytanie o VAT (z konfiguracji producenta albo od handlowca); null = pytanie otwarte */
  vat: StawkaVat | null
  /** skąd stawka: 'plik' = przepisana z konfiguracji producenta (handlowiec może zmienić) */
  vat_zrodlo?: 'plik' | 'handlowiec' | null
  rabat: { procent: number; na: 'towar' | 'wszystko'; z_pliku: number | null }
  /** krok 3: „ceny od razu po rabacie” (domyślnie wyłączone = rabat jedną linijką) */
  po_rabacie: boolean
  zakres: Record<string, boolean>
  zakres_ok: boolean
  /** uwagi z odczytu (rozbieżna suma, nieczytelne kwoty…) — do „sprawdź” */
  uwagi: string[]
  od?: string
  /** Etap 2: ostatnia „zmiana wiadomością” czekająca na zatwierdzenie (null = brak) */
  zmiana?: Zmiana | null
  /** Etap 2: zastosowane zmiany (do historii oferty) */
  historia?: { kiedy: string; tekst: string; opis: string }[]
  /** Etap 3: zdjęcia do „Wizualizacji” w PDF (ścieżki w crm-dokumenty); brak/null = dobór automatyczny, [] = bez zdjęć */
  zdjecia?: string[] | null
  /** 06.12: rodzaj „Cennik” — cenniki wybrane przez handlowca (crm.cennik_zrodla.id); brak/null = program dobiera sam */
  zrodla?: number[] | null
  /** 16.12: rozdział wejścia nowej oferty (krok 1). `handlowiec` = tekst wpisany przez handlowca (jego polecenia: dopłaty, rabat) — początek
   *  konfiguracja_tekst; reszta konfiguracja_tekst = maile / rozmowy klienta wybrane z historii (fakty od klienta). `pliki` = opis plików
   *  w kolejności konfiguracja_pliki (null = plik od handlowca, tekst = np. „załącznik maila klienta z 12.12 …”). Brak = oferta sprzed 16.12. */
  wejscie?: Wejscie | null
}
export type Wejscie = { handlowiec: string; pliki?: (string | null)[] }

/** 16.12: konfiguracja_tekst → { tekst handlowca, źródła klienta } (ekran skleja: handlowiec, potem źródła, separator „---”). Bez `wejscie` = null. */
export function rozdzielWejscie(konfiguracjaTekst: string | null | undefined, w: Wejscie | null | undefined): { handlowiec: string; zrodla: string } | null {
  if (!w || typeof w !== 'object') return null
  const caly = String(konfiguracjaTekst ?? '').trim()
  const h = String(w.handlowiec ?? '').trim()
  if (!h) return { handlowiec: '', zrodla: caly }
  if (!caly.startsWith(h)) return { handlowiec: h, zrodla: caly }
  return { handlowiec: h, zrodla: caly.slice(h.length).replace(/^\s*---\s*/, '').trim() }
}

/** Jak ustalono cenę w propozycji zmiany: z wiadomości, z cennika, jak inna pozycja oferty, bez zmian, brak (= pytanie). */
export type CenaPropozycji = 'wiadomosc' | 'cennik' | 'sklep' | 'oferta' | 'bez_zmian' | 'brak'
export type Propozycja = {
  id: string; akcja: 'zmien' | 'dodaj' | 'usun'; lp: number
  przed: PozycjaT | null; po: PozycjaT[]; cena: CenaPropozycji; opis: string
}
export type PropozycjaUslugi = { id: string; akcja: 'zmien' | 'dodaj' | 'usun'; nazwa: string; przed: UslugaT | null; po: UslugaT | null; opis: string }
export type Zmiana = {
  tekst: string; stan: 'liczy' | 'gotowa' | 'blad'; blad?: string | null; od?: string
  propozycje: Propozycja[]; uslugi: PropozycjaUslugi[]
  /** nowy rabat % (null = wiadomość nie dotyczy rabatu) */
  rabat: number | null
  niezrozumiane: string[]; uwagi: string[]
}

export const ZAKRES_OPCJE: { klucz: string; nazwa: string; narzednik: string; dopelniacz: string }[] = [
  { klucz: 'dostawa', nazwa: 'dostawa', narzednik: 'dostawą', dopelniacz: 'dostawy' },
  { klucz: 'pomiar', nazwa: 'pomiar', narzednik: 'pomiarem', dopelniacz: 'pomiaru' },
  { klucz: 'wniesienie', nazwa: 'wniesienie', narzednik: 'wniesieniem', dopelniacz: 'wniesienia' },
  { klucz: 'demontaz', nazwa: 'demontaż starych drzwi', narzednik: 'demontażem starych drzwi', dopelniacz: 'demontażu starych drzwi' },
  { klucz: 'utylizacja', nazwa: 'utylizacja', narzednik: 'utylizacją', dopelniacz: 'utylizacji' },
  { klucz: 'obrobka', nazwa: 'obróbka', narzednik: 'obróbką', dopelniacz: 'obróbki' },
]

/** Pozycja za 0 zł świadomie (nie blokuje PDF-a) — jak w crm-oferta-pdf. */
export const CELOWO_ZERO = /gratis|w cenie|w komplecie|wliczon|bez dopłat|bez dopłaty|bezpłatn/i
export const bezCeny = (p: Pozycja) => Number(p.netto_szt) === 0 && !CELOWO_ZERO.test(`${p.nazwa} ${p.opis}`)
const jestMontaz = (u: Usluga) => /monta/i.test(u.nazwa)

export const domyslneLiczenie = (tryb: Liczenie['tryb'] = 'pdf'): Liczenie => ({
  tryb, stan: 'tabela', blad: null, vat: null, vat_zrodlo: null, rabat: { procent: 0, na: 'towar', z_pliku: null }, po_rabacie: false,
  zakres: { dostawa: true, pomiar: true, wniesienie: false, demontaz: false, utylizacja: false, obrobka: false }, zakres_ok: false, uwagi: [],
})

/** Uzupełnia brakujące pola (stare/ręcznie zmienione wiersze). */
export function liczenieZ(x: unknown): Liczenie {
  const d = domyslneLiczenie()
  const o = (x && typeof x === 'object' ? x : {}) as Partial<Liczenie>
  return {
    ...d, ...o,
    rabat: { ...d.rabat, ...(o.rabat ?? {}) },
    zakres: { ...d.zakres, ...(o.zakres ?? {}) },
    uwagi: Array.isArray(o.uwagi) ? o.uwagi.map(String) : [],
  }
}

/** Zdanie do pola „Zakres” w PDF z zaznaczonych pól, np. „Montaż z dostawą i pomiarem. Oferta nie obejmuje wniesienia, … i obróbki.” */
export function zakresZdanie(zakres: Record<string, boolean>, zMontazem: boolean): string {
  if (!zMontazem) return zakres.dostawa ? 'Dostawa towaru, bez montażu.' : 'Sam towar, bez dostawy i montażu.'
  const lista = (a: string[]) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} i ${a[a.length - 1]}`)
  const tak = ZAKRES_OPCJE.filter((o) => zakres[o.klucz]).map((o) => o.narzednik)
  const nie = ZAKRES_OPCJE.filter((o) => !zakres[o.klucz]).map((o) => o.dopelniacz)
  return (tak.length ? `Montaż z ${lista(tak)}.` : 'Sam montaż.') + (nie.length ? ` Oferta nie obejmuje ${lista(nie)}.` : '')
}

export type Pytanie = { id: string; typ: 'cena' | 'vat' | 'montaz' | 'zakres'; tekst: string; lp?: number; podpowiedz?: string }

export type DaneOfertyT = {
  pozycje: PozycjaT[]; uslugi: UslugaT[]; z_montazem: boolean | null
  lokal_mieszkalny: boolean | null; rodzaj_lokalu: string | null; powierzchnia_m2: number | string | null
}

export const warunkiZ = (o: DaneOfertyT): WarunkiVat => ({
  z_montazem: o.z_montazem !== false,
  lokal_mieszkalny: o.lokal_mieszkalny,
  rodzaj_lokalu: (o.rodzaj_lokalu === 'mieszkanie' || o.rodzaj_lokalu === 'dom' || o.rodzaj_lokalu === 'uzytkowy') ? o.rodzaj_lokalu : null,
  powierzchnia_m2: o.powierzchnia_m2 != null && o.powierzchnia_m2 !== '' && Number.isFinite(Number(o.powierzchnia_m2)) ? Number(o.powierzchnia_m2) : null,
})

/** Otwarte pytania (kolejność jak w makiecie: ceny, VAT, montaż, zakres). Pusta lista = można generować PDF. */
export function pytania(o: DaneOfertyT, l: Liczenie, limity: Limity = { mieszkanie: 150, dom: 300 }): Pytanie[] {
  const out: Pytanie[] = []
  for (const p of o.pozycje) if (bezCeny(p)) out.push({ id: `cena-${p.lp}`, typ: 'cena', lp: p.lp, tekst: `Podaj cenę netto za szt.: ${p.nazwa}` })
  if (!l.vat) {
    const wg = policzVat(1000, warunkiZ(o), limity)
    out.push({ id: 'vat', typ: 'vat', tekst: 'Jaka stawka VAT?',
      podpowiedz: wg.uwaga ? `Z danych o obiekcie: ${wg.stawka} (${wg.uwaga})` : `Z danych o obiekcie wychodzi ${wg.stawka}.` })
  }
  if (o.z_montazem !== false && !o.uslugi.some((u) => jestMontaz(u) && Number(u.netto) > 0)) out.push({ id: 'montaz', typ: 'montaz', tekst: 'Podaj cenę montażu (netto)' })
  if (o.z_montazem !== false && !l.zakres_ok) out.push({ id: 'zakres', typ: 'zakres', tekst: 'Co obejmuje montaż?' })
  return out
}

export type Sumy = {
  towar: number; uslugi: number; przed_rabatem: number; rabat: number; netto: number
  vat: WynikVat | null
}

/** Sumy kroku 2/3. Rabat % od towaru (albo towaru i usług); VAT wg odpowiedzi (null, gdy pytanie otwarte). */
export function policz(o: DaneOfertyT, l: Liczenie, limity: Limity = { mieszkanie: 150, dom: 300 }): Sumy {
  const towar = zaokr(o.pozycje.reduce((s, p) => s + (Number(p.netto) || 0), 0))
  const uslugi = zaokr(o.uslugi.reduce((s, u) => s + (Number(u.netto) || 0), 0))
  const przed = zaokr(towar + uslugi)
  const proc = Number(l.rabat.procent) || 0
  const rabat = proc > 0 && proc < 100 ? zaokr((towar + (l.rabat.na === 'wszystko' ? uslugi : 0)) * proc / 100) : 0
  const netto = zaokr(przed - rabat)
  const w = warunkiZ(o)
  const vat = !l.vat ? null
    : l.vat === '8%' ? policzVatZPliku(netto, 8, w, limity)
    : l.vat === '23%' ? policzVatZPliku(netto, 23, w, limity)
    : policzVat(netto, w, limity)
  return { towar, uslugi, przed_rabatem: przed, rabat, netto, vat }
}

/** Pozycja po zmianie ilości/ceny: netto przeliczone. */
export function przeliczPozycje(p: PozycjaT): PozycjaT {
  const ilosc = Number(p.ilosc) > 0 ? Number(p.ilosc) : 1
  const nettoSzt = zaokr(Number(p.netto_szt) || 0)
  return { ...p, ilosc, netto_szt: nettoSzt, netto: zaokr(nettoSzt * ilosc) }
}

/** Do PDF przy „ceny od razu po rabacie”: rabat wchodzi w ceny pozycji (i usług przy na=wszystko), bez linijki. */
export function cenyPoRabacie(pozycje: PozycjaT[], uslugi: UslugaT[], l: Liczenie): { pozycje: PozycjaT[]; uslugi: UslugaT[] } {
  const proc = Number(l.rabat.procent) || 0
  if (!(proc > 0 && proc < 100)) return { pozycje, uslugi }
  const f = 1 - proc / 100
  return {
    pozycje: pozycje.map((p) => (p.netto_szt > 0 ? przeliczPozycje({ ...p, netto_szt: zaokr(p.netto_szt * f), brutto_szt_z_pliku: null }) : p)),
    uslugi: l.rabat.na === 'wszystko' ? uslugi.map((u) => (u.netto > 0 ? { ...u, netto: zaokr(u.netto * f) } : u)) : uslugi,
  }
}

export const etykietaRabatu = (l: Liczenie) => `Rabat ${String(l.rabat.procent).replace('.', ',')}%${l.rabat.na === 'wszystko' ? ' (towar i usługi)' : ''}`

/** Krótkie podsumowanie do zdarzeń. */
export const opisSum = (s: Sumy) => `netto ${fmt(s.netto)} zł${s.rabat ? ` (rabat ${fmt(s.rabat)} zł)` : ''}${s.vat ? ` | VAT ${s.vat.stawka} | brutto ${fmt(s.vat.brutto)} zł` : ''}`

/** Co idzie do PDF (krok 3): przy „ceny od razu po rabacie” rabat w cenach pozycji, inaczej jedna linijka w sumach. */
export function doPdf(o: DaneOfertyT, l: Liczenie, limity: Limity = { mieszkanie: 150, dom: 300 }): {
  pozycje: PozycjaT[]; uslugi: UslugaT[]; sumy: Sumy; rabat: { etykieta: string; kwota: number } | null
} {
  const s = policz(o, l, limity)
  if (l.po_rabacie && s.rabat > 0) {
    const c = cenyPoRabacie(o.pozycje, o.uslugi, l)
    const s2 = policz({ ...o, ...c }, { ...l, rabat: { ...l.rabat, procent: 0 } }, limity)
    return { pozycje: c.pozycje, uslugi: c.uslugi, sumy: s2, rabat: null }
  }
  return { pozycje: o.pozycje, uslugi: o.uslugi, sumy: s, rabat: s.rabat > 0 ? { etykieta: etykietaRabatu(l), kwota: s.rabat } : null }
}

// ---------------------------------------------------------------- Etap 2: zmiana wiadomością

export const ETYKIETA_CENY: Record<CenaPropozycji, string> = {
  wiadomosc: 'z wiadomości', cennik: 'cennik', sklep: 'sklep', oferta: 'jak w ofercie', bez_zmian: 'cena bez zmian', brak: 'podaj cenę',
}

/** Klucz ceny ręcznej dla wiersza propozycji (propozycja może dać kilka wierszy, np. skrzydło + dopłata). */
export const kluczCeny = (id: string, i: number) => `${id}:${i}`

/**
 * Zastosuj zaznaczone propozycje: zmiany pozycji na miejscu, nowe na końcu, usunięcia; usługi po nazwie; rabat.
 * `ceny` = ceny ręczne wpisane przy „podaj cenę” (klucz kluczCeny). Brak ceny → pozycja za 0 zł → pytanie w tabeli.
 */
export function zastosujZmiany(pozycje: PozycjaT[], uslugi: UslugaT[], l: Liczenie, z: Zmiana, wybrane: Set<string>, ceny: Record<string, number> = {}):
  { pozycje: PozycjaT[]; uslugi: UslugaT[]; l: Liczenie } {
  const wiersze = (p: Propozycja) => p.po.map((x, i) => {
    const r = ceny[kluczCeny(p.id, i)]
    return przeliczPozycje(r != null && r > 0 ? { ...x, netto_szt: r, zrodlo: 'wiadomosc' } : x)
  })
  const zm = z.propozycje.filter((p) => wybrane.has(p.id))
  const out: PozycjaT[] = []
  for (const p of pozycje) {
    const dot = zm.filter((x) => x.akcja !== 'dodaj' && x.lp === p.lp)
    if (!dot.length) { out.push(p); continue }
    if (dot.some((x) => x.akcja === 'usun')) continue
    for (const x of dot) out.push(...wiersze(x))
  }
  for (const x of zm.filter((x) => x.akcja === 'dodaj')) out.push(...wiersze(x))
  let us = [...uslugi]
  for (const u of z.uslugi.filter((x) => wybrane.has(x.id))) {
    const i = us.findIndex((x) => x.nazwa.trim().toLowerCase() === u.nazwa.trim().toLowerCase())
    if (u.akcja === 'usun') { if (i >= 0) us = us.filter((_, j) => j !== i); continue }
    if (!u.po) continue
    if (i >= 0) us = us.map((x, j) => (j === i ? { ...u.po as UslugaT } : x))
    else us.push({ ...u.po })
  }
  const rabat = z.rabat != null && wybrane.has('rabat') ? { ...l.rabat, procent: z.rabat > 0 && z.rabat < 100 ? z.rabat : 0 } : l.rabat
  const opis = [...zm.map((x) => x.opis), ...z.uslugi.filter((x) => wybrane.has(x.id)).map((x) => x.opis), ...(rabat !== l.rabat ? [`rabat ${rabat.procent}%`] : [])].join('; ')
  return {
    pozycje: out.map((p, i) => ({ ...p, lp: i + 1 })),
    uslugi: us,
    l: { ...l, rabat, zmiana: null, historia: [...(l.historia ?? []), { kiedy: new Date().toISOString(), tekst: z.tekst, opis }] },
  }
}

// ---------------------------------------------------------------- Etap 3: wizualizacja (zdjęcia modeli ze skilla wycena-drzwi)

export type ZdjecieModelu = { producent: string; model: string; okleina_kolor: string | null; plik: string; szer?: number | null; wys?: number | null }
export type ZdjecieOferty = { plik: string; podpis: string; lp: number[] }

const tokeny = (s: string): string[] => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l')
  .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).map((t) => (/^\d+$/.test(t) ? String(Number(t)) : t))
/** Rdzeń nazwy modelu: słowa do pierwszego tokenu z cyfrą włącznie („G-01 PROMO” → g 1, „Ecus 11B ST68 Termo” → ecus 11b). */
function rdzen(model: string): string[] {
  const t = tokeny(model)
  const i = t.findIndex((x) => /\d/.test(x))
  return i >= 0 ? t.slice(0, i + 1) : t
}
const ciag = (tekst: string[], wzor: string[]) => {
  outer: for (let i = 0; i + wzor.length <= tekst.length; i++) {
    for (let j = 0; j < wzor.length; j++) if (tekst[i + j] !== wzor[j]) continue outer
    return true
  }
  return false
}
/** „Verona Black 02” pasuje też do „Verona 02 black” (numer zaraz po pierwszym słowie). */
function pasuje(tekst: string[], r: string[]): boolean {
  if (!r.length) return false
  if (ciag(tekst, r)) return true
  if (r.length >= 3 && /\d/.test(r[r.length - 1])) return ciag(tekst, [r[0], r[r.length - 1], ...r.slice(1, -1)])
  return false
}
/** Producent oferty → producenci katalogu zdjęć (KR Center z Bastionem; DRE; pusty = oba; inny = brak). */
export function producenciZdjec(producent: string | null | undefined): string[] {
  const p = String(producent ?? '').trim()
  if (!p) return ['KR Center', 'DRE']
  if (/^kr\b|kr[\s-]?center|bastion/i.test(p)) return ['KR Center']
  if (/\bdre\b/i.test(p)) return ['DRE']
  return []
}

/**
 * Zdjęcia do oferty: model z nazwy pozycji (rdzeń nazwy modelu, najdłuższy pasujący), okleina z nazwy + opisu.
 * Zasady skilla: jedno zdjęcie na model; gdy katalog rozróżnia okleiny, a pozycja nie mówi której — bez zdjęcia
 * (nie zgadujemy koloru); bez zastępowania innym modelem. Najwyżej `max` zdjęć.
 */
export function dobierzZdjecia(pozycje: PozycjaT[], katalog: ZdjecieModelu[], producent: string | null | undefined, max = 6): ZdjecieOferty[] {
  const prod = producenciZdjec(producent)
  const kat = katalog.filter((z) => prod.includes(z.producent)).map((z) => ({ ...z, r: rdzen(z.model) }))
  const out = new Map<string, ZdjecieOferty>()
  for (const p of pozycje) {
    const tn = tokeny(p.nazwa)
    const tw = new Set(tokeny(`${p.nazwa} ${p.opis}`))
    const trafione = kat.filter((z) => pasuje(tn, z.r))
    if (!trafione.length) continue
    const dl = Math.max(...trafione.map((z) => z.r.length))
    const naj = trafione.filter((z) => z.r.length === dl)
    // jeden model (najdłuższy rdzeń); przy kilku modelach o tym samym rdzeniu bierzemy pierwszy alfabetycznie
    const model = [...new Set(naj.map((z) => z.model))].sort()[0]
    const warianty = naj.filter((z) => z.model === model).sort((a, b) => a.plik.localeCompare(b.plik))
    const okleiny = new Set(warianty.map((z) => z.okleina_kolor ?? ''))
    let wybor = warianty[0]
    if (okleiny.size > 1) {
      const wynik = warianty.map((z) => ({ z, s: tokeny(z.okleina_kolor ?? '').filter((t) => tw.has(t)).length }))
      const best = Math.max(...wynik.map((x) => x.s))
      if (best === 0) continue
      wybor = wynik.find((x) => x.s === best)!.z
    }
    const juz = out.get(wybor.plik)
    if (juz) { juz.lp.push(p.lp); continue }
    if (out.size >= max) continue
    out.set(wybor.plik, { plik: wybor.plik, podpis: podpisZdjecia(wybor), lp: [p.lp] })
  }
  return [...out.values()]
}

/** Podpis pod zdjęciem w PDF: model (bez gwiazdek z katalogu) · okleina. */
export const podpisZdjecia = (z: ZdjecieModelu) => [z.model.replace(/[*]+$/, '').trim(), z.okleina_kolor].filter(Boolean).join(' · ')

// ---------------------------------------------------------------- Rodzaj „Cennik (rozpiska)”

export type RodzajDrzwi = 'wewnetrzne' | 'zewnetrzne' | 'oba'
export type PozycjaRozpiski = { nazwa: string; opis: string; ilosc: number; jm: string; cena_netto_szt: number; cena_brutto_szt: number }

/** Które grupy cennika wysłać do dopasowania (KR ma osobne źródła dla wewnętrznych, zewnętrznych i Bastionu; DRE jedno). null = wszystkie. */
export function grupyCennika(producent: string | null | undefined, rodzaj: RodzajDrzwi | null | undefined): string[] | null {
  if (/\bdre\b/i.test(String(producent ?? ''))) return null
  if (rodzaj === 'wewnetrzne') return ['wewnetrzne']
  if (rodzaj === 'zewnetrzne') return ['zewnetrzne-ulotka', 'zewnetrzne-katalog', 'bastion']
  return null
}

/** Pozycje z rozpiski → tabela. Cena tylko podana wprost (brutto ÷ stawka z rozpiski, inaczej 23%); 0 = cennik dobierze albo pytanie. */
export function pozycjeZRozpiski(lista: PozycjaRozpiski[], vat: StawkaVat | null): PozycjaT[] {
  const dzielnik = vat === '8%' ? 1.08 : 1.23
  return lista.filter((p) => String(p.nazwa ?? '').trim()).map((p, i) => {
    const netto = Number(p.cena_netto_szt) > 0 ? Number(p.cena_netto_szt) : Number(p.cena_brutto_szt) > 0 ? zaokr(Number(p.cena_brutto_szt) / dzielnik) : 0
    return przeliczPozycje({
      lp: i + 1, nazwa: String(p.nazwa).trim(), opis: String(p.opis ?? '').trim(), ilosc: Number(p.ilosc) > 0 ? Number(p.ilosc) : 1,
      jm: String(p.jm ?? '').trim() || 'szt.', netto_szt: netto, netto: 0, brutto_szt_z_pliku: null, zrodlo: 'wiadomosc',
    })
  })
}
