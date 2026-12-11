import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { AuditLogRow } from '../types'
import { supabase } from '../supabaseClient'
import { AUDIT_PAGE_SIZE, type AuditQueryFilters } from '../hooks/useAudit'
import Spinner from './Spinner'
import {
  OKRESY_AUDYTU,
  datyOkresu,
  nazwaOperacji,
  nazwaPola,
  nazwaTabeli,
  obiektWpisu,
  okresZDat,
  opisWpisu,
  plakietkiFiltrow,
  zlecenieWpisu,
  type OkresAudytu,
  type PlakietkaFiltra,
} from '../lib/audytOpis'

type AuditLogViewProps = {
  rows: AuditLogRow[]
  loading: boolean
  onRefresh: () => void
  onFilterChange: (filters: AuditQueryFilters) => void
  /** „Otwórz zlecenie” w panelu szczegółów (karta zlecenia na miejscu) */
  onOpenOrder?: (orderId: number) => void
  /** Filtry, z którymi App ostatnio pobrał listę — po powrocie do zakładki plakietki zgadzają się z listą */
  initialFilters?: AuditQueryFilters
}

// Tabele objęte triggerem audytu (stan bazy 10.2026). Lista stała, bo PostgREST
// nie zrobi DISTINCT — do tego dokładamy nazwy z wczytanych wierszy.
const AUDITED_TABLES = [
  'orders',
  'complaints',
  'config_options',
  'profiles',
  'stock_reservations',
  'warehouse_components',
  'warehouse_movements',
  'warehouse_recipes',
  'warehouse_stock',
  'worker_stages',
  'purchase_orders',
]

const SEARCH_DEBOUNCE_MS = 300

