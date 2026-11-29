// Okno zlecenia drzwi wewnętrznych → „WZ reklamacyjne” (29.11, Tymek): lista WZ tego zlecenia, nowy WZ z wybranych pozycji
// zlecenia (ilość ≤ zamówiona), powód reklamacji do statystyk i dokument dla klienta z logo KR Center (PDF).
// Towar schodzi z wybranego magazynu drzwi wewnętrznych; kartoteki „na zamówienie” są na dokumencie bez ruchu magazynowego.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import type { InternalDoorItem, Order, ToastVariant } from '../types'
import { POWODY_WZR, domyslnyMagazyn, niepowiazane, pozycjeDoWzr } from '../lib/wzrWew'
import { isMrProfilOrder } from '../lib/optimaRo'
import { anulujWzr, fetchWzrZlecenia, firmaNaDokumencie, utworzWzrWew, type WzrWewRow } from '../hooks/useWzrWew'
import { generateWzrKlientPdf } from '../utils/wzrKlientPdf'
import { appPrompt } from '../lib/appDialogs'
import { formatIlosc } from '../lib/magazynFormat'

type Magazyn = { id: number; code: string; name: string }
type Wybor = { on: boolean; ilosc: string; uwagi: string }

const dataPl = (iso: string) => new Date(iso).toLocaleDateString('pl-PL')

