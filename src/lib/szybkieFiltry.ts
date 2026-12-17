// Audyt UX etap 5 (11.12, problem #7 „tabela zleceń nieczytelna, brak widoków”):
// szybkie filtry nad listą zleceń (pigułki z licznikami) i zapisane widoki
// (własne zestawy filtrów pod jednym kliknięciem, zapamiętane na tym komputerze).
import type { LeadTimeRule, Order } from '../types'
import { getOrderAgeStatus, isRushOrderSequence, parseProductionStages } from '../utils'
import { hasOrderProblem } from './orderProblem'
import { isStageHold } from './stageSpecial'
import type { DateRangeFilter } from './dateRange'

export const SZYBKIE_FILTRY = [
  { id: 'pilne', label: 'Pilne' },
  { id: 'problem', label: 'Problem z hali' },
  { id: 'wstrzymane', label: 'Wstrzymane' },
  { id: 'po_terminie', label: 'Po terminie' },
  { id: 'zbliza', label: 'Zbliża się termin' },
  // 11.12 (U38/U105): zlecenia, którym przy rezerwacji zabrakło materiału na magazynie
  { id: 'braki', label: 'Braki materiału' },
] as const

export type SzybkiFiltr = (typeof SZYBKIE_FILTRY)[number]['id']

export const czySzybkiFiltr = (v: unknown): v is SzybkiFiltr => SZYBKIE_FILTRY.some((f) => f.id === v)

export function maWstrzymanyEtap(order: Pick<Order, 'production_stages' | 'category'>): boolean {
  const parsed = parseProductionStages(order.production_stages, order.category ?? '')
  return Object.values(parsed).some((v) => isStageHold(v))
}

/** Rezerwacja materiału nie domknęła się (stock_status = 'insufficient'). */
export function maBrakiMaterialu(order: Pick<Order, 'stock_status'>): boolean {
  return order.stock_status === 'insufficient'
}

/** Czy zlecenie pasuje do JEDNEGO szybkiego filtra. */
export function pasujeDoFiltra(order: Order, filtr: SzybkiFiltr, reguly: LeadTimeRule[]): boolean {
  switch (filtr) {
    case 'pilne':
      return isRushOrderSequence(order.sequence)
    case 'problem':
      return hasOrderProblem(order)
    case 'wstrzymane':
      return maWstrzymanyEtap(order)
    case 'po_terminie':
      return getOrderAgeStatus(order, reguly) === 'overdue'
    case 'zbliza':
      return getOrderAgeStatus(order, reguly) === 'warning'
    case 'braki':
      return maBrakiMaterialu(order)
  }
}

/** Kilka wybranych = LUB (makieta: „Pilne” + „Problem” pokazuje jedno i drugie). Pusto = wszystko. */
export function filtrujSzybkie(orders: Order[], wybrane: SzybkiFiltr[], reguly: LeadTimeRule[]): Order[] {
  if (wybrane.length === 0) return orders
  return orders.filter((o) => wybrane.some((f) => pasujeDoFiltra(o, f, reguly)))
}

export function licznikiSzybkich(orders: Order[], reguly: LeadTimeRule[]): Record<SzybkiFiltr, number> {
  const out = { pilne: 0, problem: 0, wstrzymane: 0, po_terminie: 0, zbliza: 0, braki: 0 } as Record<SzybkiFiltr, number>
  for (const o of orders) {
    if (isRushOrderSequence(o.sequence)) out.pilne++
    if (hasOrderProblem(o)) out.problem++
    if (maWstrzymanyEtap(o)) out.wstrzymane++
    if (maBrakiMaterialu(o)) out.braki++
    const st = reguly.length ? getOrderAgeStatus(o, reguly) : null
    if (st === 'overdue') out.po_terminie++
    else if (st === 'warning') out.zbliza++
  }
  return out
}

// ── Zapisane widoki ────────────────────────────────────────────────────

export type StanFiltrow = {
  szukaj: string
  dzien: string
  data: DateRangeFilter
  ukryjWydane: boolean
  pokazAnulowane: boolean
  wykonawca: string[]
  szybkie: SzybkiFiltr[]
  /** #178: dokładna wartość kolumny (pusto = wszystkie) */
  system?: string
  model?: string
}

export type ZapisanyWidok = { id: string; nazwa: string; filtry: StanFiltrow }

