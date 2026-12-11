import { supabase } from '../supabaseClient'
import type { Order } from '../types'
import { mirrorStageKey } from './stageMirror'
import { markLocalStageWrite } from './stageWrites'

/**
 * Zapis wartości specjalnej etapu (wstrzymanie '#WS:powód' albo '' = zdjęcie) na zleceniu
 * + lustro u partnera (Disting Plus / Titan). Wspólne dla Hali i akcji na wielu zleceniach.
 * Odhaczanie etapu idzie inną drogą (handleStageComplete — z wydaniem z magazynu).
 */
export async function ustawWartoscEtapu(
  order: Pick<Order, 'id' | 'category' | 'linked_order_id'>,
  actualKey: string,
  wartosc: string,
): Promise<{ error: string | null; mirrorError: string | null }> {
  const id = order.id
  if (id == null) return { error: 'Brak identyfikatora zlecenia', mirrorError: null }
  markLocalStageWrite(id, actualKey)
  const { error } = await supabase.rpc('update_order_stage', {
    p_order_id: id,
    p_stage_key: actualKey,
    p_stage_value: wartosc,
  })
  if (error) return { error: error.message, mirrorError: null }
  const mirror = mirrorStageKey(order.category ?? '', actualKey)
  if (mirror && order.linked_order_id != null) {
    markLocalStageWrite(order.linked_order_id, mirror)
    const { error: mErr } = await supabase.rpc('update_order_stage', {
      p_order_id: order.linked_order_id,
      p_stage_key: mirror,
      p_stage_value: wartosc,
    })
    if (mErr) return { error: null, mirrorError: mErr.message }
  }
  return { error: null, mirrorError: null }
}
