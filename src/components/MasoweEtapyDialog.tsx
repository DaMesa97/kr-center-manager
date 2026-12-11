import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../supabaseClient'
import type { Order, StageDef, ToastVariant } from '../types'
import {
  BASTION_STAGE_DEFS,
  BASTION_TITAN_STAGE_DEFS,
  STA_DISTING_STAGE_DEFS,
  ST_STAGE_DEFS,
  ST_TITAN_STAGE_DEFS,
} from '../constants'
import { isStTitanOrder, isTitanBastionOrder, parseProductionStages } from '../utils'
import { etapyPartnera } from '../lib/stationLogic'
import { holdValue, isStageDone, isStageHold } from '../lib/stageSpecial'
import { ustawWartoscEtapu } from '../lib/etapZapis'
import type { StageCompleteResult } from '../hooks/useMyStation'

export type TrybMasowy = 'odhacz' | 'wstrzymaj'

type Props = {
  tryb: TrybMasowy
  zlecenia: Order[]
  mojeInicjaly: string
  onStageComplete: (
    order: Order,
    stageKey: string,
    category: string,
    opts?: { force?: boolean; markInitials?: string; cicho?: boolean; zrodlo?: string },
  ) => Promise<StageCompleteResult>
  onClose: () => void
  /** po zapisie — odśwież listę; bezBledow = wszystko zapisane (wtedy App czyści zaznaczenie) */
  onDone: (bezBledow: boolean) => void
  pushToast: (msg: string, variant: ToastVariant) => void
}

/** Etapy, które ma TO zlecenie (Titan w ST / Bastionie ma swoje). */
export function etapyZlecenia(o: Order): StageDef[] {
  switch (o.category) {
    case 'STA':
    case 'Disting':
      return STA_DISTING_STAGE_DEFS
    case 'ST':
      return isStTitanOrder(o) ? ST_TITAN_STAGE_DEFS.slice(0, 1) : ST_STAGE_DEFS
    case 'Bastion':
      return isTitanBastionOrder(o) ? BASTION_TITAN_STAGE_DEFS : BASTION_STAGE_DEFS
    default:
      return []
  }
}

type Wynik = { zrobione: string[]; pominiete: string[]; braki: string[]; bledy: string[]; magazyn: string[] }

/**
 * Audyt UX etap 5 (makieta „Wszystkie zlecenia” — pasek zaznaczonych): odhacz albo wstrzymaj
 * jeden etap na wielu zaznaczonych zleceniach. Zlecenia, w których etap jest już zrobiony
 * (albo — przy odhaczaniu — wstrzymany), są pomijane i wymienione w podsumowaniu.
 * Przy brakach w magazynie zlecenie jest pomijane (odhacz je pojedynczo z „Wydaj mimo braku”).
 */
