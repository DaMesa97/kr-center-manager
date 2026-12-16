// =====================================================================
// Zakładka „CRM Po Drzwi” (pilot, brief drugiej sesji 14.11.2026, pkt 3, 6, 7).
// Ekrany: „Do zrobienia” (zadania = kolumny na leadzie: nastepna_akcja/akcja_opis/
// nastepny_krok) → lead (kontakt, rozmowy z Ringostatu, oferty) → oferta (blok
// „Sprawdź tylko to”, mail: Otwórz w poczcie / Kopiuj / Wysłane, Poprawka+Przelicz,
// dane techniczne, historia) oraz „Oferty” (lista wszystkich wersji).
// Widoczność zakładki pilnuje App (useCrmAccess). Frontend nie liczy nic sam:
// liczy funkcja crm-oferta po triggerze na status 'przelicz'; tu tylko odpytujemy
// co 10 s, póki coś jest w przeliczaniu.
// =====================================================================
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CrmActiveContext, useCrmActive, useOnCrmReshow } from './crmActive'
import { czytajSzkicNotatki, szkicDoPrzywrocenia, usunSzkicNotatki, zapiszSzkicNotatki } from '../../lib/crmSzkicNotatki'
import CrmFirmaPolaForm from './CrmFirmaPola'
import { FIRMA_PUSTA, firmaZLeada, type CrmFirmaPola } from '../../hooks/useCrm'
import { ZRODLO_FIRMY, adresFirmy, formatNip } from '../../lib/nip'
import './crm-v3.css'
import type { CurrentUser, Order, ToastVariant } from '../../types'
import {
  CRM_AKCJA,
  CRM_LEAD_STATUS,
  CRM_OFERTA_STATUS,
  CRM_ROZMOWA_STATUS,
  CRM_SPRAWA,
  CRM_SYSTEM_ERROR_PREFIX,
  zdarzenieLabel,
  CRM_DOSTAWA_LABEL,
  CRM_ZRODLO_LABEL,
  CRM_OFERTA_RODZAJ,
  CRM_RODZAJ_LOKALU,
  CRM_DOKUMENT_RODZAJ,
  CRM_DOKUMENT_STATUS,
  type CrmDokument,
  type CrmDokumentOdp,
  type CrmDuplikatLeada,
  CRM_KANAL,
  type CrmLead,
  type CrmMail,
  type CrmOferta,
  type CrmOfertaPozycja,
  type CrmRozbiciePozycja,
  type CrmRozmowa,
  type CrmSzkic, type CrmMailOfertyOdp,
  type CrmUsluga,
  type CrmZamknijZadanie,
  type CrmZdarzenie,
  type CrmZamowienieKlienta,
  CRM_SZKIC_RODZAJ,
} from '../../types/crm'
import {
  fetchBledyRozmow,
  fetchLead,
  fetchMaileLeada,
  fetchOferta,
  fetchOferty,
  fetchOfertyLeada,
  fetchProfileNames,
  fetchRozmowy,
  fetchZadania,
  fetchZdarzenia,
  markOfertaWyslana,
  requestOfertaPrzelicz,
  zapiszTabeleOferty,
  retryOfertaPrzelicz,
  zlecOferteWstrzymana,
  polaczLeady,
  odpowiedzIPolicz,
  zapiszNotatkeLeada,
  zlecOferteZNotatki,
  zlecOferteZNagrania,
  zamknijZadanie,
  updateLeadDane,
  deleteLead,
  deleteOferta,
  usunZadanie,
  edytujZadanie,
  signedUrlDokument,
  fetchDokumenty,
  fetchDuplikatyLeada,
  updateDokumentStatus,
  odstapOdUmowy,
  generujSzkic,
  type CrmError,
  type CrmZadanieRow,
  type CrmWynik,
  oznaczWynik,
  ustawOpiekuna,
  noweZamowienie,
  fetchZamowieniaKlienta,
  konfiguracjaPliki,
  napiszMailOferty,
  ustawWartoscKlienta,
  nazwijOferte,
  poprawUstaleniaIPolicz,
} from '../../hooks/useCrm'
import { supabase } from '../../supabaseClient'
import { appConfirm, appPrompt } from '../../lib/appDialogs'

/** runda 4: dozwolone zmiany statusu dokumentu CRM (podpisanej/anulowanej nie cofamy; „Wysłana” tylko dla umowy). */
function dozwoloneStatusyDokumentu(d: { status: string; rodzaj: string }): string[] {
  // runda 5: blokada (jak trigger w bazie) tylko dla umowy — kartę / protokół omyłkowo oznaczone da się poprawić
  if (d.rodzaj !== 'umowa') return ['blankiet', 'projekt', 'podpisana', 'anulowana'].filter((k) => k !== d.status)
  if (d.status === 'anulowana') return []
  // podpisanej nie anulujemy listą (trigger w bazie, migracja 233500) — D19: osobny przycisk „odstąpienie od umowy” z powodem
  if (d.status === 'podpisana') return []
  const wszystkie = d.rodzaj === 'umowa' ? ['projekt', 'wyslana', 'podpisana', 'anulowana'] : ['blankiet', 'projekt', 'podpisana', 'anulowana']
  return wszystkie.filter((k) => k !== d.status)
}
import { openExternalUrl } from '../../hooks/useAluOrders'
import CrmTelefon from './CrmTelefon'
import DataTable, { type DataTableColumn } from '../DataTable'
import Spinner from '../Spinner'
import CrmPocztaScreen from './CrmPocztaScreen'
import CrmPomocScreen from './CrmPomocScreen'
import CrmUstawieniaScreen from './CrmUstawieniaScreen'
import CrmNagrajNotatke, { type Nagranie } from './CrmNagrajNotatke'
import CrmKontaktyScreen from './CrmKontaktyScreen'
import CrmBezKlientaScreen from './CrmBezKlientaScreen'
import CrmStatystykiScreen from './CrmStatystykiScreen'
import CrmZamowieniaScreen from './CrmZamowieniaScreen'
import CrmKorespondencja from './CrmKorespondencja'
import CrmHistoria, { OpisRozwijany } from './CrmHistoria'
import { useOpiekunowie } from '../../hooks/useOpiekunowie'
import { imieOpiekuna, pasujeOpiekun, zapamietajFiltr, zapamietanyFiltr } from '../../lib/crmOpiekun'
import { ZADANIE_RODZAJE, ZADANIE_RODZAJ_KROTKO, terminZadania, zadaniePoCo, zadanieRodzaj, type ZadanieRodzaj } from '../../lib/crmZadania'
import { telHref, zadzwonDo } from '../../lib/crmTelefon'
import { etapyKlienta, zamowilBezMontazu } from '../../lib/crmKarta'

/** Kolor pigułki statusu klienta w nagłówku karty (v3) */
const LEAD_PILL: Record<string, string> = { nowy: '', oferta: 'crm-pill--blue', wygrany: 'crm-pill--ok', przegrany: '' }
import { ileOdm } from '../../utils/odmiana'
import { KROKI_OFERTY, brakCenOferty, brakCenOpis, brakDoboruOferty, krokOferty, prosbyOferty, pytaniaOferty, stanOferty, tekstOdpowiedzi, ustaleniaLista, waznoscOferty, wersjeOferty } from '../../lib/crmOferta'
import CrmZadanieDialog from './CrmZadanieDialog'
import CrmOfertaOficjalnaForm from './CrmOfertaOficjalnaForm'
import CrmOfertaTabela from './CrmOfertaTabela'
import { liczenieZ } from '../../../supabase/functions/crm-oferta-tabela/logika.ts'
import CrmDokumentForm, { type DokumentRodzaj } from './CrmDokumentForm'
import { PROTOKOL_ZABLOKOWANY, moznaOdstapicOdUmowy, ofertyDoUmowy as wybierzOfertyDoUmowy, powodOdstapienia, umowaZablokowanaPowod, umowyKlienta } from '../../lib/crmUmowa'
import CrmPolaczPanel from './CrmPolaczPanel'
import WynikPrzegranyForm from './CrmWynikPrzegranyForm'
import CrmMaileScreen, { CrmMailScreen } from './CrmMaileScreen'
import CrmReklamacjeScreen, { CrmReklamacjaScreen, CrmReklamacjeKlienta } from './CrmReklamacjeScreen'
import { liczNoweReklamacje } from '../../hooks/useCrm'
import { EtykietyRow, EtykietySlownikEditor, KanalBadge } from './CrmEtykiety'
import { ZADANIE_GRUPY, kwotaOferty, opisWyniku, ostatniaOferta, parseKwota, tytulOferty, wartoscKlienta, zadanieGrupa } from '../../lib/crmWynik'
import CrmNowyKlient from './CrmNowyKlient'
import { useEtykiety } from '../../hooks/useEtykiety'

/**
 * Tryb widoku (Tymek 14.11.2026): handlowiec ma dostać kolejkę „do zrobienia” z jednym
 * przyciskiem na pozycję, bez historii, wersji i danych diagnostycznych; właściciel
 * (superadmin) widzi wszystko, bo ocenia, gdzie system się myli.
 */
export type CrmMode = 'handlowiec' | 'pelny'

type Props = {
  currentUser: CurrentUser | null
  pushToast: (message: string, variant: ToastVariant) => void
  mode?: CrmMode
  /** 25.11: „otwórz zlecenie” z zakładki Zamówienia — przejście do zlecenia w zakładce kategorii */
  onOpenOrder?: (o: Order) => void
}

type Screen =
  | { kind: 'zadania' }
  | { kind: 'oferty' }
  | { kind: 'maile' }
  | { kind: 'poczta' }
  | { kind: 'pomoc' }
  | { kind: 'ustawienia' }
  | { kind: 'kontakty' }
  | { kind: 'bez_klienta' }
  | { kind: 'statystyki' }
  | { kind: 'zamowienia' }
  | { kind: 'reklamacje' }
  | { kind: 'reklamacja'; id: string }
  | { kind: 'oferta'; id: string }
  | { kind: 'lead'; id: string }
  | { kind: 'mail'; id: string }

/** co ile odpytywać bazę, gdy coś jest w przeliczaniu (brief pkt 7: 30–90 s na wynik) */
// brief pkt 19: zmiany przychodzą realtime (postgres_changes na crm.leady/oferty/zdarzenia); odpytywanie zostaje awaryjnie co 60 s
const POLL_MS = 60_000

// ---- pomocnicze ----

const fmtPln = (v: number | null | undefined): string =>
  v == null ? '—' : new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', maximumFractionDigits: 0 }).format(Number(v))

const fmtDateTime = (iso: string | null | undefined): string => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const fmtTime = (iso: string | null | undefined): string => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
}

const fmtDate = (iso: string | null | undefined): string => {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('pl-PL')
}

const todayIso = (): string => new Date().toLocaleDateString('sv-SE')

/** termin zadania: 'overdue' | 'today' | 'later' | null */
const terminState = (date: string | null | undefined): 'overdue' | 'today' | 'later' | null => {
  if (!date) return null
  const t = todayIso()
  return date < t ? 'overdue' : date === t ? 'today' : 'later'
}

