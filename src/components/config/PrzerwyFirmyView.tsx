import { useState } from 'react'
import type { ToastVariant } from '../../types'
import type { PrzerwaFirmy } from '../../lib/planTrasy'
import { usePrzerwyFirmy, zapiszPrzerwyFirmy } from '../../hooks/usePrzerwyFirmy'

type Props = {
  /** zapis tylko administrator (app_config) — reszta widzi listę */
  canEdit: boolean
  pushToast: (message: string, variant: ToastVariant) => void
}

const fmt = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso
}

/**
 * Przerwy w pracy firmy (np. świąteczna). Plan na karcie zlecenia przesuwa trasy, które w nie
 * wypadają, na pierwszą trasę po przerwie, a „gotowe do” liczy bez dni przerwy.
 */
export default function PrzerwyFirmyView({ canEdit, pushToast }: Props) {
  const przerwy = usePrzerwyFirmy()
  const [od, setOd] = useState('')
  const [doDnia, setDoDnia] = useState('')
  const [nazwa, setNazwa] = useState('Przerwa świąteczna')
  const [zapis, setZapis] = useState(false)

  const zapisz = async (lista: PrzerwaFirmy[], komunikat: string) => {
    setZapis(true)
    const err = await zapiszPrzerwyFirmy(lista)
    setZapis(false)
    if (err) pushToast(`Nie zapisano: ${err}`, 'error')
    else pushToast(komunikat, 'success')
    return !err
  }

  const dodaj = async () => {
    if (!od || !doDnia) {
      pushToast('Podaj datę od i do', 'error')
      return
    }
    if (doDnia < od) {
      pushToast('Data „do” jest przed „od”', 'error')
      return
    }
    const n = nazwa.trim() || 'Przerwa'
    const ok = await zapisz([...przerwy, { od, do: doDnia, nazwa: n }].sort((a, b) => a.od.localeCompare(b.od)), `Dodano: ${n} ${fmt(od)}–${fmt(doDnia)}`)
    if (ok) {
      setOd('')
      setDoDnia('')
    }
  }

  return (
    <section className="przerwy-firmy">
      <h3>Przerwy w pracy firmy</h3>
      <p className="przerwy-firmy__info">
        Dni, w które nie ma produkcji ani tras (np. przerwa świąteczna). Plan na karcie zlecenia przesuwa trasę, która wypada w przerwie, na
        pierwszą trasę po przerwie, a „gotowe do” liczy bez tych dni. Święta ustawowe program zna sam — tu wpisuje się tylko przerwy firmy. Oba
        dni włącznie.
      </p>
      {przerwy.length === 0 ? (
        <p className="przerwy-firmy__pusto">Brak wpisanych przerw.</p>
      ) : (
        <ul className="przerwy-firmy__lista">
          {przerwy.map((p, i) => (
            <li key={`${p.od}-${i}`}>
              <b>{p.nazwa}</b>: {fmt(p.od)} – {fmt(p.do)}
              {canEdit && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={zapis}
                  onClick={() => void zapisz(przerwy.filter((_, j) => j !== i), `Usunięto: ${p.nazwa}`)}
                >
                  Usuń
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit ? (
        <div className="przerwy-firmy__form">
          <label>
            Nazwa
            <input className="search-input" value={nazwa} maxLength={60} onChange={(e) => setNazwa(e.target.value)} />
          </label>
          <label>
            Od
            <input className="search-input" type="date" value={od} onChange={(e) => setOd(e.target.value)} />
          </label>
          <label>
            Do (włącznie)
            <input className="search-input" type="date" value={doDnia} onChange={(e) => setDoDnia(e.target.value)} />
          </label>
          <button type="button" className="btn btn-primary btn-sm" disabled={zapis} onClick={() => void dodaj()}>
            Dodaj przerwę
          </button>
        </div>
      ) : (
        <p className="przerwy-firmy__info">Zmieniać przerwy może administrator.</p>
      )}
    </section>
  )
}
