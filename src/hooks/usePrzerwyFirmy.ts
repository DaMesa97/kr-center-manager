// Przerwy w pracy firmy (app_config.przerwy_firmy) — jedno pobranie na sesję, odświeżane po zapisie
// w Ustawieniach → Terminy realizacji. Czytać może każdy zalogowany, zapisuje administrator (RLS).
import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { PRZERWY_KLUCZ, parsePrzerwy, type PrzerwaFirmy } from '../lib/planTrasy'

let cache: PrzerwaFirmy[] | null = null
let pending: Promise<PrzerwaFirmy[]> | null = null
const sluchacze = new Set<(p: PrzerwaFirmy[]) => void>()

async function wczytaj(): Promise<PrzerwaFirmy[]> {
  if (cache) return cache
  if (!pending) {
    pending = (async () => {
      const { data, error } = await supabase.from('app_config').select('value').eq('key', PRZERWY_KLUCZ).maybeSingle()
      const lista = error ? [] : parsePrzerwy((data as { value?: string } | null)?.value)
      if (!error) cache = lista
      for (const l of sluchacze) l(lista)
      return lista
    })().finally(() => {
      pending = null
    })
  }
  return pending
}

/** Zapis listy przerw (administrator). Zwraca błąd albo null. */
export async function zapiszPrzerwyFirmy(lista: PrzerwaFirmy[]): Promise<string | null> {
  const { error } = await supabase
    .from('app_config')
    .upsert({ key: PRZERWY_KLUCZ, value: JSON.stringify(lista), updated_at: new Date().toISOString() })
  if (error) return error.message
  cache = parsePrzerwy(JSON.stringify(lista))
  for (const l of sluchacze) l(cache)
  return null
}

export function usePrzerwyFirmy(): PrzerwaFirmy[] {
  const [p, setP] = useState<PrzerwaFirmy[]>(() => cache ?? [])
  useEffect(() => {
    sluchacze.add(setP)
    void wczytaj().then(setP)
    return () => {
      sluchacze.delete(setP)
    }
  }, [])
  return p
}
