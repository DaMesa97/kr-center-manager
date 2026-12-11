import { useState } from 'react'
import type { ToastVariant } from '../../types'
import type { PrzerwaFirmy } from '../../lib/planTrasy'
import { usePrzerwyFirmyStan, zmienPrzerwyFirmy } from '../../hooks/usePrzerwyFirmy'
import { appConfirm } from '../../lib/appDialogs'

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
 * wypadają, na pierwszą trasę po przerwie, a „gotowe do” liczy bez dni przerwy. Od 11.12 (U44)
 * także Termin (dni robocze od zamówienia) pomija dni przerwy.
 */
export default function PrzerwyFirmyView({ canEdit, pushToast }: Props) {
  const { przerwy, blad, wczytane, odswiez } = usePrzerwyFirmyStan()
  // 11.12 (T4): bez udanego odczytu nie zmieniamy listy (zapis nadpisałby przerwy, których nie widać)
  const zablokowane = !!blad || !wczytane
  const [od, setOd] = useState('')
  const [doDnia, setDoDnia] = useState('')
  const [nazwa, setNazwa] = useState('Przerwa świąteczna')
  const [zapis, setZapis] = useState(false)

  const zapisz = async (zmiana: (swieza: PrzerwaFirmy[]) => PrzerwaFirmy[], komunikat: string) => {
    setZapis(true)
    const err = await zmienPrzerwyFirmy(zmiana)
    setZapis(false)
    if (err) pushToast(`Nie zapisano: ${err}`, 'error')
    else pushToast(komunikat, 'success')
    return !err
  }

  const usun = async (p: PrzerwaFirmy) => {
    const tak = await appConfirm(`Usunąć przerwę „${p.nazwa}” ${fmt(p.od)} – ${fmt(p.do)}? Terminy i plan tras zleceń przeliczą się bez niej.`, {
      title: 'Usuń przerwę',
      confirmLabel: 'Usuń przerwę',
      tone: 'danger',
    })
    if (!tak) return
    // usuwamy z ŚWIEŻEJ listy tę samą przerwę (po datach i nazwie), nie po pozycji
    await zapisz((swieza) => swieza.filter((x) => !(x.od === p.od && x.do === p.do && x.nazwa === p.nazwa)), `Usunięto: ${p.nazwa}`)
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
    const ok = await zapisz(
      (swieza) => [...swieza, { od, do: doDnia, nazwa: n }].sort((a, b) => a.od.localeCompare(b.od)),
      `Dodano: ${n} ${fmt(od)}–${fmt(doDnia)}`,
    )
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
        pierwszą trasę po przerwie, a „gotowe do” liczy bez tych dni. Termin zlecenia (dni robocze od zamówienia, „po terminie”) też pomija
        te dni. Święta ustawowe program zna sam — tu wpisuje się tylko przerwy firmy. Oba dni włącznie.
      </p>
      {blad ? (
        <div className="pasek-bledu" role="alert">
          Nie udało się wczytać przerw — to nie znaczy, że ich nie ma. Dodawanie i usuwanie są zablokowane do udanego wczytania.{' '}
          <button type="button" className="btn btn-sm btn-secondary" onClick={odswiez}>
            Spróbuj ponownie
          </button>
        </div>
      ) : !wczytane ? (
        <p className="przerwy-firmy__pusto">Wczytywanie…</p>
      ) : przerwy.length === 0 ? (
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
                  disabled={zapis || zablokowane}
                  onClick={() => void usun(p)}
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
          <button type="button" className="btn btn-primary btn-sm" disabled={zapis || zablokowane} onClick={() => void dodaj()}>
            Dodaj przerwę
          </button>
        </div>
      ) : (
        <p className="przerwy-firmy__info">Zmieniać przerwy może administrator.</p>
      )}
    </section>
  )
}
