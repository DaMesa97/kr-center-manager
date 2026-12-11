import type { Order } from '../types'

/**
 * Flaga „problem" na zleceniu (#87, Mariusz 6.11.2026): brak materiału,
 * uszkodzony komponent, niejasny rysunek… — zlecenie nie idzie dalej, dopóki
 * ktoś tego nie wyjaśni. Trzymana w `orders.extra_fields.problem`
 * (zapis przez RPC merge_order_extra_fields — NIE nadpisujemy całego JSONB).
 * Widoczna jako pomarańczowe tło wiersza (legenda, wyłączalne) i plakietka ⚠
 * za numerem z powodem, datą i inicjałami zgłaszającego.
 */
export type OrderProblem = {
  reason: string
  /** ISO — kiedy zgłoszono */
  at: string
  /** inicjały / nazwa zgłaszającego */
  by: string
  /** 11.12 (etap 4): kierownik „Przyjąłem” — kiedy i kto (puste = jeszcze nikt) */
  seenAt: string
  seenBy: string
  /** 11.12 (Paczka 3): id zgłaszającego (auth.uid() z bazy) — „odwołaj” widzi tylko on; puste przy starszych flagach */
  byId: string
}

/** Najczęstsze powody — duże przyciski zamiast pisania (hala 55+, audyt UX #5). */
export const PROBLEM_POWODY = ['Brak szyby', 'Brak okuć', 'Brak materiału', 'Uszkodzony element', 'Niejasny rysunek'] as const

/**
 * 11.12 (Paczka 3, U104/U37): powody „brak materiału” — powiadomienie idzie też do kierownika magazynu
 * i magazynierów. Ta sama lista w bazie: _station_problem_material (migracja 20261211190000).
 */
export const PROBLEM_POWODY_MATERIAL = ['Brak szyby', 'Brak okuć', 'Brak materiału'] as const
/** U31/U94: szczegóły dopisane do powodu: „Brak szyby — 4 mm hartowana”. Baza dzieli po tym samym znaku. */
export const PROBLEM_SZCZEGOLY_SEP = ' — '
export const isProblemMaterialowy = (reason: string): boolean => {
  const powod = reason.split(PROBLEM_SZCZEGOLY_SEP)[0].trim().toLowerCase()
  return (PROBLEM_POWODY_MATERIAL as readonly string[]).some((p) => p.toLowerCase() === powod)
}

export const problemZeSzczegolami = (powod: string, szczegoly: string): string => {
  const s = szczegoly.trim()
  return s ? `${powod.trim()}${PROBLEM_SZCZEGOLY_SEP}${s}` : powod.trim()
}

export const getOrderProblem = (order: Pick<Order, 'extra_fields'>): OrderProblem | null => {
  const ef = order.extra_fields
  if (typeof ef !== 'object' || ef === null) return null
  const p = (ef as Record<string, unknown>).problem
  if (typeof p !== 'object' || p === null) return null
  const r = p as Record<string, unknown>
  const reason = String(r.reason ?? '').trim()
  if (!reason) return null
  return {
    reason,
    at: String(r.at ?? ''),
    by: String(r.by ?? ''),
    seenAt: String(r.seen_at ?? ''),
    seenBy: String(r.seen_by ?? ''),
    byId: String(r.by_id ?? ''),
  }
}

export const hasOrderProblem = (order: Pick<Order, 'extra_fields'>): boolean => getOrderProblem(order) !== null

const fmtWhen = (iso: string): string => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

/** Tekst do title/dymka: „Problem: brak szyby — MK, 12.11 09:27". */
export const orderProblemText = (p: OrderProblem): string => {
  const who = [p.by, p.at ? fmtWhen(p.at) : ''].filter(Boolean).join(', ')
  return `Problem: ${p.reason}${who ? ` — ${who}` : ''}`
}

/** Status dla zgłaszającego: „czeka na kierownika” albo „kierownik przyjął — KP 10:12”. */
export const problemStatusText = (p: OrderProblem): string =>
  p.seenAt
    ? `kierownik przyjął${p.seenBy ? ` — ${p.seenBy}` : ''}, ${fmtWhen(p.seenAt)}`
    : 'czeka na kierownika'

/** Pulpit (U23/U47): „231/11 · Brak szyby · czeka” albo „… · przyjął KP”. */
export const problemWiersz = (nr: string, p: Pick<OrderProblem, 'reason' | 'seenAt' | 'seenBy'>): string =>
  `${nr} · ${p.reason} · ${p.seenAt ? `przyjął ${p.seenBy || 'kierownik'}` : 'czeka'}`

/**
 * 11.12 (T2/3.6): zdjąć flagę może kierownik albo osoba, która ją zgłosiła (to samo sprawdza baza:
 * set_station_problem). Starsze flagi bez by_id — tylko kierownik.
 */
export const mozeZdjacProblem = (p: OrderProblem, userId: string | null | undefined, isManager: boolean): boolean =>
  isManager || (!!p.byId && !!userId && p.byId === userId)

/** Wpis extra_fields.problem_historia (dopisuje set_station_problem przy zdjęciu flagi). */
export type ProblemHistoriaWpis = {
  powod: string
  zgloszonoAt: string
  zglosil: string
  przyjetoAt: string
  przyjal: string
  zamknietoAt: string
  zamknal: string
  coZrobiono: string
  odwolane: boolean
}

/** Historia zamkniętych problemów, od najnowszego. */
export const getProblemHistoria = (order: Pick<Order, 'extra_fields'>): ProblemHistoriaWpis[] => {
  const ef = order.extra_fields
  if (typeof ef !== 'object' || ef === null) return []
  const h = (ef as Record<string, unknown>).problem_historia
  if (!Array.isArray(h)) return []
  const s = (v: unknown) => (v == null ? '' : String(v)).trim()
  return h
    .filter((w): w is Record<string, unknown> => typeof w === 'object' && w !== null && s((w as Record<string, unknown>).powod) !== '')
    .map((w) => ({
      powod: s(w.powod),
      zgloszonoAt: s(w.zgloszono_at),
      zglosil: s(w.zglosil),
      przyjetoAt: s(w.przyjeto_at),
      przyjal: s(w.przyjal),
      zamknietoAt: s(w.zamknieto_at),
      zamknal: s(w.zamknal),
      coZrobiono: s(w.co_zrobiono),
      odwolane: w.odwolane === true,
    }))
    .reverse()
}

/** „Brak szyby — zgłosił JK 12.12 09:10 · przyjął KP · załatwione 12.12 11:00 przez KP: wymieniono szybę” */
export const problemHistoriaTekst = (w: ProblemHistoriaWpis): string => {
  const czesci = [
    `${w.powod}${w.zglosil || w.zgloszonoAt ? ` — zgłosił ${[w.zglosil, w.zgloszonoAt ? fmtWhen(w.zgloszonoAt) : ''].filter(Boolean).join(' ')}` : ''}`,
    w.przyjal || w.przyjetoAt ? `przyjął ${w.przyjal || 'kierownik'}` : '',
    `${w.odwolane ? 'odwołane' : 'załatwione'}${w.zamknietoAt ? ` ${fmtWhen(w.zamknietoAt)}` : ''}${w.zamknal && !w.odwolane ? ` przez ${w.zamknal}` : ''}${w.coZrobiono ? `: ${w.coZrobiono}` : ''}`,
  ]
  return czesci.filter(Boolean).join(' · ')
}
