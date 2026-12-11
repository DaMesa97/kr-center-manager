import { supabase } from '../supabaseClient'
import type { Order } from '../types'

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

/** „Załatwione” — zdejmuje flagę; zgłaszający dostaje powiadomienie. */
export async function clearStationProblem(target: ProblemTarget, id: number): Promise<Wynik> {
  const { data, error } = await supabase.rpc('set_station_problem', { p_target: target, p_id: id, p_problem: null })
  if (error) return { extra: null, error: error.message }
  return { extra: (data ?? null) as Order['extra_fields'], error: null }
}
