// =====================================================================
// Stare zlecenia bez ruchu (12.12.2026, ustalenia: ekran Hala zostaje, stare odfiltrować; to samo
// w kandydatach Planu produkcji — np. Disting 3370, 3432, Bastion 351 z czerwca/lipca).
// Hala nie odhacza się jeszcze w aplikacji, więc listy zapychały zlecenia sprzed miesięcy z samymi kodami
// z Excela (S, P, C, U, Z, K… — jedna litera). Ukrywamy je domyślnie — ze zliczeniem i przełącznikiem „Pokaż”.
// Nie ukrywamy: zleceń z inicjałami z aplikacji (2+ znaki albo „Ł”), z problemem z hali ani ze wstrzymaniem.
// =====================================================================
import type { Order } from '../types'
import { getOrderProblem } from './orderProblem'
import { isStageHold } from './stageSpecial'
import { parseProductionStages } from '../utils'

/** Po ilu dniach od daty zamówienia zlecenie bez ruchu w aplikacji uznajemy za „stare” (97% Distingu i STA wychodzi w 30 dni). */
export const HALA_STARE_DNI = 60

const dzienMs = 86_400_000

function dataZamowienia(o: Order): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(o.order_date ?? ''))
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

export function staraBezRuchu(o: Order, dzis: Date = new Date(), dni = HALA_STARE_DNI): boolean {
  const d = dataZamowienia(o)
  if (!d) return false
  const dzisDzien = new Date(dzis.getFullYear(), dzis.getMonth(), dzis.getDate())
  if (Math.round((dzisDzien.getTime() - d.getTime()) / dzienMs) <= dni) return false // round: zmiana czasu letni/zimowy
  if (getOrderProblem(o) != null) return false
  const etapy = parseProductionStages(o.production_stages, o.category ?? '') as Record<string, unknown>
  for (const v of Object.values(etapy)) if (isStageHold(v) || odhaczoneWAplikacji(v)) return false
  return true
}

/**
 * Wpis etapu z aplikacji = inicjały (2+ znaki; jednoliterowe konto „Ł”). Jednoliterowe kody z Excela (S, P, C, U, Z, K, M, G, T)
 * i stany specjalne (#ND…) nie są ruchem w aplikacji.
 */
export function odhaczoneWAplikacji(v: unknown): boolean {
  const t = String(v ?? '').trim()
  if (!t || t.startsWith('#') || t === '-') return false
  return t.length >= 2 || t === 'Ł'
}

/** Podział listy hali: widoczne i liczba starych (ukrytych, gdy pokazStare = false). */
export function odfiltrujStare(orders: Order[], pokazStare: boolean, dzis: Date = new Date()): { widoczne: Order[]; stare: number } {
  const widoczne: Order[] = []
  let stare = 0
  for (const o of orders) {
    const st = staraBezRuchu(o, dzis)
    if (st) stare++
    if (!st || pokazStare) widoczne.push(o)
  }
  return { widoczne, stare }
}
