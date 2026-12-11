// =====================================================================
// Plan produkcji — odczyt (plan_produkcji + plan_produkcji_tydzien + zlecenia z planu) i zapis przez RPC
// (plan_ustaw_dzien, plan_usun, plan_przestaw, plan_zatwierdz_tydzien — baza sprawdza rolę).
// Używają: ekran Plan produkcji, Moje stanowisko (desktop i telefon), Biurko logistyki.
// Przed wgraniem migracji tabeli nie ma: hook oddaje pusty plan (stanowisko i biurko działają jak dotąd),
// a ekran planu pokazuje błąd wczytania (lib/bledyPobrania, źródło `zrodlo`).
// =====================================================================
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { supabase } from '../supabaseClient'
import type { Order } from '../types'
import { oznaczPobranie } from '../lib/bledyPobrania'
import { kluczTygodnia, naDniRobocze, type PlanTydzien, type PlanWpis } from '../lib/planProdukcji'
import { przerwyKalendarza, subskrybujKalendarz, wersjaKalendarza } from '../lib/kalendarzRoboczy'
import { useDzienKalendarza } from './useDzienKalendarza'

export const ZRODLO_PLANU = 'plan.produkcji'

type Opcje = {
  /** zakres dni planu (RRRR-MM-DD, oba włącznie) */
  od: string
  do: string
  aktywny?: boolean
  /** źródło błędu wczytania (lib/bledyPobrania) — tylko ekran planu */
  zrodlo?: string
  /** stanowisko / biurko: tylko niewydane zlecenia z planu (wydane = gotowe; historia planu nie jest pobierana co 2 min) */
  tylkoOtwarte?: boolean
}

let nrKanalu = 0

export function usePlanProdukcji({ od, do: doDnia, aktywny = true, zrodlo, tylkoOtwarte = false }: Opcje) {
  const [wpisyBaza, setWpisy] = useState<PlanWpis[]>([])
  const [tygodnie, setTygodnie] = useState<Map<string, PlanTydzien>>(new Map())
  const [zlecenia, setZlecenia] = useState<Map<number, Order>>(new Map())
  const [loading, setLoading] = useState(false)
  const [blad, setBlad] = useState<string | null>(null)
  const nrLadowania = useRef(0)
  const ponow = useRef<() => void>(() => {})

  const wczytaj = useCallback(
    async (cicho = false) => {
      const nr = ++nrLadowania.current
      if (!cicho) setLoading(true)
      const [pl, ty] = await Promise.all([
        supabase
          .from('plan_produkcji')
          .select('order_id, dzien, pozycja, dopisane, przeniesione_z')
          .gte('dzien', od)
          .lte('dzien', doDnia)
          .order('dzien')
          .order('pozycja')
          .limit(5000),
        supabase.from('plan_produkcji_tydzien').select('poniedzialek, kategoria, zatwierdzony_at, zatwierdzil').gte('poniedzialek', od).lte('poniedzialek', doDnia),
      ])
      if (nr !== nrLadowania.current) return
      const err = pl.error ?? ty.error ?? null
      if (err) {
        setLoading(false)
        setBlad(err.message)
        if (zrodlo) oznaczPobranie(zrodlo, err, () => ponow.current())
        return
      }
      const lista = ((pl.data ?? []) as PlanWpis[]).map((w) => ({ ...w, order_id: Number(w.order_id) }))
      // zlecenia z planu (także wydane — plan pamięta, co było gotowe)
      const ids = [...new Set(lista.map((w) => w.order_id))]
      const mapa = new Map<number, Order>()
      let errZl: { message: string } | null = null
      for (let i = 0; i < ids.length; i += 200) {
        let q = supabase.from('orders').select('*').in('id', ids.slice(i, i + 200))
        if (tylkoOtwarte) q = q.is('release_date', null)
        const { data, error } = await q
        if (error) {
          errZl = error
          break
        }
        for (const o of (data ?? []) as Order[]) if (o.id != null) mapa.set(o.id, o)
      }
      if (nr !== nrLadowania.current) return
      setLoading(false)
      setBlad(errZl?.message ?? null)
      if (zrodlo) oznaczPobranie(zrodlo, errZl, () => ponow.current())
      setWpisy(lista)
      setTygodnie(new Map(((ty.data ?? []) as PlanTydzien[]).map((t) => [kluczTygodnia(t.poniedzialek, t.kategoria), t])))
      if (!errZl) setZlecenia(mapa)
    },
    [od, doDnia, zrodlo, tylkoOtwarte],
  )
  ponow.current = () => void wczytaj()

  useEffect(() => {
    if (!aktywny) return
    void wczytaj()
  }, [aktywny, wczytaj])

  // zmiany planu (KP dopisuje w tygodniu) i etapów zleceń z planu — po cichu
  useEffect(() => {
    if (!aktywny) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const bump = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void wczytaj(true), 500)
    }
    const channel = supabase
      .channel(`plan-produkcji-${++nrKanalu}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'plan_produkcji' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'plan_produkcji_tydzien' }, bump)
      .subscribe()
    // stan etapów zleceń zmienia się cały dzień — odświeżenie co 2 min (bez nasłuchu całej tabeli orders)
    const co = setInterval(() => {
      if (document.visibilityState === 'visible') void wczytaj(true)
    }, 120_000)
    return () => {
      if (timer) clearTimeout(timer)
      clearInterval(co)
      void supabase.removeChannel(channel)
    }
  }, [aktywny, wczytaj])

  // wpisy z dni, które stały się wolne → najbliższy dzień roboczy (widok; lib/planProdukcji.naDniRobocze)
  const wersjaKal = useSyncExternalStore(subskrybujKalendarz, wersjaKalendarza, wersjaKalendarza)
  const dzisKal = useDzienKalendarza()
  const wpisy = useMemo(() => {
    void wersjaKal
    return naDniRobocze(wpisyBaza, dzisKal, przerwyKalendarza())
  }, [wpisyBaza, dzisKal, wersjaKal])

  return { wpisy, tygodnie, zlecenia, loading, blad, odswiez: wczytaj, setWpisy }
}

/** Zapis planu przez RPC; błąd = komunikat do toasta, null = OK. */
export const planRpc = {
  async ustawDzien(orderId: number, dzien: string): Promise<string | null> {
    const { error } = await supabase.rpc('plan_ustaw_dzien', { p_order_id: orderId, p_dzien: dzien })
    return error?.message ?? null
  },
  async usun(orderId: number): Promise<string | null> {
    const { error } = await supabase.rpc('plan_usun', { p_order_id: orderId })
    return error?.message ?? null
  },
  async przestaw(dzien: string, orderIds: number[]): Promise<string | null> {
    const { error } = await supabase.rpc('plan_przestaw', { p_dzien: dzien, p_order_ids: orderIds })
    return error?.message ?? null
  },
  async zatwierdzTydzien(poniedzialek: string, kategoria: string): Promise<string | null> {
    const { error } = await supabase.rpc('plan_zatwierdz_tydzien', { p_poniedzialek: poniedzialek, p_kategoria: kategoria })
    return error?.message ?? null
  },
}
