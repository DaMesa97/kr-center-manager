// =====================================================================
// CRM → Ustawienia → „Cenniki” (05.12.2026): wgrywanie cenników producentów.
//  • Lista cenników (crm.cennik_zrodla): w użyciu / do zatwierdzenia / czyta / archiwum.
//  • „Wgraj cennik”: PDF / Excel od producenta → części → odczyt AI w tle (funkcja crm-cennik).
//  • Podgląd: postęp odczytu, porównanie z poprzednią edycją, wiersze do poprawy, reguły producenta,
//    „Zatwierdź” (poprzednia edycja → archiwum). Nowe liczenie ofert bierze tylko cenniki „w użyciu”.
// =====================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ToastVariant } from '../../types'
import {
  cennikAkcja,
  cennikPorownanie,
  fetchCennikCzesci,
  fetchCennikPozycje,
  fetchCenniki,
  signedUrlDokument,
  wgrajCennik,
  type CrmCennik,
  type CrmCennikCzesc,
  type CrmCennikMeta,
  type CrmCennikPorownanie,
  type CrmCennikPozycja,
  type CrmCennikStan,
} from '../../hooks/useCrm'
import { openExternalUrl } from '../../hooks/useAluOrders'
import { appConfirm } from '../../lib/appDialogs'
import Spinner from '../Spinner'

type Props = { pushToast: (message: string, variant: ToastVariant) => void }

const STAN: Record<CrmCennikStan, { label: string; cls: string }> = {
  czyta: { label: 'Czyta', cls: 'crm-status--working' },
  do_zatwierdzenia: { label: 'Do zatwierdzenia', cls: 'crm-status--todo' },
  blad: { label: 'Błąd', cls: 'crm-status--lost' },
  gotowy: { label: 'W użyciu', cls: 'crm-status--won' },
  archiwum: { label: 'Archiwum', cls: 'crm-status--muted' },
}
const RODZAJ: Record<string, string> = { wewnetrzne: 'wewnętrzne', zewnetrzne: 'zewnętrzne' }
const KATEGORIE: Array<{ id: string; label: string }> = [
  { id: 'skrzydlo', label: 'Skrzydło' },
  { id: 'oscieznica', label: 'Ościeżnica' },
  { id: 'okucie', label: 'Okucie' },
  { id: 'opcja', label: 'Dopłata / opcja' },
  { id: 'drzwi_zewnetrzne', label: 'Drzwi zewnętrzne' },
  { id: 'dostawka', label: 'Dostawka' },
  { id: 'model', label: 'Model → kolekcja' },
  { id: 'info', label: 'Informacja' },
  { id: 'inne', label: 'Inne' },
]
const katLabel = (k: string) => KATEGORIE.find((x) => x.id === k)?.label ?? k
const zl = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const data = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—')
const opisWiersza = (x: { symbol: string; okleina?: string | null; kolor?: string | null; wariant?: string | null }) =>
  [x.symbol, x.okleina, x.kolor, x.wariant].filter(Boolean).join(', ')

