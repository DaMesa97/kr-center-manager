// CRM Po Drzwi → Reklamacje (01.12, Tymek: „zaczynamy się w tym gubić”). Jedna lista spraw reklamacyjnych:
// z maili i rozmów (baza sama zakłada sprawę i przypina dalsze maile z wątku), ręcznie z karty klienta albo
// z maila („To reklamacja”). Karta sprawy: status, rodzaj, zamówienie, notatka, cała korespondencja.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CurrentUser, ToastVariant } from '../../types'
import type { CrmMail, CrmRozmowa } from '../../types/crm'
import {
  fetchKorespondencjaReklamacji,
  fetchReklamacja,
  fetchReklamacje,
  fetchReklamacjeLeada,
  fetchZamowienieReklamacji,
  fetchZamowieniaReklamacyjne,
  fetchZamowieniePierwotne,
  fetchZleceniaZamowienRekl,
  odswiezZamowieniaBl,
  utworzZamowienieReklamacyjne,
  nowaReklamacja,
  polaczReklamacje,
  przypnijKlientaReklamacji,
  szukajKlientow,
  zapiszReklamacje,
  type CrmError,
  type KlientDoWyboru,
  type ReklamacjaZmiana,
  type ZamowienieReklamacyjne,
  type ZamowieniePierwotne,
  type ZlecenieZamowieniaRekl,
} from '../../hooks/useCrm'
import {
  REKLAMACJA_RODZAJ,
  REKLAMACJA_STATUS,
  REKLAMACJA_STATUSY,
  REKLAMACJA_WYNIK,
  dniReklamacji,
  doPrzypisania,
  klientReklamacji,
  numerReklamacji,
  pasujeReklamacja,
  podobneReklamacje,
  szukajReklamacji,
  wymagaReakcji,
  type CrmReklamacja,
  type ReklamacjaFiltr,
  type ReklamacjaRodzaj,
  type ReklamacjaStatus,
  type ReklamacjaWynik,
} from '../../lib/crmReklamacje'
import { BL_PANEL_URL, BL_STATUS_PACZKI } from '../../lib/crmZamowienia'
import { openExternalUrl } from '../../hooks/useAluOrders'
import { fmtDateTime } from '../../lib/crmFormat'
import { supabase } from '../../supabaseClient'
import { appConfirm } from '../../lib/appDialogs'
import DataTable, { type DataTableColumn } from '../DataTable'
import Spinner from '../Spinner'
import CrmKorespondencja from './CrmKorespondencja'
import { useCrmActive, useOnCrmReshow } from './crmActive'

type PushToast = (message: string, variant: ToastVariant) => void

const fmtDate = (iso: string | null | undefined): string => {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' })
}
const ZRODLO: Record<string, string> = { mail: 'z maila', telefon: 'z rozmowy', reczna: 'dodana ręcznie' }

/** Zmiany w crm.reklamacje na żywo (nowy mail w sprawie podbija ostatnią aktywność → lista się odświeża). */
function useReklamacjeRealtime(fn: () => void, filter?: string) {
  const cb = useRef(fn)
  cb.current = fn
  const visible = useCrmActive()
  useEffect(() => {
    if (!visible) return
    let timer: number | null = null
    const ch = supabase.channel(`crm-rekl:${Math.random().toString(36).slice(2, 10)}`)
    ch.on('postgres_changes', { event: '*', schema: 'crm', table: 'reklamacje', ...(filter ? { filter } : {}) }, () => {
      if (timer != null) window.clearTimeout(timer)
      timer = window.setTimeout(() => cb.current(), 400)
    })
    ch.subscribe()
    return () => {
      if (timer != null) window.clearTimeout(timer)
      void supabase.removeChannel(ch)
    }
  }, [filter, visible])
}

function StatusReklamacji({ status }: { status: ReklamacjaStatus }) {
  const s = REKLAMACJA_STATUS[status]
  return <span className={`crm-status ${s?.cls ?? 'crm-status--muted'}`} title={s?.hint}>{s?.label ?? status}</span>
}

// ---------------------------------------------------------------- lista

const FILTRY: Array<{ id: ReklamacjaFiltr; label: string }> = [
  { id: 'reakcja', label: 'Wymagają reakcji' },
  { id: 'otwarte', label: 'Otwarte' },
  { id: 'czeka_klient', label: 'Czeka na klienta' },
  { id: 'czeka_dostawca', label: 'Czeka na dostawcę' },
  { id: 'zamknieta', label: 'Zamknięte' },
  { id: 'wszystkie', label: 'Wszystkie' },
]

