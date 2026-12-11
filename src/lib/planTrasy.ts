// 11.12: wstępny plan zlecenia na karcie — termin z reguł + dzień trasy klienta →
// na którą trasę zdąży i do kiedy ma być gotowe (dzień produkcji = trasa − 2 dni robocze,
// jak na Biurku logistyki). Święta ustawowe liczone tutaj (bez zależności od innych modułów),
// przerwy firmy (np. świąteczna) z app_config.przerwy_firmy (Ustawienia → Terminy realizacji).
import { PROD_OF_ROUTE, ROUTE_OF_PROD, isDeskDay, type DeskDay } from './logisticsDesk'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const dzien = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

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

/** n dni roboczych (pn–pt bez świąt i przerw firmy) wstecz. */
export function minusDniRobocze(d: Date, n: number, przerwy: PrzerwaFirmy[] = []): Date {
  const x = dzien(d)
  let left = n
  while (left > 0) {
    x.setDate(x.getDate() - 1)
    if (czyDzienRoboczy(x, przerwy)) left--
  }
  return x
}

const DOW_OF: Record<DeskDay, number> = { PONIEDZIAŁEK: 1, WTOREK: 2, ŚRODA: 3, CZWARTEK: 4, PIĄTEK: 5 }

/** Dzień trasy klienta: z firmy, a gdy go brak — z dnia produkcji zlecenia (trasa = produkcja + 2 dni rob.). */
export function dzienTrasy(routeDay: string | null | undefined, productionDay: string | null | undefined): DeskDay | null {
  const r = String(routeDay ?? '').trim().toUpperCase()
  if (isDeskDay(r)) return r
  const p = String(productionDay ?? '').trim().toUpperCase()
  if (isDeskDay(p)) return ROUTE_OF_PROD[p]
  return null
}

export type PlanTrasy = {
  trasa: Date
  gotoweDo: Date
  dzienTrasy: DeskDay
  dzienProdukcji: DeskDay
  /** true = przed terminem nie ma już trasy, na którą da się zdążyć — podana najbliższa możliwa */
  poTerminie: boolean
  /** trasa wypadła w święto / przerwę firmy i poszła naprzód (co tydzień, aż do dnia roboczego) */
  przesuniecie: { z: Date; powod: string } | null
}

/**
 * Ostatnia trasa klienta nie później niż w dniu terminu. Trasa w święto albo w przerwie firmy
 * idzie TYDZIEŃ NAPRZÓD (Tymek 11.12 — nie wstecz), aż trafi na dzień roboczy — także po terminie.
 * Gotowe = trasa − 2 dni robocze (bez świąt i przerw).
 * Gdy na tę trasę już się nie da zdążyć (gotowe < dziś) — najbliższa możliwa trasa (poTerminie = true).
 */
export function planTrasy(termin: Date, trasaDzien: DeskDay, dzis = new Date(), przerwy: PrzerwaFirmy[] = []): PlanTrasy {
  const dow = DOW_OF[trasaDzien]
  const today = dzien(dzis)
  const zrob = (trasa: Date, poTerminie: boolean, przesuniecie: PlanTrasy['przesuniecie']): PlanTrasy => ({
    trasa,
    gotoweDo: minusDniRobocze(trasa, 2, przerwy),
    dzienTrasy: trasaDzien,
    dzienProdukcji: PROD_OF_ROUTE[trasaDzien],
    poTerminie,
    przesuniecie,
  })
  // ostatni dzień tygodnia trasy ≤ termin; wolne → tydzień naprzód
  const r = dzien(termin)
  r.setDate(r.getDate() - ((r.getDay() - dow + 7) % 7))
  let przes: PlanTrasy['przesuniecie'] = null
  for (let i = 0; i < 30; i++) {
    const powod = powodWolnego(r, przerwy)
    if (!powod) break
    if (!przes) przes = { z: new Date(r), powod }
    r.setDate(r.getDate() + 7)
  }
  if (minusDniRobocze(r, 2, przerwy) >= today) return zrob(new Date(r), false, przes)
  // na tę trasę już się nie zdąży — najbliższa możliwa
  const n = new Date(today)
  for (let i = 0; i < 200; i++) {
    if (n.getDay() === dow && czyDzienRoboczy(n, przerwy) && minusDniRobocze(n, 2, przerwy) >= today) return zrob(new Date(n), true, null)
    n.setDate(n.getDate() + 1)
  }
  return zrob(new Date(n), true, null)
}

const KROTKIE = ['nd', 'pn', 'wt', 'śr', 'cz', 'pt', 'sb']
export function fmtKrotko(d: Date): string {
  return `${KROTKIE[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`
}