function formatDateTime(value: string, sekundy = true): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}${sekundy ? `:${pad(d.getSeconds())}` : ''}`
}

function renderValue(value: unknown): ReactNode {
  if (value === null || value === undefined || value === '') return <span className="audit-value-empty">—</span>
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="audit-value-empty">[]</span>
    return (
      <ul className="audit-value-list">
        {value.map((item, idx) => (
          <li key={idx}>{renderValue(item)}</li>
        ))}
      </ul>
    )
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
    if (entries.length === 0) return <span className="audit-value-empty">{'{}'}</span>
    return (
      <table className="audit-diff-table audit-diff-table--nested">
        <tbody>
          {entries.map(([k, v]) => (
            <tr key={k}>
              <th>{k}</th>
              <td>{renderValue(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    )
  }
  return String(value)
}

/** Panel „Szczegóły” z boku listy (makieta Statystyki → Audyt) — wcześniej okno na środku ekranu */
export function AuditDetailsPanel({
  row,
  userLabel,
  onClose,
  onOpenOrder,
}: {
  row: AuditLogRow
  userLabel: string
  onClose: () => void
  onOpenOrder?: (orderId: number) => void
}) {
  const changedSet = useMemo(() => new Set(row.changed_fields ?? []), [row.changed_fields])
  const oldData = useMemo(() => row.old_data ?? {}, [row.old_data])
  const newData = useMemo(() => row.new_data ?? {}, [row.new_data])
  const allUpdateKeys = useMemo(() => {
    const keys = new Set([...Object.keys(oldData), ...Object.keys(newData)])
    return Array.from(keys).sort((a, b) => a.localeCompare(b))
  }, [oldData, newData])
  // #103: domyślnie tylko pola, które faktycznie się zmieniły (reszta na życzenie)
  const [onlyChanged, setOnlyChanged] = useState(true)
  const updateKeys = useMemo(
    () => (onlyChanged && changedSet.size > 0 ? allUpdateKeys.filter((k) => changedSet.has(k)) : allUpdateKeys),
    [allUpdateKeys, changedSet, onlyChanged],
  )
  const insertDeleteData = row.operation === 'INSERT' ? newData : oldData
  const insertDeleteKeys = useMemo(() => Object.keys(insertDeleteData).sort((a, b) => a.localeCompare(b)), [insertDeleteData])
  const orderId = zlecenieWpisu(row)
  // fokus na panel po wybraniu wpisu (czytnik ekranu i klawiatura trafiają od razu w szczegóły)
  const panelRef = useRef<HTMLElement>(null)
  useEffect(() => {
    panelRef.current?.focus()
  }, [row.id])

  const klucz = (k: string) => (
    <th title={k}>
      {nazwaPola(k)}
      {nazwaPola(k) !== k && <small className="audit-pole-tech">{k}</small>}
    </th>
  )

  return (
    <aside ref={panelRef} tabIndex={-1} className="audit-panel" aria-label="Szczegóły wpisu audytu">
      <div className="audit-panel__head">
        <h3>Szczegóły</h3>
        <button type="button" className="btn btn-icon btn-ghost" aria-label="Zamknij szczegóły" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <dl className="audit-panel__pola">
        <dt>Kiedy</dt>
        <dd>{formatDateTime(row.created_at)}</dd>
        <dt>Kto</dt>
        <dd>{userLabel}</dd>
        <dt>Czego dotyczy</dt>
        <dd>
          {obiektWpisu(row)} <span className="audit-panel__tabela">· {nazwaTabeli(row.table_name)}</span>
        </dd>
        <dt>Co się stało</dt>
        <dd>
          <span className={`audit-op-badge audit-op-badge--${row.operation.toLowerCase()}`}>{nazwaOperacji(row.operation)}</span>
        </dd>
      </dl>
      {orderId != null && onOpenOrder && (
        <button type="button" className="btn btn-primary audit-panel__akcja" onClick={() => onOpenOrder(orderId)}>
          Otwórz zlecenie
        </button>
      )}

      {row.operation === 'UPDATE' && changedSet.size > 0 && (
        <label className="audit-only-changed">
          <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
          <span>
            Tylko zmienione pola ({changedSet.size} z {allUpdateKeys.length})
          </span>
        </label>
      )}
      <div className="audit-panel__diff">
        {row.operation === 'UPDATE' ? (
          <table className="audit-diff-table">
            <thead>
              <tr>
                <th>Pole</th>
                <th>Przed</th>
                <th>Po</th>
              </tr>
            </thead>
            <tbody>
              {updateKeys.map((key) => (
                <tr key={key} className={changedSet.has(key) ? 'audit-diff-field--changed' : ''}>
                  {klucz(key)}
                  <td>{renderValue(oldData[key])}</td>
                  <td>{renderValue(newData[key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="audit-diff-table">
            <thead>
              <tr>
                <th>Pole</th>
                <th>{row.operation === 'INSERT' ? 'Wartość' : 'Wartość przed usunięciem'}</th>
              </tr>
            </thead>
            <tbody>
              {insertDeleteKeys.map((key) => (
                <tr key={key}>
                  {klucz(key)}
                  <td>{renderValue(insertDeleteData[key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </aside>
  )
}

type ProfileOption = { id: string; label: string }

export default function AuditLogView({ rows, loading, onRefresh, onFilterChange, onOpenOrder, initialFilters }: AuditLogViewProps) {
  const [wybranyId, setWybranyId] = useState<number | null>(null)
  const [filters, setFilters] = useState<AuditQueryFilters>(() => initialFilters ?? {})
  const [searchInput, setSearchInput] = useState(() => initialFilters?.searchQuery ?? '')
  const [profiles, setProfiles] = useState<ProfileOption[]>([])
  // „Zakres” to wybór użytkownika; Dziś / 7 / 30 / Wszystko odczytujemy z dat filtra (po północy „Dziś” gaśnie,
  // zamiast udawać, że lista jest z dzisiaj)
  const [zakresWybrany, setZakresWybrany] = useState(() => okresZDat(initialFilters ?? {}) === 'zakres')
  const okres: OkresAudytu = zakresWybrany ? 'zakres' : okresZDat(filters)
  const setOkres = (o: OkresAudytu) => setZakresWybrany(o === 'zakres')

  // Imiona zamiast UUID + lista „Kto" ze WSZYSTKICH profili (nie z wczytanych wierszy)
  useEffect(() => {
    let cancelled = false
    void supabase
      .from('profiles')
      .select('id, full_name, initials')
      .then(({ data }) => {
        if (cancelled || !data) return
        const list = (data as Array<{ id: string; full_name: string | null; initials: string | null }>)
          .map((p) => ({
            id: p.id,
            label: p.full_name ? (p.initials ? `${p.full_name} (${p.initials})` : p.full_name) : p.initials || p.id,
          }))
          .sort((a, b) => a.label.localeCompare(b.label, 'pl'))
        setProfiles(list)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const profileLabel = useMemo(() => new Map(profiles.map((p) => [p.id, p.label])), [profiles])
  const userLabel = (r: AuditLogRow) => (r.user_id && profileLabel.get(r.user_id)) || r.user_email || r.user_id || '(system)'

  const tableOptions = useMemo(
    () =>
      Array.from(new Set([...AUDITED_TABLES, ...rows.map((r) => r.table_name).filter(Boolean)])).sort((a, b) =>
        nazwaTabeli(a).localeCompare(nazwaTabeli(b), 'pl'),
      ),
    [rows],
  )

  // Każda zmiana filtra wraca do pierwszej porcji
  const updateFilters = (patch: Partial<AuditQueryFilters>) => {
    const next = { ...filters, limit: undefined, ...patch }
    setFilters(next)
    onFilterChange(next)
  }

  const wybierzOkres = (o: OkresAudytu) => {
    setOkres(o)
    const daty = datyOkresu(o)
    if (daty) updateFilters(daty)
  }

  const usunFiltr = (k: PlakietkaFiltra['klucz']) => {
    if (k === 'daty') {
      setOkres('wszystko')
      updateFilters({ dateFrom: undefined, dateTo: undefined })
    } else if (k === 'searchQuery') {
      setSearchInput('')
      updateFilters({ searchQuery: undefined })
    } else updateFilters({ [k]: undefined })
  }
  const wyczyscWszystko = () => {
    setOkres('wszystko')
    setSearchInput('')
    const next: AuditQueryFilters = {}
    setFilters(next)
    onFilterChange(next)
  }

  // Szukajka z opóźnieniem — zapytanie leci do serwera dopiero po przerwie w pisaniu
  const filtersRef = useRef(filters)
  useEffect(() => {
    filtersRef.current = filters
  }, [filters])
  useEffect(() => {
    const q = searchInput.trim() || undefined
    if (q === (filtersRef.current.searchQuery ?? undefined)) return
    const t = window.setTimeout(() => {
      const next = { ...filtersRef.current, limit: undefined, searchQuery: q }
      setFilters(next)
      onFilterChange(next)
    }, SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(t)
  }, [searchInput, onFilterChange])

  const plakietki = plakietkiFiltrow(filters, (id) => profileLabel.get(id) ?? id)
  const wybrany = wybranyId != null ? rows.find((r) => r.id === wybranyId) ?? null : null
  const limit = filters.limit ?? AUDIT_PAGE_SIZE
  const canLoadMore = !loading && rows.length >= limit

  return (
    <div className="audyt">
      <div className="audyt__filtry">
        <label className="audyt__pole">
          <span>Czego dotyczy</span>
          <select className="day-filter" value={filters.table ?? ''} onChange={(e) => updateFilters({ table: e.target.value || undefined })}>
            <option value="">Wszystko</option>
            {tableOptions.map((table) => (
              <option key={table} value={table}>
                {nazwaTabeli(table)}
              </option>
            ))}
          </select>
        </label>
        <label className="audyt__pole">
          <span>Co się stało</span>
          <select className="day-filter" value={filters.operation ?? ''} onChange={(e) => updateFilters({ operation: e.target.value || undefined })}>
            <option value="">Wszystko</option>
            <option value="INSERT">{nazwaOperacji('INSERT')}</option>
            <option value="UPDATE">{nazwaOperacji('UPDATE')}</option>
            <option value="DELETE">{nazwaOperacji('DELETE')}</option>
          </select>
        </label>
        <label className="audyt__pole">
          <span>Kto</span>
          <select className="day-filter" value={filters.userId ?? ''} onChange={(e) => updateFilters({ userId: e.target.value || undefined })}>
            <option value="">Wszyscy</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <div className="audyt__pole">
          <span>Okres</span>
          <div className="audyt__okresy" role="group" aria-label="Okres">
            {OKRESY_AUDYTU.map((o) => (
              <button key={o.id} type="button" aria-pressed={okres === o.id} className={okres === o.id ? 'on' : ''} onClick={() => wybierzOkres(o.id)}>
                {o.label}
              </button>
            ))}
          </div>
        </div>
        {okres === 'zakres' && (
          <div className="audyt__pole audyt__zakres">
            <span>Od – do</span>
            <div>
              <input type="date" className="day-filter" value={filters.dateFrom ?? ''} onChange={(e) => updateFilters({ dateFrom: e.target.value || undefined })} />
              <input type="date" className="day-filter" value={filters.dateTo ?? ''} onChange={(e) => updateFilters({ dateTo: e.target.value || undefined })} />
            </div>
          </div>
        )}
        <label className="audyt__pole audyt__szukaj">
          <span>Szukaj</span>
          <input
            type="text"
            className="search-input"
            placeholder="nr zlecenia, e-mail, nazwa pola…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </label>
        <label
          className="audit-system-toggle"
          title="Wpisy systemowe (bez użytkownika): triggery, synchronizacja par, importy i Edge Functions"
        >
          <input type="checkbox" checked={!filters.showSystem} onChange={(e) => updateFilters({ showSystem: e.target.checked ? undefined : true })} /> Ukryj
          systemowe
        </label>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            // okres „Dziś / 7 / 30 dni” liczony od nowa (aplikacja otwarta przez noc)
            const daty = okres !== 'zakres' ? datyOkresu(okres) : null
            if (daty && (daty.dateFrom !== filters.dateFrom || daty.dateTo !== filters.dateTo)) updateFilters(daty)
            else onRefresh()
          }}
        >
          Odśwież
        </button>
      </div>

      {filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo && (
        <p className="audyt__uwaga" role="alert">
          Data „od” jest późniejsza niż „do” — lista będzie pusta. Popraw zakres.
        </p>
      )}
      {plakietki.length > 0 && (
        <div className="audyt__plakietki" aria-label="Aktywne filtry">
          {plakietki.map((p) => (
            <span key={p.klucz} className="audyt__plakietka">
              {p.tekst}
              <button type="button" aria-label={`Usuń filtr: ${p.tekst}`} onClick={() => usunFiltr(p.klucz)}>
                <X size={12} />
              </button>
            </span>
          ))}
          <button type="button" className="audyt__wyczysc" onClick={wyczyscWszystko}>
            Wyczyść
          </button>
        </div>
      )}

      <div className={`audyt__uklad ${wybrany ? 'z-panelem' : ''}`}>
        <div className="audyt__lista">
          {loading && rows.length === 0 ? (
            <Spinner center label="Ładowanie historii zmian…" />
          ) : rows.length === 0 ? (
            <p className="audyt__pusto">Brak wpisów dla wybranych filtrów.</p>
          ) : (
            <table className="audyt__tabela">
              <thead>
                <tr>
                  <th scope="col">Kiedy</th>
                  <th scope="col">Co się stało</th>
                  <th scope="col">Kto</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className={r.id === wybranyId ? 'wybrany' : ''}
                    tabIndex={0}
                    aria-current={r.id === wybranyId ? 'true' : undefined}
                    onClick={() => setWybranyId(r.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setWybranyId(r.id)
                      }
                    }}
                  >
                    <td className="audyt__kiedy">{formatDateTime(r.created_at, false)}</td>
                    <td>
                      <span className={`audit-op-badge audit-op-badge--${r.operation.toLowerCase()}`}>{nazwaOperacji(r.operation)}</span>{' '}
                      <span className="audyt__opis">{opisWpisu(r)}</span>
                    </td>
                    <td className="audyt__kto" title={r.user_email || undefined}>
                      {userLabel(r)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="audit-load-more">
            {loading && rows.length > 0 ? (
              <Spinner inline label="Ładowanie…" />
            ) : (
              <span>Wczytano {rows.length} najnowszych wpisów</span>
            )}
            {canLoadMore && (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  // bez updateFilters — ono zeruje limit
                  const next = { ...filters, limit: limit + AUDIT_PAGE_SIZE }
                  setFilters(next)
                  onFilterChange(next)
                }}
              >
                Załaduj więcej (+{AUDIT_PAGE_SIZE})
              </button>
            )}
          </div>
        </div>
        {wybrany && (
          <AuditDetailsPanel row={wybrany} userLabel={userLabel(wybrany)} onClose={() => setWybranyId(null)} onOpenOrder={onOpenOrder} />
        )}
      </div>
    </div>
  )
}