export default function CrmReklamacjeScreen({ onOpenReklamacja, onOpenLead }: {
  onOpenReklamacja: (id: string) => void
  onOpenLead: (id: string) => void
}) {
  const [rows, setRows] = useState<CrmReklamacja[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<CrmError | null>(null)
  const [filtr, setFiltr] = useState<ReklamacjaFiltr>('otwarte')
  const [rodzaj, setRodzaj] = useState<ReklamacjaRodzaj | ''>('')
  const [q, setQ] = useState('')

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    const r = await fetchReklamacje()
    setError(r.error)
    if (!r.error) setRows(r.data)
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])
  useOnCrmReshow(() => void load(true))
  useReklamacjeRealtime(() => void load(true))

  const teraz = useMemo(() => new Date(), [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  const liczniki = useMemo(() => {
    const m = {} as Record<ReklamacjaFiltr, number>
    for (const f of FILTRY) m[f.id] = rows.filter((r) => pasujeReklamacja(r, f.id, teraz)).length
    return m
  }, [rows, teraz])
  const widoczne = useMemo(
    () => rows.filter((r) => pasujeReklamacja(r, filtr, teraz) && (!rodzaj || r.rodzaj === rodzaj) && szukajReklamacji(r, q)),
    [rows, filtr, rodzaj, q, teraz],
  )

  const kolumny = useMemo<DataTableColumn<CrmReklamacja>[]>(() => [
    {
      key: 'nr', label: 'Sprawa', sortValue: (r) => r.numer,
      render: (r) => (
        <span className="crm-of-klient">
          <b className={doPrzypisania(r) ? 'crm-kl-late' : undefined}>{numerReklamacji(r)} · {klientReklamacji(r)}</b>
          <span className="crm-muted">{fmtDate(r.created_at)} · {ZRODLO[r.zrodlo] ?? r.zrodlo}{r.lead?.miejscowosc ? ` · ${r.lead.miejscowosc}` : ''}</span>
        </span>
      ),
    },
    {
      key: 'co', label: 'Czego dotyczy',
      render: (r) => (
        <span className="crm-of-klient crm-rek-co">
          <span className="crm-rek-rodzaj">{REKLAMACJA_RODZAJ[r.rodzaj] ?? r.rodzaj}{r.przewoznik ? ` · ${r.przewoznik}` : ''}{r.nr_zamowienia ? ` · zam. ${r.nr_zamowienia}` : r.bl_id ? ` · BL ${r.bl_id}` : ''}{r.nr_przesylki && r.nr_przesylki !== r.nr_zamowienia ? ` · przesyłka ${r.nr_przesylki}` : ''}</span>
          <span className="crm-muted crm-rek-opis" title={r.opis ?? undefined}>{r.opis || '—'}</span>
        </span>
      ),
    },
    {
      key: 'status', label: 'Status', sortValue: (r) => REKLAMACJA_STATUSY.indexOf(r.status),
      render: (r) => (
        <span className="crm-of-klient">
          <span><StatusReklamacji status={r.status} /></span>
          {r.status === 'zamknieta' && r.wynik
            ? <span className="crm-muted">{REKLAMACJA_WYNIK[r.wynik]}</span>
            : wymagaReakcji(r, teraz) && r.status !== 'nowa'
              ? <span className="crm-kl-late">{r.termin && r.termin <= teraz.toLocaleDateString('sv-SE') ? `termin ${fmtDate(r.termin)}` : 'bez ruchu od 2 dni'}</span>
              : r.termin ? <span className="crm-muted">przypomnij {fmtDate(r.termin)}</span> : null}
        </span>
      ),
    },
    {
      key: 'akt', label: 'Ostatnio', sortValue: (r) => r.ostatnia_aktywnosc_at,
      render: (r) => (
        <span className="crm-of-klient">
          <span>{fmtDateTime(r.ostatnia_aktywnosc_at)}</span>
          <span className="crm-muted">{r.status === 'zamknieta' ? `trwała ${dniReklamacji(r, teraz)} dni` : `${dniReklamacji(r, teraz)} dni od zgłoszenia`}</span>
        </span>
      ),
    },
    {
      key: 'klient', label: '',
      render: (r) => r.lead_id ? (
        <button type="button" className="crm-link" onClick={(e) => { e.stopPropagation(); onOpenLead(r.lead_id!) }} title="Karta klienta">klient</button>
      ) : null,
    },
  ], [teraz, onOpenLead])

  if (loading && rows.length === 0) return <Spinner center label="Ładowanie reklamacji…" />

  return (
    <div className="crm-screen crm-rek">
      <div className="crm-head">
        <div className="crm-head-tekst">
          <h2>Reklamacje</h2>
          <span className="crm-head-sub">
            Z maili i rozmów (system sam zakłada sprawę i dopina dalsze maile z wątku) · ręcznie z karty klienta albo z maila „To reklamacja”
          </span>
        </div>
      </div>
      {error && <section className="crm-box crm-box--bad">{error.message}</section>}

      <div className="crm-filtry">
        <div className="crm-seg" role="group" aria-label="Które reklamacje">
          {FILTRY.map((f) => (
            <button key={f.id} type="button" className={`crm-seg-btn${filtr === f.id ? ' crm-seg-btn--on' : ''}`} aria-pressed={filtr === f.id} onClick={() => setFiltr(f.id)}>
              {f.label} <span className="crm-seg-n">{liczniki[f.id]}</span>
            </button>
          ))}
        </div>
        <div className="crm-zam-filtry-prawe">
          <select value={rodzaj} onChange={(e) => setRodzaj(e.target.value as ReklamacjaRodzaj | '')} aria-label="Rodzaj reklamacji">
            <option value="">Każdy rodzaj</option>
            {(Object.keys(REKLAMACJA_RODZAJ) as ReklamacjaRodzaj[]).map((k) => <option key={k} value={k}>{REKLAMACJA_RODZAJ[k]}</option>)}
          </select>
          <input type="search" className="crm-zam-szukaj" placeholder="Szukaj: klient, R-12, nr zamówienia, opis" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Szukaj reklamacji" />
        </div>
      </div>

      <DataTable
        rows={widoczne}
        rowKey={(r) => r.id}
        columns={kolumny}
        className="crm-table"
        defaultSort={{ key: 'akt', dir: 'desc' }}
        onRowClick={(r) => onOpenReklamacja(r.id)}
        rowClassName={() => 'crm-row--clickable'}
        emptyText={rows.length === 0 ? 'Nie ma jeszcze żadnej reklamacji.' : 'Nic nie pasuje do filtra.'}
      />
    </div>
  )
}

// ---------------------------------------------------------------- karta sprawy

type Formularz = { opis: string; notatka: string; rodzaj: ReklamacjaRodzaj; nr_zamowienia: string; termin: string }
const doFormularza = (r: CrmReklamacja): Formularz => ({
  opis: r.opis ?? '',
  notatka: r.notatka ?? '',
  rodzaj: r.rodzaj,
  nr_zamowienia: r.nr_zamowienia ?? '',
  termin: r.termin ?? '',
})
const rozne = (a: Formularz, b: Formularz): boolean => (Object.keys(a) as Array<keyof Formularz>).some((k) => a[k] !== b[k])

export function CrmReklamacjaScreen({ id, currentUser, pushToast, onBack, onOpenLead, onOpenMail }: {
  id: string
  currentUser: CurrentUser | null
  pushToast: PushToast
  onBack: () => void
  onOpenLead: (id: string) => void
  onOpenMail: (id: string) => void
}) {
  const [r, setR] = useState<CrmReklamacja | null>(null)
  const [maile, setMaile] = useState<CrmMail[]>([])
  const [rozmowy, setRozmowy] = useState<CrmRozmowa[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<CrmError | null>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<Formularz | null>(null)
  const [zamykanie, setZamykanie] = useState<{ wynik: ReklamacjaWynik; notatka: string } | null>(null)
  const [zmianaKlienta, setZmianaKlienta] = useState(false)
  const [laczenie, setLaczenie] = useState(false)
  const userId = currentUser?.id ?? null
  const rRef = useRef<CrmReklamacja | null>(null)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    const [a, b] = await Promise.all([fetchReklamacja(id), fetchKorespondencjaReklamacji(id)])
    setError(a.error ?? b.error)
    // formularz w trakcie edycji (różny od tego, co było w bazie) zostaje; inaczej — świeże wartości z bazy
    const poprzednia = rRef.current
    setForm((f) => (f && poprzednia && rozne(f, doFormularza(poprzednia)) ? f : a.data ? doFormularza(a.data) : null))
    rRef.current = a.data
    setR(a.data)
    setMaile(b.data.maile)
    setRozmowy(b.data.rozmowy)
    setLoading(false)
  }, [id])
  useEffect(() => { void load() }, [load])
  useOnCrmReshow(() => void load(true))
  useReklamacjeRealtime(() => void load(true), `id=eq.${id}`)

  const zmienione = useMemo(() => !!r && !!form && rozne(form, doFormularza(r)), [r, form])

  const zapisz = async (zmiana: ReklamacjaZmiana, komunikat: string) => {
    if (!r) return false
    setBusy(true)
    const e = await zapiszReklamacje(r, zmiana, userId)
    setBusy(false)
    if (e) { pushToast(`Nie udało się zapisać: ${e.message}`, 'error'); return false }
    pushToast(komunikat, 'success')
    setForm(null)
    await load(true)
    return true
  }

  const zapiszFormularz = () => {
    if (!form) return
    void zapisz({
      opis: form.opis.trim() || null,
      notatka: form.notatka.trim() || null,
      rodzaj: form.rodzaj,
      nr_zamowienia: form.nr_zamowienia.trim() || null,
      termin: form.termin || null,
    }, 'Zapisano')
  }

  const ustawStatus = (status: ReklamacjaStatus) => {
    if (!r || status === r.status) return
    if (status === 'zamknieta') { setZamykanie({ wynik: 'uznana', notatka: form?.notatka ?? r.notatka ?? '' }); return }
    void zapisz({ status, ...(zmienione && form ? { notatka: form.notatka.trim() || null } : {}) }, `Status: ${REKLAMACJA_STATUS[status].label}`)
  }

  if (loading && !r) return <Spinner center label="Ładowanie reklamacji…" />
  if (error && !r) return <div className="crm-screen"><button type="button" className="btn btn-sm btn-secondary" onClick={onBack}>Wróć</button><section className="crm-box crm-box--bad">{error.message}</section></div>
  if (!r || !form) {
    return (
      <div className="crm-screen">
        <button type="button" className="btn btn-sm btn-secondary" onClick={onBack}>Wróć</button>
        <p className="no-results">Nie znaleziono reklamacji.</p>
      </div>
    )
  }

  const set = <K extends keyof Formularz>(k: K, v: Formularz[K]) => setForm((f) => (f ? { ...f, [k]: v } : f))

  return (
    <div className="crm-screen crm-rek-karta">
      <div className="crm-screen-head">
        <button type="button" className="btn btn-sm btn-secondary" onClick={onBack}>Wróć</button>
        <div className="crm-screen-title">
          <h3>Reklamacja {numerReklamacji(r)} · {klientReklamacji(r)}</h3>
          <div className="crm-screen-sub">
            <StatusReklamacji status={r.status} />
            {r.status === 'zamknieta' && r.wynik ? <> · {REKLAMACJA_WYNIK[r.wynik]}</> : null}
            {' · '}zgłoszona {fmtDate(r.created_at)} {ZRODLO[r.zrodlo] ?? ''}
            {' · '}{r.status === 'zamknieta' ? `zamknięta ${fmtDate(r.zamknieta_at)} (${dniReklamacji(r)} dni)` : `${dniReklamacji(r)} dni od zgłoszenia`}
          </div>
        </div>
      </div>

      <section className="crm-rek-statusy">
        <span className="crm-pf-label">Status</span>
        <div className="crm-seg" role="group" aria-label="Status reklamacji">
          {REKLAMACJA_STATUSY.map((s) => (
            <button key={s} type="button" className={`crm-seg-btn${r.status === s ? ' crm-seg-btn--on' : ''}`} aria-pressed={r.status === s} disabled={busy} onClick={() => ustawStatus(s)} title={REKLAMACJA_STATUS[s].hint}>
              {REKLAMACJA_STATUS[s].label}
            </button>
          ))}
        </div>
        {zamykanie && (
          <div className="crm-box crm-rek-zamknij" role="dialog" aria-label="Zamknięcie reklamacji">
            <b>Zamknąć reklamację {numerReklamacji(r)}?</b>
            <div className="crm-rek-wyniki" role="radiogroup" aria-label="Wynik">
              {(Object.keys(REKLAMACJA_WYNIK) as ReklamacjaWynik[]).map((w) => (
                <label key={w} className="crm-pf-field--check">
                  <input type="radio" name="rek-wynik" checked={zamykanie.wynik === w} onChange={() => setZamykanie({ ...zamykanie, wynik: w })} /> {REKLAMACJA_WYNIK[w]}
                </label>
              ))}
            </div>
            <label className="crm-pf-field">
              <span className="crm-pf-label">Jak załatwiona (zostaje w notatce)</span>
              <textarea className="crm-fix-textarea" rows={2} value={zamykanie.notatka} onChange={(e) => setZamykanie({ ...zamykanie, notatka: e.target.value })} placeholder="np. wysłaliśmy nową wkładkę 30/40 paczkomatem 2.12" />
            </label>
            <div className="crm-poczta-actions">
              <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void zapisz({ status: 'zamknieta', wynik: zamykanie.wynik, notatka: zamykanie.notatka.trim() || null }, 'Reklamacja zamknięta').then((ok) => ok && setZamykanie(null))}>
                {busy ? <Spinner inline size={14} /> : null} Zamknij sprawę
              </button>
              <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => setZamykanie(null)}>Anuluj</button>
            </div>
          </div>
        )}
      </section>

      <section className="crm-rek-polacz">
        {!laczenie
          ? <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => setLaczenie(true)} title="Dwie reklamacje to ta sama sprawa (np. mail i telefon od tej samej osoby)">Połącz z inną reklamacją…</button>
          : <PolaczReklamacje r={r} pushToast={pushToast} onAnuluj={() => setLaczenie(false)}
              onPolaczono={(celId) => { setLaczenie(false); if (celId === r.id) void load(true); else onBack() }} />}
      </section>

      <section className="crm-lead-grid crm-rek-grid">
        <div>
          <h4>Sprawa</h4>
          <label className="crm-pf-field">
            <span className="crm-pf-label">Co się stało</span>
            <textarea className="crm-fix-textarea" rows={3} value={form.opis} onChange={(e) => set('opis', e.target.value)} disabled={busy} />
          </label>
          <div className="crm-rek-pola">
            <label className="crm-pf-field">
              <span className="crm-pf-label">Rodzaj</span>
              <select value={form.rodzaj} onChange={(e) => set('rodzaj', e.target.value as ReklamacjaRodzaj)} disabled={busy}>
                {(Object.keys(REKLAMACJA_RODZAJ) as ReklamacjaRodzaj[]).map((k) => <option key={k} value={k}>{REKLAMACJA_RODZAJ[k]}</option>)}
              </select>
            </label>
            <label className="crm-pf-field">
              <span className="crm-pf-label">Nr zamówienia / umowy / przesyłki</span>
              <input type="text" value={form.nr_zamowienia} onChange={(e) => set('nr_zamowienia', e.target.value)} disabled={busy} />
            </label>
            <label className="crm-pf-field">
              <span className="crm-pf-label">Przypomnij (termin)</span>
              <input type="date" value={form.termin} onChange={(e) => set('termin', e.target.value)} disabled={busy} />
            </label>
          </div>
          <label className="crm-pf-field">
            <span className="crm-pf-label">Notatka: co ustalono, co zrobione</span>
            <textarea className="crm-fix-textarea" rows={3} value={form.notatka} onChange={(e) => set('notatka', e.target.value)} disabled={busy} placeholder="np. zgłoszone do DRE 2.12, czekamy na decyzję; klientowi obiecany kontakt do piątku" />
          </label>
          <div className="crm-poczta-actions">
            <button type="button" className="btn btn-sm btn-primary" disabled={busy || !zmienione} onClick={zapiszFormularz}>{busy ? <Spinner inline size={14} /> : null} Zapisz</button>
            {zmienione && <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => setForm(doFormularza(r))}>Cofnij zmiany</button>}
          </div>
        </div>
        <div>
          <h4>Klient i zamówienie</h4>
          <div className="crm-field">
            <span className="crm-field-label">Klient</span>
            <span>
              {r.lead_id
                ? <button type="button" className="crm-link" onClick={() => onOpenLead(r.lead_id!)}>{klientReklamacji(r)}</button>
                : <span className={doPrzypisania(r) ? 'crm-kl-late' : 'crm-muted'}>{doPrzypisania(r) ? 'do przypisania' : 'bez klienta'}</span>}
              {r.lead_id && !zmianaKlienta && <> {' '}<button type="button" className="crm-link" onClick={() => setZmianaKlienta(true)} disabled={busy}>zmień</button></>}
            </span>
          </div>
          {(!r.lead_id || zmianaKlienta) && (
            <WyborKlientaReklamacji r={r} userId={userId} pushToast={pushToast}
              onAnuluj={r.lead_id ? () => setZmianaKlienta(false) : undefined}
              onPrzypieto={() => { setZmianaKlienta(false); void load(true) }} />
          )}
          {r.przewoznik && <div className="crm-field"><span className="crm-field-label">Przewoźnik</span><span>{r.przewoznik}</span></div>}
          {r.nr_przesylki && <div className="crm-field"><span className="crm-field-label">Nr przesyłki</span><span className="crm-copy-value">{r.nr_przesylki}</span></div>}
          {r.lead?.telefon && <div className="crm-field"><span className="crm-field-label">Telefon</span><span className="crm-copy-value">{r.lead.telefon}</span></div>}
          {r.lead?.email && <div className="crm-field"><span className="crm-field-label">E-mail</span><span className="crm-copy-value">{r.lead.email}</span></div>}
          {r.lead?.miejscowosc && <div className="crm-field"><span className="crm-field-label">Miejscowość</span><span>{r.lead.miejscowosc}</span></div>}
          <div className="crm-field">
            <span className="crm-field-label">Zamówienie BL</span>
            <span>
              {r.bl_id
                ? <button type="button" className="crm-link" onClick={() => void openExternalUrl(BL_PANEL_URL(r.bl_id!))}>{r.bl_id} — otwórz w Baselinkerze</button>
                : <span className="crm-muted">nie znaleziono w zamówieniach sklepu{r.nr_zamowienia ? ` (nr ${r.nr_zamowienia})` : ''}</span>}
            </span>
          </div>
          <p className="crm-muted crm-rek-hint">
            Odpowiadaj klientowi ze swojej skrzynki w tym samym wątku — mail sam dopnie się tutaj. Odpowiedź klienta przy „Czeka na klienta” przestawi sprawę na „W toku”.
          </p>
        </div>
      </section>

      {r && <ZamowieniaReklamacyjne r={r} pushToast={pushToast} />}

      <section className="crm-karta">
        <div className="crm-karta-head">
          <h3>Korespondencja</h3>
          <span className="crm-muted">{maile.length} {maile.length === 1 ? 'mail' : maile.length >= 2 && maile.length <= 4 ? 'maile' : 'maili'}</span>
        </div>
        <CrmKorespondencja maile={maile} onOpenMail={onOpenMail} />
      </section>

      {rozmowy.length > 0 && (
        <section className="crm-karta">
          <div className="crm-karta-head"><h3>Rozmowy</h3></div>
          <ul className="crm-calls">
            {rozmowy.map((z) => (
              <li key={z.id} className="crm-call">
                <div className="crm-call-head">
                  <span>{fmtDateTime(z.data_rozmowy ?? z.created_at)}</span>
                  <span className="crm-muted">{z.kierunek === 'wychodzaca' ? 'dzwoniliśmy my' : 'dzwonił klient'}{z.czas_s ? ` · ${Math.round(z.czas_s / 60)} min` : ''}</span>
                </div>
                <p>{z.podsumowanie || <span className="crm-muted">bez podsumowania</span>}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- zamówienia reklamacyjne w BL

/**
 * 02.12 (Tymek): zamówienie za 0 zł w Baselinkerze z polem „Reklamacja” = numer sprawy dopina się tu samo (crm-bl-sync co 15 min).
 * Obieg prowadzi się statusami grupy „Reklamacje” w BL — tu podgląd i przycisk „Utwórz zamówienie w BL” (addOrder w tle).
 */
function ZamowieniaReklamacyjne({ r, pushToast }: { r: CrmReklamacja; pushToast: PushToast }) {
  const [lista, setLista] = useState<ZamowienieReklamacyjne[] | null>(null)
  const [zlecenia, setZlecenia] = useState<ZlecenieZamowieniaRekl[]>([])
  const [formularz, setFormularz] = useState(false)
  const [tik, setTik] = useState(0)
  const numer = numerReklamacji(r)

  useEffect(() => {
    let zywy = true
    void Promise.all([fetchZamowieniaReklamacyjne(r.id), fetchZleceniaZamowienRekl(r.id)]).then(([z, zl]) => {
      if (!zywy) return
      setLista(z)
      setZlecenia(zl)
    })
    return () => { zywy = false }
  }, [r.id, r.updated_at, tik])

  // zlecenie w toku (BL odpowiada kilka–kilkadziesiąt sekund) — odświeżanie co 3 s, aż się skończy
  const wToku = zlecenia.some((z) => z.status === 'oczekuje' || z.status === 'w_toku')
  useEffect(() => {
    if (!wToku) return
    const t = window.setInterval(() => setTik((x) => x + 1), 3000)
    return () => window.clearInterval(t)
  }, [wToku])

  if (lista == null) return null
  const ostatnie = zlecenia[0]
  return (
    <section className="crm-karta">
      <div className="crm-karta-head">
        <h3>Zamówienia reklamacyjne w Baselinkerze</h3>
        {!formularz && <button type="button" className="btn btn-sm btn-primary" disabled={wToku} onClick={() => setFormularz(true)}>Utwórz zamówienie w BL</button>}
      </div>
      {ostatnie && (ostatnie.status === 'oczekuje' || ostatnie.status === 'w_toku') && (
        <p className="crm-muted"><Spinner inline size={14} /> Zakładam zamówienie w Baselinkerze…</p>
      )}
      {ostatnie?.status === 'blad' && <p className="crm-text-bad">Nie udało się założyć zamówienia: {ostatnie.blad}</p>}
      {formularz && (
        <FormularzZamowieniaRekl r={r} pushToast={pushToast}
          onAnuluj={() => setFormularz(false)}
          onZlecono={() => { setFormularz(false); setTik((x) => x + 1) }} />
      )}
      {lista.length === 0
        ? !formularz && <p className="crm-muted">Brak. „Utwórz zamówienie w BL” założy zamówienie za 0 zł z adresem klienta z zamówienia pierwotnego, w statusie „Reklamacja” i z numerem <b>{numer}</b> — bez numerów RO i faktur.</p>
        : (
          <ul className="crm-k3-zam-lista">
            {lista.map((z) => {
              const p = (z.paczki ?? [])[0]
              return (
                <li key={z.bl_id} className="crm-k3-zam">
                  <button type="button" className="crm-link" onClick={() => void openExternalUrl(BL_PANEL_URL(z.bl_id))}>{z.bl_id}</button>
                  <span className="crm-status" style={z.kolor ? { background: z.kolor, color: '#fff' } : undefined}>{z.status ?? '—'}</span>
                  <span className="crm-muted">{z.pozycje.map((x) => x.nazwa + (x.ilosc > 1 ? ` ×${x.ilosc}` : '')).join(', ') || '—'}</span>
                  <span className="crm-muted">{p ? `przesyłka ${p.nr ?? ''}: ${p.zwrot ? 'zwrot' : BL_STATUS_PACZKI[Number(p.status)] ?? 'list gotowy'}` : z.paczka_nr ? `list ${z.paczka_nr}` : fmtDateTime(z.data_statusu ?? z.data_zlozenia)}</span>
                </li>
              )
            })}
          </ul>
        )}
    </section>
  )
}

type WierszPozycji = { klucz: string; nazwa: string; atrybuty: string | null; sku: string | null; order_product_id: number | null; ilosc: number; wybrana: boolean; wlasna: boolean }

/** Formularz: zamówienie pierwotne (nr BL) → pozycje do wysłania → zlecenie (rpc). Samo addOrder robi crm-bl-sync w tle. */
function FormularzZamowieniaRekl({ r, pushToast, onAnuluj, onZlecono }: {
  r: CrmReklamacja
  pushToast: PushToast
  onAnuluj: () => void
  onZlecono: () => void
}) {
  const [nrBl, setNrBl] = useState(r.bl_id ? String(r.bl_id) : '')
  const [zam, setZam] = useState<ZamowieniePierwotne | null>(null)
  const [wiersze, setWiersze] = useState<WierszPozycji[]>([])
  const [uwagi, setUwagi] = useState('')
  const [wczytuje, setWczytuje] = useState(false)
  const [busy, setBusy] = useState(false)
  const zywy = useRef(true)
  useEffect(() => {
    zywy.current = true
    return () => { zywy.current = false }
  }, [])

  const ustawZam = (z: ZamowieniePierwotne) => {
    setZam(z)
    setWiersze(z.pozycje.map((p, i) => ({
      klucz: `p${i}`, nazwa: p.nazwa, atrybuty: p.atrybuty ?? null, sku: p.sku ?? null, order_product_id: p.order_product_id ?? null,
      ilosc: Math.max(1, Number(p.ilosc) || 1), wybrana: false, wlasna: false,
    })))
  }

  /** Najpierw to, co już jest w CRM; zamówienie spoza okna synchronizacji (sprzed 1.11) dociąga się z BL — do ~20 s. */
  const wczytaj = async () => {
    const id = Number(nrBl.replace(/\D/g, ''))
    if (!id) { pushToast('Wpisz numer zamówienia z Baselinkera (8 cyfr).', 'error'); return }
    setWczytuje(true)
    setZam(null)
    const jest = await fetchZamowieniePierwotne(id)
    if (jest) { ustawZam(jest); setWczytuje(false); return }
    const e = await odswiezZamowieniaBl(id)
    if (e) { setWczytuje(false); pushToast(`Nie udało się pobrać zamówienia: ${e.message}`, 'error'); return }
    for (let i = 0; i < 10 && zywy.current; i++) {
      await new Promise((res) => window.setTimeout(res, 2000))
      const z = await fetchZamowieniePierwotne(id)
      if (z) {
        if (zywy.current) { ustawZam(z); setWczytuje(false) }
        return
      }
    }
    if (zywy.current) { setWczytuje(false); pushToast(`Nie znalazłem zamówienia ${id} w Baselinkerze (stare zamówienia z archiwum BL nie wracają).`, 'error') }
  }

  const zmien = (klucz: string, zmiana: Partial<WierszPozycji>) => setWiersze((ws) => ws.map((w) => (w.klucz === klucz ? { ...w, ...zmiana } : w)))
  const wybrane = wiersze.filter((w) => w.wybrana && w.nazwa.trim() && w.ilosc > 0)

  const utworz = async () => {
    if (!zam || wybrane.length === 0) return
    const ok = await appConfirm(
      `Założyć w Baselinkerze zamówienie reklamacyjne za 0 zł dla: ${zam.klient || zam.firma || 'klient'} (${[zam.adres, zam.miasto].filter(Boolean).join(', ')})?\n\n`
        + wybrane.map((w) => `• ${w.nazwa}${w.ilosc > 1 ? ` ×${w.ilosc}` : ''}`).join('\n')
        + `\n\nStatus „Reklamacja”, pole „Reklamacja” = ${numerReklamacji(r)}.`,
      { title: 'Zamówienie reklamacyjne w BL', confirmLabel: 'Utwórz w BL' },
    )
    if (!ok) return
    setBusy(true)
    const res = await utworzZamowienieReklamacyjne(r.id, zam.bl_id,
      wybrane.map((w) => ({ nazwa: w.nazwa.trim(), ilosc: w.ilosc, order_product_id: w.order_product_id, sku: w.sku, atrybuty: w.atrybuty })),
      uwagi.trim() || null)
    setBusy(false)
    if (res.error) { pushToast(`Nie udało się: ${res.error.message}`, 'error'); return }
    pushToast('Zakładam zamówienie w Baselinkerze — pojawi się tu za chwilę.', 'success')
    onZlecono()
  }

  return (
    <div className="crm-box crm-rek-zam-form">
      <div className="crm-rek-zam-wiersz">
        <label className="crm-pf-field">
          <span className="crm-pf-label">Zamówienie pierwotne (nr BL)</span>
          <input type="text" inputMode="numeric" value={nrBl} onChange={(e) => setNrBl(e.target.value)} placeholder="np. 55559961" disabled={wczytuje || busy}
            onKeyDown={(e) => { if (e.key === 'Enter') void wczytaj() }} />
        </label>
        <button type="button" className="btn btn-sm btn-secondary" disabled={wczytuje || busy || !nrBl.trim()} onClick={() => void wczytaj()}>{wczytuje ? 'Wczytuję…' : 'Wczytaj'}</button>
        <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={onAnuluj}>Anuluj</button>
      </div>
      {wczytuje && <p className="crm-muted"><Spinner inline size={14} /> Pobieram zamówienie z Baselinkera…</p>}
      {zam && (
        <>
          <p>
            Wysyłka do: <b>{zam.klient || zam.firma || '—'}</b>, {[zam.adres, [zam.kod, zam.miasto].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '—'}
            <span className="crm-muted"> · {[zam.telefon, zam.email].filter(Boolean).join(' · ')}{zam.dostawa_metoda ? ` · ${zam.dostawa_metoda}` : ''}</span>
          </p>
          <p className="crm-muted">Zaznacz, co wysyłamy (cena 0 zł). Adres zmienisz w BL po założeniu.</p>
          <ul className="crm-rek-zam-poz">
            {wiersze.map((w) => (
              <li key={w.klucz}>
                <label>
                  <input type="checkbox" checked={w.wybrana} disabled={busy} onChange={(e) => zmien(w.klucz, { wybrana: e.target.checked })} />
                  {w.wlasna
                    ? <input type="text" value={w.nazwa} placeholder="np. zawias, ościeżnica, klamka…" disabled={busy} onChange={(e) => zmien(w.klucz, { nazwa: e.target.value, wybrana: true })} aria-label="Nazwa pozycji" />
                    : <span title={w.atrybuty ?? undefined}>{w.nazwa}</span>}
                </label>
                <input type="number" min={1} value={w.ilosc} disabled={busy} onChange={(e) => zmien(w.klucz, { ilosc: Math.max(1, Math.round(Number(e.target.value) || 1)) })} aria-label="Ilość" className="crm-rek-zam-ilosc" />
              </li>
            ))}
          </ul>
          <button type="button" className="crm-link" disabled={busy}
            onClick={() => setWiersze((ws) => [...ws, { klucz: `w${Date.now()}`, nazwa: '', atrybuty: null, sku: null, order_product_id: null, ilosc: 1, wybrana: true, wlasna: true }])}>
            + inna pozycja (część, element)
          </button>
          <label className="crm-pf-field">
            <span className="crm-pf-label">Uwagi do zamówienia (w BL, krótko)</span>
            <input type="text" maxLength={120} value={uwagi} onChange={(e) => setUwagi(e.target.value)} placeholder="np. wymiana skrzydła — porysowane" disabled={busy} />
          </label>
          <div className="crm-rek-zam-wiersz">
            <button type="button" className="btn btn-sm btn-primary" disabled={busy || wybrane.length === 0} onClick={() => void utworz()}>
              {busy ? 'Zlecam…' : `Utwórz w BL (${wybrane.length} ${wybrane.length === 1 ? 'pozycja' : 'pozycje'})`}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- łączenie dwóch reklamacji

/** 01.12 (właściciel: R-7 i R-2 to ta sama sprawa): wybór drugiej otwartej reklamacji, która zostaje, i potwierdzenie. */
function PolaczReklamacje({ r, pushToast, onPolaczono, onAnuluj }: {
  r: CrmReklamacja
  pushToast: PushToast
  onPolaczono: (celId: string) => void
  onAnuluj: () => void
}) {
  const [lista, setLista] = useState<CrmReklamacja[] | null>(null)
  const [wybrana, setWybrana] = useState('')
  const [zostaje, setZostaje] = useState<'ta' | 'wybrana'>('ta')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let zywy = true
    void fetchReklamacje().then((res) => {
      if (!zywy) return
      if (res.error) pushToast(`Nie udało się wczytać reklamacji: ${res.error.message}`, 'error')
      setLista(res.data.filter((x) => x.id !== r.id && x.status !== 'zamknieta'))
    })
    return () => { zywy = false }
  }, [r.id, pushToast])

  const podobne = useMemo(() => (lista ? podobneReklamacje(r, lista) : []), [lista, r])
  const druga = lista?.find((x) => x.id === wybrana) ?? null
  const wybierz = (x: CrmReklamacja) => {
    setWybrana(x.id)
    setZostaje(x.numer < r.numer ? 'wybrana' : 'ta')   // domyślnie zostaje starsza sprawa
  }
  const cel = druga ? (zostaje === 'ta' ? r : druga) : null
  const zrodlo = druga ? (zostaje === 'ta' ? druga : r) : null
  const rozniKlienci = !!(cel?.lead_id && zrodlo?.lead_id && cel.lead_id !== zrodlo.lead_id)
  const etykieta = (x: CrmReklamacja) => `${numerReklamacji(x)} · ${klientReklamacji(x)} · ${REKLAMACJA_RODZAJ[x.rodzaj] ?? x.rodzaj}${x.nr_zamowienia ? ` · zam. ${x.nr_zamowienia}` : ''}`

  const polacz = async () => {
    if (!cel || !zrodlo) return
    setBusy(true)
    const e = await polaczReklamacje(cel.id, zrodlo.id)
    setBusy(false)
    if (e) { pushToast(`Nie udało się połączyć: ${e.message}`, 'error'); return }
    pushToast(`${numerReklamacji(zrodlo)} połączona z ${numerReklamacji(cel)}`, 'success')
    onPolaczono(cel.id)
  }

  return (
    <div className="crm-box" role="dialog" aria-label="Połącz reklamacje">
      <b>Połącz {numerReklamacji(r)} z inną reklamacją (ta sama sprawa)</b>
      {lista === null && <Spinner inline size={14} />}
      {podobne.length > 0 && (
        <div>
          <span className="crm-pf-label">Wygląda na tę samą sprawę</span>
          <ul className="crm-k3-zam-lista">
            {podobne.slice(0, 5).map(({ r: x, powod }) => (
              <li key={x.id} className="crm-k3-zam">
                <button type="button" className="crm-link" onClick={() => wybierz(x)} disabled={busy}>{etykieta(x)}</button>
                <span className="crm-muted">{powod}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {lista && (
        <label className="crm-pf-field">
          <span className="crm-pf-label">Druga reklamacja (otwarte)</span>
          <select value={wybrana} onChange={(e) => { const x = lista.find((y) => y.id === e.target.value); if (x) wybierz(x); else setWybrana('') }} disabled={busy}>
            <option value="">— wybierz —</option>
            {lista.map((x) => <option key={x.id} value={x.id}>{etykieta(x)}</option>)}
          </select>
        </label>
      )}
      {druga && cel && zrodlo && (
        <>
          <div className="crm-rek-wyniki" role="radiogroup" aria-label="Która zostaje">
            <span className="crm-pf-label">Zostaje:</span>
            <label className="crm-pf-field--check"><input type="radio" name="rek-zostaje" checked={zostaje === 'ta'} onChange={() => setZostaje('ta')} disabled={busy} /> {numerReklamacji(r)} (ta)</label>
            <label className="crm-pf-field--check"><input type="radio" name="rek-zostaje" checked={zostaje === 'wybrana'} onChange={() => setZostaje('wybrana')} disabled={busy} /> {numerReklamacji(druga)}</label>
          </div>
          <p className="crm-muted">
            {numerReklamacji(zrodlo)} zniknie: jej maile i rozmowy przejdą do {numerReklamacji(cel)}, opis i notatka trafią do notatki.
            {rozniKlienci ? ` Klient „${klientReklamacji(zrodlo)}” zostanie połączony z klientem „${klientReklamacji(cel)}” (cała historia w jednym miejscu).` : ''}
            {' '}Tego nie da się cofnąć.
          </p>
        </>
      )}
      <div className="crm-poczta-actions">
        <button type="button" className="btn btn-sm btn-primary" disabled={busy || !cel} onClick={() => void polacz()}>{busy ? <Spinner inline size={14} /> : null} Połącz</button>
        <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={onAnuluj}>Anuluj</button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- wybór klienta (zgłoszenie od przewoźnika)

/**
 * 01.12: reklamacja od przewoźnika bez dopasowanego klienta (albo zmiana klienta). Podpowiedź: klient z zamówienia BL
 * przypiętego do sprawy; inaczej szukanie po nazwie / e-mailu / telefonie.
 */
function WyborKlientaReklamacji({ r, userId, pushToast, onPrzypieto, onAnuluj }: {
  r: CrmReklamacja
  userId: string | null
  pushToast: PushToast
  onPrzypieto: () => void
  onAnuluj?: () => void
}) {
  const [q, setQ] = useState('')
  const [wyniki, setWyniki] = useState<KlientDoWyboru[]>([])
  const [szukam, setSzukam] = useState(false)
  const [busy, setBusy] = useState(false)
  const [zam, setZam] = useState<{ klient: string | null; shop_order_id: string | null; lead_id: string | null } | null>(null)

  useEffect(() => {
    let zywy = true
    if (r.bl_id) void fetchZamowienieReklamacji(r.bl_id).then((z) => { if (zywy) setZam(z) })
    return () => { zywy = false }
  }, [r.bl_id])

  useEffect(() => {
    const fraza = q.trim()
    if (fraza.length < 2) { setWyniki([]); return }
    let zywy = true
    setSzukam(true)
    const t = window.setTimeout(() => {
      void szukajKlientow(fraza).then((res) => {
        if (!zywy) return
        setSzukam(false)
        if (res.error) pushToast(`Nie udało się wyszukać: ${res.error.message}`, 'error')
        else setWyniki(res.data)
      })
    }, 300)
    return () => { zywy = false; window.clearTimeout(t) }
  }, [q, pushToast])

  const przypnij = async (leadId: string, nazwa: string) => {
    setBusy(true)
    const e = await przypnijKlientaReklamacji(r, leadId, userId)
    setBusy(false)
    if (e) { pushToast(`Nie udało się przypiąć klienta: ${e.message}`, 'error'); return }
    pushToast(`Reklamacja ${numerReklamacji(r)} przypięta do: ${nazwa}`, 'success')
    onPrzypieto()
  }

  return (
    <div className="crm-box crm-rek-przypisz">
      {doPrzypisania(r) && (
        <p className="crm-muted">
          Zgłoszenie od przewoźnika {r.przewoznik} — system nie znalazł klienta po numerze przesyłki / zamówienia. Wskaż klienta, którego dotyczy przesyłka.
        </p>
      )}
      {zam && (zam.klient || zam.shop_order_id) && (
        <p>
          Zamówienie {zam.shop_order_id ?? r.bl_id}{zam.klient ? <> — odbiorca: <b>{zam.klient}</b></> : null}
          {zam.lead_id && zam.lead_id !== r.lead_id
            ? <> {' '}<button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void przypnij(zam.lead_id!, zam.klient ?? 'klient z zamówienia')}>Przypnij tego klienta</button></>
            : !zam.lead_id ? <span className="crm-muted"> (tego klienta nie ma jeszcze w CRM)</span> : null}
        </p>
      )}
      <label className="crm-pf-field">
        <span className="crm-pf-label">Szukaj klienta</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="nazwisko, e-mail albo telefon" disabled={busy} aria-label="Szukaj klienta do reklamacji" />
      </label>
      {szukam && <Spinner inline size={14} />}
      {wyniki.length > 0 && (
        <ul className="crm-k3-zam-lista">
          {wyniki.map((k) => (
            <li key={k.id} className="crm-k3-zam">
              <span>{k.nazwa || k.email || k.telefon || '—'}</span>
              <span className="crm-muted">{[k.email, k.telefon, k.miejscowosc].filter(Boolean).join(' · ')}</span>
              <button type="button" className="btn btn-sm btn-secondary" disabled={busy || k.id === r.lead_id} onClick={() => void przypnij(k.id, k.nazwa || k.email || k.telefon || 'klient')}>Przypnij</button>
            </li>
          ))}
        </ul>
      )}
      {!szukam && q.trim().length >= 2 && wyniki.length === 0 && <p className="crm-muted">Nie znaleziono klienta.</p>}
      {onAnuluj && <div className="crm-poczta-actions"><button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={onAnuluj}>Anuluj</button></div>}
    </div>
  )
}

// ---------------------------------------------------------------- karta klienta: sekcja „Reklamacje”

export function CrmReklamacjeKlienta({ leadId, pushToast, onOpenReklamacja }: {
  leadId: string
  pushToast: PushToast
  onOpenReklamacja: (id: string) => void
}) {
  const [rows, setRows] = useState<CrmReklamacja[]>([])
  const [form, setForm] = useState<{ opis: string; rodzaj: ReklamacjaRodzaj | ''; nr: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const r = await fetchReklamacjeLeada(leadId)
    if (!r.error) setRows(r.data)
  }, [leadId])
  useEffect(() => { void load() }, [load])
  useOnCrmReshow(() => void load())
  useReklamacjeRealtime(() => void load(), `lead_id=eq.${leadId}`)

  const dodaj = async () => {
    if (!form || !form.opis.trim()) return
    setBusy(true)
    const r = await nowaReklamacja(leadId, form.opis.trim(), form.rodzaj || null, form.nr.trim() || null)
    setBusy(false)
    if (r.error || !r.data) { pushToast(`Nie udało się dodać reklamacji: ${r.error?.message ?? '?'}`, 'error'); return }
    setForm(null)
    pushToast('Reklamacja dodana', 'success')
    onOpenReklamacja(r.data)
  }

  return (
    <section className="crm-karta crm-rek-klienta">
      <div className="crm-karta-head">
        <h3>Reklamacje</h3>
        {!form && <button type="button" className="btn btn-sm btn-secondary" onClick={() => setForm({ opis: '', rodzaj: '', nr: '' })}>Zgłoś reklamację</button>}
      </div>
      {rows.length === 0 && !form && <p className="crm-muted">Brak reklamacji.</p>}
      {rows.length > 0 && (
        <ul className="crm-k3-zam-lista">
          {rows.map((r) => (
            <li key={r.id} className="crm-k3-zam">
              <button type="button" className="crm-link" onClick={() => onOpenReklamacja(r.id)}>{numerReklamacji(r)}</button>
              <span className="crm-muted" title={r.opis ?? undefined}>{fmtDate(r.created_at)} · {REKLAMACJA_RODZAJ[r.rodzaj]}</span>
              <StatusReklamacji status={r.status} />
            </li>
          ))}
        </ul>
      )}
      {form && (
        <div className="crm-box">
          <label className="crm-pf-field">
            <span className="crm-pf-label">Co się stało</span>
            <textarea className="crm-fix-textarea" rows={2} value={form.opis} onChange={(e) => setForm({ ...form, opis: e.target.value })} disabled={busy} placeholder="np. klient dzwonił: porysowane skrzydło po dostawie" autoFocus />
          </label>
          <div className="crm-rek-pola">
            <label className="crm-pf-field">
              <span className="crm-pf-label">Rodzaj</span>
              <select value={form.rodzaj} onChange={(e) => setForm({ ...form, rodzaj: e.target.value as ReklamacjaRodzaj | '' })} disabled={busy}>
                <option value="">rozpoznaj z opisu</option>
                {(Object.keys(REKLAMACJA_RODZAJ) as ReklamacjaRodzaj[]).map((k) => <option key={k} value={k}>{REKLAMACJA_RODZAJ[k]}</option>)}
              </select>
            </label>
            <label className="crm-pf-field">
              <span className="crm-pf-label">Nr zamówienia (opcjonalnie)</span>
              <input type="text" value={form.nr} onChange={(e) => setForm({ ...form, nr: e.target.value })} disabled={busy} />
            </label>
          </div>
          <div className="crm-poczta-actions">
            <button type="button" className="btn btn-sm btn-primary" disabled={busy || !form.opis.trim()} onClick={() => void dodaj()}>{busy ? <Spinner inline size={14} /> : null} Dodaj reklamację</button>
            <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => setForm(null)}>Anuluj</button>
          </div>
        </div>
      )}
    </section>
  )
}
