// Dni trasy / produkcji firm do planu na karcie zlecenia — jedno pobranie na sesję
// (cache modułu; ta sama tabela co Wysyłka, klucz jak w useShipping).
import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { cleanCompanyValue, type CompanyShippingInfo } from '../lib/companyMatch'

type Mapa = Map<string, CompanyShippingInfo>
let cache: Mapa | null = null
let pending: Promise<Mapa> | null = null

async function wczytaj(): Promise<Mapa> {
  if (cache) return cache
  if (!pending) {
    pending = (async () => {
      const { data, error } = await supabase.from('companies').select('name, production_day, route_day')
      const m: Mapa = new Map()
      if (!error) {
        for (const c of (data ?? []) as Array<{ name?: string; production_day?: string; route_day?: string }>) {
          m.set((c.name ?? '').trim().toLowerCase(), {
            production_day: cleanCompanyValue(c.production_day),
            route_day: cleanCompanyValue(c.route_day),
          })
        }
        cache = m
      }
      return m
    })().finally(() => {
      pending = null
    })
  }
  return pending
}

export function useFirmyTras(): Mapa {
  const [m, setM] = useState<Mapa>(() => cache ?? new Map())
  useEffect(() => {
    let ok = true
    void wczytaj().then((x) => ok && setM(x))
    return () => {
      ok = false
    }
  }, [])
  return m
}
