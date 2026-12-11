import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../supabaseClient'
import type { Order, ToastVariant } from '../types'
import { PRODUCTION_DAYS } from '../constants'
import { DZIEN_ODBIOR_OSOBISTY } from '../lib/dzienProdukcji'
import { planZmianyDnia } from '../lib/zmienDzien'

type Props = {
  zlecenia: Order[]
  onClose: () => void
  /** po zapisie — odśwież listę; bezBledow = wszystko zapisane (wtedy App czyści zaznaczenie) */
  onDone: (bezBledow: boolean) => void
  pushToast: (msg: string, variant: ToastVariant) => void
}

const DNI = [...PRODUCTION_DAYS, DZIEN_ODBIOR_OSOBISTY] as string[]
/** Partner / noga Titana: anulowane zostają bez zmian (jak zaznaczone anulowane) */
const NIE_ANULOWANE = 'extra_fields->>cancelled.is.null,extra_fields->>cancelled.neq.true'

/**
 * Makieta „Wszystkie zlecenia”, pasek zaznaczonych: „Zmień dzień” — dzień produkcji dla wielu zleceń naraz.
 * Wydane i anulowane są pomijane. Partner Disting Plus i nogi Titana dostają ten sam dzień (pole wspólne par).
 */
export default function ZmienDzienDialog({ zlecenia: naWejsciu, onClose, onDone, pushToast }: Props) {
  // lista zamrożona przy otwarciu — odświeżenie listy w trakcie nie zmienia zleceń w oknie
  const [zlecenia] = useState(naWejsciu)
  const [dzien, setDzien] = useState('')
  const [trwa, setTrwa] = useState(false)
  const [wynik, setWynik] = useState<{ zapisane: number; powiazane: number; bledy: string[] } | null>(null)
  const plan = useMemo(() => (dzien ? planZmianyDnia(zlecenia, dzien) : null), [zlecenia, dzien])

  const zapisz = async () => {
    if (!plan || plan.doZmiany.length === 0) return
    setTrwa(true)
    const bledy: string[] = []
    const ids = plan.doZmiany.map((o) => o.id as number)
    const { data: zap, error } = await supabase
      .from('orders')
      .update({ production_day: dzien })
      .in('id', ids)
      .is('release_date', null) // wydane w międzyczasie (lista okna jest zamrożona) zostają
      .select('id')
    if (error) bledy.push(`zlecenia: ${error.message}`)
    let powiazane = 0
    if (!error && plan.partnerzy.length) {
      const { data, error: e } = await supabase
        .from('orders')
        .update({ production_day: dzien })
        .in('id', plan.partnerzy)
        .is('release_date', null)
        .or(NIE_ANULOWANE)
        .select('id')
      if (e) bledy.push(`partnerzy Disting Plus: ${e.message}`)
      powiazane += data?.length ?? 0
    }
    if (!error) {
      for (const g of plan.grupyTitana) {
        const { data, error: e } = await supabase
          .from('orders')
          .update({ production_day: dzien })
          .eq('extra_fields->>titan_group', String(g))
          .is('release_date', null)
          .or(NIE_ANULOWANE)
          .select('id')
        if (e) bledy.push(`zestaw Titan ${g}: ${e.message}`)
        // bez .neq(dzień): NULL <> 'X' w SQL to NULL — noga bez dnia by się nie zmieniła; liczymy tylko dociągnięte
        powiazane += (data ?? []).filter((r) => {
          const id = (r as { id: number }).id
          return !ids.includes(id) && !plan.partnerzy.includes(id)
        }).length
      }
    }
    const zapisane = zap?.length ?? 0
    // RLS przepuszcza tylko zlecenia z zakresu kierownika — reszta wraca jako 0 wierszy, bez błędu
    if (!error && zapisane < ids.length) {
      const zmienione = new Set((zap ?? []).map((r) => (r as { id: number }).id))
      const nie = plan.doZmiany.filter((o) => !zmienione.has(o.id as number)).map((o) => String(o.order_number ?? o.id))
      bledy.push(`nie zmienione (brak uprawnień do tej kategorii albo zlecenie zmienione w międzyczasie): ${nie.join(', ')}`)
    }
    setWynik({ zapisane, powiazane, bledy })
    setTrwa(false)
    if (bledy.length) pushToast(`Zmiana dnia: ${bledy.length} błąd(y) — szczegóły w oknie`, 'error')
    else pushToast(`Dzień produkcji ${dzien}: zmieniono ${zapisane} zleceń${powiazane ? ` (+${powiazane} powiązanych)` : ''}`, 'success')
    onDone(bledy.length === 0)
  }

  return createPortal(
    <div className="modal-overlay" onClick={() => !trwa && onClose()}>
      <div className="masowe-dialog" role="dialog" aria-modal="true" aria-label="Zmień dzień produkcji" onClick={(e) => e.stopPropagation()}>
        <div className="masowe-dialog__head">
          <b>Zmień dzień produkcji</b>
          <button type="button" className="btn btn-icon btn-ghost" aria-label="Zamknij" disabled={trwa} onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="masowe-dialog__body">
          {wynik ? (
            <div className="masowe-wynik">
              <p>
                <b>Zmieniono: {wynik.zapisane}</b>
                {wynik.powiazane > 0 && ` + ${wynik.powiazane} powiązanych (Disting Plus / Titan)`}
              </p>
              {plan && plan.pominiete.length > 0 && (
                <p>Pominięte: {plan.pominiete.map((p) => `${p.nr} (${p.powod})`).join(', ')}</p>
              )}
              {wynik.bledy.length > 0 && <p className="masowe-blad">Błędy: {wynik.bledy.join('; ')}</p>}
            </div>
          ) : (
            <>
              <p className="masowe-info">Zaznaczonych zleceń: {zlecenia.length}. Nowy dzień produkcji:</p>
              <div className="masowe-etapy" role="radiogroup" aria-label="Dzień produkcji">
                {DNI.map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={dzien === d}
                    className={`masowe-etap ${dzien === d ? 'masowe-etap--on' : ''}`}
                    onClick={() => setDzien(d)}
                  >
                    {d}
                  </button>
                ))}
              </div>
              {plan && (
                <>
                  <p className="masowe-info">
                    Zmienię <b>{plan.doZmiany.length}</b>
                    {plan.partnerzy.length + plan.grupyTitana.length > 0 && ' — razem z powiązanymi zleceniami Disting Plus / Titan'}
                    .
                  </p>
                  {plan.pominiete.length > 0 && (
                    <p className="masowe-uwaga">Pominę: {plan.pominiete.map((p) => `${p.nr} (${p.powod})`).join(', ')}</p>
                  )}
                </>
              )}
            </>
          )}
        </div>
        <div className="masowe-dialog__foot">
          {wynik ? (
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Zamknij
            </button>
          ) : (
            <>
              <button type="button" className="btn btn-secondary" disabled={trwa} onClick={onClose}>
                Anuluj
              </button>
              <button type="button" className="btn btn-primary" disabled={trwa || !plan || plan.doZmiany.length === 0} onClick={() => void zapisz()}>
                {trwa ? 'Zapisuję…' : `Zmień dzień (${plan?.doZmiany.length ?? 0})`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