const KLUCZ = 'widoki-zlecen:'
export const MAKS_WIDOKOW = 12

export function czytajWidoki(userId: string | null | undefined): ZapisanyWidok[] {
  if (!userId) return []
  try {
    const raw = localStorage.getItem(KLUCZ + userId)
    const arr = raw ? (JSON.parse(raw) as unknown) : []
    if (!Array.isArray(arr)) return []
    return arr.filter(
      (w): w is ZapisanyWidok =>
        !!w && typeof w === 'object' && typeof (w as ZapisanyWidok).id === 'string' && typeof (w as ZapisanyWidok).nazwa === 'string' && !!(w as ZapisanyWidok).filtry,
    )
  } catch {
    return []
  }
}

export function zapiszWidoki(userId: string | null | undefined, widoki: ZapisanyWidok[]): void {
  if (!userId) return
  try {
    localStorage.setItem(KLUCZ + userId, JSON.stringify(widoki.slice(0, MAKS_WIDOKOW)))
  } catch {
    /* tryb prywatny — trudno */
  }
}

/** Nowy widok na początek listy; ta sama nazwa (bez wielkości liter) nadpisuje stary. */
export function dodajWidok(widoki: ZapisanyWidok[], nazwa: string, filtry: StanFiltrow, id: string): ZapisanyWidok[] {
  const n = nazwa.trim().replace(/\s+/g, ' ').slice(0, 40)
  if (!n) return widoki
  const reszta = widoki.filter((w) => w.nazwa.toLowerCase() !== n.toLowerCase())
  return [{ id, nazwa: n, filtry }, ...reszta].slice(0, MAKS_WIDOKOW)
}

/** Uzupełnia braki starszych zapisów domyślnymi wartościami. */
export function normalizujFiltry(f: Partial<StanFiltrow> | null | undefined): StanFiltrow {
  return {
    szukaj: String(f?.szukaj ?? ''),
    dzien: String(f?.dzien ?? 'Wszystkie dni'),
    data: f?.data && typeof f.data === 'object' ? f.data : { preset: 'all', from: '', to: '' },
    ukryjWydane: f?.ukryjWydane !== false,
    pokazAnulowane: f?.pokazAnulowane === true,
    wykonawca: Array.isArray(f?.wykonawca) ? f.wykonawca.map(String) : [],
    szybkie: Array.isArray(f?.szybkie) ? f.szybkie.filter(czySzybkiFiltr) : [],
    system: String(f?.system ?? ''),
    model: String(f?.model ?? ''),
  }
}

export function takieSameFiltry(a: StanFiltrow, b: StanFiltrow): boolean {
  return JSON.stringify(normalizujFiltry(a)) === JSON.stringify(normalizujFiltry(b))
}

// ── Filtr po kolumnie (#178) ───────────────────────────────────────────
// Szukajka łapie podciągi: „disting” trafia i w DISTING, i w DISTING PLUS,
// „normal” w NORMAL, NORMAL PLUS i NORMAL PLUS RC2 — tu wybór dokładnej wartości.

export type KolumnaFiltra = 'system' | 'model'

const wartoscKolumny = (o: Pick<Order, KolumnaFiltra>, k: KolumnaFiltra): string => String(o[k] ?? '').trim()

/** Wartości kolumny z listy (bez pustych, bez powtórzeń wielkości liter), alfabetycznie; wybrana zawsze na liście. */
export function opcjeKolumny(orders: Pick<Order, KolumnaFiltra>[], k: KolumnaFiltra, wybrana = ''): string[] {
  const m = new Map<string, string>()
  for (const o of orders) {
    const v = wartoscKolumny(o, k)
    if (v && !m.has(v.toUpperCase())) m.set(v.toUpperCase(), v)
  }
  const w = wybrana.trim()
  if (w && !m.has(w.toUpperCase())) m.set(w.toUpperCase(), w)
  return [...m.values()].sort((a, b) => a.localeCompare(b, 'pl', { numeric: true }))
}

/** Dokładnie ta wartość (bez wielkości liter i spacji na brzegach); pusta = każde zlecenie. */
export function pasujeDoKolumny(o: Pick<Order, KolumnaFiltra>, k: KolumnaFiltra, wybrana: string | undefined): boolean {
  const w = String(wybrana ?? '').trim()
  return !w || wartoscKolumny(o, k).toUpperCase() === w.toUpperCase()
}
