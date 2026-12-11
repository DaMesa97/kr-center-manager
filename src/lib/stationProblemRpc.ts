import { supabase } from '../supabaseClient'
import type { Order } from '../types'
import { appPrompt } from './appDialogs'

/**
 * Pętla „problem z hali” (audyt UX etap 4, #5) — akcje kierownika.
 * Obie funkcje zwracają nowe extra_fields z bazy (do podmiany lokalnie) albo błąd.
 * Powiadomienia (kierownicy przy zgłoszeniu, zgłaszający przy przyjęciu i zdjęciu)
 * robi trigger notify_station_problem.
 */
export type ProblemTarget = 'order' | 'complaint'

type Wynik = { extra: Order['extra_fields'] | null; error: string | null }

/** „Przyjąłem” — zgłaszający widzi, że kierownik się tym zajął. */
export async function ackStationProblem(target: ProblemTarget, id: number): Promise<Wynik> {
  const { data, error } = await supabase.rpc('ack_station_problem', { p_target: target, p_id: id })
  if (error) return { extra: null, error: error.message }
  return { extra: (data ?? null) as Order['extra_fields'], error: null }
}

/**
 * „Załatwione” — zdejmuje flagę; zgłaszający dostaje powiadomienie. 11.12 (Paczka 3, U26/U89/U112): baza
 * przed zdjęciem dopisuje wpis do extra_fields.problem_historia z tym, „co zrobiono”.
 * Bez migracji 20261211190000 (PGRST202 — brak 4-argumentowej funkcji) — stara droga bez opisu.
 */
export async function clearStationProblem(target: ProblemTarget, id: number, coZrobiono?: string): Promise<Wynik> {
  const opis = (coZrobiono ?? '').trim()
  let res = await supabase.rpc('set_station_problem', { p_target: target, p_id: id, p_problem: null, p_co_zrobiono: opis || null })
  if (res.error?.code === 'PGRST202') {
    res = await supabase.rpc('set_station_problem', { p_target: target, p_id: id, p_problem: null })
  }
  const { data, error } = res
  if (error) return { extra: null, error: error.message }
  return { extra: (data ?? null) as Order['extra_fields'], error: null }
}

/**
 * Okno „Załatwione” z polem „Co zrobiono” (można zostawić puste). null = rezygnacja.
 * `co` — np. „zlecenie 231/11” albo „reklamacja R/3/12”.
 */
export function zapytajCoZrobiono(co: string, powod: string): Promise<string | null> {
  return appPrompt(`„${powod}” — co zrobiono? Zgłaszający to zobaczy, a wpis zostanie w historii (można zostawić puste).`, {
    title: `Załatwione — ${co}`,
    confirmLabel: 'Załatwione — zdejmij problem',
    cancelLabel: 'Wróć',
  })
}