export default function WzrWewSekcja({ order, items, canEdit, pushToast }: {
  order: Order
  items: InternalDoorItem[]
  /** wystawianie i anulowanie (kierownik, magazynier, obsługa klienta — pilnuje też baza) */
  canEdit: boolean
  pushToast: (msg: string, variant: ToastVariant) => void
}) {
  const [lista, setLista] = useState<WzrWewRow[]>([])
  const [ladowanie, setLadowanie] = useState(true)
  const [formularz, setFormularz] = useState(false)
  const [magazyny, setMagazyny] = useState<Magazyn[]>([])
  const [magazyn, setMagazyn] = useState<number | null>(null)
  const [stany, setStany] = useState<Map<string, number>>(new Map())
  const [wybor, setWybor] = useState<Map<number, Wybor>>(new Map())
  const [kategoria, setKategoria] = useState('')
  const [powod, setPowod] = useState('')
  const [uwagi, setUwagi] = useState('')
  const [zapis, setZapis] = useState(false)

  const pozycje = useMemo(() => pozycjeDoWzr(items), [items])
  const bezKartoteki = useMemo(() => niepowiazane(items), [items])

  const wczytaj = useCallback(async () => {
    if (!order.id) return
    const r = await fetchWzrZlecenia(order.id)
    if (r.error) pushToast(`WZ reklamacyjne: ${r.error}`, 'error')
    setLista(r.data)
    setLadowanie(false)
  }, [order.id, pushToast])
  useEffect(() => { void wczytaj() }, [wczytaj])

  const otworz = async () => {
    setFormularz(true)
    setWybor(new Map(pozycje.map((p) => [p.component_id, { on: false, ilosc: String(p.zamowione), uwagi: '' }])))
    setKategoria('')
    setPowod('')
    setUwagi('')
    if (!magazyny.length) {
      const { data } = await supabase.from('warehouses').select('id, code, name').eq('is_active', true).or('code.ilike.WEW%,code.eq.MR_WEW').order('code')
      const m = (data ?? []) as Magazyn[]
      setMagazyny(m)
      setMagazyn(domyslnyMagazyn(m, isMrProfilOrder(order)))
      const ids = pozycje.map((p) => p.component_id)
      if (ids.length && m.length) {
        const { data: st } = await supabase.from('warehouse_stock').select('warehouse_id, component_id, quantity').in('component_id', ids).in('warehouse_id', m.map((x) => x.id))
        setStany(new Map(((st ?? []) as Array<{ warehouse_id: number; component_id: number; quantity: number }>).map((s) => [`${s.warehouse_id}:${s.component_id}`, Number(s.quantity) || 0])))
      }
    }
  }

  const ustaw = (id: number, zmiana: Partial<Wybor>) => setWybor((w) => {
    const n = new Map(w)
    const stary = n.get(id) ?? { on: false, ilosc: '1', uwagi: '' }
    n.set(id, { ...stary, ...zmiana })
    return n
  })

  const zaznaczone = pozycje.filter((p) => wybor.get(p.component_id)?.on)

  const pdf = async (w: WzrWewRow) => {
    try {
      const firma = await firmaNaDokumencie()
      generateWzrKlientPdf({
        numer: w.numer,
        data: dataPl(w.created_at),
        klient: w.firma,
        klientAdres: w.klient_adres,
        nrZlecenia: w.nr_zlecenia,
        powod: w.powod_kategoria ? POWODY_WZR[w.powod_kategoria] ?? w.powod_kategoria : null,
        powodOpis: w.powod,
        uwagi: w.uwagi,
        anulowany: w.anulowany_at ? `${dataPl(w.anulowany_at)}${w.anulowany_powod ? ` — ${w.anulowany_powod}` : ''}` : null,
        pozycje: w.wz_reklamacyjne_pozycje.map((p) => ({
          nazwa: p.nazwa || p.warehouse_components?.name || `#${p.component_id}`,
          kod: p.warehouse_components?.code ?? null,
          ilosc: Number(p.quantity) || 0,
          jm: p.warehouse_components?.unit || 'szt.',
          uwagi: p.uwagi,
        })),
      }, firma)
      if (!firma.logo) pushToast('Dokument bez logo — dodaj logo w Ustawienia → Dane firmy', 'info')
    } catch (e) {
      pushToast(`Nie udało się utworzyć dokumentu: ${e instanceof Error ? e.message : String(e)}`, 'error')
    }
  }

  const zapisz = async () => {
    if (!order.id || !magazyn) return
    if (!zaznaczone.length) { pushToast('Zaznacz przynajmniej jedną pozycję', 'error'); return }
    if (!kategoria) { pushToast('Wybierz powód reklamacji', 'error'); return }
    const dane = []
    for (const p of zaznaczone) {
      const w = wybor.get(p.component_id)!
      const q = Number(String(w.ilosc).replace(',', '.'))
      if (!Number.isFinite(q) || q <= 0) { pushToast(`Podaj ilość: ${p.nazwa}`, 'error'); return }
      if (q > p.zamowione) { pushToast(`Więcej niż w zleceniu (${formatIlosc(p.zamowione)}): ${p.nazwa}`, 'error'); return }
      dane.push({ component_id: p.component_id, quantity: q, uwagi: w.uwagi })
    }
    setZapis(true)
    const r = await utworzWzrWew({ orderId: order.id, warehouseId: magazyn, pozycje: dane, powodKategoria: kategoria, powod, uwagi })
    setZapis(false)
    if ('blad' in r) { pushToast(r.blad, 'error'); return }
    pushToast(`Wystawiono ${r.numer} — pobieram dokument dla klienta`, 'success')
    setFormularz(false)
    const swieze = await fetchWzrZlecenia(order.id)
    setLista(swieze.data)
    const nowy = swieze.data.find((w) => w.id === r.id)
    if (nowy) await pdf(nowy)
  }

  const anuluj = async (w: WzrWewRow) => {
    const p = await appPrompt(`Anulować ${w.numer}? Towar wróci na magazyn, a dokument zostanie oznaczony jako anulowany. Podaj powód:`, { title: 'Anuluj WZ reklamacyjny', confirmLabel: 'Anuluj WZ' })
    if (p === null) return
    const err = await anulujWzr(w.id, p)
    if (err) { pushToast(err, 'error'); return }
    pushToast(`${w.numer} anulowany`, 'success')
    void wczytaj()
  }

  const nazwaMagazynu = (id: number) => magazyny.find((m) => m.id === id)?.name

  return (
    <div className="internal-door-details-section wzr-wew">
      <h4 className="int-door-items-head">
        WZ reklamacyjne
        {canEdit && !formularz && (
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => void otworz()} disabled={!pozycje.length} title={pozycje.length ? undefined : 'Żadna pozycja zlecenia nie jest powiązana z kartoteką'}>
            Nowy WZ reklamacyjny
          </button>
        )}
      </h4>

      {ladowanie ? (
        <p className="muted">Wczytuję…</p>
      ) : lista.length === 0 && !formularz ? (
        <p className="muted">Brak WZ reklamacyjnych do tego zlecenia.</p>
      ) : (
        <ul className="wzr-wew-lista">
          {lista.map((w) => (
            <li key={w.id} className={`wzr-wew-wpis${w.anulowany_at ? ' wzr-wew-wpis--anulowany' : ''}`}>
              <div className="wzr-wew-glowa">
                <b>{w.numer}</b>
                <span className="muted">{dataPl(w.created_at)}</span>
                {w.powod_kategoria && <span className="wzr-wew-powod">{POWODY_WZR[w.powod_kategoria] ?? w.powod_kategoria}</span>}
                {w.anulowany_at && <span className="wzr-wew-anul">anulowany{w.anulowany_powod ? `: ${w.anulowany_powod}` : ''}</span>}
                <span className="wzr-wew-akcje">
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => void pdf(w)}>Dokument dla klienta (PDF)</button>
                  {canEdit && !w.anulowany_at && <button type="button" className="btn btn-sm btn-ghost" onClick={() => void anuluj(w)}>Anuluj</button>}
                </span>
              </div>
              <div className="wzr-wew-poz">
                {w.wz_reklamacyjne_pozycje.map((p) => `${p.nazwa || p.warehouse_components?.name || `#${p.component_id}`} × ${formatIlosc(Number(p.quantity))}${p.bez_ruchu ? ' (na zamówienie)' : ''}`).join(' · ')}
              </div>
              {w.powod && <div className="muted">{w.powod}</div>}
            </li>
          ))}
        </ul>
      )}

      {formularz && (
        <div className="wzr-wew-form">
          <p className="muted">
            Zaznacz pozycje, które idą na WZ reklamacyjny, i podaj ilość (maksymalnie tyle, ile w zleceniu). Towar zejdzie z wybranego magazynu.
            {bezKartoteki > 0 && ` Pozycje bez powiązanej kartoteki (${bezKartoteki}) nie mogą trafić na WZ — najpierw powiąż kod Optimy.`}
          </p>
          <table className="wzr-wew-tabela">
            <thead>
              <tr><th aria-label="Zaznacz" /><th>Pozycja</th><th>W zleceniu</th><th>Na WZ</th><th>Stan {magazyn ? nazwaMagazynu(magazyn) ?? '' : ''}</th><th>Uwagi do pozycji</th></tr>
            </thead>
            <tbody>
              {pozycje.map((p) => {
                const w = wybor.get(p.component_id)
                const stan = magazyn ? stany.get(`${magazyn}:${p.component_id}`) ?? 0 : null
                return (
                  <tr key={p.component_id} className={w?.on ? 'wzr-wew-on' : undefined}>
                    <td><input type="checkbox" checked={!!w?.on} onChange={(e) => ustaw(p.component_id, { on: e.target.checked })} aria-label={`Na WZ: ${p.nazwa}`} /></td>
                    <td>
                      <div>{p.nazwa}</div>
                      <div className="muted">{[p.kod, p.naStanie ? null : 'na zamówienie — bez zdejmowania stanu'].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td>{formatIlosc(p.zamowione)} {p.jm}</td>
                    <td><input type="number" min={0} max={p.zamowione} step="1" value={w?.ilosc ?? ''} disabled={!w?.on} onChange={(e) => ustaw(p.component_id, { ilosc: e.target.value })} className="wzr-wew-ilosc" aria-label={`Ilość: ${p.nazwa}`} /></td>
                    <td className={stan != null && stan <= 0 && p.naStanie ? 'wzr-wew-brak' : undefined}>{p.naStanie && stan != null ? formatIlosc(stan) : '—'}</td>
                    <td><input type="text" value={w?.uwagi ?? ''} disabled={!w?.on} onChange={(e) => ustaw(p.component_id, { uwagi: e.target.value })} placeholder="np. pęknięta szyba" aria-label={`Uwagi: ${p.nazwa}`} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="wzr-wew-pola">
            <label>
              <span>Powód reklamacji *</span>
              <select value={kategoria} onChange={(e) => setKategoria(e.target.value)}>
                <option value="">— wybierz —</option>
                {Object.entries(POWODY_WZR).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label>
              <span>Magazyn</span>
              <select value={magazyn ?? ''} onChange={(e) => setMagazyn(Number(e.target.value) || null)}>
                {magazyny.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            <label className="wzr-wew-szeroki">
              <span>Opis reklamacji (trafi na dokument dla klienta)</span>
              <input type="text" value={powod} onChange={(e) => setPowod(e.target.value)} placeholder="np. skrzydło porysowane przy rozpakowaniu" />
            </label>
            <label className="wzr-wew-szeroki">
              <span>Uwagi (trafią na dokument)</span>
              <input type="text" value={uwagi} onChange={(e) => setUwagi(e.target.value)} />
            </label>
          </div>
          <div className="wzr-wew-przyciski">
            <button type="button" className="btn btn-primary" onClick={() => void zapisz()} disabled={zapis || !zaznaczone.length}>
              {zapis ? 'Zapisuję…' : `Wystaw WZ reklamacyjny${zaznaczone.length ? ` (${zaznaczone.length} poz.)` : ''}`}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setFormularz(false)} disabled={zapis}>Anuluj</button>
          </div>
        </div>
      )}
    </div>
  )
}
