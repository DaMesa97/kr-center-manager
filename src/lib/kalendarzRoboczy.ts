// 11.12 (audyt UX it. 3, U44): jeden kalendarz dni roboczych dla Terminu i Planu.
// Dzień roboczy = pn–pt bez świąt ustawowych i bez przerw firmy (app_config.przerwy_firmy).
// Moduł bez zależności (importują go utils.ts i planTrasy.ts — bez pętli importów).
// Przerwy firmy trzyma cache modułu, ustawiany przez hooks/usePrzerwyFirmy po wczytaniu z bazy;
// licznik wersji pozwala listom (useMemo) przeliczyć terminy, gdy przerwy dojdą po pierwszym renderze.

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Wielkanoc (algorytm Meeusa/Jonesa/Butchera). */
function wielkanoc(rok: number): Date {
  const a = rok % 19
  const b = Math.floor(rok / 100)
  const c = rok % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const miesiac = Math.floor((h + l - 7 * m + 114) / 31)
  const dz = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(rok, miesiac - 1, dz)
}

const cacheSwiat = new Map<number, Set<string>>()
/** Dni wolne ustawowo w Polsce (z Wigilią — wolna od 2025). */
export function swietaPL(rok: number): Set<string> {
  const c = cacheSwiat.get(rok)
  if (c) return c
  const stale = ['01-01', '01-06', '05-01', '05-03', '08-15', '11-01', '11-11', '12-24', '12-25', '12-26'].map((md) => `${rok}-${md}`)
  const w = wielkanoc(rok)
  const plus = (n: number) => iso(new Date(w.getFullYear(), w.getMonth(), w.getDate() + n))
  const out = new Set([...stale, iso(w), plus(1), plus(49), plus(60)])
  cacheSwiat.set(rok, out)
  return out
}

/** Przerwa w pracy firmy (np. świąteczna) — daty RRRR-MM-DD, oba dni włącznie. */
export type PrzerwaFirmy = { od: string; do: string; nazwa: string }

export const PRZERWY_KLUCZ = 'przerwy_firmy'

/** Wczytanie z app_config (JSON); śmieci → pusta lista. */
export function parsePrzerwy(raw: string | null | undefined): PrzerwaFirmy[] {
  try {
    const arr = JSON.parse(String(raw ?? '[]')) as unknown
    if (!Array.isArray(arr)) return []
    const re = /^\d{4}-\d{2}-\d{2}$/
    return arr
      .filter(
        (x): x is PrzerwaFirmy =>
          !!x && typeof x === 'object' && re.test(String((x as PrzerwaFirmy).od)) && re.test(String((x as PrzerwaFirmy).do)),
      )
      .map((x) => ({ od: x.od, do: x.do >= x.od ? x.do : x.od, nazwa: String(x.nazwa ?? '').trim() || 'Przerwa' }))
      .sort((a, b) => a.od.localeCompare(b.od))
  } catch {
    return []
  }
}

// ── przerwy firmy w cache modułu ────────────────────────────────────────────
let przerwyFirmy: PrzerwaFirmy[] = []
let wersja = 0
const sluchacze = new Set<() => void>()

/** Ustawia przerwy firmy dla Terminu (wołane przez usePrzerwyFirmy po wczytaniu / zapisie; w testach wprost). */
export function ustawPrzerwyKalendarza(lista: PrzerwaFirmy[]): void {
  if (JSON.stringify(lista) === JSON.stringify(przerwyFirmy)) return
  przerwyFirmy = lista
  wolneRoku.clear()
  wersja++
  for (const l of sluchacze) l()
}

export function przerwyKalendarza(): PrzerwaFirmy[] {
  return przerwyFirmy
}

/** Rośnie przy każdej zmianie przerw — do zależności useMemo list. */
export function wersjaKalendarza(): number {
  return wersja
}

export function subskrybujKalendarz(l: () => void): () => void {
  sluchacze.add(l)
  return () => {
    sluchacze.delete(l)
  }
}

