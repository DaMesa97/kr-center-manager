import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'

/**
 * 09.12 (sesje ról, magazyn): ostrzeżenie o spisie z blokadą PZ / MM już przy wyborze magazynu,
 * a nie dopiero po wpisaniu wszystkich ilości i kliknięciu „Zapisz” (baza i tak odmówi: P0423).
 * Zwraca komunikat dla pierwszego zablokowanego magazynu z listy albo null.
 */
export function useInventoryLock(warehouseIds: (number | null | undefined)[]): string | null {
  const ids = warehouseIds.filter((id): id is number => typeof id === 'number' && id > 0)
  const key = ids.join(',')
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!key) {
      setMessage(null)
      return
    }
    let cancelled = false
    const list = key.split(',').map(Number)
    void (async () => {
      const { data, error } = await supabase
        .from('inventory_sessions')
        .select('id, counted_date, warehouse_id, warehouses(code, name)')
        .eq('status', 'open')
        .eq('blokada_ruchow', true)
        .in('warehouse_id', list)
        .order('id', { ascending: false })
        .limit(1)
      if (cancelled) return
      if (error || !data || data.length === 0) {
        setMessage(null)
        return
      }
      const s = data[0] as {
        id: number
        counted_date: string | null
        warehouses: { code?: string; name?: string } | { code?: string; name?: string }[] | null
      }
      const wh = Array.isArray(s.warehouses) ? s.warehouses[0] : s.warehouses
      const whName = wh?.name?.trim() || wh?.code || 'tym magazynie'
      const day = s.counted_date ? new Date(s.counted_date).toLocaleDateString('pl-PL') : ''
      setMessage(
        `Na magazynie ${whName} trwa spis (sesja #${s.id}${day ? `, liczenie ${day}` : ''}) — przyjęcia i przesunięcia są wstrzymane. ` +
          'Zapis zostanie odrzucony, dopóki kierownik nie zamknie spisu albo nie zdejmie blokady (Magazyn → Inwentaryzacja).',
      )
    })()
    return () => {
      cancelled = true
    }
  }, [key])

  return message
}
