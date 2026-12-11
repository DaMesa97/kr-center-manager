// 11.12: wstępny plan zlecenia na karcie — termin z reguł + dzień trasy klienta →
// na którą trasę zdąży i do kiedy ma być gotowe (dzień produkcji = trasa − 2 dni robocze,
// jak na Biurku logistyki). Święta ustawowe i przerwy firmy (app_config.przerwy_firmy, Ustawienia →
// Terminy realizacji) — wspólny kalendarz w kalendarzRoboczy.ts (ten sam liczy Termin, 11.12 U44).
import { PROD_OF_ROUTE, ROUTE_OF_PROD, isDeskDay, type DeskDay } from './logisticsDesk'
import { czyDzienRoboczy, powodWolnego, type PrzerwaFirmy } from './kalendarzRoboczy'

const dzien = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

export { swietaPL, parsePrzerwy, powodWolnego, czyDzienRoboczy, PRZERWY_KLUCZ, type PrzerwaFirmy } from './kalendarzRoboczy'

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
 * Ostatnia trasa klienta przed terminem (termin = pierwszy dzień „po terminie”). Trasa w święto albo w przerwie firmy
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
  // 11.12 (T8): termin = pierwszy dzień „po terminie” (getOrderDeadline.overdueFrom) — trasa musi być
  // PRZED nim. Ostatni dzień tygodnia trasy < termin; wolne → tydzień naprzód
  const r = dzien(termin)
  r.setDate(r.getDate() - 1)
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