const fmtDuration = (s: number | null | undefined): string => {
  if (s == null) return '—'
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${String(r).padStart(2, '0')}`
}

const asStrings = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).filter(Boolean) : []

const leadName = (lead: Partial<Pick<CrmLead, 'nazwa' | 'telefon' | 'email' | 'profil_social'>> | null | undefined): string =>
  (lead?.nazwa || lead?.telefon || lead?.email || lead?.profil_social || 'Klient bez nazwy').trim()

const isSystemError = (sprawdz: string[]): boolean => (sprawdz[0] ?? '').startsWith(CRM_SYSTEM_ERROR_PREFIX)

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* fallback niżej */
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

/** mailto: do domyślnego klienta poczty (Magda: Thunderbird) — adresat, temat i treść gotowe. */
const mailtoFor = (o: Pick<CrmOferta, 'mail_do' | 'mail_temat' | 'mail_tresc'>): string | null => {
  const to = (o.mail_do ?? '').trim()
  if (!to) return null
  const params = new URLSearchParams()
  if (o.mail_temat) params.set('subject', o.mail_temat)
  if (o.mail_tresc) params.set('body', o.mail_tresc)
  // URLSearchParams koduje spacje jako '+', a mailto chce %20
  const qs = params.toString().replace(/\+/g, '%20')
  return `mailto:${encodeURIComponent(to)}${qs ? `?${qs}` : ''}`
}

/** Link https:// w systemowej przeglądarce (Electron: shell:open-external; w przeglądarce: nowa karta). */
function ExtLink({ href, children, title }: { href: string; children: ReactNode; title?: string }) {
  return (
    <a
      href={href}
      className="crm-ext"
      title={title ?? href}
      onClick={(e) => {
        e.preventDefault()
        void openExternalUrl(href) // w dev/przeglądarce helper sam robi window.open
      }}
    >
      {children}
    </a>
  )
}

function StatusBadge({ status }: { status: string }) {
  const s = CRM_OFERTA_STATUS[status] ?? { label: status, cls: 'crm-status--muted' }
  return <span className={`crm-status ${s.cls}`}>{s.label}</span>
}

function AkcjaChip({ akcja, termin }: { akcja: string | null | undefined; termin?: string | null }) {
  if (!akcja) return null
  const a = CRM_AKCJA[akcja] ?? { label: akcja, icon: '•', hint: '' }
  const st = terminState(termin)
  return (
    <span className={`crm-akcja crm-akcja--${akcja}${st === 'overdue' ? ' crm-akcja--overdue' : ''}`} title={a.hint}>
      {a.label}
    </span>
  )
}

function KoszykBadge({ value, compact = false }: { value: boolean | null | undefined; compact?: boolean }) {
  if (value === true) return <span className="crm-koszyk crm-koszyk--ok" title="Sklep policzył to samo, co kalkulator">{compact ? '✓' : '✓ koszyk zgodny z kalkulatorem'}</span>
  if (value === false) return <span className="crm-koszyk crm-koszyk--bad" title="Suma koszyka w sklepie różni się od kalkulatora">{compact ? '✗' : '✗ koszyk NIEZGODNY z kalkulatorem — sprawdź cenę przed wysyłką'}</span>
  // null = nie udało się utworzyć linku do koszyka (brief drugiej sesji) — cena tylko z kalkulatora
  return <span className="crm-koszyk crm-koszyk--na" title="Nie udało się utworzyć koszyka w sklepie — cena pochodzi tylko z kalkulatora, bez potwierdzenia sklepu">{compact ? '?' : 'bez koszyka sklepu — cena tylko z kalkulatora, sprawdź ją uważniej'}</span>
}

function ErrorBox({ error }: { error: CrmError }) {
  return (
    <div className={`crm-error${error.kind === 'schema_not_exposed' ? ' crm-error--config' : ''}`} role="alert">
      {error.message}
    </div>
  )
}

function CopyRow({ label, value, multiline, onCopied }: { label: string; value: string | null | undefined; multiline?: boolean; onCopied: (ok: boolean, label: string) => void }) {
  const text = value ?? ''
  return (
    <div className={`crm-copy-row${multiline ? ' crm-copy-row--multi' : ''}`}>
      <div className="crm-copy-head">
        <span className="crm-copy-label">{label}</span>
        <button
          type="button"
          className="btn btn-sm btn-secondary"
          disabled={!text}
          onClick={() => void copyText(text).then((ok) => onCopied(ok, label))}
          title={`Skopiuj: ${label.toLowerCase()}`}
        >
          Kopiuj
        </button>
      </div>
      {multiline ? <pre className="crm-pre">{text || '—'}</pre> : <div className="crm-copy-value">{text || '—'}</div>}
    </div>
  )
}

function KeyValueTable({ data }: { data: Record<string, unknown> | null | undefined }) {
  const entries = Object.entries(data ?? {})
  if (entries.length === 0) return <span className="crm-muted">—</span>
  return (
    <table className="crm-kv">
      <tbody>
        {entries.map(([k, v]) => (
          <tr key={k}>
            <th>{k}</th>
            <td>{typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '—')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** odpytywanie co POLL_MS, gdy `active` (coś się liczy) */
function usePolling(active: boolean, fn: () => void) {
  // ekran ukryty w pamięci (CrmView) nie odpytuje bazy — dociągnie dane przy powrocie
  const visible = useCrmActive()
  useEffect(() => {
    if (!active || !visible) return
    const id = setInterval(fn, POLL_MS)
    return () => clearInterval(id)
  }, [active, visible, fn])
}

/** `dokumenty` (brief pkt 22, migracja crm_dokumenty_realtime) tylko na żądanie — gdy ekran poda dla niej filtr */
type CrmRtTable = 'leady' | 'oferty' | 'zdarzenia' | 'dokumenty'
type CrmRtRow = Record<string, unknown>

/**
 * Realtime (brief pkt 19): jedna subskrypcja na crm.leady/oferty/zdarzenia (RLS obowiązuje — widzimy to, co zwykle).
 * `onChange` dostaje tabelę i wiersz (new, przy DELETE old); ekran sam decyduje, czy go to dotyczy, i przeładowuje się
 * z opóźnieniem (debounce), bo jedno przeliczenie oferty to kilka UPDATE-ów pod rząd.
 */
function useCrmRealtime(
  onChange: (table: CrmRtTable, row: CrmRtRow) => void,
  /** filtry po stronie serwera per tabela (np. `lead_id=eq.<id>`); brak klucza = bez filtra; `null` = jeszcze nie subskrybuj */
  filters: Partial<Record<CrmRtTable, string>> | null = {},
) {
  const cb = useRef(onChange)
  cb.current = onChange
  const key = filters ? JSON.stringify(filters) : null
  useEffect(() => {
    if (key == null) return
    const f = JSON.parse(key) as Partial<Record<CrmRtTable, string>>
    const ch = supabase.channel(`crm:${Math.random().toString(36).slice(2, 10)}`)
    const tables: CrmRtTable[] = ['leady', 'oferty', 'zdarzenia', ...(f.dokumenty ? (['dokumenty'] as const) : [])]
    for (const table of tables) {
      ch.on('postgres_changes', { event: '*', schema: 'crm', table, ...(f[table] ? { filter: f[table] } : {}) }, (payload) => {
        const row = ((payload.new && Object.keys(payload.new).length > 0 ? payload.new : payload.old) ?? {}) as CrmRtRow
        cb.current(table, row)
      })
    }
    ch.subscribe()
    return () => {
      void supabase.removeChannel(ch)
    }
  }, [key])
}

/** przeładowanie zbiorcze: wiele zdarzeń realtime w krótkim czasie = jedno odświeżenie */
function useDebounced(fn: () => void, ms = 400) {
  const ref = useRef(fn)
  ref.current = fn
  const timer = useRef<number | null>(null)
  useEffect(() => () => { if (timer.current != null) window.clearTimeout(timer.current) }, [])
  return useCallback(() => {
    if (timer.current != null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      timer.current = null
      ref.current()
    }, ms)
  }, [ms])
}

// ---- DO ZROBIENIA (zadania na leadach) ----

function ZadaniaScreen({
  mode,
  currentUser,
  pushToast,
  onOpenLead,
  onOpenOferta,
}: {
  mode: CrmMode
  currentUser: CurrentUser | null
  pushToast: Props['pushToast']
  onOpenLead: (id: string) => void
  onOpenOferta: (id: string) => void
}) {
  const [rows, setRows] = useState<CrmZadanieRow[]>([])
  const [bledy, setBledy] = useState<Awaited<ReturnType<typeof fetchBledyRozmow>>['data']>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<CrmError | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // etykiety (brief pkt 12): słownik wspólny z kartą leada, filtr po jednej etykiecie (po stronie klienta — lista ≤ 300)
  const etyk = useEtykiety()
  const [etykietaFilter, setEtykietaFilter] = useState('')
  // v2 (20.11): filtr po rodzaju zadania — telefony / oferty / pomiary i montaże
  const [rodzajFilter, setRodzajFilter] = useState<ZadanieRodzaj | ''>('')
  // 03.12: opiekun — domyślnie „Moje” (moje + bez opiekuna)
  const [kogo, setKogo] = useState<'moje' | 'wszyscy'>(() => (zapamietanyFiltr('zadania', 'moje') === 'wszyscy' ? 'wszyscy' : 'moje'))
  const opiekunowie = useOpiekunowie()
  // walk-in (brief pkt 13.1): formularz „Dodaj klienta” nad listą
  const [nowyKlient, setNowyKlient] = useState(false)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    const { data, error: err } = await fetchZadania()
    setRows(data)
    setError(err)
    if (mode === 'pelny' && !err) setBledy((await fetchBledyRozmow()).data)
    setLoading(false)
  }, [mode])

  useEffect(() => {
    void load()
  }, [load])
  useOnCrmReshow(() => void load(true))

  const anyComputing = rows.some((r) => r.oferta?.status === 'przelicz')
  const silentReload = useCallback(() => void load(true), [load])
  usePolling(anyComputing, silentReload)
  // realtime: każda zmiana leada/oferty może zmienić kolejkę (zadanie, status, cena); zdarzenia pomijamy (lista ich nie pokazuje)
  const debouncedReload = useDebounced(silentReload)
  useCrmRealtime((table) => {
    if (table !== 'zdarzenia') debouncedReload()
  })

  // brief pkt 20: „Zrobione” pyta, co dalej — v3 (27.11): pytanie rozwija się pod wierszem, a nie nad listą (scroll gubił miejsce)
  const [zrobioneDla, setZrobioneDla] = useState<CrmZadanieRow | null>(null)
  // 03.12 (#173, Magda): „Nie realizujemy” — oferta niewykonalna / nie przystępujemy; formularz pod wierszem
  const [nieRealDla, setNieRealDla] = useState<CrmZadanieRow | null>(null)
  const otworzNieRealizujemy = (r: CrmZadanieRow) => {
    setZrobioneDla(null)
    setNieRealDla((cur) => (cur?.id === r.id ? null : r))
  }
  const confirmNieRealizujemy = async (notatka: string) => {
    if (!nieRealDla) return
    const r = nieRealDla
    setBusy(r.id)
    const err = await oznaczWynik(r.id, 'przegrany', { powod: 'nie_realizujemy', notatka, ofertaId: r.oferta?.id ?? null })
    setBusy(null)
    if (err) { pushToast(`Nie udało się zamknąć: ${err.message}`, 'error'); return }
    pushToast(`${leadName(r)}: nie realizujemy — zadanie i oferty zamknięte`, 'success')
    setNieRealDla(null)
    await load(true)
  }
  /** zadania sprzedażowe, przy których można odpuścić klienta */
  const nieRealMozna = (r: CrmZadanieRow) => r.nastepna_akcja === 'przygotuj_oferte' || r.nastepna_akcja === 'follow_up' || r.nastepna_akcja === 'dopytaj'
  const handleZrobione = (lead: CrmZadanieRow) => {
    if (!currentUser) return
    setZrobioneDla((cur) => (cur?.id === lead.id ? null : lead))
  }
  const confirmZrobione = async (z: CrmZamknijZadanie) => {
    if (!zrobioneDla) return
    setBusy(zrobioneDla.id)
    const err = await zamknijZadanie(zrobioneDla.id, z)
    setBusy(null)
    if (err) {
      pushToast(`Nie udało się zamknąć zadania: ${err.message}`, 'error')
      return
    }
    pushToast(z.nastepna_akcja ? `Zrobione — następne: ${CRM_AKCJA[z.nastepna_akcja]?.label ?? z.nastepna_akcja}` : 'Zadanie zrobione', 'success')
    setZrobioneDla(null)
    await load(true)
  }

  const overdue = rows.filter((r) => terminState(r.nastepny_krok) === 'overdue').length
  const today = rows.filter((r) => terminState(r.nastepny_krok) === 'today').length

  // v3 (makieta „Do zrobienia”, 27.11): dwie stałe kolumny przycisków po prawej — 1: główna akcja (Zadzwoń / Sprawdź ustalenia / Otwórz ofertę),
  // 2: „Zrobione” (przy „Oddzwoń” — „Zrobione ręcznie”, bo zadanie zamyka się samo po rozmowie z Ringostatu)
  const akcjeWiersza = (r: CrmZadanieRow): { a1: ReactNode; a2: ReactNode; notka?: string } => {
    const zrobione = (label = 'Zrobione', title?: string) => (
      <button type="button" className="btn btn-sm btn-secondary" disabled={busy === r.id} aria-expanded={zrobioneDla?.id === r.id} onClick={() => handleZrobione(r)} title={title}>
        {label}
      </button>
    )
    const zadzwon = telHref(r.telefon) ? (
      <button type="button" className="btn btn-sm btn-primary" onClick={() => void zadzwonDo(r.telefon, leadName(r))} title={`Zadzwoń: ${r.telefon} (Ringostat Smart Phone)`}>
        Zadzwoń
      </button>
    ) : null
    const nieReal = (
      <button type="button" className="btn btn-sm btn-secondary" disabled={busy === r.id} aria-expanded={nieRealDla?.id === r.id} onClick={() => otworzNieRealizujemy(r)} title="Oferta niewykonalna albo nie przystępujemy — zamknie zadanie i oferty, klient trafi do „Przegrany” (nie realizujemy)">
        Nie realizujemy
      </button>
    )
    if (r.nastepna_akcja === 'przygotuj_oferte') {
      if (r.oferta?.status === 'przelicz') {
        return { a1: <span className="crm-dz-liczy" title={r.oferta.liczenie_od ? `liczy się od ${fmtTime(r.oferta.liczenie_od)}` : 'czeka na przeliczenie'}>system liczy ofertę…</span>, a2: nieReal }
      }
      if (r.oferta?.status === 'wstrzymana') {
        return { a1: <button type="button" className="btn btn-sm btn-primary" onClick={() => onOpenOferta(r.oferta!.id)} title="Ustalenia z rozmowy / maila czekają na Twoją akceptację — dopiero wtedy system policzy ofertę">Sprawdź ustalenia</button>, a2: nieReal }
      }
      if (r.oferta) {
        return { a1: <button type="button" className="btn btn-sm btn-primary" onClick={() => onOpenOferta(r.oferta!.id)}>Otwórz ofertę</button>, a2: nieReal }
      }
      return { a1: <button type="button" className="btn btn-sm btn-secondary" onClick={() => onOpenLead(r.id)} title="Brak aktywnej oferty — zobacz klienta">Zobacz klienta</button>, a2: zrobione() }
    }
    if (r.nastepna_akcja === 'oddzwon') {
      return {
        a1: zadzwon,
        a2: zrobione('Zrobione ręcznie', 'Zamknie się samo po oddzwonieniu z Ringostatu. Użyj tylko, gdy dzwoniłeś z innego telefonu.'),
        notka: 'Zamknie się samo po rozmowie z Ringostatu.',
      }
    }
    if (zadanieRodzaj(r.nastepna_akcja) === 'wizyta') return { a1: null, a2: zrobione() }
    return { a1: zadzwon, a2: zrobione() }
  }

  /** Tytuł zadania: co zrobić (bez klienta — klient osobno, pogrubiony). */
  const coZrobic = (r: CrmZadanieRow): string =>
    r.nastepna_akcja === 'przygotuj_oferte' && r.oferta?.status === 'wstrzymana'
      ? 'Sprawdź ustalenia'
      : r.nastepna_akcja === 'przygotuj_oferte' && r.oferta?.status === 'przelicz'
        ? 'Oferta się liczy'
        : CRM_AKCJA[r.nastepna_akcja ?? '']?.label ?? 'Zadanie'

  // filtr po rodzaju (z licznikiem) + grupy Zaległe / Dziś / Później
  const poOpiekunie = rows.filter((r) => pasujeOpiekun(r.opiekun, kogo, currentUser?.id))
  const poEtykiecie = etykietaFilter ? poOpiekunie.filter((r) => (r.etykiety ?? []).includes(etykietaFilter)) : poOpiekunie
  const licznikRodzaju = new Map<ZadanieRodzaj, number>()
  for (const r of poEtykiecie) {
    const k = zadanieRodzaj(r.nastepna_akcja)
    licznikRodzaju.set(k, (licznikRodzaju.get(k) ?? 0) + 1)
  }
  const widoczne = rodzajFilter ? poEtykiecie.filter((r) => zadanieRodzaj(r.nastepna_akcja) === rodzajFilter) : poEtykiecie
  const dzisIso = todayIso()
  const grupy = ZADANIE_GRUPY.map((g) => ({ ...g, rows: widoczne.filter((r) => zadanieGrupa(r.nastepny_krok, dzisIso) === g.key) }))

  return (
    <div className="crm-dz">
      <div className="crm-head">
        <div className="crm-head-tekst">
          <h2>Do zrobienia</h2>
          <span className="crm-head-sub">
            {loading ? '…' : rows.length === 0 ? 'Nic do zrobienia — wszystko załatwione.' : (
              <>
                {ileOdm(rows.length, 'zadanie', 'zadania', 'zadań')}
                {overdue ? <> · <b className="crm-late">{overdue} zaległe</b></> : null}
                {today ? ` · ${today} na dziś` : ''}
              </>
            )}
          </span>
        </div>
        <div className="crm-head-akcje">
          <button type="button" className="btn btn-primary" onClick={() => setNowyKlient((v) => !v)} aria-expanded={nowyKlient} title="Klient, którego system nie złapał sam: wizyta, komórka, polecenie, Facebook">
            Dodaj klienta
          </button>
        </div>
      </div>
      {nowyKlient && (
        <CrmNowyKlient
          currentUser={currentUser}
          slownik={etyk.mapa}
          pushToast={pushToast}
          onCancel={() => setNowyKlient(false)}
          onCreated={(id) => {
            setNowyKlient(false)
            void load(true)
            onOpenLead(id)
          }}
          onOpenExisting={(id) => {
            setNowyKlient(false)
            onOpenLead(id)
          }}
        />
      )}
      <div className="crm-filtry">
        <div className="crm-seg" role="group" aria-label="Czyje zadania">
          {(['moje', 'wszyscy'] as const).map((k) => (
            <button key={k} type="button" className={`crm-seg-btn${kogo === k ? ' crm-seg-btn--on' : ''}`} aria-pressed={kogo === k}
              title={k === 'moje' ? 'Moi klienci i klienci bez opiekuna' : 'Zadania wszystkich'}
              onClick={() => { setKogo(k); zapamietajFiltr('zadania', k) }}>
              {k === 'moje' ? 'Moje' : 'Wszystkie'} <span className="crm-seg-n">{k === 'moje' ? rows.filter((r) => pasujeOpiekun(r.opiekun, 'moje', currentUser?.id)).length : rows.length}</span>
            </button>
          ))}
        </div>
        <div className="crm-seg" role="group" aria-label="Rodzaj zadania">
          <button type="button" className={`crm-seg-btn${!rodzajFilter ? ' crm-seg-btn--on' : ''}`} onClick={() => setRodzajFilter('')} aria-pressed={!rodzajFilter}>
            Wszystko <span className="crm-seg-n">{poEtykiecie.length}</span>
          </button>
          {ZADANIE_RODZAJE.map((k) => (
            <button key={k.key} type="button" className={`crm-seg-btn${rodzajFilter === k.key ? ' crm-seg-btn--on' : ''}`} onClick={() => setRodzajFilter(rodzajFilter === k.key ? '' : k.key)} aria-pressed={rodzajFilter === k.key}>
              {k.label} <span className="crm-seg-n">{licznikRodzaju.get(k.key) ?? 0}</span>
            </button>
          ))}
        </div>
        <label className="crm-filtr-etykieta">
          <span className="crm-muted">Etykieta</span>{' '}
          <select value={etykietaFilter} onChange={(e) => setEtykietaFilter(e.target.value)} title="Pokaż tylko zadania z etykietą">
            <option value="">Wszystkie</option>
            {etyk.lista.filter((e) => e.aktywna).map((e) => (
              <option key={e.slug} value={e.slug}>{e.nazwa}</option>
            ))}
          </select>
        </label>
      </div>
      {error && <ErrorBox error={error} />}
      {loading ? (
        <Spinner center label="Ładowanie zadań…" />
      ) : (
        <>
          {widoczne.length === 0 && (
            <p className="crm-muted crm-zad-pusto">{etykietaFilter || rodzajFilter ? 'Brak zadań dla tych filtrów.' : 'Nic do zrobienia — wszystkie zadania załatwione.'}</p>
          )}
          {grupy.filter((g) => g.rows.length > 0).map((g) => (
            <section key={g.key} className={`crm-dz-grupa crm-dz-grupa--${g.key}`} aria-label={g.label}>
              <h3>{g.label} <span className="crm-dz-n">{g.rows.length}</span></h3>
              {g.rows.map((r) => {
                const pelnyOpis = r.akcja_opis || CRM_AKCJA[r.nastepna_akcja ?? '']?.hint || ''
                const ak = akcjeWiersza(r)
                return (
                  <article key={r.id} className="crm-dz-wiersz">
                    <div className="crm-dz-row">
                      <span className="crm-dz-termin">{terminZadania(r.nastepny_krok, g.key)}</span>
                      <div className="crm-dz-tekst">
                        <span>
                          <span className="crm-dz-tytul">{coZrobic(r)}</span>
                          {' · '}
                          <button type="button" className="crm-dz-klient" onClick={() => onOpenLead(r.id)} title="Otwórz kartę klienta">{leadName(r)}</button>
                          {r.oferta?.nazwa ? <span className="crm-muted"> · {r.oferta.nazwa}</span> : null}
                          {kogo === 'wszyscy' && r.opiekun && r.opiekun !== currentUser?.id ? <span className="crm-muted" title="Opiekun klienta"> · {imieOpiekuna(opiekunowie, r.opiekun) ?? 'inny opiekun'}</span> : null}
                          {!r.opiekun ? <span className="crm-muted" title="Klient bez opiekuna — przypisz na karcie klienta"> · bez opiekuna</span> : null}
                        </span>
                        <span className="crm-dz-poco" title={pelnyOpis || undefined}>{zadaniePoCo(r.akcja_opis, CRM_AKCJA[r.nastepna_akcja ?? '']?.hint) || '—'}</span>
                      </div>
                      <span className="crm-dz-rodzaj">{ZADANIE_RODZAJ_KROTKO[zadanieRodzaj(r.nastepna_akcja)]}</span>
                      <div className="crm-dz-akcje">
                        <div className="crm-dz-akcja1">{ak.a1}</div>
                        <div className="crm-dz-akcja2">{ak.a2}</div>
                      </div>
                    </div>
                    {ak.notka && <div className="crm-dz-notka">{ak.notka}</div>}
                    {zrobioneDla?.id === r.id && (
                      <div className="crm-dz-dalej">
                        <CrmZadanieDialog key={r.id} klient={leadName(r)} biezaceZadanie={r.nastepna_akcja} busy={busy === r.id} onConfirm={confirmZrobione} onCancel={() => setZrobioneDla(null)}
                          onNieRealizujemy={nieRealMozna(r) ? () => otworzNieRealizujemy(r) : undefined} />
                      </div>
                    )}
                    {nieRealDla?.id === r.id && (
                      <div className="crm-dz-dalej">
                        <NieRealizujemyForm key={r.id} klient={leadName(r)} oferta={!!r.oferta} busy={busy === r.id} onConfirm={(n) => void confirmNieRealizujemy(n)} onCancel={() => setNieRealDla(null)} />
                      </div>
                    )}
                  </article>
                )
              })}
            </section>
          ))}
          {rows.length > 0 && <p className="crm-dz-stopka">Lista odświeża się sama. Klient bez zadania nie pojawia się tutaj — znajdziesz go w „Klientach”.</p>}
        </>
      )}
      {mode === 'pelny' && <EtykietySlownikEditor lista={etyk.lista} pushToast={pushToast} onChanged={etyk.reload} />}
      {mode === 'pelny' && bledy.length > 0 && (
        <section className="crm-syserrors">
          <h4>Błędy systemu ({bledy.length}) — rozmowy, których nie udało się przetworzyć</h4>
          <ul className="crm-syserrors-list">
            {bledy.map((r) => (
              <li key={r.id}>
                <span className="crm-call-when">{fmtDateTime(r.data_rozmowy ?? r.created_at)}</span>{' '}
                {r.lead ? (
                  <button type="button" className="crm-link" onClick={() => r.lead && onOpenLead(r.lead.id)}>{leadName(r.lead)}</button>
                ) : (
                  <span>{r.numer_dzwoniacego || 'numer nieznany'}</span>
                )}
                {' · '}
                <span className="crm-text-bad">{r.blad || 'brak opisu błędu'}</span>
                {r.proby ? <span className="crm-muted"> · prób: {r.proby}/6 (automat ponawia co 15 min)</span> : null}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/** 03.12: opiekun klienta na karcie — zwykłe pole wyboru; zmiana zapisuje się od razu (historia w bazie). */
function OpiekunWiersz({ lead, pushToast, onZmiana }: { lead: CrmLead; pushToast: Props['pushToast']; onZmiana: () => void }) {
  const lista = useOpiekunowie()
  const [busy, setBusy] = useState(false)
  const zmien = async (v: string) => {
    setBusy(true)
    const err = await ustawOpiekuna(lead.id, v || null)
    setBusy(false)
    if (err) { pushToast(`Nie udało się zmienić opiekuna: ${err.message}`, 'error'); return }
    pushToast(v ? `Opiekun: ${lista.find((u) => u.id === v)?.nazwa ?? ''}` : 'Klient bez opiekuna', 'success')
    onZmiana()
  }
  return (
    <div>
      <dt>Opiekun</dt>
      <dd>
        <select value={lead.opiekun ?? ''} disabled={busy} onChange={(e) => void zmien(e.target.value)} aria-label="Opiekun klienta">
          <option value="">— bez opiekuna —</option>
          {lista.map((u) => <option key={u.id} value={u.id}>{u.nazwa}</option>)}
          {lead.opiekun && !lista.some((u) => u.id === lead.opiekun) ? <option value={lead.opiekun}>(osoba bez dostępu do CRM)</option> : null}
        </select>
      </dd>
    </div>
  )
}

/** 03.12 (Tymek: „na karcie oferty brakuje historii korespondencji i rozmów z klientem … trzeba przeskakiwać między kartami”):
 *  maile (z treścią) i rozmowy klienta na karcie oferty; ładowane przy pierwszym rozwinięciu. */
function KorespondencjaKlienta({ leadId, onOpenMail }: { leadId: string; onOpenMail?: (id: string) => void }) {
  const [otwarte, setOtwarte] = useState(true)
  const [tab, setTab] = useState<'maile' | 'rozmowy'>('maile')
  const [maile, setMaile] = useState<CrmMail[] | null>(null)
  const [rozmowy, setRozmowy] = useState<CrmRozmowa[] | null>(null)
  useEffect(() => {
    if (!otwarte || maile) return
    let zywy = true
    void Promise.all([fetchMaileLeada(leadId, { zTrescia: true }), fetchRozmowy(leadId)]).then(([m, r]) => {
      if (!zywy) return
      setMaile(m.data)
      setRozmowy(r.data)
    })
    return () => { zywy = false }
  }, [leadId, otwarte, maile])
  return (
    <section className="crm-karta crm-o2-kor">
      <div className="crm-karta-head">
        <h3>Korespondencja z klientem</h3>
        <div className="crm-seg" role="tablist" aria-label="Maile i rozmowy">
          <button type="button" role="tab" aria-selected={tab === 'maile'} className={`crm-seg-btn${tab === 'maile' ? ' crm-seg-btn--on' : ''}`} onClick={() => { setTab('maile'); setOtwarte(true) }}>
            Maile{maile ? ` (${maile.length})` : ''}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'rozmowy'} className={`crm-seg-btn${tab === 'rozmowy' ? ' crm-seg-btn--on' : ''}`} onClick={() => { setTab('rozmowy'); setOtwarte(true) }}>
            Rozmowy{rozmowy ? ` (${rozmowy.length})` : ''}
          </button>
          <button type="button" className="crm-link" onClick={() => setOtwarte((v) => !v)}>{otwarte ? 'zwiń' : 'rozwiń'}</button>
        </div>
      </div>
      {otwarte && (maile == null ? <Spinner /> : tab === 'maile'
        ? (maile.length ? <CrmKorespondencja maile={maile} onOpenMail={onOpenMail ?? (() => {})} /> : <p className="crm-muted">Brak maili z tym klientem.</p>)
        : (rozmowy && rozmowy.length ? (
          <ul className="crm-calls">
            {rozmowy.map((r) => (
              <li key={r.id} className="crm-call">
                <div className="crm-call-head">
                  <span>{fmtDateTime(r.data_rozmowy ?? r.created_at)}</span>
                  <span className="crm-muted">{r.kierunek === 'wychodzaca' ? 'dzwoniliśmy my' : 'dzwonił klient'}{r.odebrana === false ? ' · nieodebrana' : r.czas_s ? ` · ${Math.max(1, Math.round(r.czas_s / 60))} min` : ''}</span>
                </div>
                <p>{r.podsumowanie || <span className="crm-muted">bez podsumowania</span>}</p>
              </li>
            ))}
          </ul>
        ) : <p className="crm-muted">Brak rozmów z tym klientem.</p>))}
    </section>
  )
}

/** 03.12 (#173): „Nie realizujemy” — powód (obowiązkowy) i potwierdzenie; zapis: oznacz_wynik przegrany / nie_realizujemy. */
function NieRealizujemyForm({ klient, oferta, busy, onConfirm, onCancel }: { klient: string; oferta: boolean; busy: boolean; onConfirm: (notatka: string) => void; onCancel: () => void }) {
  const [notatka, setNotatka] = useState('')
  const [brak, setBrak] = useState(false)
  const zapisz = () => { if (!notatka.trim()) { setBrak(true); return } onConfirm(notatka.trim()) }
  return (
    <section className="crm-box crm-wynik-form" aria-label="Nie realizujemy">
      <h4>Nie realizujemy — {klient}</h4>
      <label className="crm-pf-field crm-wynik-notatka">
        <span className="crm-pf-label">Dlaczego? (krótko)</span>
        <input type="text" value={notatka} autoFocus disabled={busy} maxLength={300} placeholder="np. niewykonalny wymiar, nie robimy takich drzwi, za mała ilość"
          onChange={(e) => { setNotatka(e.target.value); setBrak(false) }} onKeyDown={(e) => { if (e.key === 'Enter') zapisz() }} />
      </label>
      <p className="crm-muted">Zadanie zniknie z „Do zrobienia”{oferta ? ', oferty klienta dostaną status „Odrzucona”' : ''}, a klient trafi do „Przegrany” z powodem „nie realizujemy” (osobno od rezygnacji klienta w statystykach). Wróci po kliknięciu „Przywróć do gry” albo gdy sam się odezwie.</p>
      <div className="crm-mail-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={zapisz}>{busy ? <Spinner inline size={14} /> : null} Zamknij — nie realizujemy</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>Anuluj</button>
        {brak && <span className="crm-text-bad">Wpisz krótko, dlaczego nie realizujemy.</span>}
      </div>
    </section>
  )
}

// ---- LISTA OFERT ----

function OfertyList({ mode, onOpenOferta, onOpenLead }: { mode: CrmMode; onOpenOferta: (id: string) => void; onOpenLead: (id: string) => void }) {
  const [onlyOpen, setOnlyOpen] = useState(true)
  const [rows, setRows] = useState<CrmOferta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<CrmError | null>(null)
  const [q, setQ] = useState('')

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    const { data, error: err } = await fetchOferty(onlyOpen)
    setRows(data)
    setError(err)
    setLoading(false)
  }, [onlyOpen])

  useEffect(() => {
    void load()
  }, [load])
  useOnCrmReshow(() => void load(true))

  const silentReload = useCallback(() => void load(true), [load])
  usePolling(rows.some((r) => r.status === 'przelicz'), silentReload)

  // v3 (makieta „Oferty — lista”, 27.11): 6 kolumn — klient, oferta, brutto, stan (jedno zdanie), kiedy, jeden przycisk.
  // Koszyk sklepu i wersja są w widoku oferty; liczba punktów „do sprawdzenia” tylko w trybie pełnym.
  const columns = useMemo<DataTableColumn<CrmOferta>[]>(() => {
    const all: DataTableColumn<CrmOferta>[] = [
      {
        key: 'klient',
        label: 'Klient',
        sortValue: (r) => leadName(r.lead),
        render: (r) => (
          <span className="crm-of-klient">
            <button type="button" className="crm-dz-klient" onClick={() => r.lead_id && onOpenLead(r.lead_id)} title="Otwórz kartę klienta">{leadName(r.lead)}</button>
            {r.lead?.miejscowosc ? <span className="crm-muted">{r.lead.miejscowosc}</span> : null}
          </span>
        ),
      },
      {
        key: 'oferta',
        label: 'Oferta',
        sortValue: (r) => tytulOferty(r),
        render: (r) => (
          <span className="crm-of-klient">
            <span>{r.status === 'wstrzymana' ? 'Ustalenia do sprawdzenia' : tytulOferty(r)}</span>
            <span className="crm-muted">{r.rodzaj === 'oficjalna' ? `PDF${r.numer ? ` · nr ${r.numer}` : ''}${r.z_montazem === false ? ' · bez montażu' : ''}` : 'Sklep'}</span>
          </span>
        ),
      },
      {
        key: 'cena',
        label: 'Brutto',
        align: 'right',
        sortValue: (r) => (r.rodzaj === 'oficjalna' ? r.brutto : r.cena_razem) ?? -1,
        render: (r) => <b className="crm-k3-oferta-kwota">{(r.rodzaj === 'oficjalna' ? r.brutto : r.cena_razem) != null ? fmtPln(r.rodzaj === 'oficjalna' ? r.brutto : r.cena_razem) : '—'}</b>,
      },
      ...(mode === 'pelny'
        ? [{
            key: 'sprawdz',
            label: 'Do spr.',
            align: 'center',
            sortValue: (r: CrmOferta) => asStrings(r.sprawdz).length,
            render: (r: CrmOferta) => {
              const s = asStrings(r.sprawdz)
              if (isSystemError(s)) return <span className="crm-text-bad" title={s[0]}>BŁĄD</span>
              return s.length === 0 ? <span className="crm-muted">0</span> : <span className="crm-count">{s.length}</span>
            },
          } as DataTableColumn<CrmOferta>]
        : []),
      {
        key: 'status',
        label: 'Stan',
        sortValue: (r) => r.status,
        render: (r) => {
          const st = stanOferty(r, fmtDate)
          return (
            <span className="crm-of-klient">
              <span><span className={`crm-pill${st.pill ? ` crm-pill--${st.pill}` : ''}`}>{st.label}</span></span>
              {st.opis ? <span className="crm-muted">{r.status === 'przelicz' && r.liczenie_od ? `od ${fmtTime(r.liczenie_od)}, ${st.opis}` : st.opis}</span> : null}
            </span>
          )
        },
      },
      { key: 'data', label: 'Kiedy', sortValue: (r) => r.created_at, render: (r) => <span className="crm-muted">{fmtDateTime(r.created_at)}</span> },
      {
        key: 'akcje',
        label: '',
        align: 'right',
        render: (r) => {
          const st = stanOferty(r, fmtDate)
          return (
            <button type="button" className={`btn btn-sm ${st.glowny ? 'btn-primary' : 'btn-secondary'} crm-of-btn`} onClick={() => onOpenOferta(r.id)}>
              {st.przycisk}
            </button>
          )
        },
      },
    ]
    return all
  }, [onOpenOferta, onOpenLead, mode])

  const fraza = q.trim().toLowerCase()
  const widoczne = fraza
    ? rows.filter((r) => [leadName(r.lead), r.lead?.miejscowosc, tytulOferty(r), r.numer, r.produkt].some((x) => String(x ?? '').toLowerCase().includes(fraza)))
    : rows
  const doWyslania = rows.filter((r) => r.status === 'do_sprawdzenia').length

  return (
    <div className="crm-dz">
      <div className="crm-head">
        <div className="crm-head-tekst">
          <h2>Oferty</h2>
          <span className="crm-head-sub">
            {onlyOpen
              ? loading ? '…' : rows.length === 0 ? 'Nic nie czeka — wszystkie oferty wysłane.' : `${ileOdm(rows.length, 'oferta czeka', 'oferty czekają', 'ofert czeka')} na Ciebie${doWyslania ? ` · ${doWyslania} do wysłania` : ''}`
              : 'Wysłane, przyjęte i odrzucone — najnowsze na górze'}
          </span>
        </div>
      </div>
      <div className="crm-filtry">
        <div className="crm-seg" role="group" aria-label="Które oferty">
          <button type="button" className={`crm-seg-btn${onlyOpen ? ' crm-seg-btn--on' : ''}`} aria-pressed={onlyOpen} onClick={() => setOnlyOpen(true)}>
            Do sprawdzenia{onlyOpen && !loading ? <span className="crm-seg-n">{rows.length}</span> : null}
          </button>
          <button type="button" className={`crm-seg-btn${!onlyOpen ? ' crm-seg-btn--on' : ''}`} aria-pressed={!onlyOpen} onClick={() => setOnlyOpen(false)}>
            Wysłane i starsze
          </button>
        </div>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Szukaj: klient, numer, produkt" aria-label="Szukaj oferty" className="crm-of-szukaj" />
      </div>
      {error && <ErrorBox error={error} />}
      {loading ? (
        <Spinner center label="Ładowanie ofert…" />
      ) : (
        <DataTable rows={widoczne} rowKey={(r) => r.id} columns={columns} className="crm-table" emptyText={fraza ? 'Nic nie pasuje do szukania.' : onlyOpen ? 'Nic do sprawdzenia — wszystkie oferty wysłane.' : 'Brak ofert w bazie.'} />
      )}
    </div>
  )
}

// ---- WIDOK OFERTY ----

function OfertaScreen({
  id,
  mode,
  currentUser,
  pushToast,
  onBack,
  onOpenLead,
  onOpenOferta,
  onZastapOferte,
  onOpenMail,
}: {
  id: string
  mode: CrmMode
  currentUser: CurrentUser | null
  pushToast: Props['pushToast']
  onBack: () => void
  onOpenLead: (id: string) => void
  onOpenOferta: (id: string) => void
  /** 03.12: korespondencja klienta na karcie oferty — klik w mail */
  onOpenMail?: (id: string) => void
  /** przejście na nową wersję BEZ dokładania ekranu do historii („Wróć” nie wraca do starej) */
  onZastapOferte: (id: string) => void
}) {
  const [oferta, setOferta] = useState<CrmOferta | null>(null)
  // zwiad 21.11: na nową wersję przechodzimy tylko, gdy NA TYM ekranie oferta była w przeliczaniu —
  // inaczej starej wersji nie dało się obejrzeć, a „Wróć” krążył między v1 i v2
  const bylPrzelicz = useRef(false)
  const [wersje, setWersje] = useState<CrmOferta[]>([])
  const [zdarzenia, setZdarzenia] = useState<CrmZdarzenie[]>([])
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<CrmError | null>(null)
  const [poprawka, setPoprawka] = useState('')
  const [saving, setSaving] = useState(false)
  // brief pkt 31: „Klient odmówił” → powód przegranej
  const [odmowa, setOdmowa] = useState(false)
  const [wynikBusy, setWynikBusy] = useState(false)
  // 21.11: tytuł oferty (kilka ofert równolegle dla jednego inwestora) — null = nie edytujemy
  const [nazwaEdit, setNazwaEdit] = useState<string | null>(null)
  const [nazwaBusy, setNazwaBusy] = useState(false)
  // oferta v2: menu „…” (odśwież, PDF, usuń) i jedno miejsce na poprawkę (otwierane z paska „Teraz”)
  const [menuOferty, setMenuOferty] = useState(false)
  const [poprawOpen, setPoprawOpen] = useState(false)
  // 24.11: odpowiedzi na pytania systemu po nieudanym doborze produktu (indeks pytania → odpowiedź) + wolne uwagi
  const [odpowiedzi, setOdpowiedzi] = useState<Record<number, string>>({})
  const [odpUwagi, setOdpUwagi] = useState('')

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    const { data: o, error: err } = await fetchOferta(id)
    setError(err)
    setOferta(o)
    if (o) {
      const [v, z] = await Promise.all([o.lead_id ? fetchOfertyLeada(o.lead_id) : Promise.resolve({ data: [] as CrmOferta[], error: null }), fetchZdarzenia({ ofertaId: o.id })])
      setWersje(v.data)
      setZdarzenia(z.data)
      setNames(await fetchProfileNames([...z.data.map((e) => e.kto ?? ''), o.handlowiec ?? '', o.sprawdzil ?? '']))
      if (o.status !== 'przelicz') setPoprawka((prev) => prev)
    }
    setLoading(false)
  }, [id])

  useEffect(() => {
    void load()
  }, [load])
  useOnCrmReshow(() => void load(true))

  // w przeliczaniu: odpytuj (awaryjnie), a gdy poprawka urodzi nową wersję — przejdź do niej
  const silentReload = useCallback(() => void load(true), [load])
  usePolling(oferta?.status === 'przelicz', silentReload)
  // realtime (filtr po stronie serwera): oferty tego klienta (ta + nowa wersja po poprawce) i zdarzenia tej oferty;
  // subskrypcja rusza, gdy znamy lead_id (po pierwszym wczytaniu); oferta bez leada — tylko po własnym id
  const debouncedReload = useDebounced(silentReload)
  const rtFilters = useMemo(
    () => (oferta ? { oferty: oferta.lead_id ? `lead_id=eq.${oferta.lead_id}` : `id=eq.${id}`, zdarzenia: `oferta_id=eq.${id}`, leady: `id=eq.${oferta.lead_id ?? '00000000-0000-0000-0000-000000000000'}` } : null),
    [oferta, id],
  )
  useCrmRealtime((table) => {
    if (table !== 'leady') debouncedReload()
  }, rtFilters)
  useEffect(() => {
    if (oferta?.status === 'przelicz') bylPrzelicz.current = true
    if (!oferta || !bylPrzelicz.current || oferta.status !== 'robocza' || !oferta.poprawka) return
    const next = wersje.find((w) => w.poprzednia_id === oferta.id)
    if (next) onZastapOferte(next.id)
  }, [oferta, wersje, onZastapOferte])

  const onCopied = (ok: boolean, label: string) =>
    pushToast(ok ? `Skopiowano: ${label.toLowerCase()}` : 'Nie udało się skopiować — zaznacz tekst i skopiuj ręcznie', ok ? 'success' : 'error')

  // PDF oferty / plik konfiguracji: prywatny bucket, link podpisany na 10 min, otwarcie w przeglądarce systemowej
  const handleOpenDokument = async (sciezka: string) => {
    const r = await signedUrlDokument(sciezka)
    if (r.error || !r.data) {
      pushToast(`Nie udało się pobrać dokumentu: ${r.error?.message ?? 'brak linku'}`, 'error')
      return
    }
    const ok = await openExternalUrl(r.data)
    if (!ok) pushToast('Nie udało się otworzyć dokumentu w przeglądarce', 'error')
  }

  const handleOpenInMail = () => {
    if (!oferta) return
    const url = mailtoFor(oferta)
    if (!url) {
      pushToast('Brak adresu e-mail klienta — skopiuj treść i wyślij ręcznie', 'error')
      return
    }
    void openExternalUrl(url).then((ok) => {
      if (!ok) pushToast('Nie udało się otworzyć programu pocztowego — skopiuj adres, temat i treść przyciskami Kopiuj', 'error')
    })
  }

  const handleWyslane = async () => {
    if (!oferta || !currentUser) return
    const ok = await appConfirm(
      `Potwierdzić, że oferta v${oferta.wersja} dla ${leadName(oferta.lead)} została wysłana z Twojej poczty? Zniknie z listy do zrobienia, a za 3 dni pojawi się zadanie follow-up (chyba że klient ma już umówiony pomiar, montaż albo zamówił).`,
      { title: 'Wysłane', confirmLabel: 'Tak, wysłane' },
    )
    if (!ok) return
    setSaving(true)
    const { error: err, bezFollowUpu, zadanieBezZmian } = await markOfertaWyslana(oferta, currentUser.id)
    setSaving(false)
    if (err) {
      pushToast(`Nie udało się oznaczyć: ${err.message}`, 'error')
      return
    }
    if (bezFollowUpu) pushToast(`Oferta oznaczona jako wysłana, ale zadanie follow-up się nie zapisało (${bezFollowUpu}) — ustaw je ręcznie na karcie klienta`, 'error')
    else if (zadanieBezZmian) pushToast('Oferta oznaczona jako wysłana — zadanie klienta (np. pomiar, montaż) zostaje bez zmian', 'success')
    else pushToast('Oferta oznaczona jako wysłana — follow-up za 3 dni', 'success')
    await load(true)
  }

  const handlePrzelicz = async () => {
    if (!oferta) return
    const text = poprawka.trim()
    if (!text) {
      pushToast('Wpisz, co poprawić — zwykłym językiem, np. „okucia zwykłe Haga, kolor antracyt struktura”', 'error')
      return
    }
    // 27.11 (testy agentów): poprawka oferty przyjętej / odrzuconej robi nową wersję, a ta traci status „przyjęta” — pytamy
    if (oferta.status === 'zaakceptowana' || oferta.status === 'odrzucona') {
      const ok = await appConfirm(
        `Ta oferta jest ${oferta.status === 'zaakceptowana' ? 'PRZYJĘTA przez klienta' : 'odrzucona'}. Poprawka zrobi nową wersję do wysłania, a ta zejdzie do starych wersji (status „${oferta.status === 'zaakceptowana' ? 'przyjęta' : 'odrzucona'}” zniknie). Poprawić mimo to?`,
        { title: 'Poprawić zamkniętą ofertę?', confirmLabel: 'Tak, popraw' },
      )
      if (!ok) return
    }
    setSaving(true)
    const err = await requestOfertaPrzelicz(oferta, text, currentUser?.id ?? null)
    setSaving(false)
    if (err) {
      pushToast(`Nie udało się zlecić przeliczenia: ${err.message}`, 'error')
      return
    }
    pushToast('Poprawka zapisana — system liczy nową wersję (30–90 s). Ekran odświeży się sam.', 'success')
    setPoprawka('')
    await load(true)
  }

  const handleRetry = async () => {
    if (!oferta) return
    setSaving(true)
    const err = await retryOfertaPrzelicz(oferta, currentUser?.id ?? null)
    setSaving(false)
    if (err) {
      pushToast(`Nie udało się ponowić: ${err.message}`, 'error')
      return
    }
    pushToast('Ponowiono przeliczenie — ekran odświeży się sam.', 'success')
    await load(true)
  }

  if (loading) return <Spinner center label="Ładowanie oferty…" />
  if (error) return <ErrorBox error={error} />
  if (!oferta) {
    return (
      <div className="crm-screen">
        <button type="button" className="btn btn-sm btn-secondary" onClick={onBack}>Wróć</button>
        <p className="no-results">Nie znaleziono oferty (mogła zostać usunięta albo nie masz do niej dostępu).</p>
      </div>
    )
  }
  // 04.12: nowe liczenie (tabela pozycji + pytania) — do wygenerowania PDF własny ekran; potem zwykły ekran oferty
  const liczenieT = oferta.liczenie ? liczenieZ(oferta.liczenie) : null
  if (liczenieT && liczenieT.stan !== 'gotowa') {
    return <CrmOfertaTabela oferta={oferta} klient={leadName(oferta.lead)} pushToast={pushToast} onBack={onBack} onOpenLead={onOpenLead} />
  }
  const handleWrocDoTabeli = async () => {
    if (!liczenieT) return
    if (!(await appConfirm('Wrócić do tabeli pozycji? Po zmianach zrobisz PDF i mail od nowa (ten sam numer i wersja, dopóki oferta nie jest wysłana).', { title: 'Edytuj tabelę', confirmLabel: 'Tak, do tabeli' }))) return
    const err = await zapiszTabeleOferty(oferta.id, { liczenie: { ...liczenieT, stan: 'tabela' }, status: 'robocza' })
    if (err) { pushToast(`Nie udało się: ${err.message}`, 'error'); return }
    void load(true)
  }

  const sprawdz = asStrings(oferta.sprawdz)
  const zalozenia = asStrings(oferta.zalozenia)
  const rozbicie = (Array.isArray(oferta.rozbicie) ? oferta.rozbicie : []) as CrmRozbiciePozycja[]
  // pkt 28: pozycje oferty sklepowej (null = stara oferta, jedna pozycja z product_id/wybory)
  const pozycjeSklep = (Array.isArray(oferta.pozycje) ? oferta.pozycje : []) as CrmOfertaPozycja[]
  const sysErr = isSystemError(sprawdz)
  // 27.11: oferta z montażem bez cen — nie ma PDF-a ani maila, wysłać się nie da
  const brakCen = brakCenOferty(oferta)
  const canSend = oferta.status === 'do_sprawdzenia' && !sysErr && !brakCen
  const leadZamkniety = oferta.lead?.status === 'wygrany' || oferta.lead?.status === 'przegrany'
  const handleWynikOferty = async (wynik: 'wygrany' | 'przegrany', opts: { powod?: string; notatka?: string } = {}) => {
    if (!oferta.lead_id) return
    setWynikBusy(true)
    const err = await oznaczWynik(oferta.lead_id, wynik, { ...opts, ofertaId: oferta.id })
    setWynikBusy(false)
    if (err) {
      pushToast(`Nie udało się zapisać wyniku: ${err.message}`, 'error')
      return
    }
    setOdmowa(false)
    pushToast(wynik === 'wygrany' ? 'Zapisano: klient przyjął ofertę' : 'Zapisano: klient odmówił', 'success')
    void load(true)
  }
  const isRecalc = oferta.status === 'przelicz'
  // 16.11: automat ofert wyłączony — oferta czeka, aż handlowiec przeczyta ustalenia i kliknie „policz”
  const wstrzymana = oferta.status === 'wstrzymana'
  // brief pkt 21: oferta oficjalna z montażem (PDF) — pozycje przepisane z konfiguracji, VAT wg obiektu, bez koszyka
  const oficjalna = oferta.rodzaj === 'oficjalna'
  // brak treści = ingest założył wersję, backend jeszcze nie policzył (albo stara pusta robocza).
  // Oficjalna: crm-oferta-pdf zapisuje brutto, PDF, mail i status jednym update'em, więc znacznikiem jest sam status
  // 'przelicz' (zimny start funkcji 2–3 min to nie błąd); błąd = do_sprawdzenia + sprawdz[0] „BŁĄD systemu” + brutto null → sekcja błędu, nie „w przygotowaniu”
  // 24.11 (Perzanowski): oferta bez dobranego produktu NIE jest „w przygotowaniu” — system skończył (10 s) i zadał pytania,
  // a ekran brał pusty produkt/cenę/mail za liczenie i kręcił spinner bez końca
  const brakDoboru = !wstrzymana && !isRecalc && !sysErr && brakDoboruOferty(oferta)
  const pytania = pytaniaOferty(oferta)
  const pending = !wstrzymana && !brakDoboru && (isRecalc || (!oficjalna && !oferta.mail_tresc && !oferta.produkt && oferta.cena_razem == null))
  const dobor = oferta.dobor ?? {}
  const analiza = oferta.analiza ?? {}
  const pw = oferta.poprawka_wynik ?? {}
  // brief pkt 15: oferta z notatki handlowca (klient z salonu) — nie ma rozmowy ani maila, jest notatka
  const zNotatki = !!oferta.notatka && !oferta.rozmowa_id && !oferta.mail_id
  const domyslne = asStrings(dobor.domyslne)
  const linkValid = oferta.link_wazny_do ? new Date(oferta.link_wazny_do).getTime() > Date.now() : null
  // ---- oferta v2: krok i pasek „Teraz” ----
  const { krok, idx: krokIdx } = krokOferty(oferta.status, { sysErr, pending, brakDoboru, brakCen })
  const ustalenia = ustaleniaLista(analiza.dane && typeof analiza.dane === 'object' ? (analiza.dane as Record<string, unknown>) : null)
  const brakuje = Array.isArray(analiza.brakuje) ? (analiza.brakuje as unknown[]).map(String).filter(Boolean) : []
  const lancuch = wersjeOferty(wersje, oferta)
  const prosby = prosbyOferty(lancuch)
  const najnowsza = [...lancuch].sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  const kwotaTeraz = oficjalna ? oferta.brutto : oferta.cena_razem
  const otworzPoprawke = () => {
    // ustalenia (oferta wstrzymana) mają własne pole w sekcji „Ustalenia”; policzona oferta — pole „Poproś o zmianę”
    if (wstrzymana) {
      setPoprawOpen(true)
      window.setTimeout(() => document.querySelector('.crm-o2-poprawka')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60)
      return
    }
    window.setTimeout(() => {
      const pole = document.querySelector<HTMLTextAreaElement>('.crm-k3-prosby textarea')
      pole?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      pole?.focus()
    }, 60)
  }
  const handleUstaleniaOk = async () => {
    setSaving(true)
    const err = await zlecOferteWstrzymana(oferta.id)
    setSaving(false)
    if (err) { pushToast(`Nie udało się zlecić oferty: ${err.message}`, 'error'); return }
    pushToast('Oferta liczy się — zwykle do minuty', 'success')
    void load(true)
  }
  const handlePoprawUstalenia = async () => {
    setSaving(true)
    const err = await poprawUstaleniaIPolicz(oferta, poprawka)
    setSaving(false)
    if (err) { pushToast(`Nie udało się: ${err.message}`, 'error'); return }
    pushToast('Poprawka dopisana do ustaleń — oferta liczy się', 'success')
    setPoprawka('')
    setPoprawOpen(false)
    void load(true)
  }
  const handleOdpowiedzi = async () => {
    setSaving(true)
    const err = await odpowiedzIPolicz(oferta, tekstOdpowiedzi(pytania, odpowiedzi, odpUwagi), currentUser?.id ?? null)
    setSaving(false)
    if (err) { pushToast(`Nie udało się: ${err.message}`, 'error'); return }
    pushToast('Odpowiedzi zapisane — oferta liczy się od nowa', 'success')
    setOdpowiedzi({})
    setOdpUwagi('')
    void load(true)
  }
  const teraz: { klasa: string; tytul: string; opis: ReactNode; akcje: ReactNode } =
    krok === 'ustalenia'
      ? {
          klasa: 'crm-k2-krok',
          tytul: 'Sprawdź ustalenia',
          opis: 'Przeczytaj, czego chce klient. Zgadza się — zatwierdź, a system policzy ofertę. Nie zgadza się — kliknij „Popraw ustalenia”.',
          akcje: (
            <>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleUstaleniaOk()}>Ustalenia OK — policz ofertę</button>
              <button type="button" className="btn btn-secondary" disabled={saving} onClick={otworzPoprawke}>Popraw ustalenia</button>
            </>
          ),
        }
      : krok === 'dobor'
        ? {
            klasa: 'crm-k2-krok crm-k2-krok--late',
            tytul: 'System nie dobrał produktu — odpowiedz na pytania',
            opis: <>{sprawdz[1] ?? oferta.uwagi ?? 'Zabrakło danych do doboru.'} Odpowiedz niżej na pytania systemu (albo zadzwoń do klienta i dopytaj) — oferta policzy się od nowa od razu po zapisaniu.</>,
            akcje: <button type="button" className="btn btn-primary" onClick={() => document.querySelector('.crm-o2-pytania')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>Przejdź do pytań</button>,
          }
      : krok === 'ceny'
        ? {
            klasa: 'crm-k2-krok crm-k2-krok--late',
            tytul: 'Brakuje cen — PDF i mail nie powstały',
            opis: <>{brakCenOpis(sprawdz)}</>,
            akcje: <button type="button" className="btn btn-primary" disabled={saving} onClick={otworzPoprawke}>Wpisz ceny</button>,
          }
      : krok === 'liczenie'
        ? {
            klasa: 'crm-k2-krok crm-k2-krok--brak',
            tytul: 'Poczekaj chwilę — system liczy ofertę',
            opis: <><Spinner inline size={14} /> {oficjalna ? 'Przepisuje pozycje z konfiguracji, liczy VAT, robi PDF i pisze mail.' : 'Dobiera drzwi, liczy cenę, robi koszyk i pisze mail.'} Ekran odświeży się sam.</>,
            akcje: null,
          }
        : krok === 'blad'
          ? {
              klasa: 'crm-k2-krok crm-k2-krok--late',
              tytul: 'Błąd przy liczeniu oferty',
              opis: <>{sprawdz[0]}{oferta.uwagi ? <> · {oferta.uwagi}</> : null} — nie wysyłaj tej oferty; jeśli błąd wraca, zgłoś go przez „Zgłoś uwagę”.</>,
              akcje: <button type="button" className="btn btn-primary" disabled={saving || isRecalc} onClick={() => void handleRetry()}>Ponów przeliczenie</button>,
            }
          : krok === 'wysylka'
            ? {
                klasa: 'crm-k2-krok crm-k2-krok--dzis',
                tytul: 'Sprawdź mail i wyślij klientowi',
                opis: oficjalna
                  ? 'Otwórz w poczcie, dołącz PDF i wyślij. Potem kliknij „Wysłałem” — w „Do zrobienia” pojawi się przypomnienie za 3 dni.'
                  : 'Otwórz w poczcie i wyślij. Potem kliknij „Wysłałem” — w „Do zrobienia” pojawi się przypomnienie za 3 dni.',
                akcje: (
                  <>
                    <button type="button" className="btn btn-primary" disabled={!oferta.mail_do || !oferta.mail_tresc?.trim()} onClick={handleOpenInMail} title="Otwiera w Twoim programie pocztowym gotową wiadomość: adresat, temat i treść">Otwórz w poczcie</button>
                    {oficjalna && oferta.plik_pdf && (
                      <button type="button" className="btn btn-secondary" onClick={() => void handleOpenDokument(oferta.plik_pdf as string)}>Pobierz PDF</button>
                    )}
                    <button type="button" className="btn btn-secondary" disabled={!canSend || saving} onClick={() => void handleWyslane()} title="Mail poszedł z Twojej poczty — system zapamięta kto i kiedy i za 3 dni przypomni">Wysłałem</button>
                  </>
                ),
              }
            : krok === 'decyzja'
              ? {
                  klasa: 'crm-k2-krok crm-k2-krok--won',
                  tytul: leadZamkniety ? 'Klient ma już wynik' : 'Czekamy na decyzję klienta',
                  opis: `Wysłana ${oferta.wyslano_at ? fmtDateTime(oferta.wyslano_at) : ''}${oferta.wyslano_at && !oferta.sprawdzil ? ' (wykryto w poczcie)' : ''}. Gdy klient odpowie, zaznacz wynik.`,
                  akcje: oferta.lead_id && !leadZamkniety ? (
                    <>
                      <button type="button" className="btn btn-success" disabled={wynikBusy} onClick={() => void handleWynikOferty('wygrany')} title="Oferta zaakceptowana, klient „Zamówił”, zadanie się zamknie">Klient przyjął</button>
                      <button type="button" className="btn btn-secondary" disabled={wynikBusy} onClick={() => setOdmowa(true)} aria-expanded={odmowa}>Odmówił…</button>
                    </>
                  ) : null,
                }
              : krok === 'koniec'
                ? {
                    klasa: `crm-k2-krok${oferta.status === 'zaakceptowana' ? ' crm-k2-krok--won' : ' crm-k2-krok--late'}`,
                    tytul: oferta.status === 'zaakceptowana' ? 'Klient przyjął ofertę' : 'Klient odmówił',
                    opis: oferta.status === 'zaakceptowana' ? 'Oferta zaakceptowana — dalsze kroki (pomiar, montaż, umowa) prowadzisz na karcie klienta.' : 'Oferta odrzucona. Powód jest na karcie klienta.',
                    akcje: oferta.lead_id ? <button type="button" className="btn btn-secondary" onClick={() => onOpenLead(oferta.lead_id as string)}>Karta klienta</button> : null,
                  }
                : {
                    klasa: 'crm-k2-krok crm-k2-krok--brak',
                    tytul: 'To starsza wersja oferty',
                    opis: 'Klient dostał (albo dostanie) nowszą wersję — tę zostawiamy dla historii.',
                    akcje: najnowsza && najnowsza.id !== oferta.id ? <button type="button" className="btn btn-primary" onClick={() => onOpenOferta(najnowsza.id)}>Otwórz najnowszą (v{najnowsza.wersja})</button> : null,
                  }

  return (
    <div className="crm-screen crm-o2">
      <nav className="crm-k3-okruchy" aria-label="Ścieżka">
        <button type="button" className="crm-link" onClick={onBack}>← Wróć</button>
        <span className="crm-muted">/</span>
        {oferta.lead_id ? (
          <button type="button" className="crm-link" onClick={() => onOpenLead(oferta.lead_id as string)}>{leadName(oferta.lead)}</button>
        ) : (
          <span className="crm-muted">bez klienta</span>
        )}
      </nav>
      <header className="crm-k3-head">
        <div className="crm-k3-head-main">
          {nazwaEdit != null ? (
            <form
              className="crm-oferta-nazwa-form"
              onSubmit={async (e) => {
                e.preventDefault()
                setNazwaBusy(true)
                const err = await nazwijOferte(oferta, nazwaEdit, currentUser?.id ?? '')
                setNazwaBusy(false)
                if (err) { pushToast(`Nie udało się zapisać tytułu: ${err.message}`, 'error'); return }
                setNazwaEdit(null)
                pushToast(nazwaEdit.trim() ? 'Tytuł oferty zapisany' : 'Tytuł oferty usunięty', 'success')
                await load(true)
              }}
            >
              <input type="text" autoFocus maxLength={120} value={nazwaEdit} onChange={(e) => setNazwaEdit(e.target.value)} aria-label="Tytuł oferty" placeholder="np. Budynek W1 — drzwi do mieszkań" disabled={nazwaBusy} />
              <button type="submit" className="btn btn-sm btn-primary" disabled={nazwaBusy}>{nazwaBusy ? <Spinner inline size={14} /> : null} Zapisz</button>
              <button type="button" className="btn btn-sm btn-secondary" disabled={nazwaBusy} onClick={() => setNazwaEdit(null)}>Anuluj</button>
            </form>
          ) : (
            <div className="crm-k3-head-title">
              <h2>{tytulOferty(oferta)}</h2>
              {(() => {
                const st = stanOferty(oferta, fmtDate)
                return <span className={`crm-pill${st.pill ? ` crm-pill--${st.pill}` : ''}`}>{st.label}</span>
              })()}
              <button type="button" className="crm-link" onClick={() => setNazwaEdit(oferta.nazwa ?? '')} title="Zmień tytuł oferty — przydaje się, gdy klient ma kilka ofert naraz">zmień tytuł</button>
            </div>
          )}
          <div className="crm-k3-head-sub">
            {oficjalna ? `Oferta z PDF nr ${oferta.numer ?? '…'}` : 'Oferta ze sklepu'}
            {` · wersja ${oferta.wersja} · utworzona ${fmtDateTime(oferta.created_at)}`}
            {/* sprawdzil null przy wyslano_at = wykryte automatycznie w folderze Wysłane (crm-mail-sent) */}
            {oferta.wyslano_at ? ` · wysłana ${fmtDateTime(oferta.wyslano_at)} (${oferta.sprawdzil ? names.get(oferta.sprawdzil) ?? '…' : 'wykryto automatycznie w poczcie'})` : ''}
          </div>
        </div>
        <div className="crm-k3-wartosc">
          <span className="crm-k3-label">{oficjalna ? 'Brutto' : 'Cena'}</span>
          <b className="crm-k3-kwota">{pending ? '…' : kwotaTeraz != null ? fmtPln(kwotaTeraz) : '—'}</b>
          <span className="crm-k3-wartosc-skad">
            {oficjalna
              ? oferta.vat_stawka ? `VAT ${oferta.vat_stawka}` : 'z konfiguracji producenta'
              : oferta.dostawa_koszt != null && oferta.cena_razem != null
                ? `+ ${CRM_DOSTAWA_LABEL[oferta.dostawa ?? ''] ?? 'dostawa'} ${fmtPln(oferta.dostawa_koszt)} = ${fmtPln(Number(oferta.cena_razem) + Number(oferta.dostawa_koszt))}`
                : brakDoboru ? 'produkt nie dobrany' : pending ? 'w przygotowaniu' : 'koszyk sklepu'}
          </span>
        </div>
        <div className="crm-menu">
          <button type="button" className="btn btn-secondary crm-menu-btn" aria-label="Więcej akcji oferty" aria-haspopup="menu" aria-expanded={menuOferty} onClick={() => setMenuOferty((v) => !v)}>…</button>
          {menuOferty && (
            <div className="crm-menu-lista" role="menu">
              {oferta.plik_pdf && (
                <button type="button" role="menuitem" className="crm-menu-item" onClick={() => { setMenuOferty(false); void handleOpenDokument(oferta.plik_pdf as string) }}>Pobierz PDF</button>
              )}
              <button
                type="button"
                role="menuitem"
                className="crm-menu-item crm-menu-item--danger"
                disabled={saving || oferta.status === 'przelicz'}
                title="Usuń ofertę (nieodwracalne)"
                onClick={async () => {
                  setMenuOferty(false)
                  const ok = await appConfirm(`Usunąć ofertę v${oferta.wersja}${oferta.numer ? ` nr ${oferta.numer}` : ''}? Zniknie z historii klienta razem z plikiem PDF. Tego nie da się cofnąć.`)
                  if (!ok) return
                  setSaving(true)
                  const err = await deleteOferta(oferta)
                  setSaving(false)
                  if (err) { pushToast(`Nie udało się usunąć oferty: ${err.message}`, 'error'); return }
                  pushToast('Oferta usunięta', 'success')
                  onBack()
                }}
              >
                Usuń ofertę…
              </button>
            </div>
          )}
        </div>
      </header>

      {/* etapy tej oferty i pasek „Co teraz” — co zrobić w tym kroku */}
      {krokIdx >= 0 && (
        <ol className="crm-etapy" aria-label="Etap tej oferty">
          {KROKI_OFERTY.map((k, i) => (
            <li key={k.key} className={`crm-etap${i < krokIdx ? ' crm-etap--done' : i === krokIdx ? ' crm-etap--on' : ''}`} aria-current={i === krokIdx ? 'step' : undefined}>
              <span className="crm-etap-nr" aria-hidden="true">{i < krokIdx ? '✓' : i + 1}</span>
              <span className="crm-etap-tekst">{k.nazwa}<span className="crm-etap-opis">{k.opis}</span></span>
            </li>
          ))}
        </ol>
      )}
      <section className={teraz.klasa} aria-label="Co teraz">
        <div className="crm-k2-krok-tekst">
          <span className="crm-k2-krok-label">Co teraz</span>
          <span className="crm-k2-krok-tytul">{teraz.tytul}</span>
          <span className="crm-k2-krok-opis crm-k2-krok-opis--pelny">{teraz.opis}</span>
          {prosby[0] && (prosby[0].stan === 'nie' || prosby[0].stan === 'czesciowo') && krok === 'wysylka' && (
            <span className="crm-k3-ostrzezenie">Ostatnia prośba nie została w całości zrobiona — zobacz „Poproś o zmianę” niżej, zanim wyślesz.</span>
          )}
        </div>
        {teraz.akcje && <div className="crm-k3-teraz-akcje">{teraz.akcje}</div>}
      </section>
      {odmowa && (
        <WynikPrzegranyForm
          busy={wynikBusy}
          hint="Ta oferta dostanie status „Odrzucona”, a klient „Przegrany”; otwarte zadanie się zamknie."
          onCancel={() => setOdmowa(false)}
          onConfirm={(powod, notatka) => void handleWynikOferty('przegrany', { powod, notatka })}
        />
      )}

      <div className="crm-k2-cols">
      <div className="crm-k2-main crm-o2-main">

      {/* POPROŚ O ZMIANĘ (v3, 27.11): jedno pole na wszystko — cena, pozycje, ustalenia, treść maila — i pod nim każda prośba z odpowiedzią systemu */}
      {liczenieT && (
        <section className="crm-k3-prosby" aria-label="Zmiana oferty">
          <h4>Zmiana oferty</h4>
          <p className="crm-muted crm-k3-prosby-opis">Oferta z nowego liczenia (test): zmiany robisz w tabeli pozycji, potem PDF i mail powstają od nowa.</p>
          <div className="crm-k3-prosby-akcje">
            <button type="button" className="btn btn-primary" disabled={saving || ['wyslana', 'zaakceptowana', 'odrzucona'].includes(oferta.status)} onClick={() => void handleWrocDoTabeli()}>Wróć do tabeli</button>
          </div>
        </section>
      )}
      {!liczenieT && !wstrzymana && !brakDoboru && krok !== 'stara' && (
        <section className="crm-k3-prosby" aria-label="Poproś o zmianę">
          <h4>Poproś o zmianę</h4>
          <p className="crm-muted crm-k3-prosby-opis">
            Jedno pole na wszystko: cena, pozycje, ustalenia albo treść maila. System sam rozpozna, co zmienić. Zmiana w ofercie = nowa wersja (30–90 s).
          </p>
          <textarea className="crm-fix-textarea" rows={2} value={poprawka} onChange={(e) => setPoprawka(e.target.value)} disabled={saving || pending} aria-label="Co zmienić" placeholder={oficjalna ? 'np. Verona 02: 610 zł netto za szt. · dolicz montaż 900 zł · osłonki gratis · krótszy mail' : 'np. okucia zwykłe Haga, nie Premium · kolor antracyt struktura · krótszy mail, bez „Szanowna Pani”'} />
          <div className="crm-k3-prosby-akcje">
            <button type="button" className="btn btn-primary" disabled={saving || pending || !poprawka.trim()} onClick={() => void handlePrzelicz()}>Wyślij prośbę</button>
          </div>
          {prosby.length > 0 && (
            <ol className="crm-k3-prosby-lista" aria-label="Twoje prośby i odpowiedzi systemu">
              {prosby.map((p) => (
                <li key={p.id} className={`crm-k3-prosba crm-k3-prosba--${p.stan}`}>
                  <div className="crm-k3-prosba-top">
                    <b>{p.stan === 'w_toku' ? 'W toku — system liczy nową wersję' : p.stan === 'zrobione' ? `Zrobione · wersja ${p.wersja}` : p.stan === 'czesciowo' ? `Zrobione częściowo · wersja ${p.wersja}` : `Nie zrobione · wersja ${p.wersja}`}</b>
                    <span className="crm-muted">{fmtDateTime(p.kiedy)}</span>
                  </div>
                  {p.tekst && <span className="crm-k3-prosba-tekst">„{p.tekst}”</span>}
                  {p.streszczenie && p.stan !== 'nie' && <span className="crm-muted">{p.streszczenie}</span>}
                  {p.powody.length > 0 && (
                    <span className="crm-k3-prosba-powod"><b>Dlaczego:</b> {p.powody.join(' · ')}</span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}


      {/* 0b. USTALENIA (automat ofert wyłączony): po polsku, tylko wypełnione pola; akcje w „Teraz” */}
      {wstrzymana && (
        <section className="crm-o2-ustalenia">
          <h4>Ustalenia {oferta.mail_id ? 'z maila' : oferta.rozmowa_id ? 'z rozmowy' : zNotatki ? 'z notatki' : ''}</h4>
          <p className="crm-o2-podsumowanie">{typeof analiza.podsumowanie === 'string' && analiza.podsumowanie ? analiza.podsumowanie : 'Brak podsumowania w analizie.'}</p>
          {ustalenia.length > 0 && (
            <dl className="crm-o2-dl">
              {ustalenia.map((u) => (
                <div key={u.klucz} className="crm-o2-dl-row"><dt>{u.nazwa}</dt><dd>{u.wartosc}</dd></div>
              ))}
            </dl>
          )}
          {brakuje.length > 0 && <div className="crm-o2-brakuje"><b>Brakuje:</b> {brakuje.join('; ')}</div>}
          {poprawOpen ? (
            <div className="crm-o2-poprawka">
              <label className="crm-pf-field">
                <span className="crm-pf-label">Co poprawić w ustaleniach? Zwykłym językiem — np. „okucia zwykłe Haga, nie Premium; kolor antracyt”</span>
                <textarea className="crm-fix-textarea" rows={3} autoFocus value={poprawka} onChange={(e) => setPoprawka(e.target.value)} disabled={saving} placeholder="Co poprawić?" />
              </label>
              <div className="crm-mail-actions">
                <button type="button" className="btn btn-primary" disabled={saving || !poprawka.trim()} onClick={() => void handlePoprawUstalenia()}>{saving ? <Spinner inline size={14} /> : null} Zapisz poprawkę i policz</button>
                <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => setPoprawOpen(false)}>Anuluj</button>
              </div>
            </div>
          ) : (
            <button type="button" className="crm-link" onClick={otworzPoprawke}>Coś się nie zgadza? Popraw ustalenia</button>
          )}
        </section>
      )}

      {/* 0c. PYTANIA SYSTEMU (24.11): produkt nie dobrany — odpowiedzi idą do analizy i oferta liczy się od nowa */}
      {brakDoboru && (
        <section className="crm-o2-ustalenia crm-o2-pytania">
          <h4>Pytania systemu — żeby dobrać produkt</h4>
          <p className="crm-o2-podsumowanie">{oferta.uwagi || sprawdz[1] || 'System nie znalazł w sklepie produktu pasującego do ustaleń.'}</p>
          {pytania.length > 0 ? (
            <ol className="crm-o2-pytania-lista">
              {pytania.map((p, i) => (
                <li key={i}>
                  <label className="crm-pf-field">
                    <span className="crm-pf-label">{p}</span>
                    <input className="crm-fix-input" type="text" value={odpowiedzi[i] ?? ''} onChange={(e) => setOdpowiedzi((s) => ({ ...s, [i]: e.target.value }))} disabled={saving} placeholder="Odpowiedź (puste = pomiń)" />
                  </label>
                </li>
              ))}
            </ol>
          ) : (
            <p className="crm-muted">Ta oferta nie ma zapisanych pytań (starsza). Napisz niżej, jakie to drzwi: rodzaj, linia/system, wzór, rozmiar, kierunek.</p>
          )}
          <label className="crm-pf-field">
            <span className="crm-pf-label">Inne uwagi do doboru (opcjonalnie)</span>
            <textarea className="crm-fix-textarea" rows={2} value={odpUwagi} onChange={(e) => setOdpUwagi(e.target.value)} disabled={saving} placeholder="np. „Bastion A-104, ościeżnica drewniana, 80 prawe”" />
          </label>
          <div className="crm-mail-actions">
            <button type="button" className="btn btn-primary" disabled={saving || !tekstOdpowiedzi(pytania, odpowiedzi, odpUwagi)} onClick={() => void handleOdpowiedzi()}>{saving ? <Spinner inline size={14} /> : null} Zapisz odpowiedzi i policz od nowa</button>
          </div>
        </section>
      )}

      {/* 1. SPRAWDŹ TYLKO TO */}
      {wstrzymana || brakDoboru ? null : pending ? (
        <section className="crm-check crm-check--pending">
          <h4>Oferta w przygotowaniu</h4>
          <p className="crm-pending-text">
            <Spinner inline size={14} /> {oficjalna ? 'System przepisuje pozycje z konfiguracji, liczy VAT, robi PDF i pisze mail' : 'System liczy cenę, robi koszyk w sklepie i pisze mail'}
            {oferta.poprawka ? <> po poprawce: <em>„{oferta.poprawka}”</em></> : zNotatki ? ' z notatki handlowca' : oferta.mail_id ? ' po mailu' : ' po rozmowie'}.
            {oferta.liczenie_od ? ` Liczenie trwa od ${fmtTime(oferta.liczenie_od)}.` : oficjalna ? ' Zwykle 20–40 s, przy zimnym starcie do 3 min.' : ' Zwykle 30–90 s.'} Ekran odświeży się sam; nie ma tu jeszcze nic do sprawdzenia.
          </p>
          {oferta.mail_do && <p className="crm-muted">Adres do wysyłki: {oferta.mail_do}</p>}
        </section>
      ) : !sysErr ? (
        <section className={`crm-check ${oferta.koszyk_zgodny === false ? 'crm-check--bad' : sprawdz.length === 0 && oferta.koszyk_zgodny ? 'crm-check--clean' : ''}`}>
          <h4>Zanim wyślesz — sprawdź</h4>
          {!oficjalna && <div className="crm-check-koszyk"><KoszykBadge value={oferta.koszyk_zgodny} /></div>}
          {sprawdz.length === 0 ? (
            <p className="crm-check-clean">{oficjalna ? 'Pozycje przepisane z konfiguracji bez wątpliwości — sprawdź PDF i wyślij.' : 'Konfiguracja w całości z rozmowy — przeczytaj mail raz i wyślij.'}</p>
          ) : (
            <ol className="crm-check-list">
              {(brakCen ? sprawdz.slice(1) : sprawdz).map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          )}
          {/* brief pkt 16: co przyjęto z zasad firmy (Ustawienia → Zasady ofert) — mail o tym pisze, Magda nie musi sprawdzać */}
          {domyslne.length > 0 && (
            <div className="crm-domyslne">
              <span className="crm-domyslne-label">Przyjęte domyślnie (zasady firmy, mail o tym informuje):</span>
              <ul>{domyslne.map((d, i) => <li key={i}>{d}</li>)}</ul>
            </div>
          )}
        </section>
      ) : null}

      {/* 1b. OFERTA OFICJALNA (brief pkt 21): pozycje z konfiguracji, usługi, VAT, zakres, PDF */}
      {!pending && oficjalna && <OfertaOficjalnaSekcja oferta={oferta} onOpenDokument={handleOpenDokument} />}

      {/* 2. MAIL — podgląd jak prawdziwa wiadomość; „Otwórz w poczcie” / „Wysłałem” / wynik są w pasku „Teraz” */}
      {!pending && oferta.mail_tresc?.trim() && (
        <section className="crm-mail crm-o2-mail">
          <h4>Mail do klienta</h4>
          {oficjalna && <p className="crm-muted">Mail otworzy się bez załącznika — pobierz PDF (pasek „Teraz” albo menu „…”) i dołącz go przed wysłaniem.</p>}
          <CopyRow label="Do" value={oferta.mail_do} onCopied={onCopied} />
          <CopyRow label="Temat" value={oferta.mail_temat} onCopied={onCopied} />
          <CopyRow label="Treść" value={oferta.mail_tresc} multiline onCopied={onCopied} />
          <MailOfertyStyl oferta={oferta} pushToast={pushToast} onCopied={onCopied} onSaved={silentReload} />
        </section>
      )}

      {/* 2b. NOTATKA HANDLOWCA (brief pkt 15) — zamiast transkrypcji/maila, bo źródłem oferty są słowa handlowca */}
      {zNotatki && (
        <section className="crm-notatka-src">
          <h4>Notatka handlowca</h4>
          <pre className="crm-pre">{oferta.notatka}</pre>
        </section>
      )}

      {/* 4. DANE TECHNICZNE */}
      <details className="crm-details">
        <summary>Dane techniczne</summary>
        <div className="crm-details-body">
          <div className="crm-tech-grid">
            <div>
              <h5>Produkt</h5>
              <p>{oferta.produkt || '—'}{oferta.product_id != null ? <span className="crm-muted"> (ID {oferta.product_id})</span> : null}</p>
              <h5>Cena</h5>
              <p>
                drzwi: bazowa {fmtPln(oferta.cena_bazowa)} · razem {fmtPln(oferta.cena_razem)} (= koszyk sklepu)
                {oferta.dostawa_koszt != null && (
                  <>
                    <br />
                    {CRM_DOSTAWA_LABEL[oferta.dostawa ?? ''] ?? 'dostawa'}: {fmtPln(oferta.dostawa_koszt)} · <b>razem z dostawą {fmtPln(Number(oferta.cena_razem ?? 0) + Number(oferta.dostawa_koszt))}</b>
                  </>
                )}
              </p>
              {!oficjalna && <h5>Link do koszyka</h5>}
              {oficjalna ? null : oferta.link_koszyka ? (
                <p>
                  <ExtLink href={oferta.link_koszyka}>otwórz koszyk</ExtLink>{' '}
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => void copyText(oferta.link_koszyka ?? '').then((ok) => onCopied(ok, 'Link'))}>Kopiuj</button>
                  {oferta.link_wazny_do ? <span className={`crm-muted${linkValid === false ? ' crm-text-bad' : ''}`}> ważny do {fmtDateTime(oferta.link_wazny_do)}{linkValid === false ? ' — WYGASŁ' : ''}</span> : null}
                </p>
              ) : (
                <p className="crm-muted">brak linku</p>
              )}
              <h5>Uzasadnienie doboru</h5>
              <p>{typeof dobor.uzasadnienie === 'string' ? dobor.uzasadnienie : '—'}{typeof dobor.pewnosc === 'string' ? <span className="crm-muted"> (pewność: {dobor.pewnosc})</span> : null}</p>
              <h5>{zNotatki ? 'Podsumowanie notatki' : oferta.mail_id ? 'Podsumowanie maila' : 'Podsumowanie rozmowy'}</h5>
              <p>{typeof analiza.podsumowanie === 'string' ? analiza.podsumowanie : '—'}</p>
              {oferta.poprawka && (
                <>
                  <h5>Poprawka handlowca</h5>
                  <p>„{oferta.poprawka}”{typeof pw.streszczenie === 'string' ? <span className="crm-muted"> → {pw.streszczenie}</span> : null}</p>
                  {asStrings(pw.niezrozumiane).length > 0 && (
                    <p className="crm-text-bad">Niezrozumiane: {asStrings(pw.niezrozumiane).join('; ')}</p>
                  )}
                </>
              )}
              {zalozenia.length > 0 && (
                <>
                  <h5>Założenia</h5>
                  <ul>{zalozenia.map((z, i) => <li key={i}>{z}</li>)}</ul>
                </>
              )}
            </div>
            <div>
              {/* brief pkt 28: oferta sklepowa z kilkoma pozycjami (crm-oferta v12) — tabela nad rozbiciem */}
              {!oficjalna && pozycjeSklep.length > 0 && (pozycjeSklep.length > 1 || Number(pozycjeSklep[0]?.ilosc ?? 1) > 1) && (
                <>
                  <h5>Pozycje ({pozycjeSklep.length}, {pozycjeSklep.reduce((n, p) => n + (Number(p.ilosc) || 1), 0)} szt.)</h5>
                  <table className="crm-poz-table">
                    <thead>
                      <tr><th>Lp</th><th>Produkt</th><th>Opis</th><th className="crm-poz-num">Ilość</th><th className="crm-poz-num">Cena szt.</th><th className="crm-poz-num">Razem</th></tr>
                    </thead>
                    <tbody>
                      {pozycjeSklep.map((p, i) => (
                        <tr key={i} title={p.rozbicie?.length ? p.rozbicie.map((r) => `${[r.opcja, r.wybor].filter(Boolean).join(': ')} ${r.kwota != null ? fmtPln(Number(r.kwota)) : ''}`).join('\n') : undefined}>
                          <td>{p.lp ?? i + 1}</td>
                          <td>{p.produkt || p.nazwa || '—'}{p.product_id != null ? <span className="crm-muted"> (ID {String(p.product_id)})</span> : null}</td>
                          <td>{p.opis || '—'}</td>
                          <td className="crm-poz-num">{Number(p.ilosc) || 1}</td>
                          <td className="crm-poz-num">{p.cena_szt != null ? fmtPln(Number(p.cena_szt)) : '—'}</td>
                          <td className="crm-poz-num"><b>{p.cena_razem != null ? fmtPln(Number(p.cena_razem)) : '—'}</b></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="crm-muted crm-poz-hint">Najedź na wiersz, żeby zobaczyć dopłaty pozycji. Poprawka handlowca może wskazać pozycję: „w pozycji 2 daj 70 lewe”, „dodaj jeszcze jedne 80 prawe”, „usuń trzecią pozycję”.</p>
                </>
              )}
              <h5>Rozbicie ceny</h5>
              {rozbicie.length === 0 ? (
                <span className="crm-muted">—</span>
              ) : (
                <ul className="crm-rozbicie">
                  <li>
                    <span>Cena bazowa</span>
                    <span className="crm-rozbicie-kwota">{fmtPln(oferta.cena_bazowa)}</span>
                  </li>
                  {rozbicie.map((r, i) => (
                    <li key={i} title={r.grupa ?? undefined}>
                      <span>{[r.opcja, r.wybor].filter(Boolean).join(': ') || JSON.stringify(r)}</span>
                      {r.kwota != null && <span className="crm-rozbicie-kwota">{Number(r.kwota) >= 0 ? '+' : ''}{fmtPln(Number(r.kwota))}</span>}
                    </li>
                  ))}
                  <li className="crm-rozbicie-sum">
                    <span>Razem drzwi (= koszyk sklepu)</span>
                    <span className="crm-rozbicie-kwota">{fmtPln(oferta.cena_razem)}</span>
                  </li>
                  {oferta.dostawa_koszt != null && (
                    <>
                      <li>
                        <span>{CRM_DOSTAWA_LABEL[oferta.dostawa ?? ''] ?? 'dostawa'}</span>
                        <span className="crm-rozbicie-kwota">{fmtPln(oferta.dostawa_koszt)}</span>
                      </li>
                      <li className="crm-rozbicie-sum">
                        <span>Razem z dostawą</span>
                        <span className="crm-rozbicie-kwota">{fmtPln(Number(oferta.cena_razem ?? 0) + Number(oferta.dostawa_koszt))}</span>
                      </li>
                    </>
                  )}
                </ul>
              )}
              <h5>Wybory (opcje)</h5>
              <KeyValueTable data={oferta.wybory} />
              {mode === 'pelny' && oferta.koszt_ai_usd != null && <p className="crm-muted">Koszt AI: {Number(oferta.koszt_ai_usd).toFixed(3)} USD</p>}
              {/* 28.11 tryb próbny: czy system wysłałby tę ofertę sam (ocena z pierwszego policzenia; nic nie wysyła) */}
              {mode === 'pelny' && oferta.samodzielnie && (
                <p className={`crm-proba-ocena${oferta.samodzielnie.wyslalbym ? ' crm-proba-ocena--tak' : ''}`}>
                  <b>Tryb próbny:</b>{' '}
                  {oferta.samodzielnie.wyslalbym
                    ? 'system wysłałby tę ofertę sam.'
                    : `system nie wysłałby jej sam — ${(oferta.samodzielnie.powody ?? []).join('; ') || 'brak powodu'}.`}
                </p>
              )}
            </div>
          </div>
        </div>
      </details>

      {/* 03.12 (Tymek): maile i rozmowy z klientem na karcie oferty — bez przeskakiwania na kartę klienta przy pisaniu maila */}
      {oferta.lead_id && <KorespondencjaKlienta leadId={oferta.lead_id} onOpenMail={onOpenMail} />}

      {/* 5. HISTORIA — tylko tryb pełny (właściciel ocenia, gdzie system się myli) */}
      {mode === 'pelny' && (
        <section className="crm-history">
          <h4>Historia</h4>
          {lancuch.length > 1 && (
            <div className="crm-versions">
              {lancuch.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`crm-version${w.id === oferta.id ? ' crm-version--current' : ''}`}
                  onClick={() => w.id !== oferta.id && onOpenOferta(w.id)}
                  title={`${fmtDateTime(w.created_at)} · ${CRM_OFERTA_STATUS[w.status]?.label ?? w.status}${w.poprzednia_id ? ' · poprawka poprzedniej wersji' : ''}`}
                >
                  v{w.wersja}{w.cena_razem != null ? ` · ${fmtPln(w.cena_razem)}` : ''} · <StatusBadge status={w.status} />
                </button>
              ))}
            </div>
          )}
          <Timeline items={zdarzenia} names={names} />
        </section>
      )}
      </div>

      <aside className="crm-k2-side" aria-label="O ofercie">
        <section className="crm-k2-card">
          <h4>W skrócie</h4>
          <div className="crm-o2-skrot">
            <span className="crm-muted">Produkt</span><span>{oferta.produkt || (pending || wstrzymana ? 'jeszcze nie dobrany' : '—')}</span>
            <span className="crm-muted">Cena</span><b>{kwotaTeraz != null ? `${fmtPln(kwotaTeraz)}${oficjalna ? ' brutto' : ''}` : 'po policzeniu'}</b>
            {!oficjalna && oferta.dostawa_koszt != null && <><span className="crm-muted">Dostawa</span><span>{CRM_DOSTAWA_LABEL[oferta.dostawa ?? ''] ?? 'dostawa'} {fmtPln(oferta.dostawa_koszt)}</span></>}
            {!oficjalna && oferta.link_wazny_do && <><span className="crm-muted">Ważna do</span><span className={linkValid === false ? 'crm-text-bad' : undefined}>{fmtDate(oferta.link_wazny_do)}{linkValid === false ? ' — wygasła' : ''}</span></>}
            <span className="crm-muted">Utworzona</span><span>{fmtDateTime(oferta.created_at)}</span>
          </div>
        </section>
        <section className="crm-k2-card">
          <h4>Klient</h4>
          <button type="button" className="crm-link crm-o2-klient" onClick={() => oferta.lead_id && onOpenLead(oferta.lead_id)}>{leadName(oferta.lead)}</button>
          <span className="crm-muted">{[oferta.lead?.miejscowosc, oferta.mail_do || oferta.lead?.email, oferta.lead?.telefon].filter(Boolean).join(' · ') || '—'}</span>
        </section>
        {(oferta.plik_pdf || konfiguracjaPliki(oferta).length > 0) && (
          <section className="crm-k2-card">
            <h4>Pliki</h4>
            {oferta.plik_pdf && <button type="button" className="crm-link" onClick={() => void handleOpenDokument(oferta.plik_pdf as string)}>Oferta PDF{oferta.numer ? ` nr ${oferta.numer}` : ''}</button>}
            {konfiguracjaPliki(oferta).map((sc, i, all) => (
              <button key={sc} type="button" className="crm-link" onClick={() => void handleOpenDokument(sc)}>Konfiguracja producenta{all.length > 1 ? ` ${i + 1}/${all.length}` : ''}</button>
            ))}
          </section>
        )}
        {lancuch.length > 1 && (
          <section className="crm-k2-card">
            <h4>Wersje ({lancuch.length})</h4>
            <ul className="crm-o2-wersje">
              {[...lancuch].reverse().map((w) => (
                <li key={w.id}>
                  <button type="button" className={`crm-link${w.id === oferta.id ? ' crm-o2-wersja--ta' : ''}`} disabled={w.id === oferta.id} onClick={() => onOpenOferta(w.id)}>v{w.wersja}</button>
                  <StatusBadge status={w.status} />
                  <span className="crm-muted">{w.cena_razem != null ? fmtPln(w.cena_razem) : w.brutto != null ? fmtPln(w.brutto) : ''}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
      </div>
    </div>
  )
}

// ---- OFERTA OFICJALNA (brief pkt 21): sekcja z pozycjami, usługami, VAT i dokumentami ----

/** podpis „w stylu X, N próbek” (szkic odpowiedzi i mail oferty, brief pkt 23/30) */
function stylLabel(s: { handlowiec?: string | null; probki?: number | null; probki_zrodlo?: string | null } | null | undefined): string {
  if (!s) return ''
  if (s.probki_zrodlo === 'wspolna') return `styl wspólnej skrzynki${s.probki ? `, ${ileOdm(s.probki, 'próbka', 'próbki', 'próbek')}` : ''}`
  if (s.probki) return `w stylu ${s.handlowiec || 'handlowca'}, ${ileOdm(s.probki, 'próbka', 'próbki', 'próbek')}`
  return 'bez próbek stylu — dodaj skrzynkę handlowca w CRM → Poczta'
}

/**
 * Brief pkt 30 (#159): mail oferty (sklep i oficjalna) w stylu handlowca. Podpis z oferty.mail_styl
 * i przycisk „Napisz w moim stylu” (opcjonalnie „co zmienić”) → crm-szkic mail_oferty. Gdy oferta
 * jest już wysłana (zapisano=false), pokazujemy tekst do skopiowania zamiast nadpisywać ofertę.
 */
function MailOfertyStyl({ oferta, pushToast, onCopied, onSaved }: { oferta: CrmOferta; pushToast: Props['pushToast']; onCopied: (ok: boolean, label: string) => void; onSaved: () => void }) {
  const [gen, setGen] = useState(false)
  const [niezapisany, setNiezapisany] = useState<CrmMailOfertyOdp['mail'] | null>(null)
  const styl = oferta.mail_styl ?? null

  const run = async () => {
    setGen(true)
    const r = await napiszMailOferty(oferta.id)
    setGen(false)
    if (r.error || !r.data?.mail) {
      pushToast(`Nie udało się napisać maila: ${r.error?.message ?? 'brak odpowiedzi'}`, 'error')
      return
    }
    const m = r.data.mail
    if (!r.data.zapisano) {
      setNiezapisany(m)
      pushToast('Oferta jest już po sprawdzeniu — nowy mail pokazany poniżej do skopiowania, oferta bez zmian', 'success')
      return
    }
    setNiezapisany(null)
    pushToast(m.probki ? `Mail gotowy — ${stylLabel(m)}` : 'Mail gotowy — bez próbek stylu', 'success')
    onSaved()
  }

  return (
    <div className="crm-mail-styl">
      <div className="crm-mail-actions">
        {styl && (
          <span className="crm-muted crm-szkic-meta">
            {stylLabel(styl)}{styl.auto === false ? ' · przepisany przyciskiem' : styl.auto ? ' · przy liczeniu oferty' : ''}{styl.utworzono ? ` · ${fmtDateTime(styl.utworzono)}` : ''}
          </span>
        )}
        {/* v3 (27.11): bez osobnego pola „co zmienić” — zmiany w treści idą przez „Poproś o zmianę”; tu tylko jedno kliknięcie */}
        <button type="button" className="btn btn-sm btn-secondary" disabled={gen} onClick={() => void run()} title="Przepisz mail tej oferty Twoim stylem — fakty (pozycje, kwota, link, dostawa) zostają z oferty">
          {gen ? <Spinner inline size={14} /> : null} Przepisz moim stylem
        </button>
        {gen && <span className="crm-muted">System pisze Twoim stylem — zwykle 10–40 s…</span>}
      </div>
      {niezapisany && (
        <div className="crm-mail-niezapisany">
          <p className="crm-muted">Oferta jest już po sprawdzeniu, więc nowej treści nie zapisaliśmy — skopiuj ją stąd ({stylLabel(niezapisany)}).</p>
          <CopyRow label="Temat" value={niezapisany.temat} onCopied={onCopied} />
          <CopyRow label="Treść" value={niezapisany.tresc} multiline onCopied={onCopied} />
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => setNiezapisany(null)}>Zamknij</button>
        </div>
      )}
    </div>
  )
}

function OfertaOficjalnaSekcja({ oferta, onOpenDokument }: { oferta: CrmOferta; onOpenDokument: (sciezka: string) => Promise<void> }) {
  const pozycje = (Array.isArray(oferta.pozycje) ? oferta.pozycje : []) as CrmOfertaPozycja[]
  const uslugi = (Array.isArray(oferta.uslugi) ? oferta.uslugi : []) as CrmUsluga[]
  const fmt2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  return (
    <section className="crm-ofic">
      <div className="crm-screen-head">
        <div className="crm-screen-title">
          <h4>Oferta nr {oferta.numer ?? '…'}{oferta.producent ? <span className="crm-muted"> · {oferta.producent}</span> : null}</h4>
          <div className="crm-screen-sub">
            {oferta.z_montazem ? 'z montażem' : 'bez montażu'}
            {oferta.lokal_mieszkalny != null ? ` · ${oferta.lokal_mieszkalny ? 'obiekt mieszkalny' : 'obiekt niemieszkalny'}` : ''}
            {oferta.rodzaj_lokalu ? ` · ${CRM_RODZAJ_LOKALU[oferta.rodzaj_lokalu] ?? oferta.rodzaj_lokalu}` : ''}
            {oferta.powierzchnia_m2 != null ? ` · ${fmt2(oferta.powierzchnia_m2)} m²` : ''}
          </div>
        </div>
        <div className="crm-skrzynka-btns">
          {oferta.plik_pdf && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void onOpenDokument(oferta.plik_pdf as string)}>Pobierz PDF</button>
          )}
          {/* pkt 29: wszystkie pliki konfiguracji (kilka drzwi / zrzuty), nie tylko pierwszy */}
          {konfiguracjaPliki(oferta).map((sc, i, all) => (
            <button key={sc} type="button" className="btn btn-sm btn-secondary" onClick={() => void onOpenDokument(sc)} title="Plik z konfiguratora producenta">
              {all.length > 1 ? `Konfiguracja ${i + 1}` : 'Plik konfiguracji'}
            </button>
          ))}
        </div>
      </div>
      <table className="crm-pozycje">
        <thead>
          <tr><th>Lp.</th><th>Pozycja</th><th className="crm-num">Ilość</th><th className="crm-num">Netto / szt.</th><th className="crm-num">Netto</th></tr>
        </thead>
        <tbody>
          {pozycje.map((p, i) => (
            <tr key={i}>
              <td>{p.lp ?? i + 1}</td>
              <td>
                <b>{p.nazwa || '—'}</b>
                {p.opis ? <div className="crm-muted">{p.opis}</div> : null}
              </td>
              <td className="crm-num">{p.ilosc ?? 1} {p.jm ?? ''}</td>
              <td className="crm-num">{fmt2(p.netto_szt)}</td>
              <td className="crm-num">{fmt2(p.netto)}</td>
            </tr>
          ))}
          {uslugi.map((u, i) => (
            <tr key={`u${i}`} className="crm-pozycja--usluga">
              <td>{pozycje.length + i + 1}</td>
              <td>{u.nazwa} <span className="crm-muted">(usługa)</span></td>
              <td className="crm-num">1</td>
              <td className="crm-num">{fmt2(u.netto)}</td>
              <td className="crm-num">{fmt2(u.netto)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><td colSpan={4}>Razem netto</td><td className="crm-num">{fmt2(oferta.netto)}</td></tr>
          <tr>
            <td colSpan={4}>
              VAT {oferta.vat_stawka ?? ''}
              {/* crm-oferta-pdf v3: stawka z konfiguracji producenta jest źródłem prawdy — vat_uwaga zaczyna się wtedy tym zdaniem */}
              {oferta.vat_uwaga?.startsWith('Stawka VAT z konfiguracji producenta') && <span className="crm-rodzaj crm-vat-src" title={oferta.vat_uwaga}>z konfiguracji producenta</span>}
            </td>
            <td className="crm-num">{fmt2(oferta.vat_kwota)}</td>
          </tr>
          <tr className="crm-pozycje-sum"><td colSpan={4}>Razem brutto</td><td className="crm-num">{fmt2(oferta.brutto)} zł</td></tr>
        </tfoot>
      </table>
      {oferta.vat_uwaga && <p className="crm-muted crm-ofic-vat">{oferta.vat_uwaga}</p>}
      {oferta.zakres && <p className="crm-ofic-zakres"><b>Zakres:</b> {oferta.zakres}</p>}
      {oferta.konfiguracja_tekst && (
        <details className="crm-details crm-details--inline">
          <summary>Wklejona konfiguracja</summary>
          <pre className="crm-pre">{oferta.konfiguracja_tekst}</pre>
        </details>
      )}
    </section>
  )
}

// ---- HISTORIA KLIENTA (brief pkt 20): jedna oś czasu ze zdarzeń, rozmów i maili ----

function Timeline({ items, names }: { items: CrmZdarzenie[]; names: Map<string, string> }) {
  if (items.length === 0) return <p className="crm-muted">Brak zdarzeń.</p>
  return (
    <ul className="crm-timeline">
      {items.map((z) => {
        const kto = z.kto ? names.get(z.kto) ?? '…' : z.dane?.zrodlo === 'klik' ? '' : 'system'
        const zr = typeof z.dane?.zrodlo === 'string' ? CRM_ZRODLO_LABEL[z.dane.zrodlo] : null
        return (
          <li key={z.id} className={`crm-timeline-item crm-timeline-item--${z.typ}`}>
            <span className="crm-timeline-when">{fmtDateTime(z.created_at)}</span>
            <span className="crm-timeline-typ">{zdarzenieLabel(z.typ, z.dane)}</span>
            <span className="crm-timeline-kto" title={kto || undefined}>
              {kto}
              {zr ? <span className="crm-muted">{kto ? ' ' : ''}({zr})</span> : null}
            </span>
            {z.opis && <span className="crm-timeline-opis"><OpisRozwijany tekst={z.opis} /></span>}
          </li>
        )
      })}
    </ul>
  )
}

// ---- WIDOK LEADA ----

/**
 * Szkic odpowiedzi mailowej (brief pkt 23): `leady.szkic` pisany przez crm-szkic w stylu zalogowanego
 * handlowca. Przycisk zawsze, gdy klient ma e-mail (nie tylko przy „dopytaj”). Szkic znika sam przy
 * zmianie zadania (trigger), a odświeża się jak reszta leada (realtime na crm.leady). Nic nie wysyłamy:
 * „Otwórz w poczcie” = mailto do programu pocztowego, reszta to Kopiuj.
 */
function SzkicOdpowiedzi({ lead, disabled, pushToast, onChanged }: { lead: CrmLead; disabled: boolean; pushToast: Props['pushToast']; onChanged: (szkic: CrmSzkic | null) => void }) {
  const [gen, setGen] = useState(false)
  const [form, setForm] = useState(false)
  const [uwagi, setUwagi] = useState('')
  const [rodzaj, setRodzaj] = useState('')
  const szkic = lead.szkic ?? null
  const email = (lead.email ?? '').trim()
  const zZadania = lead.nastepna_akcja === 'dopytaj' || lead.nastepna_akcja === 'follow_up' ? lead.nastepna_akcja : 'odpowiedz'
  const onCopied = (ok: boolean, label: string) => pushToast(ok ? `Skopiowano: ${label.toLowerCase()}` : 'Nie udało się skopiować — zaznacz tekst i skopiuj ręcznie', ok ? 'success' : 'error')

  const run = async () => {
    setGen(true)
    const r = await generujSzkic(lead.id, { rodzaj: rodzaj || undefined, uwagi })
    setGen(false)
    if (r.error || !r.data) {
      pushToast(`Nie udało się napisać szkicu: ${r.error?.message ?? 'brak odpowiedzi'}`, 'error')
      return
    }
    // wyścig: zadanie zmieniło się, gdy model pisał — szkic wrócił, ale nie jest w leady.szkic; pokazujemy aktualny stan leada
    if (r.data.zapisano === false) {
      pushToast(`Szkic nie został zapisany: ${r.data.powod || 'zadanie klienta zmieniło się w trakcie pisania'}`, 'error')
      setForm(false)
      onChanged(null)
      return
    }
    pushToast(r.data.probki ? `Szkic gotowy — w stylu ${r.data.handlowiec || 'handlowca'} (${ileOdm(r.data.probki, 'próbka', 'próbki', 'próbek')})` : 'Szkic gotowy — bez próbek stylu', 'success')
    setForm(false)
    setUwagi('')
    onChanged(r.data)
  }
  const openInMail = () => {
    if (!szkic) return
    const url = mailtoFor({ mail_do: szkic.mail_do || email, mail_temat: szkic.temat, mail_tresc: szkic.tresc })
    if (!url) {
      pushToast('Brak adresu e-mail klienta — skopiuj treść i wyślij ręcznie', 'error')
      return
    }
    void openExternalUrl(url).then((ok) => {
      if (!ok) pushToast('Nie udało się otworzyć programu pocztowego — skopiuj adres, temat i treść przyciskami Kopiuj', 'error')
    })
  }

  if (!email) return null
  const stylInfo = szkic
    ? szkic.probki
      ? `w stylu ${szkic.handlowiec || 'handlowca'}, ${ileOdm(szkic.probki, 'próbka', 'próbki', 'próbek')}${szkic.probki_zrodlo === 'wspolna' ? ' ze wspólnej skrzynki' : ''}`
      : 'bez próbek stylu — dodaj skrzynkę osobistą handlowca w CRM → Poczta'
    : ''
  const genForm = (
    <div className="crm-szkic-form">
      <label className="crm-pf-field">
        <span className="crm-pf-label">Rodzaj</span>
        <select value={rodzaj} onChange={(e) => setRodzaj(e.target.value)} disabled={gen}>
          <option value="">jak w zadaniu ({CRM_SZKIC_RODZAJ[zZadania]})</option>
          {Object.entries(CRM_SZKIC_RODZAJ).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </label>
      <label className="crm-pf-field crm-szkic-uwagi">
        <span className="crm-pf-label">Co zmienić (opcjonalnie)</span>
        <textarea value={uwagi} onChange={(e) => setUwagi(e.target.value)} rows={2} disabled={gen} placeholder="np. „krócej”, „dopisz, że mamy wolny termin w przyszłym tygodniu”" />
      </label>
      <div className="crm-mail-actions">
        <button type="button" className="btn btn-primary" disabled={gen || disabled} onClick={() => void run()}>
          {gen ? <Spinner inline size={14} /> : null} {szkic ? 'Wygeneruj ponownie' : 'Wygeneruj odpowiedź'}
        </button>
        <button type="button" className="btn btn-sm btn-secondary" disabled={gen} onClick={() => setForm(false)}>Anuluj</button>
        {gen && <span className="crm-muted">System pisze w stylu handlowca — zwykle 10–40 s…</span>}
      </div>
    </div>
  )

  return (
    <section className="crm-szkic">
      <h4>Szkic odpowiedzi</h4>
      {szkic ? (
        <>
          <p className="crm-muted crm-szkic-meta">
            {CRM_SZKIC_RODZAJ[szkic.rodzaj] ?? szkic.rodzaj} · {stylInfo}
            {szkic.auto ? ' · zrobiony automatycznie' : ''}
            {szkic.utworzono ? ` · ${fmtDateTime(szkic.utworzono)}` : ''}
            {szkic.uwagi ? ` · uwagi: „${szkic.uwagi}”` : ''}
          </p>
          <div className="crm-mail-actions crm-mail-actions--top">
            <button type="button" className="btn btn-primary" onClick={openInMail} title="Otwiera w Twoim programie pocztowym gotową wiadomość: adresat, temat i treść. Sprawdź i kliknij Wyślij.">
              Otwórz w poczcie
            </button>
            {!form && (
              <button type="button" className="btn btn-sm btn-secondary" disabled={gen || disabled} onClick={() => setForm(true)}>
                Wygeneruj ponownie
              </button>
            )}
            <span className="crm-muted">Program nie wysyła sam: kliknij „Otwórz w poczcie”, sprawdź i wyślij. Gdy mail wyjdzie z firmowej skrzynki, zadanie zamknie się samo.</span>
          </div>
          {form && genForm}
          <CopyRow label="Adres" value={szkic.mail_do || email} onCopied={onCopied} />
          <CopyRow label="Temat" value={szkic.temat} onCopied={onCopied} />
          <CopyRow label="Treść" value={szkic.tresc} multiline onCopied={onCopied} />
        </>
      ) : form ? (
        genForm
      ) : (
        <div className="crm-mail-actions">
          <button type="button" className="btn btn-sm btn-secondary" disabled={gen || disabled} onClick={() => setForm(true)}>
            Wygeneruj odpowiedź
          </button>
          <span className="crm-muted">
            {lead.nastepna_akcja === 'dopytaj'
              ? 'Przy zadaniu „dopytaj” system pisze szkic sam (do minuty od ustawienia zadania) — albo kliknij, żeby napisać teraz.'
              : 'Gotowa odpowiedź mailowa w stylu zalogowanego handlowca, do otwarcia w poczcie albo skopiowania.'}
          </span>
        </div>
      )}
    </section>
  )
}

type Zakladka = 'korespondencja' | 'rozmowy' | 'wszystko'

function LeadScreen({
  id,
  mode,
  currentUser,
  pushToast,
  onBack,
  onDeleted,
  onOpenOferta,
  onOpenMail,
  onOpenLead,
  onOpenReklamacja,
}: {
  id: string
  mode: CrmMode
  currentUser: CurrentUser | null
  pushToast: Props['pushToast']
  onBack: () => void
  /** po usunięciu klienta: wyjście z karty poza historię ekranów (#142) */
  onDeleted: () => void
  onOpenOferta: (id: string) => void
  onOpenMail: (id: string) => void
  onOpenLead: (id: string) => void
  onOpenReklamacja: (id: string) => void
}) {
  const [lead, setLead] = useState<CrmLead | null>(null)
  // #142: po „Usuń klienta” realtime (DELETE na leady/oferty/zdarzenia) odpalał przeładowanie,
  // fetchLead zwracał null i karta pokazywała „Nie znaleziono klienta” zamiast zniknąć
  const goneRef = useRef(false)
  // brief pkt 31: wynik klienta (Zamówił / Przegrany z powodem / Przywróć do gry), menu „…” z usuwaniem
  const [wynikForm, setWynikForm] = useState<{ ofertaId: string | null } | null>(null)
  const [wynikBusy, setWynikBusy] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  // v3: notatka „Czego chce” w trybie edycji (zlecenie oferty z notatki) i menu „+ Nowa oferta”
  const [notatkaEdit, setNotatkaEdit] = useState(false)
  const [nowaOfertaMenu, setNowaOfertaMenu] = useState(false)
  // karta v2: lewa kolumna — korespondencja / rozmowy / wszystko (null = domyślna wg tego, co klient ma)
  const [zakladka, setZakladka] = useState<Zakladka | null>(null)
  useEffect(() => setZakladka(null), [id])
  const [rozmowy, setRozmowy] = useState<CrmRozmowa[]>([])
  const [maile, setMaile] = useState<CrmMail[]>([])
  const etyk = useEtykiety()
  const [oferty, setOferty] = useState<CrmOferta[]>([])
  const [zdarzenia, setZdarzenia] = useState<CrmZdarzenie[]>([])
  // dokumenty klienta (brief pkt 22): karta pomiarowa / umowa / protokół z crm.dokumenty
  const [dokumenty, setDokumenty] = useState<CrmDokument[]>([])
  const [dokForm, setDokForm] = useState<{ rodzaj: DokumentRodzaj; istniejacy?: CrmDokument } | null>(null)
  const [dokWynik, setDokWynik] = useState<CrmDokumentOdp | null>(null)
  // brief pkt 26: możliwe duplikaty tego klienta (rpc duplikaty_leada) + otwarty panel łączenia
  const [duplikaty, setDuplikaty] = useState<CrmDuplikatLeada[]>([])
  const [polacz, setPolacz] = useState<CrmDuplikatLeada | null>(null)
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<CrmError | null>(null)
  const [saving, setSaving] = useState(false)
  // #162: ręczna wartość klienta — null = nie edytujemy, string = treść pola
  const [wartoscEdit, setWartoscEdit] = useState<string | null>(null)
  const [wartoscBusy, setWartoscBusy] = useState(false)
  // 21.11 (test UX): „Zamówił” na karcie pyta o kwotę zamiast zapisywać od razu (pomyłka jednym kliknięciem, 0 zł w statystykach)
  const [zamowilForm, setZamowilForm] = useState<string | null>(null)
  // brief pkt 32 (29.11): wszystkie zamówienia klienta (widok crm.zamowienia_klienta) i „Nowe zamówienie”
  const [zamowieniaKl, setZamowieniaKl] = useState<CrmZamowienieKlienta[]>([])
  const [noweZamBusy, setNoweZamBusy] = useState(false)
  // 21.11: opis zadania w pasku „Następny krok” — pełny po „więcej”
  const [opisPelny, setOpisPelny] = useState(false)
  // notatka handlowca (brief pkt 15): edytowalna kopia leady.podsumowanie; „Zleć ofertę” wysyła ją do rpc
  const [notatka, setNotatka] = useState('')
  const [notatkaDirty, setNotatkaDirty] = useState(false)
  // po zleceniu oferta `przelicz` pojawia się dopiero po ~15 s — przez 2 min odpytujemy mimo braku oferty
  const [zleconoAt, setZleconoAt] = useState<number | null>(null)

  const load = useCallback(async (silent = false) => {
    if (goneRef.current) return
    if (!silent) setLoading(true)
    // jedna runda zapytań naraz (wcześniej: lead → 6 zapytań → nazwiska, trzy rundy po kolei)
    const [{ data: l, error: err }, r, o, z, m, dk, dp, zk] = await Promise.all([
      fetchLead(id),
      fetchRozmowy(id),
      fetchOfertyLeada(id),
      fetchZdarzenia({ leadId: id }),
      fetchMaileLeada(id, { zTrescia: true }),
      fetchDokumenty(id),
      fetchDuplikatyLeada(id),
      fetchZamowieniaKlienta(id),
    ])
    if (goneRef.current) return
    setError(err)
    setLead(l)
    setNotatkaDirty((dirty) => {
      if (!dirty) setNotatka(l?.podsumowanie ?? '')
      return dirty
    })
    if (l) {
      setRozmowy(r.data)
      setOferty(o.data)
      setZdarzenia(z.data)
      setMaile(m.data)
      if (!dk.error) setDokumenty(dk.data)
      if (!dp.error) setDuplikaty(dp.data)
      if (!zk.error) setZamowieniaKl(zk.data)
    }
    setLoading(false)
    // nazwiska autorów zdarzeń dochodzą po pokazaniu karty
    if (l) {
      const names = await fetchProfileNames(z.data.map((e) => e.kto ?? ''))
      if (!goneRef.current) setNames(names)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])
  useOnCrmReshow(() => void load(true))

  // 11.12 (Paczka 4, U13/U79): niezapisana notatka nie ginie po wyjściu z karty — szkic w localStorage,
  // przywracany przy powrocie do klienta; zapis / zlecenie oferty / „Anuluj” go usuwa
  const szkicSprawdzonyRef = useRef<string | null>(null)
  useEffect(() => {
    if (!lead || lead.id !== id) return
    if (szkicSprawdzonyRef.current !== lead.id) {
      szkicSprawdzonyRef.current = lead.id
      const szkic = szkicDoPrzywrocenia(czytajSzkicNotatki(lead.id), lead.podsumowanie)
      if (szkic != null && !notatkaDirty) {
        setNotatka(szkic)
        setNotatkaDirty(true)
        setNotatkaEdit(true)
        pushToast('Przywrócono niezapisaną notatkę', 'info')
        return
      }
    }
    if (notatkaDirty) zapiszSzkicNotatki(lead.id, notatka)
    else usunSzkicNotatki(lead.id)
  }, [lead, id, notatka, notatkaDirty, pushToast])

  const silentReload = useCallback(() => void load(true), [load])
  const czekaNaOferte = zleconoAt != null && Date.now() - zleconoAt < 120_000
  usePolling(oferty.some((o) => o.status === 'przelicz') || czekaNaOferte, silentReload)
  // realtime (filtr po stronie serwera): ten lead, jego oferty i zdarzenia (transkrypcja notatki głosowej, nowa oferta, zadanie)
  const debouncedReload = useDebounced(silentReload)
  const rtFilters = useMemo(() => ({ leady: `id=eq.${id}`, oferty: `lead_id=eq.${id}`, zdarzenia: `lead_id=eq.${id}`, dokumenty: `lead_id=eq.${id}` }), [id])
  useCrmRealtime(() => debouncedReload(), rtFilters)
  const [nagrywanieBusy, setNagrywanieBusy] = useState(false)

  const handleNagranie = async (n: Nagranie) => {
    if (!lead) return
    setNagrywanieBusy(true)
    const err = await zlecOferteZNagrania(lead.id, n.blob, n.contentType)
    setNagrywanieBusy(false)
    if (err) {
      pushToast(`Nie udało się wysłać nagrania: ${err.message}`, 'error')
      return
    }
    pushToast('Nagranie wysłane — system spisuje notatkę i liczy ofertę (ok. minuty)', 'success')
    setNotatkaDirty(false)
    setZleconoAt(Date.now())
    await load(true)
  }

  // 09.12 (sesje ról, handlowiec): sama notatka z rozmowy — bez zlecania oferty
  const handleZapiszNotatke = async () => {
    if (!lead) return
    setSaving(true)
    const err = await zapiszNotatkeLeada(lead.id, notatka, currentUser?.id ?? null)
    setSaving(false)
    if (err) {
      pushToast(`Nie zapisano notatki: ${err.message}`, 'error')
      return
    }
    setNotatkaDirty(false)
    setNotatkaEdit(false)
    pushToast('Notatka zapisana', 'success')
    await load(true)
  }

  const handleZlecOferte = async () => {
    if (!lead) return
    const tekst = notatka.trim()
    if (!tekst) {
      pushToast('Wpisz notatkę: co klient chce, jakie drzwi, wymiar, kolor', 'error')
      return
    }
    setSaving(true)
    const err = await zlecOferteZNotatki(lead.id, tekst)
    setSaving(false)
    if (err) {
      pushToast(`Nie udało się zlecić oferty: ${err.message}`, 'error')
      return
    }
    pushToast('Zlecono ofertę z notatki — system liczy, zwykle do minuty', 'success')
    setNotatkaDirty(false)
    setZleconoAt(Date.now())
    await load(true)
  }

  // brief pkt 20: „Zrobione” / „Dodaj zadanie” przez panel z następnym krokiem (rpc zamknij_zadanie)
  const [zadanieDialog, setZadanieDialog] = useState(false)
  // #150: „Zmień zadanie” — ten sam dialog, zapis przez edytujZadanie (bez zdarzenia „zrobione”)
  const [zadanieEdycja, setZadanieEdycja] = useState(false)
  const confirmZadanie = async (z: CrmZamknijZadanie) => {
    if (!lead || !currentUser) return
    setSaving(true)
    const err = zadanieEdycja ? await edytujZadanie(lead, z, currentUser.id) : await zamknijZadanie(lead.id, z)
    setSaving(false)
    if (err) {
      pushToast(`Nie udało się zapisać: ${err.message}`, 'error')
      return
    }
    pushToast(zadanieEdycja ? 'Zadanie zmienione' : z.nastepna_akcja ? `Zapisane — następne: ${CRM_AKCJA[z.nastepna_akcja]?.label ?? z.nastepna_akcja}` : 'Zadanie zrobione', 'success')
    setZadanieDialog(false)
    setZadanieEdycja(false)
    await load(true)
  }
  const handleZrobione = () => setZadanieDialog(true)

  // edycja danych kontaktowych (brief pkt 20)
  const [dane, setDane] = useState<{ nazwa: string; telefon: string; email: string; miejscowosc: string; profil_social: string; zrodlo: string; zrodlo_szczegol: string; firma: CrmFirmaPola } | null>(null)
  const saveDane = async () => {
    if (!lead || !dane) return
    setSaving(true)
    let err = await updateLeadDane(lead.id, dane)
    setSaving(false)
    // 24.11 (Tymek): ten sam numer / e-mail ma już inny klient → zamiast błędu pytamy, czy połączyć obu w jednego
    if (err?.kind === 'duplikat' && err.inny) {
      const inny = err.inny
      const kto = inny.nazwa || inny.telefon || inny.email || 'bez nazwy'
      const ok = await appConfirm(
        `${err.message} Połączyć obu klientów w jednego? Oferty, rozmowy, maile i historia „${kto}” (${CRM_LEAD_STATUS[inny.status] ?? inny.status}) przejdą do tego klienta, a tamten wpis zniknie. Tego nie da się cofnąć.`,
        { title: 'Ten klient już jest w CRM', confirmLabel: 'Połącz klientów', tone: 'danger' },
      )
      if (!ok) return
      setSaving(true)
      const pol = await polaczLeady(lead.id, inny.id)
      if (pol.error) {
        setSaving(false)
        pushToast(`Nie udało się połączyć: ${pol.error.message}`, 'error')
        return
      }
      err = await updateLeadDane(lead.id, dane)
      setSaving(false)
      if (err) {
        pushToast(`Klienci połączeni, ale danych nie udało się zapisać: ${err.message}`, 'error')
        await load(true)
        return
      }
      pushToast(`Klienci połączeni, dane zapisane`, 'success')
      setDane(null)
      await load(true)
      return
    }
    if (err) {
      pushToast(err.message, 'error')
      return
    }
    pushToast('Dane klienta zapisane', 'success')
    setDane(null)
    await load(true)
  }

  // „Oferta z montażem” (brief pkt 21): formularz pod sekcją „Czego chce”
  const [oficForm, setOficForm] = useState(false)
  // 08.12: „Z cennika producenta…” z notatki — nowe liczenie (rodzaj Cennik) z treścią notatki jako rozpiską
  const [oficStart, setOficStart] = useState<{ rodzaj: 'cennik'; tekst: string } | null>(null)
  // 16.12: nowe liczenie ofert (sklep / cennik / PDF) dla wszystkich z dostępem do CRM — stary formularz pod linkiem w kroku 1
  const nowyFlow = true

  const handleOpenDokument = async (sciezka: string) => {
    const r = await signedUrlDokument(sciezka)
    if (r.error || !r.data) {
      pushToast(`Nie udało się pobrać dokumentu: ${r.error?.message ?? 'brak linku'}`, 'error')
      return
    }
    if (!(await openExternalUrl(r.data))) pushToast('Nie udało się otworzyć dokumentu w przeglądarce', 'error')
  }

  // brief pkt 22: po wygenerowaniu PDF otwieramy podpisany link z odpowiedzi (10 min) — bez drugiego wywołania
  const handleDokumentCreated = (odp: CrmDokumentOdp) => {
    setDokForm(null)
    setDokWynik(odp)
    const label = CRM_DOKUMENT_RODZAJ[odp.rodzaj]?.label ?? odp.rodzaj
    pushToast(`${label}${odp.numer ? ` nr ${odp.numer}` : ''} gotowa — otwieram PDF`, 'success')
    void openExternalUrl(odp.url)
    void load(true)
  }
  const handleDokumentStatus = async (d: CrmDokument, status: string) => {
    if (status === d.status) return
    // runda 4 (tester CRM): status przestawiał się jednym kliknięciem w każdą stronę — Podpisana / Anulowana → Projekt
    // przywracało „generuj ponownie” i numer podpisanej umowy wracał do użycia
    if (!dozwoloneStatusyDokumentu(d).includes(status)) {
      pushToast('Tej zmiany statusu nie da się zrobić (podpisanej ani anulowanej umowy nie cofamy — przygotuj nową)', 'error')
      return
    }
    const nr = d.numer ? ` nr ${d.numer}` : ''
    if (d.status === 'podpisana' && status === 'anulowana') {
      if (!(await appConfirm('Anulować PODPISANY dokument? Tego nie da się cofnąć.', { title: 'Anulowanie podpisanego', confirmLabel: 'Anuluj dokument', tone: 'danger' }))) return
    } else if (d.rodzaj === 'umowa' && status === 'anulowana') {
      // 09.12 (sesje ról, handlowiec): Projekt/Wysłana → Anulowana szło jednym wyborem z listy, bez odwrotu
      if (!(await appConfirm(`Umowa${nr} dostanie status „Anulowana”. Tego nie da się cofnąć — numer nie wróci do użycia, trzeba będzie przygotować nową umowę.`, { title: 'Anulowanie umowy', confirmLabel: 'Tak, anuluj umowę', cancelLabel: 'Nie, zostaw', tone: 'danger' }))) return
    } else if (d.rodzaj === 'umowa' && status === 'podpisana') {
      // 09.12: „Podpisana” blokuje dalsze zmiany statusu — pytamy, zanim się zamknie
      if (!(await appConfirm(`Oznaczyć umowę${nr} jako PODPISANĄ? Potem statusu nie da się już zmienić z listy (zostaje tylko odstąpienie od umowy).`, { title: 'Umowa podpisana', confirmLabel: 'Tak, podpisana', cancelLabel: 'Nie, zostaw', tone: 'danger' }))) return
    } else if (d.status === 'wyslana' && status === 'projekt') {
      if (!(await appConfirm('Klient dostał już tę umowę do podpisu (Autenti). Cofnąć na „Projekt”? Nowy PDF będzie się różnił od wysłanego.', { title: 'Cofnięcie wysłanej umowy', confirmLabel: 'Cofnij na projekt', tone: 'danger' }))) return
    }
    const err = await updateDokumentStatus(d.id, status, { dokument: d, userId: currentUser?.id ?? null })
    if (err) {
      pushToast(`Nie udało się zmienić statusu: ${err.message}`, 'error')
      return
    }
    setDokumenty((ds) => ds.map((x) => (x.id === d.id ? { ...x, status } : x)))
  }
  // D19 (28.11, decyzja właściciela): odstąpienie od podpisanej umowy — powód + potwierdzenie, powód trafia do historii
  const handleOdstapienie = async (d: CrmDokument) => {
    if (!moznaOdstapicOdUmowy(d)) return
    const nr = d.numer ? ` nr ${d.numer}` : ''
    const tekst = await appPrompt(`Klient odstępuje od podpisanej umowy${nr}. Wpisz powód (trafi do historii klienta), np. „odstąpienie w terminie 14 dni”.`, { title: 'Odstąpienie od umowy', confirmLabel: 'Dalej' })
    if (tekst == null) return
    const powod = powodOdstapienia(tekst)
    if (!powod) {
      pushToast('Wpisz powód odstąpienia (co najmniej 3 znaki)', 'error')
      return
    }
    if (!(await appConfirm(`Umowa${nr} dostanie status „Anulowana”. Tego nie da się cofnąć — numer umowy nie wróci do użycia. Powód: „${powod}”.`, { title: 'Odstąpienie od umowy', confirmLabel: 'Anuluj umowę', tone: 'danger' }))) return
    const { error: err, klientStatus } = await odstapOdUmowy(d, powod, currentUser?.id ?? null)
    if (err) {
      pushToast(`Nie udało się zapisać odstąpienia: ${err.message}`, 'error')
      return
    }
    setDokumenty((ds) => ds.map((x) => (x.id === d.id ? { ...x, status: 'anulowana' } : x)))
    // D19 (doprecyzowanie): baza po migracji 20261128052200 oznacza klienta „Przegrany (rezygnacja)”
    pushToast(`Umowa${nr} anulowana (odstąpienie), powód zapisany w historii${klientStatus === 'przegrany' ? ' — klient: Przegrany (rezygnacja)' : ''}`, 'success')
    void load(true)
  }

  if (loading) return <Spinner center label="Ładowanie klienta…" />
  if (error) return <ErrorBox error={error} />
  if (!lead) {
    return (
      <div className="crm-screen">
        <button type="button" className="btn btn-sm btn-secondary" onClick={onBack}>Wróć</button>
        <p className="no-results">Nie znaleziono klienta.</p>
      </div>
    )
  }

  const activeOferta = oferty.find((o) => o.status === 'do_sprawdzenia' || o.status === 'przelicz' || o.status === 'wstrzymana')
  const ostatnia = ostatniaOferta(oferty)
  const zamkniety = lead.status === 'wygrany' || lead.status === 'przegrany'
  const wartosc = wartoscKlienta(lead.wartosc_szac, ostatnia, lead.wartosc_wstepna)
  const wartoscZmiana = wartosc.reczna ? [...zdarzenia].filter((z) => z.typ === 'wartosc_zmieniona').sort((a, b) => b.created_at.localeCompare(a.created_at))[0] : undefined
  const zapiszWartosc = async (kwota: number | null) => {
    setWartoscBusy(true)
    const err = await ustawWartoscKlienta(lead, kwota, currentUser?.id ?? '')
    setWartoscBusy(false)
    if (err) {
      pushToast(`Nie udało się zapisać wartości: ${err.message}`, 'error')
      return
    }
    setWartoscEdit(null)
    pushToast(kwota == null ? 'Wartość wraca do kwoty z oferty' : 'Wartość klienta zapisana', 'success')
    await load(true)
  }
  const handleWynik = async (wynik: CrmWynik, opts: { powod?: string; notatka?: string; ofertaId?: string | null } = {}) => {
    setWynikBusy(true)
    const err = await oznaczWynik(lead.id, wynik, opts)
    setWynikBusy(false)
    if (err) {
      pushToast(`Nie udało się zapisać wyniku: ${err.message}`, 'error')
      return
    }
    setWynikForm(null)
    pushToast(wynik === 'wygrany' ? 'Zapisano: klient zamówił' : wynik === 'przegrany' ? 'Zapisano: klient przegrany' : 'Klient wrócił do gry — ma nowe zadanie', 'success')
    await load(true)
  }
  // brief pkt 32: kolejne zamówienie — klient wraca do gry, poprzednie zamówienie zostaje policzone (≠ „Cofnij »Zamówił«”)
  const handleNoweZamowienie = async () => {
    if (noweZamBusy) return
    const notatka = await appPrompt('Klient wraca do gry z nową ofertą. Poprzednie zamówienie zostaje w historii.\n\nCzego dotyczy nowe zamówienie? (można zostawić puste)', {
      title: 'Nowe zamówienie',
      confirmLabel: 'Nowe zamówienie',
    })
    if (notatka == null) return
    setNoweZamBusy(true)
    const err = await noweZamowienie(lead.id, notatka)
    setNoweZamBusy(false)
    if (err) {
      pushToast(`Nie udało się zapisać nowego zamówienia: ${err.message}`, 'error')
      return
    }
    pushToast('Nowe zamówienie: klient wrócił do gry, poprzednie zamówienie zostało w historii', 'success')
    await load(true)
  }
  const handleDelete = async () => {
    const ok = await appConfirm(
      `Usunąć klienta „${leadName(lead)}”? Razem z nim znikną: ${ileOdm(oferty.length, 'oferta', 'oferty', 'ofert')}, ${ileOdm(dokumenty.length, 'dokument', 'dokumenty', 'dokumentów')}, ${ileOdm(rozmowy.length, 'rozmowa', 'rozmowy', 'rozmów')} i cała historia. Maile zostaną, ale bez powiązania. Tego nie da się cofnąć.`,
      { title: 'Usuwanie klienta', confirmLabel: 'Usuń klienta', cancelLabel: 'Nie, zostaw', tone: 'danger' },
    )
    if (!ok) return
    setSaving(true)
    const err = await deleteLead(lead.id)
    setSaving(false)
    if (err) { pushToast(`Nie udało się usunąć klienta: ${err.message}`, 'error'); return }
    goneRef.current = true
    pushToast('Klient usunięty', 'success')
    onDeleted()
  }

  // karta klienta v3 (makieta „Karta klienta — propozycja”, 27.11): etapy, jedno „Co teraz”, trzy kolumny —
  // Klient (dane, etykiety, duplikat) | Historia (jedna, z filtrem; mail na górze) | Sprawa (czego chce, oferty, dokumenty)
  const tab: Zakladka = zakladka ?? 'wszystko'
  const krokStan = lead.nastepny_krok ? terminState(lead.nastepny_krok) : null
  const ofertyOdNajnowszej = [...oferty].sort((a, b) => b.created_at.localeCompare(a.created_at))
  const ofertyBiezace = ofertyOdNajnowszej.filter((o) => o.status !== 'robocza')
  const ofertyStare = ofertyOdNajnowszej.filter((o) => o.status === 'robocza')
  const plikiOfert = [...oferty].reverse().flatMap((o) => [
    ...(o.plik_pdf ? [{ key: `${o.id}-pdf`, label: `Oferta nr ${o.numer ?? '…'} v${o.wersja} (PDF)`, sciezka: o.plik_pdf, at: o.updated_at }] : []),
    ...konfiguracjaPliki(o).map((sc, i, all) => ({
      key: `${o.id}-konf-${i}`,
      label: `Konfiguracja producenta${all.length > 1 ? ` ${i + 1}/${all.length}` : ''} do oferty nr ${o.numer ?? '…'} v${o.wersja}`,
      sciezka: sc,
      at: o.created_at,
    })),
  ])
  // oferta w karcie: tytuł, kwota, stan, data, „Otwórz” — wynik (zamówił / nie) tylko w „Co teraz” (makieta: bez dublowania przy ofercie)
  const OfertaWiersz = ({ o }: { o: CrmOferta }) => {
    // 11.12 (Paczka 4, U56): oferta ze sklepu — do kiedy ważny link do koszyka
    const waznosc = waznoscOferty(o)
    return (
    <li className={`crm-k3-oferta${o.status === 'robocza' ? ' crm-k3-oferta--old' : ''}`}>
      <div className="crm-k3-oferta-top">
        <button type="button" className="crm-k3-oferta-tytul" onClick={() => onOpenOferta(o.id)} title={o.produkt || o.streszczenie || 'Otwórz ofertę'}>{tytulOferty(o)}</button>
        <b className="crm-k3-oferta-kwota">{fmtPln(kwotaOferty(o))}</b>
      </div>
      <div className="crm-k3-oferta-top">
        <span className="crm-muted" title={CRM_OFERTA_RODZAJ[o.rodzaj ?? 'sklep']?.title}>
          <StatusBadge status={o.status} /> {o.rodzaj === 'oficjalna' ? `PDF${o.numer ? ` ${o.numer}` : ''}${o.z_montazem === false ? ' bez montażu' : ''}` : 'sklep'} · v{o.wersja} · {fmtDate(o.created_at)}
          {waznosc && <> · <span className={waznosc.wygasla ? 'crm-text-bad' : undefined}>{waznosc.tekst}</span></>}
        </span>
        <button type="button" className="crm-link" onClick={() => onOpenOferta(o.id)}>Otwórz</button>
      </div>
    </li>
    )
  }
  const etapy = etapyKlienta(lead.status, oferty, dokumenty)
  const bezMontazu = zamowilBezMontazu(lead.status, oferty)
  const ofertyDoUmowy = wybierzOfertyDoUmowy(oferty)
  const umowy = umowyKlienta(dokumenty)
  const umowaPowod = umowaZablokowanaPowod(oferty)
  const maUmowe = umowy.length > 0
  const liczySie = activeOferta?.status === 'przelicz' || (czekaNaOferte && !activeOferta)
  // brief pkt 32: podpowiedź „Wygląda na nowe zamówienie” (bez AI, nic nie dzieje się samo) — klient „Zamówił”, a ma zadanie
  // handlowe albo ofertę zrobioną po dacie zamówienia
  const zadanieHandlowe = lead.nastepna_akcja === 'przygotuj_oferte' || lead.nastepna_akcja === 'dopytaj' || lead.nastepna_akcja === 'follow_up'
  const wynikT = lead.wynik_at ? Date.parse(lead.wynik_at) : NaN
  const ofertaPoZamowieniu = Number.isFinite(wynikT) ? ofertyOdNajnowszej.find((o) => Date.parse(o.created_at) > wynikT) : undefined
  const noweZamowieniePodpowiedz = lead.status === 'wygrany' && (zadanieHandlowe || ofertaPoZamowieniu != null)
  const zamowieniaSuma = zamowieniaKl.reduce((a, z) => a + (z.kwota ?? 0), 0)
  const zamowieniaBezKwoty = zamowieniaKl.filter((z) => z.kwota == null).length
  const noweZamowienieBtn = (klasa: string) => (
    <button type="button" className={klasa} disabled={noweZamBusy || wynikBusy} onClick={() => void handleNoweZamowienie()} title="Klient, który już zamówił, chce zamówić coś jeszcze: wraca do gry z nową ofertą, a poprzednie zamówienie zostaje w historii i w statystykach">
      {noweZamBusy ? <Spinner inline size={14} /> : null} Nowe zamówienie
    </button>
  )
  // „Czego chce”: tekst do czytania; pole notatki (zleca ofertę z notatki) dopiero po „Popraw / zleć ofertę” — przy wizycie bez notatki od razu
  const notatkaOtwarta = notatkaEdit || (lead.zrodlo === 'wizyta' && !lead.podsumowanie)
  const otworzMail = () => {
    setZakladka('korespondencja')
    window.setTimeout(() => document.querySelector('.crm-k3-historia')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }
  const edytujDane = () => setDane({ nazwa: lead.nazwa ?? '', telefon: lead.telefon ?? '', email: lead.email ?? '', miejscowosc: lead.miejscowosc ?? '', profil_social: lead.profil_social ?? '', zrodlo: lead.zrodlo ?? '', zrodlo_szczegol: lead.zrodlo_szczegol ?? '', firma: lead.nip || lead.firma_nazwa ? firmaZLeada(lead) : { ...FIRMA_PUSTA } })
  const usunZadanieKlienta = async () => {
    if (!(await appConfirm('Usunąć to zadanie? Klient zniknie z listy „Do zrobienia”, w historii zostanie ślad.'))) return
    setSaving(true)
    const err = await usunZadanie(lead, currentUser?.id ?? '')
    setSaving(false)
    if (err) { pushToast(`Nie udało się usunąć zadania: ${err.message}`, 'error'); return }
    pushToast('Zadanie usunięte', 'success')
    void load(true)
  }
  const zamowilBtn = (
    <button type="button" className="btn btn-success" disabled={wynikBusy} aria-expanded={zamowilForm != null} onClick={() => setZamowilForm(wartosc.kwota != null ? String(wartosc.kwota).replace('.', ',') : '')} title="Klient zamówił: zapytam o kwotę, potem zadanie się zamknie, a najnowsza wysłana oferta dostanie status „Zaakceptowana”">
      Zamówił
    </button>
  )
  const nieZamowiBtn = (
    <button type="button" className="btn btn-secondary" disabled={wynikBusy} onClick={() => setWynikForm({ ofertaId: null })} aria-expanded={wynikForm != null}>
      Nie zamówi…
    </button>
  )
  const przywrocBtn = (
    <button
      type="button"
      className="btn btn-secondary"
      disabled={wynikBusy}
      onClick={() => void handleWynik('w_grze')}
      title={lead.status === 'wygrany' ? 'Cofa pomyłkowe „Zamówił”: klient wraca do gry z nowym zadaniem (oferta zostaje zaakceptowana)' : 'Klient wraca do gry z nowym zadaniem „Zapytaj o decyzję”'}
    >
      {wynikBusy ? <Spinner inline size={14} /> : null} {lead.status === 'wygrany' ? 'Cofnij „Zamówił”' : 'Przywróć do gry'}
    </button>
  )
  const przygotujUmoweBtn = (
    <span className={umowaPowod ? 'crm-btn-locked' : undefined} title={umowaPowod ?? CRM_DOKUMENT_RODZAJ.umowa.title}>
      <button type="button" className="btn btn-primary" disabled={saving || Boolean(umowaPowod)} onClick={() => { setDokWynik(null); setDokForm({ rodzaj: 'umowa' }); window.setTimeout(() => document.querySelector('.crm-k3-dokumenty')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50) }}>
        Przygotuj umowę
      </button>
    </span>
  )
  // przycisk głównej akcji zadania (to samo, co dotąd w pasku „Następny krok”)
  const akcjaZadania: ReactNode = !lead.nastepna_akcja ? null
    : lead.nastepna_akcja === 'przygotuj_oferte' && activeOferta ? (
      activeOferta.status === 'wstrzymana' ? (
        <button type="button" className="btn btn-primary" onClick={() => onOpenOferta(activeOferta.id)} title="Przeczytaj ustalenia z rozmowy / maila i zleć policzenie oferty">Sprawdź ustalenia</button>
      ) : activeOferta.status === 'przelicz' ? (
        <span className="crm-muted"><Spinner inline size={14} /> system liczy ofertę…</span>
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => onOpenOferta(activeOferta.id)}>Otwórz ofertę</button>
      )
    ) : lead.nastepna_akcja === 'oddzwon' ? (
      <>
        {telHref(lead.telefon) && <button type="button" className="btn btn-primary" onClick={() => void zadzwonDo(lead.telefon, leadName(lead))}>Zadzwoń</button>}
        <button type="button" className="btn btn-secondary" disabled={saving || zadanieDialog} onClick={handleZrobione} title="Użyj tylko, gdy dzwoniłeś z innego telefonu niż Ringostat">Zrobione ręcznie</button>
      </>
    ) : (
      <button type="button" className="btn btn-primary" disabled={saving || zadanieDialog} onClick={handleZrobione}>Zrobione</button>
    )

  return (
    <div className="crm-screen crm-k3">
      <nav className="crm-k3-okruchy" aria-label="Ścieżka">
        <button type="button" className="crm-link" onClick={onBack}>← Wróć</button>
        <span className="crm-muted">/</span>
        <span className="crm-muted">{leadName(lead)}</span>
      </nav>

      {/* NAGŁÓWEK: kto + jak się skontaktować + wartość */}
      <header className="crm-k3-head">
        <div className="crm-k3-head-main">
          <div className="crm-k3-head-title">
            <h2>{leadName(lead)}</h2>
            <span className={`crm-pill ${LEAD_PILL[lead.status ?? ''] ?? ''}`}>{lead.status === 'wygrany' && wartosc.kwota != null ? `Zamówił · ${fmtPln(wartosc.kwota)}` : CRM_LEAD_STATUS[lead.status ?? ''] ?? lead.status ?? '—'}</span>
          </div>
          <div className="crm-k3-head-sub">
            {[lead.kategoria || null, lead.miejscowosc || null].filter(Boolean).join(' · ') || 'kategoria nieznana'}
            {lead.zrodlo ? <> · <KanalBadge zrodlo={lead.zrodlo} /></> : null}
            {lead.kampania ? <span className="crm-muted"> · kampania: {lead.kampania}</span> : null}
          </div>
          {zamkniety && <div className={`crm-lead-wynik crm-lead-wynik--${lead.status}`}>{opisWyniku(lead)}</div>}
        </div>
        <div className="crm-k3-wartosc" title={wartosc.reczna ? 'Wartość wpisana ręcznie — liczy się w lejku zamiast kwoty z oferty' : wartosc.wstepna ? 'Cena orientacyjna podana klientowi w rozmowie / mailu — liczy się w lejku do czasu oferty' : 'Ostatnia oferta klienta (bez starych wersji)'}>
          <span className="crm-k3-label">Wartość</span>
          {wartoscEdit != null ? (
            <form
              className="crm-wartosc-form"
              onSubmit={(e) => {
                e.preventDefault()
                const n = parseKwota(wartoscEdit)
                if (n == null) {
                  pushToast('Wpisz kwotę brutto, np. 12 500', 'error')
                  return
                }
                void zapiszWartosc(n)
              }}
            >
              <label className="crm-wartosc-pole">
                <input type="text" inputMode="decimal" aria-label="Wartość brutto w zł" autoFocus value={wartoscEdit} onChange={(e) => setWartoscEdit(e.target.value)} placeholder="np. 12 500" disabled={wartoscBusy} /> zł
              </label>
              <span className="crm-wartosc-akcje">
                <button type="submit" className="btn btn-sm btn-primary" disabled={wartoscBusy}>{wartoscBusy ? <Spinner inline size={14} /> : null} Zapisz</button>
                <button type="button" className="btn btn-sm btn-secondary" disabled={wartoscBusy} onClick={() => setWartoscEdit(null)}>Anuluj</button>
              </span>
              <span className="crm-muted">Np. rabat albo mniejsze zamówienie. Liczy się w lejku zamiast kwoty z oferty.</span>
            </form>
          ) : (
            <>
              <b className="crm-k3-kwota">{wartosc.kwota != null ? fmtPln(wartosc.kwota) : '—'}</b>
              <span className="crm-k3-wartosc-skad">
                {wartosc.reczna
                  ? <>wpisana ręcznie{wartoscZmiana ? ` · ${(wartoscZmiana.kto && names.get(wartoscZmiana.kto)) || 'ktoś z zespołu'}, ${fmtDate(wartoscZmiana.created_at)}` : ''}</>
                  : ostatnia ? <>z oferty {fmtDate(ostatnia.created_at)}{ostatnia.rodzaj === 'oficjalna' ? ', brutto' : ''}</>
                  : wartosc.wstepna ? 'wstępnie z rozmowy'
                  : 'bez oferty'}
                {' · '}
                <button type="button" className="crm-link" onClick={() => setWartoscEdit(wartosc.kwota != null ? String(wartosc.kwota).replace('.', ',') : '')} title="Wpisz wartość ręcznie (np. rabat, mniejsze zamówienie)">zmień</button>
                {wartosc.reczna && (
                  <>
                    {' · '}
                    <button type="button" className="crm-link" disabled={wartoscBusy} onClick={() => void zapiszWartosc(null)}>
                      {ostatnia ? `wróć do kwoty z oferty (${fmtPln(kwotaOferty(ostatnia))})` : 'usuń'}
                    </button>
                  </>
                )}
              </span>
            </>
          )}
        </div>
        <div className="crm-k3-head-akcje">
          {lead.telefon && telHref(lead.telefon) ? (
            <button type="button" className="btn btn-secondary" onClick={() => void zadzwonDo(lead.telefon, leadName(lead))} title="Zadzwoń przez Ringostat Smart Phone">{lead.telefon}</button>
          ) : null}
          {lead.email && <button type="button" className="btn btn-secondary" onClick={otworzMail}>Napisz mail</button>}
          <div className="crm-menu">
            <button type="button" className="btn btn-secondary crm-menu-btn" aria-label="Więcej: edytuj dane, zadanie, wynik, usuń klienta" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>…</button>
            {menuOpen && (
              <div className="crm-menu-lista" role="menu">
                <button type="button" role="menuitem" className="crm-menu-item" disabled={saving} onClick={() => { setMenuOpen(false); edytujDane() }}>Edytuj dane klienta</button>
                {lead.nastepna_akcja && (
                  <button type="button" role="menuitem" className="crm-menu-item" disabled={saving || zadanieDialog} onClick={() => { setMenuOpen(false); setZadanieEdycja(true); setZadanieDialog(true) }}>Zmień zadanie</button>
                )}
                {lead.nastepna_akcja && (
                  <button type="button" role="menuitem" className="crm-menu-item" disabled={saving} onClick={() => { setMenuOpen(false); void usunZadanieKlienta() }}>Usuń zadanie</button>
                )}
                {zamkniety && (
                  <button type="button" role="menuitem" className="crm-menu-item" disabled={wynikBusy} onClick={() => { setMenuOpen(false); void handleWynik('w_grze') }}>{lead.status === 'wygrany' ? 'Cofnij „Zamówił”' : 'Przywróć do gry'}</button>
                )}
                <button type="button" role="menuitem" className="crm-menu-item crm-menu-item--danger" disabled={saving} onClick={() => { setMenuOpen(false); void handleDelete() }} title="Usuń klienta ze wszystkim, co ma w CRM (nieodwracalne)">
                  Usuń klienta…
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ETAPY SPRAWY */}
      <ol className="crm-etapy" aria-label="Etap sprawy">
        {etapy.map((e, i) => (
          <li key={e.nazwa + i} className={`crm-etap crm-etap--${e.stan}`} aria-current={e.stan === 'on' ? 'step' : undefined}>
            <span className="crm-etap-nr" aria-hidden="true">{e.stan === 'done' ? '✓' : e.stan === 'stop' ? '×' : e.stan === 'skip' ? '–' : i + 1}</span>
            <span className="crm-etap-tekst">{e.nazwa}</span>
          </li>
        ))}
      </ol>

      {noweZamowieniePodpowiedz && (
        <div className="crm-baner crm-baner--warn crm-k3-nowe-zam" role="status">
          <span>
            <b>Wygląda na nowe zamówienie.</b>{' '}
            {ofertaPoZamowieniu
              ? `Klient zamówił ${lead.wynik_at ? fmtDate(lead.wynik_at) : 'wcześniej'}, a potem dostał nową ofertę (${tytulOferty(ofertaPoZamowieniu)}).`
              : `Klient już zamówił, a ma zadanie „${CRM_AKCJA[lead.nastepna_akcja ?? '']?.label ?? lead.nastepna_akcja}”.`}{' '}
            Jeśli to kolejne zamówienie, kliknij — klient wróci do gry, a poprzednie zamówienie zostanie w historii.
          </span>
          {noweZamowienieBtn('btn btn-sm btn-primary')}
        </div>
      )}

      {/* CO TERAZ — jedyne kolorowe miejsce */}
      {lead.nastepna_akcja ? (
        <section className={`crm-k2-krok${krokStan === 'overdue' ? ' crm-k2-krok--late' : ''}`} aria-label="Co teraz">
          <div className="crm-k2-krok-tekst">
            <span className="crm-k2-krok-label">{krokStan === 'overdue' ? 'Zaległe' : 'Co teraz'}{lead.nastepny_krok ? ` · ${krokStan === 'today' ? 'dziś' : fmtDate(lead.nastepny_krok)}` : ''}</span>
            <span className="crm-k2-krok-tytul">{CRM_AKCJA[lead.nastepna_akcja]?.label ?? lead.nastepna_akcja}</span>
            {(lead.akcja_opis || CRM_AKCJA[lead.nastepna_akcja]?.hint) && (
              <span className={`crm-k2-krok-opis${opisPelny ? ' crm-k2-krok-opis--pelny' : ''}`}>
                {lead.akcja_opis || CRM_AKCJA[lead.nastepna_akcja]?.hint}
                {(lead.akcja_opis?.length ?? 0) > 150 && (
                  <>
                    {' '}
                    <button type="button" className="crm-link" onClick={() => setOpisPelny((v) => !v)}>{opisPelny ? 'mniej' : 'więcej'}</button>
                  </>
                )}
              </span>
            )}
            {lead.nastepna_akcja === 'oddzwon' && <span className="crm-muted">Zadanie zamknie się samo po rozmowie z Ringostatu.</span>}
          </div>
          <div className="crm-k3-teraz-akcje">
            {akcjaZadania}
            {lead.nastepna_akcja === 'przygotuj_oferte' && activeOferta && activeOferta.status !== 'przelicz' && (
              <button type="button" className="btn btn-secondary" disabled={saving || zadanieDialog} onClick={handleZrobione} title="Zamknij zadanie i ustaw następny krok">Zrobione</button>
            )}
            {!zamkniety && zamowilBtn}
            {!zamkniety && nieZamowiBtn}
            <button type="button" className="crm-link" disabled={saving || zadanieDialog} onClick={() => { setZadanieEdycja(true); setZadanieDialog(true) }} title="Zmień rodzaj, termin albo opis zadania">Przełóż / zmień</button>
          </div>
        </section>
      ) : (
        !zadanieDialog && (
          <section className={`crm-k2-krok${lead.status === 'przegrany' ? ' crm-k2-krok--brak' : ''}`} aria-label="Co teraz">
            <div className="crm-k2-krok-tekst">
              <span className="crm-k2-krok-label">Co teraz</span>
              <span className="crm-k2-krok-tytul">
                {lead.status === 'wygrany' ? (maUmowe ? 'Klient zamówił — umów pomiar albo montaż' : bezMontazu ? 'Klient zamówił w sklepie — zamówienie w realizacji (szczegóły w Zamówieniach)' : 'Przygotuj umowę na montaż i umów pomiar')
                  : lead.status === 'przegrany' ? 'Sprawa zamknięta — klient nie zamówił'
                  : 'Brak zadania — klient nie pojawia się w „Do zrobienia”'}
              </span>
              {lead.status === 'wygrany' && !maUmowe && !bezMontazu && umowaPowod && <span className="crm-k2-krok-opis">{umowaPowod}</span>}
              {bezMontazu && !maUmowe && <span className="crm-k2-krok-opis">Bez oferty z montażem — umowy i pomiaru nie ma. Gdy klient zechce montaż, zrób ofertę z montażem.</span>}
            </div>
            <div className="crm-k3-teraz-akcje">
              {lead.status === 'wygrany' && !maUmowe && !bezMontazu && przygotujUmoweBtn}
              {lead.status !== 'przegrany' && <button type="button" className={lead.status === 'wygrany' && !maUmowe && !bezMontazu ? 'btn btn-secondary' : 'btn btn-primary'} disabled={saving} onClick={() => setZadanieDialog(true)}>{lead.status === 'wygrany' && !bezMontazu ? 'Umów pomiar / montaż' : 'Dodaj zadanie'}</button>}
              {!zamkniety && zamowilBtn}
              {!zamkniety && nieZamowiBtn}
              {zamkniety && przywrocBtn}
            </div>
          </section>
        )
      )}
      {zadanieDialog && (
        <CrmZadanieDialog
          klient={leadName(lead)}
          biezaceZadanie={lead.nastepna_akcja}
          busy={saving}
          onConfirm={confirmZadanie}
          onCancel={() => { setZadanieDialog(false); setZadanieEdycja(false) }}
          edycja={zadanieEdycja && lead.nastepna_akcja ? {
            akcja: lead.nastepna_akcja,
            zaDni: lead.nastepny_krok ? Math.max(0, Math.round((new Date(lead.nastepny_krok).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000)) : 0,
            opis: (lead.akcja_opis ?? '').replace(CRM_AKCJA[lead.nastepna_akcja]?.hint ?? '\u0000', '').trim(),
            termin: lead.nastepny_krok ? String(lead.nastepny_krok).slice(0, 10) : null,
          } : undefined}
        />
      )}
      {zamowilForm != null && (
        <form
          className="crm-box crm-zamowil-form"
          aria-label="Klient zamówił"
          onSubmit={(e) => {
            e.preventDefault()
            const n = zamowilForm.trim() ? parseKwota(zamowilForm) : null
            if (zamowilForm.trim() && n == null) {
              pushToast('Wpisz kwotę brutto, np. 12 500 — albo zostaw puste', 'error')
              return
            }
            // zwiad 21.11: blokada od pierwszego kliknięcia (podwójny Enter zapisywał kwotę i wynik dwa razy)
            if (wynikBusy) return
            setWynikBusy(true)
            void (async () => {
              if (n != null && n !== wartosc.kwota) {
                const err = await ustawWartoscKlienta(lead, n, currentUser?.id ?? '')
                if (err) {
                  setWynikBusy(false)
                  pushToast(`Nie udało się zapisać kwoty: ${err.message}`, 'error')
                  return
                }
              }
              setZamowilForm(null)
              await handleWynik('wygrany')
            })()
          }}
        >
          <b>{leadName(lead)} zamówił — za ile?</b>
          <label className="crm-wartosc-pole">
            <input type="text" inputMode="decimal" aria-label="Wartość zamówienia brutto w zł" autoFocus value={zamowilForm} onChange={(e) => setZamowilForm(e.target.value)} placeholder="np. 12 500" disabled={wynikBusy} /> zł
          </label>
          <span className="crm-muted">{ostatnia ? 'Podpowiadam kwotę z ostatniej oferty — popraw, jeśli klient zamówił inaczej.' : 'Klient nie ma oferty — wpisz, za ile zamówił, żeby liczyło się w statystykach.'} Zadanie się zamknie, a najnowsza wysłana oferta dostanie status „Zaakceptowana”.</span>
          <span className="crm-wartosc-akcje">
            <button type="submit" className="btn btn-success" disabled={wynikBusy}>{wynikBusy ? <Spinner inline size={14} /> : null} Zapisz: zamówił</button>
            <button type="button" className="btn btn-secondary" disabled={wynikBusy} onClick={() => setZamowilForm(null)}>Anuluj</button>
          </span>
        </form>
      )}
      {wynikForm && (
        <WynikPrzegranyForm
          busy={wynikBusy}
          hint={wynikForm.ofertaId ? 'Ta oferta dostanie status „Odrzucona”, otwarte zadanie się zamknie, klient zniknie z „Do zrobienia”.' : undefined}
          onCancel={() => setWynikForm(null)}
          onConfirm={(powod, notatka) => void handleWynik('przegrany', { powod, notatka, ofertaId: wynikForm.ofertaId })}
        />
      )}
      {dane && (
        <section className="crm-box crm-pf crm-dane-edit" aria-label="Edycja danych kontaktowych">
          <div className="crm-pf-grid">
            <label className="crm-pf-field"><span className="crm-pf-label">Imię i nazwisko / firma</span><input type="text" value={dane.nazwa} onChange={(e) => setDane({ ...dane, nazwa: e.target.value })} disabled={saving} autoComplete="off" /></label>
            <label className="crm-pf-field"><span className="crm-pf-label">Telefon</span><input type="tel" value={dane.telefon} onChange={(e) => setDane({ ...dane, telefon: e.target.value })} disabled={saving} autoComplete="off" /></label>
            <label className="crm-pf-field"><span className="crm-pf-label">E-mail</span><input type="email" value={dane.email} onChange={(e) => setDane({ ...dane, email: e.target.value })} disabled={saving} autoComplete="off" /></label>
            <label className="crm-pf-field"><span className="crm-pf-label">Profil Facebook / Instagram</span><input type="text" value={dane.profil_social} onChange={(e) => setDane({ ...dane, profil_social: e.target.value })} disabled={saving} autoComplete="off" placeholder="link albo @nazwa" /></label>
            <label className="crm-pf-field"><span className="crm-pf-label">Skąd klient</span><select value={dane.zrodlo} onChange={(e) => setDane({ ...dane, zrodlo: e.target.value })} disabled={saving}><option value="">—</option>{Object.entries(CRM_KANAL).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
            <label className="crm-pf-field"><span className="crm-pf-label">Szczegół źródła</span><input type="text" value={dane.zrodlo_szczegol} onChange={(e) => setDane({ ...dane, zrodlo_szczegol: e.target.value })} disabled={saving} autoComplete="off" placeholder="np. na który numer dzwonił, kto polecił" /></label>
            <label className="crm-pf-field"><span className="crm-pf-label">Miejscowość</span><input type="text" value={dane.miejscowosc} onChange={(e) => setDane({ ...dane, miejscowosc: e.target.value })} disabled={saving} autoComplete="off" /></label>
            <CrmFirmaPolaForm
              value={dane.firma}
              onChange={(f) => setDane((d) => (d ? { ...d, firma: f } : d))}
              disabled={saving}
              pushToast={pushToast}
              onPobrano={(r) => setDane((d) => (d ? { ...d, nazwa: d.nazwa.trim() ? d.nazwa : r.nazwa, miejscowosc: d.miejscowosc.trim() ? d.miejscowosc : (r.miasto ?? '') } : d))}
            />
          </div>
          <div className="crm-poczta-actions">
            <button type="button" className="btn btn-sm btn-primary" disabled={saving} onClick={() => void saveDane()}>{saving ? <Spinner inline size={14} /> : null} Zapisz</button>
            <button type="button" className="btn btn-sm btn-secondary" disabled={saving} onClick={() => setDane(null)}>Anuluj</button>
          </div>
        </section>
      )}
      {polacz && (
        <CrmPolaczPanel
          a={{ id: lead.id, nazwa: lead.nazwa, email: lead.email, telefon: lead.telefon, miejscowosc: lead.miejscowosc }}
          b={{ id: polacz.id, nazwa: polacz.nazwa, email: polacz.email, telefon: polacz.telefon, miejscowosc: polacz.miejscowosc }}
          powod={polacz.powod}
          pewnosc={polacz.pewnosc}
          opisA={`${zdarzenia.length} wpisów historii, ${oferty.length} ofert, ${dokumenty.length} dokumentów`}
          pushToast={pushToast}
          onCancel={() => setPolacz(null)}
          onDone={(celId) => {
            setPolacz(null)
            // ten klient był źródłem → zniknął, przechodzimy na kartę celu; inaczej odświeżamy
            if (celId !== lead.id) onOpenLead(celId)
            else void load(true)
          }}
        />
      )}
      {oficForm && (
        <CrmOfertaOficjalnaForm
          leadId={lead.id}
          klient={leadName(lead)}
          pushToast={pushToast}
          onCreated={(ofertaId, nowe) => {
            setOficForm(false)
            setOficStart(null)
            setZleconoAt(Date.now())
            if (nowe && ofertaId) onOpenOferta(ofertaId)
            else void load(true)
          }}
          onCancel={() => { setOficForm(false); setOficStart(null) }}
          pozwolNoweLiczenie={nowyFlow}
          startRodzaj={oficStart?.rodzaj}
          startTekst={oficStart?.tekst}
        />
      )}

      <div className="crm-k3-cols">
        {/* LEWA: o kliencie */}
        <aside className="crm-k3-lewa" aria-label="O kliencie">
          <section className="crm-karta">
            <div className="crm-karta-head">
              <h3>Klient</h3>
              {!dane && <button type="button" className="crm-link" disabled={saving} onClick={edytujDane} title="Popraw nazwę, telefon, e-mail, profil, miejscowość, NIP i dane firmy">Edytuj</button>}
            </div>
            <dl className="crm-k3-dl">
              <div><dt>Telefon</dt><dd>{lead.telefon ? <CrmTelefon telefon={lead.telefon} nazwa={lead.nazwa} /> : <span className="crm-muted">brak</span>}</dd></div>
              <div><dt>E-mail</dt><dd>{lead.email ? <span className="crm-copy-value">{lead.email}</span> : <span className="crm-muted">brak</span>}</dd></div>
              {lead.profil_social ? <div><dt>Facebook / Instagram</dt><dd className="crm-copy-value">{lead.profil_social}</dd></div> : null}
              <div><dt>Miejscowość</dt><dd>{lead.miejscowosc || <span className="crm-muted">—</span>}</dd></div>
              {(lead.nip || lead.firma_nazwa) && (
                <div>
                  <dt>Firma</dt>
                  <dd>
                    {lead.firma_nazwa ? <span className="crm-copy-value">{lead.firma_nazwa}</span> : null}
                    {lead.nip ? <span className="crm-firma-linia">NIP <span className="crm-copy-value">{formatNip(lead.nip)}</span>{lead.regon ? ` · REGON ${lead.regon}` : ''}{lead.krs ? ` · KRS ${lead.krs}` : ''}</span> : null}
                    {adresFirmy(lead) ? <span className="crm-firma-linia crm-copy-value">{adresFirmy(lead)}</span> : null}
                    {(lead.vat_status || lead.firma_zrodlo) && (
                      <span className="crm-firma-linia crm-muted">
                        {lead.vat_status ? `VAT: ${lead.vat_status} · ` : ''}{ZRODLO_FIRMY[lead.firma_zrodlo ?? ''] ?? lead.firma_zrodlo}{lead.firma_sprawdzono_at ? `, ${fmtDate(lead.firma_sprawdzono_at)}` : ''}
                      </span>
                    )}
                  </dd>
                </div>
              )}
              <OpiekunWiersz lead={lead} pushToast={pushToast} onZmiana={() => void load(true)} />
              <div><dt>Skąd przyszedł</dt><dd>{lead.zrodlo ? CRM_KANAL[lead.zrodlo]?.label ?? lead.zrodlo : '—'}{lead.zrodlo_szczegol ? ` — ${lead.zrodlo_szczegol}` : ''}{lead.kampania ? `, kampania „${lead.kampania}”` : ''}</dd></div>
              <div><dt>Pierwszy kontakt</dt><dd>{fmtDate(lead.created_at)}</dd></div>
              {lead.ostatnia_rozmowa_at && <div><dt>Ostatnia rozmowa</dt><dd>{fmtDateTime(lead.ostatnia_rozmowa_at)}</dd></div>}
              {(lead.inne_kontakty?.length ?? 0) > 0 && (
                <div>
                  <dt>Inne dane (połączeni klienci)</dt>
                  <dd>
                    <ul className="crm-inne-kontakty">
                      {(lead.inne_kontakty ?? []).map((k, i) => (
                        <li key={i} title={k.polaczono ? `połączono ${fmtDateTime(k.polaczono)}` : undefined}>
                          {[k.nazwa, k.telefon, k.email, k.miejscowosc].filter((x) => (x ?? '').trim()).join(' · ') || '—'}
                          {k.zrodlo && CRM_KANAL[k.zrodlo] ? <span className="crm-muted"> · {CRM_KANAL[k.zrodlo].label}</span> : null}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              )}
            </dl>
            <div className="crm-k3-etykiety">
              <span className="crm-k3-label">Etykiety</span>
              <EtykietyRow
                leadId={lead.id}
                slugi={lead.etykiety}
                slownik={etyk.mapa}
                pushToast={pushToast}
                onChanged={(slugi) => setLead((l) => (l ? { ...l, etykiety: slugi } : l))}
              />
            </div>
          </section>
          {/* brief pkt 26: możliwe duplikaty — mała karta, „Porównaj i połącz” otwiera panel nad kolumnami */}
          {duplikaty.length > 0 && (
            <section className="crm-baner crm-baner--warn crm-k3-dup" aria-label="Możliwy duplikat">
              <b>Możliwy duplikat{duplikaty.length > 1 ? ` (${duplikaty.length})` : ''}</b>
              {duplikaty.map((d) => (
                <div key={d.id} className="crm-k3-dup-row">
                  <button type="button" className="crm-link" onClick={() => onOpenLead(d.id)} title="Otwórz kartę tego klienta">{(d.nazwa || d.telefon || d.email || 'Klient bez nazwy').trim()}</button>
                  <span>{d.powod}{d.status ? ` · ${CRM_LEAD_STATUS[d.status] ?? d.status}` : ''}</span>
                  <button type="button" className="crm-link" disabled={saving || (polacz != null && polacz.id !== d.id)} onClick={() => setPolacz(polacz?.id === d.id ? null : d)}>
                    {polacz?.id === d.id ? 'Zamknij porównanie' : 'Porównaj i połącz'}
                  </button>
                </div>
              ))}
            </section>
          )}
        </aside>

        {/* ŚRODEK: jedna historia z filtrem; mail do klienta na górze */}
        <section className="crm-karta crm-k3-historia" aria-label="Historia kontaktu">
          <div className="crm-karta-head">
            <h3>Historia</h3>
            <div className="crm-seg" role="group" aria-label="Pokaż">
              {([
                ['wszystko', 'Wszystko', null],
                ['korespondencja', 'Maile', maile.length],
                ['rozmowy', 'Rozmowy', rozmowy.length],
              ] as Array<[Zakladka, string, number | null]>).map(([k, label, n]) => (
                <button key={k} type="button" className={`crm-seg-btn${tab === k ? ' crm-seg-btn--on' : ''}`} aria-pressed={tab === k} onClick={() => setZakladka(k)}>
                  {label}{n != null ? <span className="crm-seg-n">{n}</span> : null}
                </button>
              ))}
            </div>
          </div>
          {lead.email && (
            <div className="crm-k3-composer">
              {/* brief pkt 23: szkic odpowiedzi mailowej w stylu handlowca */}
              <SzkicOdpowiedzi
                lead={lead}
                disabled={saving}
                pushToast={pushToast}
                onChanged={(szkic) => {
                  // null = szkic nie zapisany (wyścig) — nie wstawiamy do stanu, tylko przeładowujemy leada
                  if (szkic) setLead((l) => (l ? { ...l, szkic } : l))
                  void load(true)
                }}
              />
            </div>
          )}
          {tab === 'korespondencja' && <CrmKorespondencja maile={maile} onOpenMail={onOpenMail} />}
          {tab === 'rozmowy' && (
            <div className="crm-k2-rozmowy">
              {rozmowy.length === 0 ? (
                <p className="crm-muted">Brak rozmów zapisanych z Ringostatu.</p>
              ) : (
                <ul className="crm-calls">
                  {rozmowy.map((r) => {
                    const st = r.status_przetwarzania ? CRM_ROZMOWA_STATUS[r.status_przetwarzania] ?? { label: r.status_przetwarzania, cls: 'crm-status--muted' } : null
                    return (
                      <li key={r.id} className={`crm-call${r.status_przetwarzania === 'blad' ? ' crm-call--blad' : ''}`}>
                        <div className="crm-call-head">
                          <span className="crm-call-when">{fmtDateTime(r.data_rozmowy ?? r.created_at)}</span>
                          <span className={`crm-call-dir crm-call-dir--${r.kierunek ?? 'x'}`}>{r.kierunek === 'przychodzaca' ? 'przychodząca' : r.kierunek === 'wychodzaca' ? 'wychodząca' : r.kierunek ?? '—'}</span>
                          <span className="crm-call-meta">{r.odebrana === false ? 'nieodebrana' : fmtDuration(r.czas_s)}</span>
                          {/* SPRAWA (wynik AI) — tylko tryb pełny; kanał rozmowy = zawsze telefon */}
                          {mode === 'pelny' && r.typ && <span className="crm-call-typ" title="Sprawa (z analizy)">{CRM_SPRAWA[r.typ] ?? r.typ}</span>}
                          {r.kategoria && <span className="crm-call-typ">{r.kategoria}</span>}
                          {r.nastepna_akcja && <AkcjaChip akcja={r.nastepna_akcja} />}
                          {r.ivr && <span className="crm-muted">IVR {r.ivr}</span>}
                          {mode === 'pelny' && st && <span className={`crm-status ${st.cls}`}>{st.label}</span>}
                          {r.link_nagrania && (
                            <ExtLink href={r.link_nagrania} title="Nagranie w Ringostacie (otwiera przeglądarkę)">nagranie</ExtLink>
                          )}
                        </div>
                        {r.status_przetwarzania === 'blad' && r.blad && <p className="crm-text-bad">{r.blad}</p>}
                        {r.podsumowanie && <p className="crm-call-summary">{r.podsumowanie}</p>}
                        {r.transkrypcja && (
                          <details className="crm-details crm-details--inline">
                            <summary>Transkrypcja</summary>
                            <pre className="crm-pre">{r.transkrypcja}</pre>
                          </details>
                        )}
                        {mode === 'pelny' && r.analiza && (
                          <details className="crm-details crm-details--inline">
                            <summary>Analiza AI{r.koszt_ai_usd != null ? ` · ${Number(r.koszt_ai_usd).toFixed(3)} USD` : ''}</summary>
                            <div className="crm-details-body"><KeyValueTable data={r.analiza} /></div>
                          </details>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )}
          {tab === 'wszystko' && (
            <div className="crm-history">
              <CrmHistoria zdarzenia={zdarzenia} rozmowy={rozmowy} maile={maile} names={names} mode={mode} onOpenMail={onOpenMail} onOpenOferta={onOpenOferta} onOpenPlik={(s) => void handleOpenDokument(s)} />
            </div>
          )}
        </section>

        {/* PRAWA: sprawa — czego chce, oferty, dokumenty */}
        <aside className="crm-k3-prawa" aria-label="Sprawa">
          <section className="crm-karta">
            <div className="crm-karta-head">
              <h3>Czego chce</h3>
              {!notatkaOtwarta && !liczySie && (
                <button type="button" className="crm-link" onClick={() => setNotatkaEdit(true)} title="Dopisz notatkę z rozmowy, zapisz ją albo zleć z niej ofertę">Edytuj notatkę</button>
              )}
            </div>
            {notatkaOtwarta ? (
              <div className="crm-notatka">
                {/* brief pkt 15: notatka handlowca → „Zleć ofertę” liczy ofertę z jej treści */}
                <textarea
                  className="crm-fix-textarea"
                  rows={4}
                  value={notatka}
                  onChange={(e) => {
                    setNotatka(e.target.value)
                    setNotatkaDirty(true)
                  }}
                  disabled={saving}
                  placeholder="Notatka: jakie drzwi, wymiar, kolor, okucia, dostawa czy odbiór…"
                  aria-label="Notatka handlowca"
                />
                <div className="crm-mail-actions">
                  {liczySie ? (
                    <span className="crm-muted"><Spinner inline size={14} /> system liczy ofertę z notatki…</span>
                  ) : (
                    <>
                      <button type="button" className="btn btn-sm btn-primary" disabled={saving || !notatkaDirty} onClick={() => void handleZapiszNotatke()} title="Zapisz notatkę z rozmowy — bez liczenia oferty">
                        Zapisz notatkę
                      </button>
                      <button type="button" className="btn btn-sm btn-secondary" disabled={saving || !notatka.trim()} onClick={() => void handleZlecOferte().then(() => setNotatkaEdit(false))} title="System przeanalizuje notatkę, dobierze produkty ze sklepu podrzwi.pl, policzy cenę i napisze mail">
                        {nowyFlow ? (activeOferta ? 'Nowa wersja ze sklepu' : 'Oferta ze sklepu') : activeOferta ? 'Zleć nową wersję oferty' : 'Zleć ofertę'}
                      </button>
                      {/* 08.12: wybór, z czego liczyć — sklep (jak dotąd) albo cennik / katalog producenta (nowe liczenie) */}
                      {nowyFlow && (
                        <button type="button" className="btn btn-sm btn-secondary" disabled={saving || !notatka.trim() || oficForm} title="Notatka jako rozpiska → wiersze z cennika producenta (wybierzesz producenta i cennik, np. Katalog Bastion)" onClick={() => void (async () => {
                          if (notatkaDirty && lead) {
                            const err = await zapiszNotatkeLeada(lead.id, notatka, currentUser?.id ?? null)
                            if (err) { pushToast(`Nie zapisano notatki: ${err.message}`, 'error'); return }
                            setNotatkaDirty(false)
                          }
                          setOficStart({ rodzaj: 'cennik', tekst: notatka.trim() })
                          setOficForm(true)
                          setNotatkaEdit(false)
                        })()}>
                          Z cennika / katalogu…
                        </button>
                      )}
                    </>
                  )}
                  {/* brief pkt 18: notatka głosowa → transkrypcja do podsumowania → oferta jak z notatki pisanej */}
                  {!liczySie && <CrmNagrajNotatke onRecorded={handleNagranie} busy={nagrywanieBusy} disabled={saving} />}
                  {notatkaEdit && <button type="button" className="crm-link" onClick={() => { setNotatkaEdit(false); setNotatka(lead.podsumowanie ?? ''); setNotatkaDirty(false) }}>Anuluj</button>}
                </div>
                {notatkaDirty && <span className="crm-muted">niezapisane zmiany — „Zapisz notatkę” albo zlecenie oferty zapisze je</span>}
              </div>
            ) : (
              <p className="crm-k3-czego">{lead.podsumowanie || <span className="crm-muted">Brak podsumowania — uzupełni się samo z rozmów i maili.</span>}</p>
            )}
            {liczySie && !notatkaOtwarta && <span className="crm-muted"><Spinner inline size={14} /> system liczy ofertę…</span>}
            {lead.brakuje && <div className="crm-baner crm-baner--warn crm-k3-brakuje"><span><b>Brakuje:</b> {lead.brakuje}</span></div>}
          </section>

          <section className="crm-karta">
            <div className="crm-karta-head">
              <h3>Oferty</h3>
              {lead.status === 'wygrany' && noweZamowienieBtn('btn btn-sm btn-secondary crm-k3-nowe-zam-btn')}
              <div className="crm-menu">
                <button type="button" className="btn btn-sm btn-secondary" aria-haspopup="menu" aria-expanded={nowaOfertaMenu} disabled={saving || oficForm} onClick={() => setNowaOfertaMenu((v) => !v)}>+ Nowa oferta</button>
                {nowaOfertaMenu && (
                  <div className="crm-menu-lista" role="menu">
                    <button type="button" role="menuitem" className="crm-menu-item" onClick={() => { setNowaOfertaMenu(false); setNotatkaEdit(true) }}>Z notatki — system dobierze i policzy</button>
                    <button type="button" role="menuitem" className="crm-menu-item" onClick={() => { setNowaOfertaMenu(false); setOficStart(null); setOficForm(true) }}>{nowyFlow ? 'Wybierz sposób: sklep, cennik / katalog albo PDF producenta' : 'Z PDF — z konfiguracji producenta (z montażem albo bez)'}</button>
                  </div>
                )}
              </div>
            </div>
            {oferty.length === 0 ? (
              <p className="crm-muted">Brak ofert dla tego klienta.</p>
            ) : (
              <>
                <ul className="crm-k3-oferty">
                  {(ofertyBiezace.length ? ofertyBiezace : ofertyStare.slice(0, 1)).map((o) => <OfertaWiersz key={o.id} o={o} />)}
                </ul>
                {ofertyBiezace.length > 0 && ofertyStare.length > 0 && (
                  <details className="crm-details crm-details--inline">
                    <summary>Starsze wersje ({ofertyStare.length})</summary>
                    <ul className="crm-k3-oferty">{ofertyStare.map((o) => <OfertaWiersz key={o.id} o={o} />)}</ul>
                  </details>
                )}
              </>
            )}
          </section>

          {/* brief pkt 32: wszystkie zamówienia klienta — także gdy jest znów w grze z kolejnym zamówieniem */}
          {zamowieniaKl.length > 0 && (
            <section className="crm-karta crm-k3-zamowienia">
              <div className="crm-karta-head">
                <h3>Zamówienia</h3>
                <span className="crm-muted">{ileOdm(zamowieniaKl.length, 'zamówienie', 'zamówienia', 'zamówień')}</span>
              </div>
              <ul className="crm-k3-zam-lista">
                {zamowieniaKl.map((z) => (
                  <li key={z.zdarzenie_id} className="crm-k3-zam" title={z.opis ?? undefined}>
                    <span>{fmtDate(z.zamowiono_at)}</span>
                    <span className="crm-muted">{z.zrodlo === 'baselinker' ? `sklep${z.bl_id ? ` · BL ${z.bl_id}` : ''}` : 'ręcznie'}</span>
                    <b>{z.kwota != null ? fmtPln(z.kwota) : '—'}</b>
                  </li>
                ))}
              </ul>
              {zamowieniaKl.length > 1 && (
                <div className="crm-k3-zam-suma">
                  <span>Razem</span>
                  <b>{fmtPln(zamowieniaSuma)}</b>
                  {zamowieniaBezKwoty > 0 && <span className="crm-muted">bez {ileOdm(zamowieniaBezKwoty, 'zamówienia', 'zamówień', 'zamówień')} z nieznaną kwotą</span>}
                </div>
              )}
            </section>
          )}

          {/* 01.12: reklamacje klienta (sprawy w zakładce Reklamacje) + ręczne zgłoszenie */}
          <CrmReklamacjeKlienta leadId={lead.id} pushToast={pushToast} onOpenReklamacja={onOpenReklamacja} />

          {/* dokumenty klienta (brief pkt 22): kroki — karta pomiarowa, umowa, protokół; zablokowane z opisem, kiedy będą dostępne */}
          <section className="crm-karta crm-k3-dokumenty">
            <h3>Dokumenty</h3>
            {dokWynik && !dokForm && (
              <div className={`crm-box crm-dok-wynik${dokWynik.rodzaj === 'umowa' ? ' crm-dok-wynik--umowa' : ''}`}>
                <b>{CRM_DOKUMENT_RODZAJ[dokWynik.rodzaj]?.label ?? dokWynik.rodzaj}{dokWynik.numer ? ` nr ${dokWynik.numer}` : ''} gotowa.</b>{' '}
                {dokWynik.rodzaj === 'umowa' ? 'Obejrzyj PDF przed wysłaniem do Autenti — nic nie wysłaliśmy. Po wysłaniu ustaw status „Wysłana”.' : 'PDF otworzył się w przeglądarce; jeśli nie, pobierz poniżej.'}
                <div className="crm-mail-actions">
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => void handleOpenDokument(dokWynik.plik_pdf)}>Pokaż PDF</button>
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => setDokWynik(null)}>OK</button>
                </div>
              </div>
            )}
            {dokForm ? (
              <CrmDokumentForm
                rodzaj={dokForm.rodzaj}
                lead={lead}
                ofertyDoUmowy={ofertyDoUmowy}
                umowy={umowy}
                istniejacy={dokForm.istniejacy ?? null}
                pushToast={pushToast}
                onCreated={handleDokumentCreated}
                onCancel={() => setDokForm(null)}
              />
            ) : (
              <ol className="crm-k3-kroki-dok">
                <li>
                  <span className="crm-k3-krok-dok-tekst"><b>Karta pomiarowa</b><span className="crm-muted">do pomiaru u klienta</span></span>
                  <button type="button" className="btn btn-sm btn-secondary" disabled={saving} onClick={() => { setDokWynik(null); setDokForm({ rodzaj: 'karta_pomiarowa' }) }} title={CRM_DOKUMENT_RODZAJ.karta_pomiarowa.title}>Przygotuj</button>
                </li>
                <li className={umowaPowod ? 'crm-k3-krok-dok--locked' : undefined}>
                  <span className="crm-k3-krok-dok-tekst"><b>Umowa na montaż</b><span className="crm-muted">{umowaPowod ?? (maUmowe ? 'można przygotować kolejną' : 'gotowa do przygotowania')}</span></span>
                  {!umowaPowod && <button type="button" className={`btn btn-sm ${lead.status === 'wygrany' && !maUmowe ? 'btn-primary' : 'btn-secondary'}`} disabled={saving} onClick={() => { setDokWynik(null); setDokForm({ rodzaj: 'umowa' }) }} title={CRM_DOKUMENT_RODZAJ.umowa.title}>Przygotuj</button>}
                </li>
                <li className={!maUmowe ? 'crm-k3-krok-dok--locked' : undefined}>
                  <span className="crm-k3-krok-dok-tekst"><b>Protokół odbioru</b><span className="crm-muted">{maUmowe ? 'po montażu' : PROTOKOL_ZABLOKOWANY}</span></span>
                  {maUmowe && <button type="button" className="btn btn-sm btn-secondary" disabled={saving} onClick={() => { setDokWynik(null); setDokForm({ rodzaj: 'protokol' }) }} title={CRM_DOKUMENT_RODZAJ.protokol.title}>Przygotuj</button>}
                </li>
              </ol>
            )}
            {dokumenty.length > 0 && (
              <ul className="crm-dokumenty crm-dok-lista">
                {dokumenty.map((d) => {
                  const st = CRM_DOKUMENT_STATUS[d.status] ?? { label: d.status, cls: 'crm-status--muted' }
                  const label = `${CRM_DOKUMENT_RODZAJ[d.rodzaj]?.label ?? d.rodzaj}${d.numer ? ` nr ${d.numer}` : ''}`
                  const szczegol = d.rodzaj === 'karta_pomiarowa' ? [d.dane.data_pomiaru, d.dane.godzina, d.dane.wykonal].filter(Boolean).join(' · ') : d.rodzaj === 'umowa' ? [d.dane.numer_oferty ? `oferta ${d.dane.numer_oferty}` : null, typeof d.dane.brutto === 'number' ? `${fmtPln(d.dane.brutto)} brutto` : null].filter(Boolean).join(' · ') : d.dane.numer_umowy ? `do umowy ${d.dane.numer_umowy}` : ''
                  return (
                    <li key={d.id} className="crm-dok-row">
                      {d.plik_pdf ? (
                        <button type="button" className="crm-link" onClick={() => void handleOpenDokument(d.plik_pdf as string)} title="Otwórz PDF (link ważny 10 min)">{label}</button>
                      ) : (
                        <span>{label}</span>
                      )}
                      <span className="crm-muted"> · {fmtDate(d.created_at)}{szczegol ? ` · ${szczegol}` : ''}</span>
                      <span className={`crm-status ${st.cls}`}>{st.label}</span>
                      <select className="crm-dok-status" value={d.status} onChange={(e) => void handleDokumentStatus(d, e.target.value)} disabled={saving || (d.rodzaj === 'umowa' && (d.status === 'anulowana' || d.status === 'podpisana'))} aria-label={`Status: ${label}`} title="Status zmieniasz ręcznie: umowa → Wysłana po Autenti, Podpisana po podpisie; karta/protokół → Podpisana po skanie">
                        {Object.entries(CRM_DOKUMENT_STATUS).filter(([k]) => k === d.status || dozwoloneStatusyDokumentu(d).includes(k)).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                      </select>
                      {d.status !== 'podpisana' && d.status !== 'anulowana' && (
                        <button type="button" className="crm-link" disabled={saving || Boolean(dokForm)} onClick={() => { setDokWynik(null); setDokForm({ rodzaj: d.rodzaj as DokumentRodzaj, istniejacy: d }) }} title={d.rodzaj === 'umowa' ? 'Nowy PDF z poprawionymi polami, ten sam numer umowy' : 'Nowy PDF z poprawionymi polami'}>
                          generuj ponownie
                        </button>
                      )}
                      {moznaOdstapicOdUmowy(d) && (
                        <button type="button" className="crm-link" disabled={saving} onClick={() => void handleOdstapienie(d)} title="Klient odstąpił od podpisanej umowy: umowa → Anulowana, powód w historii klienta">
                          odstąpienie od umowy
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
            {plikiOfert.length > 0 && (
              <details className="crm-details crm-details--inline">
                <summary>Pliki ofert ({plikiOfert.length})</summary>
                <ul className="crm-dokumenty">
                  {plikiOfert.map((d) => (
                    <li key={d.key}>
                      <button type="button" className="crm-link" onClick={() => void handleOpenDokument(d.sciezka)}>{d.label}</button>
                      <span className="crm-muted"> · {fmtDate(d.at)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}

// ---- KORZEŃ ----

/** Ekrany list trzymane w pamięci po pierwszym wejściu (powrót bez ładowania od zera). */
const KEEP_ALIVE_TOP: ReadonlySet<Screen['kind']> = new Set(['zadania', 'oferty', 'zamowienia', 'reklamacje', 'kontakty', 'maile', 'statystyki'])
/** Ile ostatnich ekranów z historii „Wróć” (karta klienta, oferta, mail) trzymać w pamięci. */
const KEEP_ALIVE_STACK = 4
const screenKey = (s: Screen): string => ('id' in s ? `${s.kind}:${s.id}` : s.kind)

export default function CrmView({ currentUser, pushToast, mode = 'pelny', onOpenOrder }: Props) {
  const [screen, setScreen] = useState<Screen>({ kind: 'zadania' })
  // historia ekranów (zadania → lead → oferta…): „Wróć” cofa o jeden
  const [stack, setStack] = useState<Screen[]>([])
  const stackRef = useRef(stack)
  stackRef.current = stack
  // Tymek 26.11: każde przejście (karta klienta ↔ lista) ładowało wszystko od nowa — ekrany list i ostatnie
  // ekrany z historii zostają zamontowane (ukryte), a po powrocie dociągają dane po cichu (useOnCrmReshow)
  const [visitedTop, setVisitedTop] = useState<Screen['kind'][]>(['zadania'])
  const curKey = screenKey(screen)
  const curKeyRef = useRef(curKey)
  curKeyRef.current = curKey
  const scrollPos = useRef(new Map<string, number>())
  const remember = useCallback(() => {
    scrollPos.current.set(curKeyRef.current, window.scrollY)
  }, [])

  const go = useCallback((next: Screen) => {
    remember()
    setStack((prev) => [...prev, screen])
    setScreen(next)
  }, [screen, remember])

  const back = useCallback(() => {
    remember()
    const prev = stackRef.current
    setStack(prev.slice(0, -1))
    setScreen(prev[prev.length - 1] ?? { kind: 'zadania' })
  }, [remember])

  const openOferta = useCallback((id: string) => go({ kind: 'oferta', id }), [go])
  const zastapOferte = useCallback((id: string) => setScreen({ kind: 'oferta', id }), [])
  const openLead = useCallback((id: string) => go({ kind: 'lead', id }), [go])
  const openMail = useCallback((id: string) => go({ kind: 'mail', id }), [go])
  const openReklamacja = useCallback((id: string) => go({ kind: 'reklamacja', id }), [go])
  // 28.11 (właściciel): rozmowy i maile, z których system nie założył klienta (bez potencjału) — wejście z „Klienci”
  const openBezKlienta = useCallback(() => go({ kind: 'bez_klienta' }), [go])
  const goTop = (kind: 'zadania' | 'oferty' | 'maile' | 'poczta' | 'pomoc' | 'ustawienia' | 'kontakty' | 'statystyki' | 'zamowienia' | 'reklamacje') => {
    remember()
    setStack([])
    setScreen({ kind })
  }

  // 01.12: plakietka z liczbą nowych reklamacji (przy każdym przejściu + co minutę)
  const [noweRekl, setNoweRekl] = useState(0)
  useEffect(() => {
    let zyje = true
    const licz = () => void liczNoweReklamacje().then((n) => { if (zyje) setNoweRekl(n) })
    licz()
    const t = window.setInterval(licz, 60_000)
    return () => { zyje = false; window.clearInterval(t) }
  }, [screen])

  useEffect(() => {
    if (KEEP_ALIVE_TOP.has(screen.kind)) setVisitedTop((v) => (v.includes(screen.kind) ? v : [...v, screen.kind]))
  }, [screen.kind])

  // zamontowane ekrany: odwiedzone listy + ostatnie z historii + bieżący (bez dubli — ten sam klucz = ta sama instancja)
  const alive = useMemo(() => {
    const out = new Map<string, Screen>()
    for (const k of visitedTop) out.set(k, { kind: k } as Screen)
    for (const s of stack.slice(-KEEP_ALIVE_STACK)) out.set(screenKey(s), s)
    out.set(curKey, screen)
    return [...out.entries()]
  }, [visitedTop, stack, screen, curKey])

  // przewinięcie: ekran trzymany w pamięci wraca tam, gdzie był; nowy — od góry
  const prevAlive = useRef<Set<string>>(new Set())
  useLayoutEffect(() => {
    const wasAlive = prevAlive.current.has(curKey)
    const y = wasAlive ? scrollPos.current.get(curKey) : undefined
    window.scrollTo(0, y ?? 0)
  }, [curKey])
  useEffect(() => {
    prevAlive.current = new Set(alive.map(([k]) => k))
  }, [alive])

  const topKind =
    screen.kind === 'oferty' || screen.kind === 'poczta' || screen.kind === 'maile' || screen.kind === 'pomoc' || screen.kind === 'ustawienia' || screen.kind === 'kontakty' || screen.kind === 'statystyki' || screen.kind === 'zamowienia' || screen.kind === 'reklamacje'
      ? screen.kind
      : screen.kind === 'reklamacja'
        ? 'reklamacje'
        : screen.kind === 'mail'
        ? 'maile'
        : screen.kind === 'bez_klienta'
          ? 'kontakty'
          : 'zadania'

  const renderScreen = (s: Screen): ReactNode => {
    switch (s.kind) {
      case 'zadania':
        return <ZadaniaScreen mode={mode} currentUser={currentUser} pushToast={pushToast} onOpenLead={openLead} onOpenOferta={openOferta} />
      case 'oferty':
        return <OfertyList mode={mode} onOpenOferta={openOferta} onOpenLead={openLead} />
      case 'statystyki':
        return <CrmStatystykiScreen />
      case 'zamowienia':
        return <CrmZamowieniaScreen currentUser={currentUser} pushToast={pushToast} onOpenLead={openLead} onOpenReklamacja={openReklamacja} onOpenOrder={onOpenOrder} />
      case 'reklamacje':
        return <CrmReklamacjeScreen onOpenReklamacja={openReklamacja} onOpenLead={openLead} />
      case 'reklamacja':
        return <CrmReklamacjaScreen id={s.id} currentUser={currentUser} pushToast={pushToast} onBack={back} onOpenLead={openLead} onOpenMail={openMail} />
      case 'kontakty':
        return <CrmKontaktyScreen currentUser={currentUser} pushToast={pushToast} onOpenLead={openLead} onOpenOferta={openOferta} onOpenBezKlienta={openBezKlienta} />
      case 'bez_klienta':
        return <CrmBezKlientaScreen mode={mode} pushToast={pushToast} onBack={back} onOpenLead={openLead} onOpenMail={openMail} />
      case 'maile':
        return <CrmMaileScreen mode={mode} onOpenMail={openMail} onOpenLead={openLead} onOpenOferta={openOferta} />
      case 'mail':
        return <CrmMailScreen id={s.id} mode={mode} pushToast={pushToast} onBack={back} onOpenLead={openLead} onOpenOferta={openOferta} onOpenReklamacja={openReklamacja} />
      case 'poczta':
        return <CrmPocztaScreen currentUser={currentUser} isSuperadmin={mode === 'pelny'} pushToast={pushToast} />
      case 'pomoc':
        return <CrmPomocScreen currentUser={currentUser} canEdit={mode === 'pelny'} pushToast={pushToast} />
      case 'ustawienia':
        return mode === 'pelny' ? <CrmUstawieniaScreen currentUser={currentUser} pushToast={pushToast} onOpenOferta={openOferta} onOpenLead={openLead} /> : null
      case 'oferta':
        return <OfertaScreen id={s.id} mode={mode} currentUser={currentUser} pushToast={pushToast} onBack={back} onOpenLead={openLead} onOpenOferta={openOferta} onZastapOferte={zastapOferte} onOpenMail={openMail} />
      case 'lead':
        return <LeadScreen key={s.id} id={s.id} mode={mode} currentUser={currentUser} pushToast={pushToast} onBack={back} onDeleted={() => goTop('kontakty')} onOpenOferta={openOferta} onOpenMail={openMail} onOpenLead={openLead} onOpenReklamacja={openReklamacja} />
    }
  }

  return (
    <div className={`crm-view crm-view--${mode}`}>
      {/* pasek marki: moduł Po Drzwi w systemie KR Center (kolory ze strony podrzwi.pl) */}
      <div className="crm-brand">
        <span className="crm-brand-name">PO DRZWI</span>
        <nav className="crm-nav" aria-label="Sekcje CRM">
          <button type="button" className={`crm-nav-btn${topKind === 'zadania' ? ' crm-nav-btn--active' : ''}`} onClick={() => goTop('zadania')}>
            Do zrobienia
          </button>
          <button type="button" className={`crm-nav-btn${topKind === 'oferty' ? ' crm-nav-btn--active' : ''}`} onClick={() => goTop('oferty')}>
            Oferty
          </button>
          {/* 25.11 (#144/#153): zamówienia sklepu z Baselinkera + status produkcji w KR Center */}
          <button type="button" className={`crm-nav-btn${topKind === 'zamowienia' ? ' crm-nav-btn--active' : ''}`} onClick={() => goTop('zamowienia')} title="Zamówienia ze sklepu (Baselinker) i gdzie są na produkcji">
            Zamówienia
          </button>
          {/* 01.12: sprawy reklamacyjne z maili i rozmów */}
          <button type="button" className={`crm-nav-btn${topKind === 'reklamacje' ? ' crm-nav-btn--active' : ''}`} onClick={() => goTop('reklamacje')} title="Reklamacje klientów i szkody transportowe — z maili, rozmów i dodane ręcznie">
            Reklamacje{noweRekl > 0 && <span className="crm-nav-badge" title={`Nowe reklamacje: ${noweRekl}`}>{noweRekl}</span>}
          </button>
          {/* brief pkt 20: wszyscy klienci, także bez zadania */}
          <button type="button" className={`crm-nav-btn${topKind === 'kontakty' ? ' crm-nav-btn--active' : ''}`} onClick={() => goTop('kontakty')} title="Wszyscy klienci: lejek, lista, szukanie, filtry">
            Klienci
          </button>
          {/* 21.11: historia zamkniętych — per miesiąc, pochodzenie, powody, kto zamyka */}
          <button type="button" className={`crm-nav-btn${topKind === 'statystyki' ? ' crm-nav-btn--active' : ''}`} onClick={() => goTop('statystyki')} title="Ile wygraliśmy per miesiąc, skąd przychodzą klienci, dlaczego przegrywamy">
            Statystyki
          </button>
          <button type="button" className={`crm-nav-btn${topKind === 'maile' ? ' crm-nav-btn--active' : ''}`} onClick={() => goTop('maile')} title="Maile przychodzące i wychodzące ze skrzynek">
            Maile
          </button>
          {/* skrzynki IMAP (brief pkt 11): każdy z CRM widzi i może dodać swoją, superadmin zarządza wszystkimi */}
          <button type="button" className={`crm-nav-btn${topKind === 'poczta' ? ' crm-nav-btn--active' : ''}`} onClick={() => goTop('poczta')} title="Skrzynki pocztowe">
            Poczta
          </button>
          {/* instrukcja pracy z crm.pomoc (markdown) — superadmin edytuje bez nowej wersji aplikacji */}
          <button type="button" className={`crm-nav-btn${topKind === 'pomoc' ? ' crm-nav-btn--active' : ''}`} onClick={() => goTop('pomoc')} title="Jak pracować w CRM">
            Pomoc
          </button>
          {/* brief pkt 16–17: zasady ofert, alerty, przegląd poprawek — tylko właściciel (tryb pełny) */}
          {mode === 'pelny' && (
            <button type="button" className={`crm-nav-btn${topKind === 'ustawienia' ? ' crm-nav-btn--active' : ''}`} onClick={() => goTop('ustawienia')} title="Zasady ofert, alerty, poprawki">
              Ustawienia
            </button>
          )}
        </nav>
        {currentUser && <span className="crm-brand-user">{currentUser.full_name}</span>}
      </div>
      {alive.map(([k, s]) => (
        <div key={k} className="crm-screen-slot" hidden={k !== curKey}>
          <CrmActiveContext.Provider value={k === curKey}>{renderScreen(s)}</CrmActiveContext.Provider>
        </div>
      ))}
    </div>
  )
}
