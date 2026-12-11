// Audyt UX (makieta „Wszystkie zlecenia”, pasek zaznaczonych): „Zmień dzień” dla wielu zleceń naraz.
// Dzień produkcji jest polem wspólnym par (SHARED_LINKED_FIELDS) — zmiana idzie też na partnera Disting Plus
// i na nogi zestawu Titan, tak jak przy edycji jednego zlecenia. Wydane i anulowane zostają bez zmian.
import type { Order } from '../types'
import { isReleaseDateEmpty } from '../utils'
import { isOrderCancelled } from './orderCancelled'
import { titanGroupValue } from './titanGroup'

export type PlanZmianyDnia = {
  /** zlecenia do zmiany (zaznaczone, otwarte, z innym dniem niż wybrany) */
  doZmiany: Order[]
  /** pominięte z powodem — do podsumowania */
  pominiete: Array<{ nr: string; powod: string }>
  /** id partnerów Disting Plus (linked_order_id) do zmiany razem z zaznaczonymi */
  partnerzy: number[]
  /** grupy Titana (extra_fields.titan_group) — ich nogi dociąga zapis */
  grupyTitana: number[]
}

const nr = (o: Order) => String(o.order_number ?? o.id ?? '?')

export function planZmianyDnia(zaznaczone: Order[], dzien: string): PlanZmianyDnia {
  const doZmiany: Order[] = []
  const pominiete: PlanZmianyDnia['pominiete'] = []
  // wszystkie zaznaczone (też pominięte) — pominięty partner nie może wrócić jako „powiązany”
  const zaznaczoneIds = new Set(zaznaczone.map((o) => o.id).filter((id): id is number => id != null))
  for (const o of zaznaczone) {
    if (o.id == null) continue
    if (!isReleaseDateEmpty(o.release_date)) pominiete.push({ nr: nr(o), powod: 'wydane' })
    else if (isOrderCancelled(o)) pominiete.push({ nr: nr(o), powod: 'anulowane' })
    else if (String(o.production_day ?? '').trim() === dzien) pominiete.push({ nr: nr(o), powod: 'już ma ten dzień' })
    else {
      doZmiany.push(o)
    }
  }
  const partnerzy = [...new Set(doZmiany.map((o) => o.linked_order_id).filter((id): id is number => id != null && !zaznaczoneIds.has(id)))]
  const grupyTitana = [
    ...new Set(
      doZmiany
        .map((o) => titanGroupValue((o.extra_fields as Record<string, unknown> | null | undefined)?.titan_group))
        .filter((g): g is number => g != null),
    ),
  ]
  return { doZmiany, pominiete, partnerzy, grupyTitana }
}
