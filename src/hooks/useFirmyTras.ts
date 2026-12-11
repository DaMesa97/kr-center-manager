// Dni trasy / produkcji firm do planu na karcie zlecenia — jedno pobranie na sesję
// (cache modułu; ta sama tabela co Wysyłka, klucz jak w useShipping).
// 11.12 (Paczka 4, U17/U43): zwraca też stan wczytywania i błąd — przy błędzie pusta mapa dawała
// „firma nie ma dnia trasy”, choć firma go ma. Błąd nie trafia do cache — następna karta próbuje znowu.
import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { cleanCompanyValue, type CompanyShippingInfo } from '../lib/companyMatch'

type Mapa = Map<string, CompanyShippingInfo>
type Wynik = { mapa: Mapa; blad: boolean }
let cache: Mapa | null = null
let pending: Promise<Wynik> | null = null

async function wczytaj(): Promise<Wynik> {
  if (cache) return { mapa: cache, blad: false }
  if (!pending) {
    pending = (async () => {
      const { data, error } = await supabase.from('companies').select('name, production_day, route_day')
      const m: Mapa = new Map()
      if (error) return { mapa: m, blad: true }
      for (const c of (data ?? []) as Array<{ name?: string; production_day?: string; route_day?: string }>) {
        m.set((c.name ?? '').trim().toLowerCase(), {
          production_day: cleanCompanyValue(c.production_day),
          route_day: cleanCompanyValue(c.route_day),
        })
      }
      cache = m
      return { mapa: m, blad: false }
    })()
      .catch(() => ({ mapa: new Map() as Mapa, blad: true }))
      .finally(() => {
        pending = null
      })
  }
  return pending
}

export type FirmyTras = { mapa: Mapa; wczytano: boolean; blad: boolean }

export function useFirmyTras(): FirmyTras {
  const [stan, setStan] = useState<FirmyTras>(() =>
    cache ? { mapa: cache, wczytano: true, blad: false } : { mapa: new Map(), wczytano: false, blad: false },
  )
  useEffect(() => {
    let ok = true
    void wczytaj().then((w) => ok && setStan({ mapa: w.mapa, wczytano: true, blad: w.blad }))
    return () => {
      ok = false
    }
  }, [])
  return stan
}