export default function MasoweEtapyDialog({ tryb, zlecenia: zleceniaNaWejsciu, mojeInicjaly, onStageComplete, onClose, onDone, pushToast }: Props) {
  // 11.12 (T10): lista zamrożona przy otwarciu — odświeżenie listy (realtime, zapis w trakcie) nie zmienia
  // zleceń w oknie ani w trakcie zapisu
  const [zlecenia] = useState<Order[]>(() => zleceniaNaWejsciu)
  // etapy z zaznaczonych zleceń (unia po kluczu; kolejność jak w definicjach)
  const etapy = useMemo(() => {
    const out: StageDef[] = []
    for (const o of zlecenia) for (const d of etapyZlecenia(o)) if (!out.some((x) => x.key === d.key)) out.push(d)
    return out
  }, [zlecenia])
  const [etap, setEtap] = useState<string>('')
  const [powod, setPowod] = useState('')
  // 11.12 (U108/U84): bez domyślnego „kto zrobił” — wcześniej szły inicjały kierownika, choć robił ktoś z hali
  const [kto, setKto] = useState('')
  const [ludzie, setLudzie] = useState<Array<{ initials: string; name: string }>>([])
  const [bladLudzi, setBladLudzi] = useState<string | null>(null)
  const [ponowLudzi, setPonowLudzi] = useState(0)
  const [trwa, setTrwa] = useState<{ n: number; z: number } | null>(null)
  const [wynik, setWynik] = useState<Wynik | null>(null)

  const kategorie = useMemo(() => [...new Set(zlecenia.map((o) => o.category ?? ''))], [zlecenia])

  // osoby przypisane do wybranego etapu (podpowiedź „kto zrobił”)
  useEffect(() => {
    setKto('')
  }, [etap])
  useEffect(() => {
    if (tryb !== 'odhacz' || !etap) return
    let ok = true
    setLudzie([])
    setBladLudzi(null)
    void (async () => {
      const [ws, pr] = await Promise.all([
        supabase.from('worker_stages').select('worker_id, category, stage_key').in('category', kategorie),
        supabase.from('profiles').select('id, initials, full_name'),
      ])
      if (!ok) return
      if (ws.error || pr.error) {
        setBladLudzi((ws.error ?? pr.error)?.message ?? 'nieznany błąd')
        return
      }
      const ids = new Set(
        (ws.data ?? [])
          .filter((r) => r.stage_key === etap || r.stage_key === `titan_${etap}`)
          .map((r) => r.worker_id as string),
      )
      setLudzie(
        (pr.data ?? [])
          .filter((p) => ids.has(p.id as string) && String(p.initials ?? '').trim())
          .map((p) => ({ initials: String(p.initials).trim(), name: String(p.full_name ?? '').trim() }))
          .sort((a, b) => a.initials.localeCompare(b.initials, 'pl')),
      )
    })()
    return () => {
      ok = false
    }
  }, [tryb, etap, kategorie, ponowLudzi])

  const plan = useMemo(() => {
    if (!etap) return { doZrobienia: [] as Order[], pominiete: [] as Order[] }
    const doZrobienia: Order[] = []
    const pominiete: Order[] = []
    for (const o of zlecenia) {
      // etap robiony na zleceniu partnera (Disting Plus / Titan) — nie zapisujemy go tutaj (zwiad 11.12)
      const uPartnera = etapyPartnera(o, zlecenia).has(etap)
      const ma = !uPartnera && etapyZlecenia(o).some((d) => d.key === etap)
      const v = parseProductionStages(o.production_stages, o.category ?? '')[etap]
      const zle = !ma || isStageDone(v) || (tryb === 'odhacz' && isStageHold(v)) || (tryb === 'wstrzymaj' && isStageHold(v))
      ;(zle ? pominiete : doZrobienia).push(o)
    }
    return { doZrobienia, pominiete }
  }, [etap, zlecenia, tryb])

  const nazwaEtapu = etapy.find((d) => d.key === etap)
  const nr = (o: Order) => String(o.order_number ?? o.id)

  const uruchom = async () => {
    const w: Wynik = { zrobione: [], pominiete: plan.pominiete.map(nr), braki: [], bledy: [], magazyn: [] }
    const lista = plan.doZrobienia
    setTrwa({ n: 0, z: lista.length })
    for (let i = 0; i < lista.length; i++) {
      const o = lista[i]
      try {
        if (tryb === 'odhacz') {
          const res = await onStageComplete(o, etap, o.category ?? '', { markInitials: kto, cicho: true, zrodlo: 'komputer: akcja masowa' })
          if (res.status === 'ok') w.zrobione.push(nr(o))
          else if (res.status === 'ok_magazyn_blad') {
            // 11.12 (Paczka 4, U111): etap zapisany, magazyn trafił do Weryfikacji — jedno podsumowanie zamiast toastu na zlecenie
            w.zrobione.push(nr(o))
            w.magazyn.push(nr(o))
          }
          else if (res.status === 'shortage') w.braki.push(nr(o))
          else if (res.status === 'juz_zrobione') w.pominiete.push(`${nr(o)} (w międzyczasie: ${res.wartosc})`)
          else w.bledy.push(`${nr(o)} (nie zapisano — spróbuj pojedynczo w tabeli)`)
        } else {
          const { error, mirrorError } = await ustawWartoscEtapu(o, etap, holdValue(powod))
          if (error) w.bledy.push(`${nr(o)} (${error})`)
          else {
            w.zrobione.push(nr(o))
            if (mirrorError) w.bledy.push(`${nr(o)}: powiązane niezsynchronizowane (${mirrorError})`)
          }
        }
      } catch (e) {
        // 11.12 (U24): błąd jednego zlecenia nie zatrzymuje okna w „Zapisuję…” — trafia do podsumowania
        w.bledy.push(`${nr(o)} (${e instanceof Error ? e.message : String(e)})`)
      }
      setTrwa({ n: i + 1, z: lista.length })
    }
    setTrwa(null)
    setWynik(w)
    const co = tryb === 'odhacz' ? `Zrobione: ${nazwaEtapu?.header ?? etap}` : `Wstrzymano ${nazwaEtapu?.header ?? etap}`
    const dopisek = w.braki.length || w.bledy.length ? ' — część pominięta, szczegóły w oknie' : w.magazyn.length ? ` — magazyn do sprawdzenia: ${w.magazyn.length}` : ''
    pushToast(`${co} w ${w.zrobione.length} zleceniach${dopisek}`, w.bledy.length ? 'error' : w.magazyn.length ? 'info' : 'success')
    onDone(w.bledy.length === 0 && w.braki.length === 0)
  }

  const tytul = tryb === 'odhacz' ? 'Etap zrobiony na zaznaczonych zleceniach' : 'Wstrzymaj etap na zaznaczonych zleceniach'

  return createPortal(
    <div className="modal-overlay" onClick={() => !trwa && onClose()}>
      <div className="masowe-dialog" role="dialog" aria-modal="true" aria-label={tytul} onClick={(e) => e.stopPropagation()}>
        <div className="masowe-dialog__head">
          <b>{tytul}</b>
          <button type="button" className="btn btn-icon btn-ghost" aria-label="Zamknij" disabled={!!trwa} onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="masowe-dialog__body">
          {wynik ? (
            <div className="masowe-wynik">
              <p>
                <b>Zapisano: {wynik.zrobione.length}</b>
                {wynik.zrobione.length > 0 && ` — ${wynik.zrobione.join(', ')}`}
              </p>
              {wynik.pominiete.length > 0 && (
                <p>
                  Pominięte (etap już zrobiony, wstrzymany, nie dotyczy albo robiony na zleceniu partnera Disting Plus / Titan): {wynik.pominiete.join(', ')}
                </p>
              )}
              {wynik.braki.length > 0 && (
                <p className="masowe-uwaga">
                  Braki w magazynie — nie zapisane: {wynik.braki.join(', ')}. Oznacz je pojedynczo w tabeli („Wydaj mimo braku”).
                </p>
              )}
              {wynik.magazyn.length > 0 && (
                <p className="masowe-uwaga">Magazyn do sprawdzenia w Weryfikacji: {wynik.magazyn.join(', ')}</p>
              )}
              {wynik.bledy.length > 0 && <p className="masowe-blad">Błędy: {wynik.bledy.join('; ')}</p>}
            </div>
          ) : (
            <>
              <p className="masowe-info">Zaznaczonych zleceń: {zlecenia.length}. Wybierz etap:</p>
              <div className="masowe-etapy" role="radiogroup" aria-label="Etap">
                {etapy.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    role="radio"
                    aria-checked={etap === d.key}
                    className={`masowe-etap ${etap === d.key ? 'masowe-etap--on' : ''}`}
                    title={d.title}
                    onClick={() => setEtap(d.key)}
                  >
                    {d.header}
                  </button>
                ))}
                {etapy.length === 0 && <span>Zaznaczone zlecenia nie mają etapów do odhaczania.</span>}
              </div>
              {etap && (
                <>
                  {nazwaEtapu?.title && <p className="masowe-info">{nazwaEtapu.title}</p>}
                  {tryb === 'odhacz' ? (
                    <>
                    {bladLudzi && (
                      <div className="pasek-bledu" role="alert">
                        <span>Nie udało się wczytać osób przypisanych do etapu ({bladLudzi}). Możesz wybrać siebie albo spróbować ponownie.</span>
                        <button type="button" className="btn btn-sm btn-secondary" onClick={() => setPonowLudzi((n) => n + 1)}>
                          Spróbuj ponownie
                        </button>
                      </div>
                    )}
                    <div className="masowe-kto">
                      <span>Kto zrobił?</span>
                      {ludzie.map((l) => (
                        <button
                          key={l.initials}
                          type="button"
                          className={`btn btn-sm ${kto === l.initials ? 'btn-primary' : 'btn-secondary'}`}
                          title={l.name}
                          onClick={() => setKto(l.initials)}
                        >
                          {l.initials}
                        </button>
                      ))}
                      {mojeInicjaly && !ludzie.some((l) => l.initials === mojeInicjaly) && (
                        <button
                          type="button"
                          className={`btn btn-sm ${kto === mojeInicjaly ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() => setKto(mojeInicjaly)}
                        >
                          Ja ({mojeInicjaly})
                        </button>
                      )}
                      {!kto && <span className="masowe-uwaga">wybierz, kto zrobił</span>}
                    </div>
                    </>
                  ) : (
                    <label className="masowe-powod">
                      Powód wstrzymania (zobaczy go hala; można zostawić puste)
                      <input className="search-input" value={powod} maxLength={120} onChange={(e) => setPowod(e.target.value)} placeholder="np. brak decyzji klienta" />
                    </label>
                  )}
                  <p className="masowe-info">
                    Zmieni się: <b>{plan.doZrobienia.length}</b>
                    {plan.doZrobienia.length > 0 && ` — ${listaNumerow(plan.doZrobienia.map(nr))}`}
                    {plan.pominiete.length > 0 && ` · pominięte ${plan.pominiete.length} (etap już zrobiony, wstrzymany albo nie dotyczy: ${plan.pominiete.map(nr).join(', ')})`}
                  </p>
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
              {tryb === 'odhacz' && etap && !kto && plan.doZrobienia.length > 0 && (
                <span className="masowe-uwaga" style={{ marginRight: 'auto' }}>
                  Najpierw wybierz, kto zrobił
                </span>
              )}
              <button type="button" className="btn btn-secondary" disabled={!!trwa} onClick={onClose}>
                Anuluj
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!etap || plan.doZrobienia.length === 0 || !!trwa || (tryb === 'odhacz' && !kto)}
                onClick={() => void uruchom()}
              >
                {trwa
                  ? `Zapisuję ${trwa.n}/${trwa.z}…`
                  : tryb === 'odhacz'
                    ? `Zrobione: ${nazwaEtapu?.header ?? 'etap'} w ${plan.doZrobienia.length} zleceniach${kto ? ` (${kto})` : ''}`
                    : `Wstrzymaj ${nazwaEtapu?.header ?? 'etap'} w ${plan.doZrobienia.length} zleceniach`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** „101, 102, 103 … i 12 więcej” — lista numerów w oknie bez ściany tekstu. */
function listaNumerow(nr: string[], max = 30): string {
  return nr.length <= max ? nr.join(', ') : `${nr.slice(0, max).join(', ')} … i ${nr.length - max} więcej`
}