/** Dlaczego dzień jest wolny: 'weekend' / 'święto' / nazwa przerwy firmy; null = roboczy. */
export function powodWolnego(d: Date, przerwy: PrzerwaFirmy[] = []): string | null {
  const dow = d.getDay()
  if (dow === 0 || dow === 6) return 'weekend'
  const k = iso(d)
  const p = przerwy.find((x) => x.od <= k && k <= x.do)
  if (p) return p.nazwa
  if (swietaPL(d.getFullYear()).has(k)) return 'święto'
  return null
}

export function czyDzienRoboczy(d: Date, przerwy: PrzerwaFirmy[] = []): boolean {
  return powodWolnego(d, przerwy) === null
}

// ── szybkie liczenie (listy tysięcy zleceń): numery dni zamiast obiektów Date ──
const MS_DNIA = 86_400_000
/** Numer dnia kalendarzowego (lokalna data, bez wpływu zmiany czasu). */
const nrDnia = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MS_DNIA)
const nrZIso = (s: string) => Math.round(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) / MS_DNIA)
/** 0 = niedziela … 6 = sobota (1.01.1970 był czwartkiem). */
const dowNr = (n: number) => (((n + 4) % 7) + 7) % 7
const zNr = (n: number) => {
  const u = new Date(n * MS_DNIA)
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate())
}

/** Wolne dni pn–pt danego roku (święta + przerwy firmy) — posortowane numery dni; cache do zmiany przerw. */
const wolneRoku = new Map<number, { lista: number[]; zbior: Set<number> }>()
function wolneDniRoku(rok: number): { lista: number[]; zbior: Set<number> } {
  const c = wolneRoku.get(rok)
  if (c) return c
  const zbior = new Set<number>()
  for (const k of swietaPL(rok)) {
    const n = nrZIso(k)
    const dw = dowNr(n)
    if (dw !== 0 && dw !== 6) zbior.add(n)
  }
  const poczatek = nrZIso(`${rok}-01-01`)
  const koniec = nrZIso(`${rok}-12-31`)
  for (const p of przerwyFirmy) {
    const a = Math.max(nrZIso(p.od), poczatek)
    const b = Math.min(nrZIso(p.do), koniec)
    for (let n = a; n <= b; n++) {
      const dw = dowNr(n)
      if (dw !== 0 && dw !== 6) zbior.add(n)
    }
  }
  const wynik = { lista: [...zbior].sort((x, y) => x - y), zbior }
  wolneRoku.set(rok, wynik)
  return wynik
}

/** Ile elementów posortowanej listy jest w przedziale (a, b]. */
function ileWPrzedziale(lista: number[], a: number, b: number): number {
  const pierwszyWiekszy = (x: number) => {
    let lo = 0
    let hi = lista.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (lista[mid] <= x) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  return pierwszyWiekszy(b) - pierwszyWiekszy(a)
}

/** Dni robocze w przedziale (start, end] — bez weekendów, świąt i przerw firmy z cache. */
export function dniRoboczeMiedzy(start: Date, end: Date): number {
  const s = nrDnia(start)
  const e = nrDnia(end)
  const dni = e - s
  if (dni <= 0) return 0
  let ile = Math.floor(dni / 7) * 5
  const dow = dowNr(s)
  for (let i = 1; i <= dni % 7; i++) {
    const d = (dow + i) % 7
    if (d !== 0 && d !== 6) ile++
  }
  const rokS = zNr(s + 1).getFullYear()
  const rokE = end.getFullYear()
  for (let r = rokS; r <= rokE; r++) ile -= ileWPrzedziale(wolneDniRoku(r).lista, s, e)
  return Math.max(0, ile)
}

/** Data po dodaniu n dni roboczych (bez weekendów, świąt i przerw firmy z cache). */
export function dodajDniRobocze(start: Date, n: number): Date {
  let x = nrDnia(start)
  let zostalo = n
  let rok = start.getFullYear()
  let wolne = wolneDniRoku(rok).zbior
  let koniecRoku = nrZIso(`${rok}-12-31`)
  while (zostalo > 0) {
    x++
    if (x > koniecRoku) {
      rok++
      wolne = wolneDniRoku(rok).zbior
      koniecRoku = nrZIso(`${rok}-12-31`)
    }
    const dw = dowNr(x)
    if (dw !== 0 && dw !== 6 && !wolne.has(x)) zostalo--
  }
  return zNr(x)
}
