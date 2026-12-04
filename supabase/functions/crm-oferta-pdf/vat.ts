// Czysta logika oferty oficjalnej (bez Deno i bez bazy, testowana Node'em: vat.test.mjs).
// Zasady z wtyczki wycena-drzwi (decyzja właściciela, 2026-11-14):
//   * ceny pozycji są PRZEPISANE z konfiguracji producenta, nigdy liczone ani zaokrąglane w górę/dół;
//     gdy plik ma tylko brutto, netto = brutto / (1 + stawka z pliku) (zaokrąglone do grosza) i jest o tym uwaga;
//   * STAWKA VAT Z PLIKU JEST ŹRÓDŁEM PRAWDY (właściciel 2026-11-15: „na konfiguracji będzie już właściwa cena z wybranym VAT-em”):
//     obejmuje też usługi własne; reguły poniżej służą wtedy tylko do ostrzeżenia, gdy coś się nie zgadza;
//     liczymy VAT po swojemu tylko, gdy plik stawki nie podaje;
//   * usługi własne (montaż, demontaż, dostawa, pomiar…) nie mają stałych stawek: kwoty netto wpisuje handlowiec;
//   * VAT 23% = sam towar, lokal użytkowy, część ponad limit; brak danych → 23% z dopiskiem;
//     VAT 8% = jednocześnie: dostawa z montażem w jednej umowie + obiekt mieszkalny + limit powierzchni
//     (mieszkanie ≤ 150 m², dom ≤ 300 m²); obejmuje całość, także towar;
//     ponad limit: podstawa_8 = netto × (limit / powierzchnia), reszta 23%.

export type PozycjaZPliku = { nazwa: string; opis: string; ilosc: number; jm: string; cena_netto_szt: number; cena_brutto_szt: number }
export type Pozycja = { lp: number; nazwa: string; opis: string; ilosc: number; jm: string; netto_szt: number; netto: number; brutto_szt_z_pliku: number | null }
export type Usluga = { nazwa: string; netto: number }
export type WarunkiVat = { z_montazem: boolean; lokal_mieszkalny: boolean | null; rodzaj_lokalu: 'mieszkanie' | 'dom' | 'uzytkowy' | null; powierzchnia_m2: number | null }
export type Limity = { mieszkanie: number; dom: number }
export type WynikVat = {
  stawka: '23%' | '8%' | '8% / 23%'
  podstawa8: number; podstawa23: number; vat8: number; vat23: number; vat: number; brutto: number
  uwaga: string | null          // dopisek na ofercie / do „sprawdź tylko to”
  warunek8: string | null       // zdanie o warunku 8% (do PDF i do umowy §3a)
  zrodlo: 'plik' | 'reguly'     // skąd stawka: z konfiguracji producenta czy z naszych reguł
}
export type StawkaZPliku = 8 | 23 | null

export const STAWKA_23 = 0.23
export const STAWKA_8 = 0.08

export const zaokr = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100

/** Pozycje z odczytu AI → pozycje oferty z netto (przepisane, nie liczone). Zwraca też uwagi do sprawdzenia. */
export function normalizujPozycje(z: PozycjaZPliku[], _cenyWPliku: string, stawkaZPliku: StawkaZPliku = null): { pozycje: Pozycja[]; uwagi: string[] } {
  const uwagi: string[] = []
  const pozycje: Pozycja[] = []
  const stawka = stawkaZPliku === 8 ? STAWKA_8 : STAWKA_23
  let zBrutto = 0
  let lp = 0
  for (const p of z) {
    const ilosc = Number(p.ilosc) > 0 ? Number(p.ilosc) : 1
    if (!(Number(p.ilosc) > 0)) uwagi.push(`Pozycja „${p.nazwa}”: brak ilości w pliku, przyjęto 1.`)
    let nettoSzt = Number(p.cena_netto_szt) || 0
    const bruttoSzt = Number(p.cena_brutto_szt) || 0
    if (!nettoSzt && bruttoSzt) { nettoSzt = zaokr(bruttoSzt / (1 + stawka)); zBrutto++ }
    if (!nettoSzt && !bruttoSzt) uwagi.push(`Pozycja „${p.nazwa}”: brak ceny w pliku, wpisz ręcznie (poprawka).`)
    const netto = zaokr(nettoSzt * ilosc)
    pozycje.push({ lp: ++lp, nazwa: String(p.nazwa ?? '').trim() || `Pozycja ${lp}`, opis: String(p.opis ?? '').trim(), ilosc, jm: String(p.jm ?? '').trim() || 'szt.',
      netto_szt: nettoSzt, netto, brutto_szt_z_pliku: bruttoSzt || null })
  }
  if (zBrutto) uwagi.push(`${zBrutto} ${zBrutto === 1 ? 'pozycja miała' : 'pozycje miały'} w pliku tylko cenę brutto; netto policzono jako brutto / ${stawkaZPliku === 8 ? '1,08 (VAT 8% z pliku)' : stawkaZPliku === 23 ? '1,23 (VAT 23% z pliku)' : '1,23 (plik nie podaje stawki, przyjęto 23%)'}.`)
  return { pozycje, uwagi }
}

