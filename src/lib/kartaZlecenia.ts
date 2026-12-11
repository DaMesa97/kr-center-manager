// Karta zlecenia (audyt UX etap 2a): czyste funkcje — kto i kiedy odhaczył
// etap (z audit_log), pasek sprawy, specyfikacja w czytelnej postaci.
import type { Order } from '../types'
import { isStageDone } from './stageSpecial'

export type WpisAudytuEtapow = {
  created_at: string
  user_email: string | null
  stare: unknown
  nowe: unknown
}

export type ZdarzenieEtapu = {
  at: string
  kto: string | null
  klucz: string
  bylo: string
  jest: string
}

const naObiekt = (v: unknown): Record<string, unknown> => {
  if (v == null) return {}
  if (typeof v === 'string') {
    try {
      const p = JSON.parse(v) as unknown
      return p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  return typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

const tekst = (v: unknown): string => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim())

/** Zmiany pojedynczych etapów z wpisów audytu (dowolna kolejność wejścia) — od najstarszej. */
export function zdarzeniaEtapow(wpisy: WpisAudytuEtapow[]): ZdarzenieEtapu[] {
  const posortowane = [...wpisy].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const wynik: ZdarzenieEtapu[] = []
  for (const w of posortowane) {
    const stare = naObiekt(w.stare)
    const nowe = naObiekt(w.nowe)
    const klucze = new Set([...Object.keys(stare), ...Object.keys(nowe)])
    for (const k of klucze) {
      const bylo = tekst(stare[k])
      const jest = tekst(nowe[k])
      if (bylo === jest) continue
      wynik.push({ at: w.created_at, kto: w.user_email, klucz: k, bylo, jest })
    }
  }
  return wynik
}

/** Wiersz funkcji bazy historia_etapow_zlecenia (migracja 20261211170000) — już jedna zmiana jednego etapu. */
export type WierszHistoriiEtapow = {
  kiedy: string
  kto: string | null
  etap: string
  bylo: string | null
  jest: string | null
}

/** Wiersze z funkcji bazy → zdarzenia jak z audit_log (od najstarszej, bez pustych „zmian”). */
export function zdarzeniaZFunkcji(wiersze: WierszHistoriiEtapow[]): ZdarzenieEtapu[] {
  return [...wiersze]
    .map((w) => ({ at: String(w.kiedy ?? ''), kto: w.kto ?? null, klucz: String(w.etap ?? ''), bylo: tekst(w.bylo), jest: tekst(w.jest) }))
    .filter((z) => z.klucz && z.bylo !== z.jest)
    .sort((a, b) => a.at.localeCompare(b.at))
}

/** Kiedy etap dostał swoją OBECNĄ wartość (ostatnia zmiana na nią). */
export function kiedyEtap(zdarzenia: ZdarzenieEtapu[], klucz: string, obecna: string): ZdarzenieEtapu | null {
  const cel = obecna.trim()
  for (let i = zdarzenia.length - 1; i >= 0; i--) {
    const z = zdarzenia[i]
    if (z.klucz === klucz) return z.jest === cel ? z : null
  }
  return null
}

export type KrokSprawy = { nazwa: string; opis: string; stan: 'zrobione' | 'teraz' | 'potem' }

/** Pasek sprawy: Produkcja → Wydane → W trasie; „teraz” = pierwszy niezrobiony krok. */
export function krokiSprawy(
  o: Pick<Order, 'release_date' | 'shipped_at' | 'shipped_route'>,
  postep: { completed: number; total: number },
  anulowane: boolean,
): KrokSprawy[] {
  const wydane = !!tekst(o.release_date)
  const wTrasie = !!tekst(o.shipped_at)
  const gotowe = wydane || (postep.total > 0 && postep.completed >= postep.total)
  const kroki: Array<[string, string, boolean]> = [
    ['Produkcja', postep.total > 0 ? `${postep.completed}/${postep.total} etapów` : gotowe ? 'gotowe' : 'w toku', gotowe],
    ['Wydane', wydane ? fmtData(o.release_date) : '—', wydane],
    ['W trasie', wTrasie ? [fmtData(o.shipped_at), tekst(o.shipped_route)].filter(Boolean).join(' · ') : '—', wTrasie],
  ]
  let teraz = !anulowane
  return kroki.map(([nazwa, opis, zrobione]) => {
    if (zrobione) return { nazwa, opis, stan: 'zrobione' as const }
    if (teraz) {
      teraz = false
      return { nazwa, opis, stan: 'teraz' as const }
    }
    return { nazwa, opis, stan: 'potem' as const }
  })
}

export function fmtData(v: string | null | undefined): string {
  const s = tekst(v)
  if (!s) return ''
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|T| )/.exec(s)
  if (m && s.length <= 10) return `${m[3]}.${m[2]}.${m[1]}`
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return s
  return d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export function fmtKiedy(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

const POLA_SPECYFIKACJI: Array<[keyof Order, string]> = [
  ['system', 'System'],
  ['model', 'Model'],
  ['quantity', 'Ilość'],
  ['width', 'Szerokość'],
  ['height', 'Wysokość'],
  ['direction', 'Kierunek'],
  ['opening', 'Otwieranie'],
  ['wing_color', 'Kolor skrzydła'],
  ['frame_color', 'Kolor ościeżnicy'],
  ['threshold_color', 'Kolor progu'],
  ['glazing', 'Przeszklenie'],
  ['decorative_panel', 'Panel ozdobny'],
  ['intarsja', 'Intarsja'],
  ['hardware', 'Okucia'],
  ['handle', 'Klamka'],
  ['electric_strike', 'Elektrozaczep'],
  ['zaczep', 'Zaczep'],
  ['peephole', 'Wizjer'],
  ['samozamykacz', 'Samozamykacz'],
  ['okapnik', 'Okapnik'],
  ['oslonki', 'Osłonki'],
  ['top_light', 'Naświetle'],
  ['top_light_glazing', 'Szklenie naświetla'],
  ['side_panel', 'Dostawka'],
  ['side_panel_a', 'Dostawka A'],
  ['side_panel_b', 'Dostawka B'],
  ['side_panel_glazing', 'Szklenie dostawki'],
  ['extension', 'Poszerzenie'],
  ['podwalina_1', 'Podwalina 1'],
  ['podwalina_2', 'Podwalina 2'],
  ['client_order_number', 'Nr zamówienia klienta'],
  ['disting_sheet', 'Arkusz Disting'],
  ['sta_sheet', 'Arkusz STA'],
  ['st_sheet', 'Arkusz ST'],
  ['entered_by', 'Wprowadził'],
  // 'notes' — osobna sekcja „Uwagi” na karcie (bez powtórzenia w specyfikacji); 11.12 (Paczka 4, słownik): „Braki”
  ['info', 'Informacje'],
  ['defects', 'Braki'],
]

const PUSTE = new Set(['', '-', '—', 'NIE', 'BRAK', '0'])

/** Wypełnione pola zlecenia z polskimi nazwami (puste, „-”, „NIE” pomija). */
export function specyfikacja(o: Order): Array<{ etykieta: string; wartosc: string }> {
  const wynik: Array<{ etykieta: string; wartosc: string }> = []
  for (const [pole, etykieta] of POLA_SPECYFIKACJI) {
    const w = tekst(o[pole])
    if (PUSTE.has(w.toUpperCase())) continue
    wynik.push({ etykieta, wartosc: w })
  }
  return wynik
}

/** Czy etap ma wartość „zrobione” (inicjały, nie dotyczy) — re-eksport dla komponentu. */
export const etapZrobiony = isStageDone

/**
 * 11.12 (U40/U103): „Zostało” w rezerwacji = zarezerwowane − wydane (nie mniej niż 0).
 * Anulowana rezerwacja nic już nie trzyma → null (karta pokazuje „—”).
 */
export function zostaloZRezerwacji(r: { quantity_reserved: number | string | null; quantity_released: number | string | null; status: string }): number | null {
  if (r.status === 'cancelled') return null
  const zost = (Number(r.quantity_reserved) || 0) - (Number(r.quantity_released) || 0)
  return Math.max(0, Math.round(zost * 1000) / 1000)
}

/**
 * 11.12 (Paczka 4, U3/U17): dopisek pod planem, gdy firma nie ma dnia trasy — dzień trasy wpisuje się
 * w Kontrahentach (tylko admin), reszta pyta logistykę.
 */
export function radaBezDniaTrasy(moznaKontrahentow: boolean): string {
  return moznaKontrahentow ? 'uzupełnij dzień trasy w Kontrahentach' : 'zapytaj logistykę o dzień trasy'
}