export default function CrmCennikiSection({ pushToast }: Props) {
  const [lista, setLista] = useState<CrmCennik[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [wybrany, setWybrany] = useState<number | null>(null)
  const [nowy, setNowy] = useState(false)
  const [archiwum, setArchiwum] = useState(false)

  const load = useCallback(async () => {
    const r = await fetchCenniki()
    setError(r.error?.message ?? null)
    if (!r.error) setLista(r.data)
    setLoading(false)
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  // odświeżanie, dopóki coś się czyta
  const czyta = lista.some((z) => z.stan === 'czyta')
  useEffect(() => {
    if (!czyta) return
    const t = window.setInterval(() => void load(), 5000)
    return () => window.clearInterval(t)
  }, [czyta, load])

  if (loading) return <Spinner center label="Ładowanie cenników…" />
  if (error) return <div className="crm-box crm-box--bad">{error}</div>

  const z = wybrany != null ? lista.find((x) => x.id === wybrany) : undefined
  if (z) return <CennikSzczegoly z={z} lista={lista} pushToast={pushToast} onBack={() => setWybrany(null)} onZmiana={load} />

  const widoczne = lista.filter((x) => archiwum || x.stan !== 'archiwum')
  const nArch = lista.filter((x) => x.stan === 'archiwum').length
  return (
    <div className="crm-ust-section">
      <p className="crm-muted crm-ust-intro">
        Z tych cenników nowe liczenie ofert bierze ceny (rodzaj „Cennik” i pozycje bez ceny w PDF). Wgraj plik od producenta — PDF albo Excel. Program przepisze go
        na wiersze, pokaże porównanie z poprzednią edycją i zacznie z niego liczyć dopiero po Twoim zatwierdzeniu. Wysłane oferty zostają przy swoich cenach.
      </p>
      <section className="crm-box crm-ust-group">
        <div className="crm-screen-head">
          <div className="crm-screen-title">
            <h4>Cenniki ({widoczne.length})</h4>
            {nArch > 0 && (
              <div className="crm-screen-sub">
                <button type="button" className="crm-link" onClick={() => setArchiwum((v) => !v)}>{archiwum ? 'Ukryj archiwalne' : `Pokaż archiwalne (${nArch})`}</button>
              </div>
            )}
          </div>
          <button type="button" className="btn btn-sm btn-primary" disabled={nowy} onClick={() => setNowy(true)}>Wgraj cennik</button>
        </div>
        {nowy && (
          <WgrajForm
            lista={lista}
            pushToast={pushToast}
            onCancel={() => setNowy(false)}
            onDone={async (id) => {
              setNowy(false)
              await load()
              setWybrany(id)
            }}
          />
        )}
        {widoczne.length === 0 ? (
          <p className="crm-muted">Nie ma jeszcze żadnego cennika.</p>
        ) : (
          <table className="crm-tab-tabela crm-cenniki-lista">
            <thead>
              <tr>
                <th>Producent</th>
                <th>Cennik</th>
                <th>Edycja</th>
                <th>Drzwi</th>
                <th className="num">Wierszy</th>
                <th>Stan</th>
              </tr>
            </thead>
            <tbody>
              {widoczne.map((x) => (
                <tr key={x.id} className="crm-cenniki-wiersz" onClick={() => setWybrany(x.id)} title="Otwórz cennik">
                  <td>{x.producent}</td>
                  <td><button type="button" className="crm-link" onClick={(e) => { e.stopPropagation(); setWybrany(x.id) }}>{x.nazwa}</button></td>
                  <td>{x.edycja || '—'}</td>
                  <td>{x.rodzaj_drzwi ? RODZAJ[x.rodzaj_drzwi] : 'wszystkie'}</td>
                  <td className="num">{x.pozycji}</td>
                  <td>
                    <span className={`crm-status ${STAN[x.stan]?.cls ?? ''}`}>{STAN[x.stan]?.label ?? x.stan}</span>
                    {x.stan === 'czyta' && <span className="crm-muted"> {x.postep.gotowe ?? 0}/{x.postep.czesci ?? '?'}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}

// ---------------------------------------------------------------- Wgraj

function WgrajForm({ lista, pushToast, onCancel, onDone }: { lista: CrmCennik[]; pushToast: Props['pushToast']; onCancel: () => void; onDone: (id: number) => void }) {
  const [m, setM] = useState<CrmCennikMeta>({ producent: '', nazwa: '', edycja: '', rodzaj_drzwi: '', reguly: '', zastepuje_id: null })
  const [plik, setPlik] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [postep, setPostep] = useState('')
  const producenci = useMemo(() => [...new Set(lista.map((x) => x.producent))].sort((a, b) => a.localeCompare(b, 'pl')), [lista])
  const doZastapienia = lista.filter((x) => x.stan === 'gotowy' && x.producent === m.producent.trim())

  const wybierzZastepowany = (id: number | null) => {
    const s = lista.find((x) => x.id === id)
    setM((p) => (s ? { ...p, zastepuje_id: s.id, nazwa: s.nazwa, rodzaj_drzwi: s.rodzaj_drzwi ?? '', reguly: s.reguly ?? '' } : { ...p, zastepuje_id: null }))
  }
  const onSubmit = async () => {
    if (!m.producent.trim()) return pushToast('Wpisz producenta', 'error')
    if (!m.nazwa.trim()) return pushToast('Wpisz nazwę cennika (np. „Ulotka — drzwi wewnętrzne”)', 'error')
    if (!plik) return pushToast('Wybierz plik cennika', 'error')
    setBusy(true)
    const r = await wgrajCennik(plik, { ...m, producent: m.producent.trim(), nazwa: m.nazwa.trim(), edycja: m.edycja.trim() }, setPostep)
    setBusy(false)
    if (r.error || r.data == null) return pushToast(`Nie udało się wgrać cennika: ${r.error?.message ?? 'brak odpowiedzi'}`, 'error')
    pushToast('Cennik wgrany — program go czyta. Duży PDF to kilkanaście minut, możesz zamknąć to okno.', 'success')
    onDone(r.data)
  }

  return (
    <div className="crm-cennik-form">
      <div className="crm-pf-grid">
        <label className="crm-pf-field">
          <span className="crm-pf-label">Producent</span>
          <input type="text" list="crm-cennik-producenci" value={m.producent} disabled={busy} autoComplete="off" placeholder="np. Erkado"
            onChange={(e) => setM({ ...m, producent: e.target.value, zastepuje_id: null })} />
          <datalist id="crm-cennik-producenci">{producenci.map((p) => <option key={p} value={p} />)}</datalist>
        </label>
        <label className="crm-pf-field">
          <span className="crm-pf-label">Zastępuje cennik</span>
          <select value={m.zastepuje_id ?? ''} disabled={busy || !doZastapienia.length} onChange={(e) => wybierzZastepowany(e.target.value ? Number(e.target.value) : null)}>
            <option value="">{doZastapienia.length ? '— nowy cennik (nic nie zastępuje) —' : '— nowy cennik —'}</option>
            {doZastapienia.map((x) => <option key={x.id} value={x.id}>{x.nazwa}{x.edycja ? ` (${x.edycja})` : ''}</option>)}
          </select>
        </label>
        <label className="crm-pf-field">
          <span className="crm-pf-label">Nazwa cennika</span>
          <input type="text" value={m.nazwa} disabled={busy} autoComplete="off" placeholder="np. Ulotka — drzwi wewnętrzne" onChange={(e) => setM({ ...m, nazwa: e.target.value })} />
        </label>
        <label className="crm-pf-field crm-pf-field--short">
          <span className="crm-pf-label">Edycja</span>
          <input type="text" value={m.edycja} disabled={busy} autoComplete="off" placeholder="np. Styczeń 2027" onChange={(e) => setM({ ...m, edycja: e.target.value })} />
        </label>
        <label className="crm-pf-field crm-pf-field--short">
          <span className="crm-pf-label">Drzwi</span>
          <select value={m.rodzaj_drzwi} disabled={busy} onChange={(e) => setM({ ...m, rodzaj_drzwi: e.target.value as CrmCennikMeta['rodzaj_drzwi'] })}>
            <option value="">wszystkie</option>
            <option value="wewnetrzne">wewnętrzne</option>
            <option value="zewnetrzne">zewnętrzne</option>
          </select>
        </label>
        <label className="crm-pf-field">
          <span className="crm-pf-label">Plik od producenta</span>
          <input type="file" accept=".pdf,.xlsx,.xlsm,.xls,.csv,.ods,.jpg,.jpeg,.png,.webp" disabled={busy} onChange={(e) => setPlik(e.target.files?.[0] ?? null)} />
        </label>
        <label className="crm-pf-field crm-pf-field--wide">
          <span className="crm-pf-label">Reguły producenta (opcjonalnie)</span>
          <textarea rows={4} value={m.reguly} disabled={busy} onChange={(e) => setM({ ...m, reguly: e.target.value })}
            placeholder="Czego nie widać w samych cenach, np. „ościeżnica regulowana: na granicy przedziałów zawsze wyższy”, „klamka i szyld to osobne pozycje”. Jedna reguła w linii." />
        </label>
      </div>
      <div className="crm-poczta-actions">
        <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void onSubmit()}>{busy ? <Spinner inline size={14} /> : null} Wgraj i odczytaj</button>
        <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={onCancel}>Anuluj</button>
        {busy && postep && <span className="crm-muted">{postep}</span>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Szczegóły

type Filtr = 'wszystkie' | 'sprawdz' | string

function CennikSzczegoly({ z, lista, pushToast, onBack, onZmiana }: { z: CrmCennik; lista: CrmCennik[]; pushToast: Props['pushToast']; onBack: () => void; onZmiana: () => Promise<void> }) {
  const [pozycje, setPozycje] = useState<CrmCennikPozycja[]>([])
  const [czesci, setCzesci] = useState<CrmCennikCzesc[]>([])
  const [por, setPor] = useState<CrmCennikPorownanie | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [filtr, setFiltr] = useState<Filtr>('wszystkie')
  const [szukaj, setSzukaj] = useState('')
  const [ile, setIle] = useState(200)
  const [edytowany, setEdytowany] = useState<number | 'nowy' | null>(null)
  const [meta, setMeta] = useState({ nazwa: z.nazwa, edycja: z.edycja ?? '', rodzaj_drzwi: z.rodzaj_drzwi ?? '', reguly: z.reguly ?? '' })
  const stanPoprzedni = useRef(z.stan)
  const zastepuje = z.zastepuje_id ? lista.find((x) => x.id === z.zastepuje_id) : undefined

  const load = useCallback(async () => {
    const [p, c] = await Promise.all([fetchCennikPozycje(z.id), fetchCennikCzesci(z.id)])
    if (p.error) pushToast(`Nie udało się pobrać wierszy: ${p.error.message}`, 'error')
    setPozycje(p.data)
    setCzesci(c.data)
    if (z.zastepuje_id) setPor((await cennikPorownanie(z.id)).data)
    setLoading(false)
  }, [z.id, z.zastepuje_id, pushToast])
  useEffect(() => {
    void load()
  }, [load])
  // w trakcie odczytu: postęp co 5 s (listę odświeża rodzic), po zakończeniu pełne przeładowanie
  useEffect(() => {
    if (z.stan === 'czyta') {
      const t = window.setInterval(async () => setCzesci((await fetchCennikCzesci(z.id)).data), 5000)
      return () => window.clearInterval(t)
    }
    if (stanPoprzedni.current === 'czyta') void load()
    stanPoprzedni.current = z.stan
  }, [z.stan, z.id, load])

  const akcja = async (nazwa: string, body: Record<string, unknown>, ok: string): Promise<boolean> => {
    setBusy(true)
    const r = await cennikAkcja(nazwa, { id: z.id, ...body })
    setBusy(false)
    if (r.error) {
      pushToast(r.error.message, 'error')
      return false
    }
    pushToast(ok, 'success')
    await onZmiana()
    return true
  }
  const onZatwierdz = async () => {
    const sprawdz = pozycje.filter((p) => p.do_sprawdzenia).length
    const tekst = `Zatwierdzić cennik „${z.nazwa}”${z.edycja ? ` (${z.edycja})` : ''}? Nowe oferty zaczną liczyć z niego ceny.`
      + (zastepuje ? ` Poprzednia edycja „${zastepuje.nazwa}${zastepuje.edycja ? ` (${zastepuje.edycja})` : ''}” przejdzie do archiwum.` : '')
      + (sprawdz ? ` ${sprawdz} wierszy jest oznaczonych „do sprawdzenia” — oferty ich nie użyją, dopóki nie zdejmiesz oznaczenia.` : '')
    if (!(await appConfirm(tekst, { title: 'Zatwierdź cennik', confirmLabel: 'Zatwierdź' }))) return
    await akcja('zatwierdz', {}, 'Cennik zatwierdzony — jest w użyciu')
  }
  const onUsun = async () => {
    if (!(await appConfirm(`Usunąć cennik „${z.nazwa}”${z.edycja ? ` (${z.edycja})` : ''} razem z ${pozycje.length} wierszami i plikami? Tego nie da się cofnąć.`, { title: 'Usuń cennik', confirmLabel: 'Usuń' }))) return
    if (await akcja('usun', {}, 'Cennik usunięty')) onBack()
  }
  const onZapiszMeta = () => akcja('ustaw', { nazwa: meta.nazwa, edycja: meta.edycja, rodzaj_drzwi: meta.rodzaj_drzwi || null, reguly: meta.reguly }, 'Zapisano')
  const onOryginal = async () => {
    if (!z.plik) return
    const r = await signedUrlDokument(z.plik)
    if (r.data) openExternalUrl(r.data)
    else pushToast(r.error?.message ?? 'Nie udało się otworzyć pliku', 'error')
  }

  const zapiszPozycje = async (id: number | null, pola: Partial<CrmCennikPozycja>): Promise<boolean> => {
    setBusy(true)
    const r = await cennikAkcja<{ pozycja: CrmCennikPozycja }>('pozycja', { zrodlo_id: z.id, ...(id ? { id } : {}), pola })
    setBusy(false)
    if (r.error || !r.data?.pozycja) {
      pushToast(r.error?.message ?? 'Nie zapisano wiersza', 'error')
      return false
    }
    const p = { ...r.data.pozycja, netto: r.data.pozycja.netto == null ? null : Number(r.data.pozycja.netto), brutto: r.data.pozycja.brutto == null ? null : Number(r.data.pozycja.brutto) }
    setPozycje((lst) => (id ? lst.map((x) => (x.id === id ? p : x)) : [p, ...lst]))
    return true
  }
  const usunPozycje = async (p: CrmCennikPozycja) => {
    if (!(await appConfirm(`Usunąć wiersz „${opisWiersza(p)}”?`, { title: 'Usuń wiersz', confirmLabel: 'Usuń' }))) return
    setBusy(true)
    const r = await cennikAkcja('usun_pozycje', { ids: [p.id] })
    setBusy(false)
    if (r.error) return pushToast(r.error.message, 'error')
    setPozycje((lst) => lst.filter((x) => x.id !== p.id))
    setEdytowany(null)
  }

  const nSprawdz = pozycje.filter((p) => p.do_sprawdzenia).length
  const kategorie = [...new Set(pozycje.map((p) => p.kategoria))]
  const q = szukaj.trim().toLowerCase()
  const widoczne = pozycje.filter((p) =>
    (filtr === 'wszystkie' || (filtr === 'sprawdz' ? p.do_sprawdzenia : p.kategoria === filtr))
    && (!q || [p.symbol, p.okleina, p.kolor, p.wariant, p.dostepnosc, p.uwaga].some((x) => x?.toLowerCase().includes(q))))
  const gotowe = czesci.filter((c) => c.stan === 'gotowe').length
  const bledne = czesci.filter((c) => c.stan === 'blad')
  const edycjaMozliwa = z.stan !== 'czyta'

  return (
    <div className="crm-ust-section">
      <div>
        <button type="button" className="crm-link" onClick={onBack}>← Wszystkie cenniki</button>
      </div>
      <section className="crm-box crm-ust-group">
        <div className="crm-screen-head">
          <div className="crm-screen-title">
            <h4>{z.producent} — {z.nazwa}{z.edycja ? ` (${z.edycja})` : ''}</h4>
            <div className="crm-screen-sub">
              <span className={`crm-status ${STAN[z.stan]?.cls ?? ''}`}>{STAN[z.stan]?.label ?? z.stan}</span>
              {' '}Wgrany {data(z.created_at)}{z.zatwierdzono ? `, zatwierdzony ${data(z.zatwierdzono)}` : ''}
              {z.plik_nazwa ? <> · {z.plik ? <button type="button" className="crm-link" onClick={() => void onOryginal()}>{z.plik_nazwa}</button> : z.plik_nazwa}</> : null}
              {z.koszt_ai_usd > 0 ? ` · odczyt ${z.koszt_ai_usd.toFixed(2)} USD` : ''}
              {zastepuje ? ` · zastępuje: ${zastepuje.nazwa}${zastepuje.edycja ? ` (${zastepuje.edycja})` : ''}` : ''}
            </div>
          </div>
          <div className="crm-poczta-actions crm-poczta-actions--head">
            {z.stan === 'do_zatwierdzenia' && <button type="button" className="btn btn-sm btn-primary" disabled={busy || !pozycje.length} onClick={() => void onZatwierdz()}>Zatwierdź</button>}
            {z.stan === 'gotowy' && (
              <button type="button" className="btn btn-sm btn-secondary" disabled={busy}
                onClick={async () => { if (await appConfirm(`Wyłączyć cennik „${z.nazwa}”? Nowe oferty przestaną z niego liczyć ceny (wróci do archiwum, można go włączyć ponownie).`, { title: 'Wyłącz cennik', confirmLabel: 'Wyłącz' })) void akcja('ustaw', { stan: 'archiwum' }, 'Cennik wyłączony') }}>
                Wyłącz
              </button>
            )}
            {z.stan === 'archiwum' && <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => void akcja('ustaw', { stan: 'gotowy' }, 'Cennik znów w użyciu')}>Włącz ponownie</button>}
            {z.stan !== 'gotowy' && z.stan !== 'czyta' && <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => void onUsun()}>Usuń</button>}
          </div>
        </div>

        {z.stan === 'czyta' && (
          <div className="crm-cennik-postep">
            <div>Program czyta cennik: <b>{gotowe}</b> z {czesci.length || z.postep.czesci || '?'} {czesci.some((c) => c.opis.startsWith('str.')) ? 'stron' : 'części'}
              {bledne.length ? `, ${bledne.length} z błędem` : ''}. Możesz zamknąć to okno — odczyt idzie dalej.</div>
            <div className="crm-cennik-pasek"><span style={{ width: `${czesci.length ? Math.round((gotowe / czesci.length) * 100) : 0}%` }} /></div>
          </div>
        )}
        {z.stan !== 'czyta' && bledne.length > 0 && (
          <div className="crm-box crm-box--bad">
            <b>Nie odczytano {bledne.length} {bledne.length === 1 ? 'części' : 'części'}:</b>
            <ul>{bledne.slice(0, 10).map((c) => <li key={c.id}>{c.opis}: {c.blad}</li>)}</ul>
            {(z.stan === 'do_zatwierdzenia' || z.stan === 'blad') && (
              <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => void akcja('ponow', {}, 'Czytam ponownie części z błędem')}>Czytaj ponownie</button>
            )}
          </div>
        )}
        {czesci.some((c) => c.stan === 'gotowe' && c.blad) && (
          <details className="crm-cennik-uwagi">
            <summary>Uwagi z odczytu ({czesci.filter((c) => c.stan === 'gotowe' && c.blad).length})</summary>
            <ul>{czesci.filter((c) => c.stan === 'gotowe' && c.blad).map((c) => <li key={c.id}>{c.opis}: {c.blad?.replace(/^Uwaga AI:\s*/, '')}</li>)}</ul>
          </details>
        )}

        {z.stan !== 'czyta' && (
          <div className="crm-kafle">
            <div className="crm-kafel"><span>Wierszy</span><b>{pozycje.length}</b></div>
            <div className="crm-kafel"><span>Do sprawdzenia</span><b>{nSprawdz}</b></div>
            {por?.jest_poprzednia ? (
              <>
                <div className="crm-kafel"><span>Nowe / zniknęły (wobec poprzedniej)</span><b>+{por.nowe ?? 0} / −{por.usuniete ?? 0}</b></div>
                <div className="crm-kafel"><span>Zmiana cen ({por.zmienione ?? 0} z {por.wspolne ?? 0})</span><b>{por.srednia_zmiana_proc == null ? '—' : `${por.srednia_zmiana_proc > 0 ? '+' : ''}${por.srednia_zmiana_proc}% średnio`}</b></div>
              </>
            ) : (
              <div className="crm-kafel"><span>Porównanie</span><b>nowy cennik</b></div>
            )}
          </div>
        )}
        {por?.jest_poprzednia && z.stan !== 'czyta' && (por.najwieksze?.length || por.przyklady_usunietych?.length || por.przyklady_nowych?.length) ? (
          <details className="crm-cennik-uwagi">
            <summary>Porównanie z poprzednią edycją — szczegóły</summary>
            {!!por.najwieksze?.length && (
              <>
                <h5>Największe zmiany cen</h5>
                <table className="crm-tab-tabela">
                  <thead><tr><th>Pozycja</th><th className="num">Było</th><th className="num">Jest</th><th className="num">Zmiana</th></tr></thead>
                  <tbody>{por.najwieksze.map((x, i) => (
                    <tr key={i}><td>{katLabel(x.kategoria)}: {opisWiersza(x)}</td><td className="num">{zl(x.bylo)}</td><td className="num">{zl(x.jest)}</td><td className="num">{x.proc > 0 ? '+' : ''}{x.proc}%</td></tr>
                  ))}</tbody>
                </table>
              </>
            )}
            {!!por.przyklady_usunietych?.length && (
              <>
                <h5>Zniknęły (np.) — może inaczej nazwane w nowej edycji</h5>
                <ul>{por.przyklady_usunietych.map((x, i) => <li key={i}>{katLabel(x.kategoria)}: {opisWiersza(x)} — {zl(x.netto)} zł</li>)}</ul>
              </>
            )}
            {!!por.przyklady_nowych?.length && (
              <>
                <h5>Nowe (np.)</h5>
                <ul>{por.przyklady_nowych.map((x, i) => <li key={i}>{katLabel(x.kategoria)}: {opisWiersza(x)} — {zl(x.netto)} zł</li>)}</ul>
              </>
            )}
          </details>
        ) : null}
      </section>

      <section className="crm-box crm-pf">
        <h5>Opis i reguły producenta</h5>
        <div className="crm-pf-grid">
          <label className="crm-pf-field">
            <span className="crm-pf-label">Nazwa cennika</span>
            <input type="text" value={meta.nazwa} disabled={busy} onChange={(e) => setMeta({ ...meta, nazwa: e.target.value })} />
          </label>
          <label className="crm-pf-field crm-pf-field--short">
            <span className="crm-pf-label">Edycja</span>
            <input type="text" value={meta.edycja} disabled={busy} onChange={(e) => setMeta({ ...meta, edycja: e.target.value })} />
          </label>
          <label className="crm-pf-field crm-pf-field--short">
            <span className="crm-pf-label">Drzwi</span>
            <select value={meta.rodzaj_drzwi} disabled={busy} onChange={(e) => setMeta({ ...meta, rodzaj_drzwi: e.target.value as typeof meta.rodzaj_drzwi })}>
              <option value="">wszystkie</option>
              <option value="wewnetrzne">wewnętrzne</option>
              <option value="zewnetrzne">zewnętrzne</option>
            </select>
          </label>
          <label className="crm-pf-field crm-pf-field--wide">
            <span className="crm-pf-label">Reguły producenta — program bierze je pod uwagę przy dobieraniu wierszy do oferty</span>
            <textarea rows={6} value={meta.reguly} disabled={busy} onChange={(e) => setMeta({ ...meta, reguly: e.target.value })} placeholder="Jedna reguła w linii" />
          </label>
        </div>
        <div className="crm-poczta-actions">
          <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void onZapiszMeta()}>Zapisz</button>
        </div>
      </section>

      <section className="crm-box crm-ust-group">
        <div className="crm-screen-head">
          <div className="crm-screen-title">
            <h4>Wiersze ({widoczne.length}{widoczne.length !== pozycje.length ? ` z ${pozycje.length}` : ''})</h4>
            <div className="crm-screen-sub">Wiersze „do sprawdzenia” oferty pomijają — popraw je albo zdejmij oznaczenie.</div>
          </div>
          {edycjaMozliwa && <button type="button" className="btn btn-sm btn-secondary" disabled={busy || edytowany != null} onClick={() => setEdytowany('nowy')}>Dodaj wiersz</button>}
        </div>
        {loading ? <Spinner center label="Ładowanie wierszy…" /> : (
          <>
            <div className="crm-cennik-filtry">
              <div className="crm-seg">
                <button type="button" className={`crm-seg-btn${filtr === 'wszystkie' ? ' crm-seg-btn--on' : ''}`} onClick={() => { setFiltr('wszystkie'); setIle(200) }}>Wszystkie <span className="crm-seg-n">{pozycje.length}</span></button>
                <button type="button" className={`crm-seg-btn${filtr === 'sprawdz' ? ' crm-seg-btn--on' : ''}`} onClick={() => { setFiltr('sprawdz'); setIle(200) }}>Do sprawdzenia <span className="crm-seg-n">{nSprawdz}</span></button>
              </div>
              <select value={filtr === 'wszystkie' || filtr === 'sprawdz' ? '' : filtr} onChange={(e) => { setFiltr(e.target.value || 'wszystkie'); setIle(200) }}>
                <option value="">każda kategoria</option>
                {kategorie.map((k) => <option key={k} value={k}>{katLabel(k)}</option>)}
              </select>
              <input type="search" value={szukaj} placeholder="Szukaj (model, okleina, kolor…)" onChange={(e) => { setSzukaj(e.target.value); setIle(200) }} />
            </div>
            <table className="crm-tab-tabela crm-cennik-wiersze">
              <thead>
                <tr>
                  <th>Kategoria</th>
                  <th>Symbol / model</th>
                  <th>Okleina, kolor</th>
                  <th>Wariant, dostępność</th>
                  <th>Rozmiar / mur</th>
                  <th className="num">Netto</th>
                  <th className="num">Str.</th>
                  <th>Uwaga</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {edytowany === 'nowy' && (
                  <WierszEdycja p={null} busy={busy} onCancel={() => setEdytowany(null)}
                    onSave={async (pola) => { if (await zapiszPozycje(null, pola)) setEdytowany(null) }} />
                )}
                {widoczne.slice(0, ile).map((p) => edytowany === p.id ? (
                  <WierszEdycja key={p.id} p={p} busy={busy} onCancel={() => setEdytowany(null)} onDelete={() => void usunPozycje(p)}
                    onSave={async (pola) => { if (await zapiszPozycje(p.id, pola)) setEdytowany(null) }} />
                ) : (
                  <tr key={p.id} className={p.do_sprawdzenia ? 'crm-tab-brak' : undefined}>
                    <td>{katLabel(p.kategoria)}</td>
                    <td><b>{p.symbol}</b></td>
                    <td>{[p.okleina, p.kolor].filter(Boolean).join(', ') || '—'}</td>
                    <td>{[p.wariant, p.dostepnosc].filter(Boolean).join(', ') || '—'}</td>
                    <td>{[p.szerokosci, p.mur_od_mm ? `mur ${p.mur_od_mm}–${p.mur_do_mm ?? '?'} mm` : ''].filter(Boolean).join(', ') || '—'}</td>
                    <td className="num">{zl(p.netto)}</td>
                    <td className="num">{p.strona ?? ''}</td>
                    <td className="crm-cennik-uwaga">{p.uwaga ?? ''}</td>
                    <td className="crm-cennik-akcje">
                      {edycjaMozliwa && (
                        <>
                          {p.do_sprawdzenia && <button type="button" className="crm-link" disabled={busy} onClick={() => void zapiszPozycje(p.id, { do_sprawdzenia: false })} title="Wiersz jest dobry — oferty mogą go używać">Sprawdzone</button>}
                          <button type="button" className="crm-link" disabled={busy || edytowany != null} onClick={() => setEdytowany(p.id)}>Popraw</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {widoczne.length === 0 && <p className="crm-muted">{pozycje.length ? 'Nic nie pasuje do filtra.' : z.stan === 'czyta' ? 'Wiersze pojawią się po odczycie.' : 'Brak wierszy.'}</p>}
            {widoczne.length > ile && (
              <div className="crm-poczta-actions"><button type="button" className="btn btn-sm btn-secondary" onClick={() => setIle((n) => n + 300)}>Pokaż kolejne ({widoczne.length - ile})</button></div>
            )}
          </>
        )}
      </section>
    </div>
  )
}

function WierszEdycja({ p, busy, onSave, onCancel, onDelete }: {
  p: CrmCennikPozycja | null; busy: boolean; onSave: (pola: Partial<CrmCennikPozycja>) => void; onCancel: () => void; onDelete?: () => void
}) {
  const [f, setF] = useState({
    kategoria: p?.kategoria ?? 'skrzydlo', symbol: p?.symbol ?? '', okleina: p?.okleina ?? '', kolor: p?.kolor ?? '', wariant: p?.wariant ?? '',
    dostepnosc: p?.dostepnosc ?? '', szerokosci: p?.szerokosci ?? '', mur_od_mm: p?.mur_od_mm ? String(p.mur_od_mm) : '', mur_do_mm: p?.mur_do_mm ? String(p.mur_do_mm) : '',
    netto: p?.netto != null ? String(p.netto) : '', strona: p?.strona ? String(p.strona) : '', uwaga: p?.uwaga ?? '', do_sprawdzenia: p?.do_sprawdzenia ?? false,
  })
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }))
  const zapisz = () => {
    const netto = f.netto.trim() ? Number(f.netto.replace(/\s/g, '').replace(',', '.')) : null
    onSave({
      kategoria: f.kategoria, symbol: f.symbol, okleina: f.okleina, kolor: f.kolor, wariant: f.wariant, dostepnosc: f.dostepnosc, szerokosci: f.szerokosci,
      mur_od_mm: Number(f.mur_od_mm) || null, mur_do_mm: Number(f.mur_do_mm) || null, netto: netto != null && Number.isFinite(netto) ? netto : null,
      brutto: netto != null && Number.isFinite(netto) ? Math.round(netto * 123) / 100 : null, strona: Number(f.strona) || null, uwaga: f.uwaga, do_sprawdzenia: f.do_sprawdzenia,
    })
  }
  return (
    <tr className="crm-cennik-edycja">
      <td>
        <select value={f.kategoria} disabled={busy} onChange={(e) => set('kategoria', e.target.value)}>
          {KATEGORIE.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
      </td>
      <td><input type="text" value={f.symbol} disabled={busy} onChange={(e) => set('symbol', e.target.value)} placeholder="symbol / model" /></td>
      <td>
        <input type="text" value={f.okleina} disabled={busy} onChange={(e) => set('okleina', e.target.value)} placeholder="okleina" />
        <input type="text" value={f.kolor} disabled={busy} onChange={(e) => set('kolor', e.target.value)} placeholder="kolor" />
      </td>
      <td>
        <input type="text" value={f.wariant} disabled={busy} onChange={(e) => set('wariant', e.target.value)} placeholder="wariant" />
        <input type="text" value={f.dostepnosc} disabled={busy} onChange={(e) => set('dostepnosc', e.target.value)} placeholder="dostępność / system" />
      </td>
      <td>
        <input type="text" value={f.szerokosci} disabled={busy} onChange={(e) => set('szerokosci', e.target.value)} placeholder="szerokości" />
        <span className="crm-cennik-mur">
          <input type="text" inputMode="numeric" value={f.mur_od_mm} disabled={busy} onChange={(e) => set('mur_od_mm', e.target.value)} placeholder="mur od" />
          <input type="text" inputMode="numeric" value={f.mur_do_mm} disabled={busy} onChange={(e) => set('mur_do_mm', e.target.value)} placeholder="do mm" />
        </span>
      </td>
      <td className="num"><input type="text" inputMode="decimal" value={f.netto} disabled={busy} onChange={(e) => set('netto', e.target.value)} placeholder="netto zł" /></td>
      <td className="num"><input type="text" inputMode="numeric" value={f.strona} disabled={busy} onChange={(e) => set('strona', e.target.value)} /></td>
      <td>
        <input type="text" value={f.uwaga} disabled={busy} onChange={(e) => set('uwaga', e.target.value)} placeholder="uwaga" />
        <label className="crm-cennik-flaga"><input type="checkbox" checked={f.do_sprawdzenia} disabled={busy} onChange={(e) => set('do_sprawdzenia', e.target.checked)} /> do sprawdzenia</label>
      </td>
      <td className="crm-cennik-akcje">
        <button type="button" className="crm-link" disabled={busy || !f.symbol.trim()} onClick={zapisz}>Zapisz</button>
        <button type="button" className="crm-link" disabled={busy} onClick={onCancel}>Anuluj</button>
        {onDelete && <button type="button" className="crm-link" disabled={busy} onClick={onDelete}>Usuń</button>}
      </td>
    </tr>
  )
}