export function sumaNetto(pozycje: Pozycja[], uslugi: Usluga[]): { towar: number; uslugi: number; razem: number } {
  const towar = zaokr(pozycje.reduce((s, p) => s + p.netto, 0))
  const u = zaokr(uslugi.reduce((s, x) => s + (Number(x.netto) || 0), 0))
  return { towar, uslugi: u, razem: zaokr(towar + u) }
}

/** Stawka z konfiguracji producenta = źródło prawdy. Reguły liczone obok tylko po to, żeby ostrzec przy rozbieżności. */
export function policzVatZPliku(netto: number, stawkaZPliku: 8 | 23, w: WarunkiVat, limity: Limity): WynikVat {
  const wgRegul = policzVat(netto, w, limity)
  if (stawkaZPliku === 8) {
    const vat8 = zaokr(netto * STAWKA_8)
    const zgodne = wgRegul.stawka === '8%'
    return {
      stawka: '8%', podstawa8: netto, podstawa23: 0, vat8, vat23: 0, vat: vat8, brutto: zaokr(netto + vat8), zrodlo: 'plik',
      uwaga: zgodne ? null : `Konfiguracja producenta ma VAT 8%, a wg danych o obiekcie wychodzi ${wgRegul.stawka}${wgRegul.uwaga ? ` (${wgRegul.uwaga})` : ''}. Sprawdź, czy klient spełnia warunki 8% (montaż, obiekt mieszkalny, limit powierzchni).`,
      warunek8: wgRegul.warunek8 ?? 'Stawka 8% VAT na podstawie art. 41 ust. 12–12c ustawy o VAT: dostawa z montażem w ramach jednej umowy w obiekcie budownictwa mieszkaniowego (wg konfiguracji producenta).',
    }
  }
  const vat23 = zaokr(netto * STAWKA_23)
  const zgodne = wgRegul.stawka === '23%'
  return {
    stawka: '23%', podstawa8: 0, podstawa23: netto, vat8: 0, vat23, vat: vat23, brutto: zaokr(netto + vat23), zrodlo: 'plik',
    uwaga: zgodne ? null : `Konfiguracja producenta ma VAT 23%, a wg danych o obiekcie (montaż, obiekt mieszkalny, powierzchnia) przysługuje ${wgRegul.stawka}. Sprawdź stawkę z klientem i producentem.`,
    warunek8: null,
  }
}

export function policzVat(netto: number, w: WarunkiVat, limity: Limity): WynikVat {
  const calosc23 = (uwaga: string | null): WynikVat => {
    const vat23 = zaokr(netto * STAWKA_23)
    return { stawka: '23%', podstawa8: 0, podstawa23: netto, vat8: 0, vat23, vat: vat23, brutto: zaokr(netto + vat23), uwaga, warunek8: null, zrodlo: 'reguly' }
  }
  if (!w.z_montazem) return calosc23(null)
  if (w.lokal_mieszkalny === null) return calosc23('VAT 23%: brak informacji, czy obiekt jest mieszkalny (dostawa z montażem w obiekcie mieszkalnym do limitu powierzchni = 8%).')
  if (!w.lokal_mieszkalny || w.rodzaj_lokalu === 'uzytkowy') return calosc23(null)
  const limit = w.rodzaj_lokalu === 'dom' ? limity.dom : w.rodzaj_lokalu === 'mieszkanie' ? limity.mieszkanie : null
  if (limit === null) return calosc23('VAT 23%: nie podano, czy to mieszkanie, czy dom (limit powierzchni dla 8% zależy od rodzaju lokalu).')
  if (w.powierzchnia_m2 === null || !(w.powierzchnia_m2 > 0)) return calosc23(`VAT 23%: brak powierzchni użytkowej (${w.rodzaj_lokalu}: limit ${limit} m² dla 8%).`)
  const warunek8 = `Stawka 8% VAT na podstawie art. 41 ust. 12–12c ustawy o VAT: dostawa z montażem w ramach jednej umowy w obiekcie budownictwa mieszkaniowego (${w.rodzaj_lokalu} o powierzchni użytkowej ${fmt(w.powierzchnia_m2)} m²).`
  if (w.powierzchnia_m2 <= limit) {
    const vat8 = zaokr(netto * STAWKA_8)
    return { stawka: '8%', podstawa8: netto, podstawa23: 0, vat8, vat23: 0, vat: vat8, brutto: zaokr(netto + vat8), uwaga: null, warunek8, zrodlo: 'reguly' }
  }
  const podstawa8 = zaokr(netto * (limit / w.powierzchnia_m2))
  const podstawa23 = zaokr(netto - podstawa8)
  const vat8 = zaokr(podstawa8 * STAWKA_8)
  const vat23 = zaokr(podstawa23 * STAWKA_23)
  return {
    stawka: '8% / 23%', podstawa8, podstawa23, vat8, vat23, vat: zaokr(vat8 + vat23), brutto: zaokr(netto + vat8 + vat23),
    uwaga: `Powierzchnia ${fmt(w.powierzchnia_m2)} m² przekracza limit ${limit} m²: 8% VAT od ${fmt(podstawa8)} zł netto (proporcja ${limit}/${fmt(w.powierzchnia_m2)}), 23% od pozostałych ${fmt(podstawa23)} zł.`,
    warunek8: warunek8 + ` Część podstawy ponad limit ${limit} m² objęta stawką 23%.`,
    zrodlo: 'reguly',
  }
}

/** 5310 → "5 310,00" */
export function fmt(x: number): string {
  const s = zaokr(x).toFixed(2)
  const [c, d] = s.split('.')
  const znak = c.startsWith('-') ? '-' : ''
  const cyfry = c.replace('-', '')
  let out = ''
  for (let i = 0; i < cyfry.length; i++) {
    if (i > 0 && (cyfry.length - i) % 3 === 0) out += ' '
    out += cyfry[i]
  }
  return `${znak}${out},${d}`
}

/** Porównanie sumy z pliku z sumą przepisanych pozycji (tolerancja 1 zł: zaokrąglenia netto/brutto). */
export function sprawdzSume(pozycje: Pozycja[], sumaNettoZPliku: number, sumaBruttoZPliku: number, stawkaZPliku: StawkaZPliku = null): string | null {
  const towar = zaokr(pozycje.reduce((s, p) => s + p.netto, 0))
  if (sumaNettoZPliku > 0 && Math.abs(sumaNettoZPliku - towar) > 1) {
    return `Suma netto z pliku (${fmt(sumaNettoZPliku)} zł) różni się od sumy przepisanych pozycji (${fmt(towar)} zł). Sprawdź, czy nie zgubiono pozycji.`
  }
  if (sumaBruttoZPliku > 0) {
    const stawka = stawkaZPliku === 8 ? STAWKA_8 : STAWKA_23
    const brutto = zaokr(towar * (1 + stawka))
    if (Math.abs(sumaBruttoZPliku - brutto) > 1) {
      return `Suma brutto z pliku (${fmt(sumaBruttoZPliku)} zł) różni się od sumy przepisanych pozycji (${fmt(brutto)} zł brutto ${stawkaZPliku ?? 23}%). Sprawdź, czy nie zgubiono pozycji.`
    }
  }
  return null
}
