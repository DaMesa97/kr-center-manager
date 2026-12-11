import { appAlert } from '../../lib/appDialogs'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../supabaseClient'
import { fetchAllPages } from '../../lib/fetchPaged'
import type { AlertThresholds, StockAlert } from '../../types'
import Spinner from '../Spinner'
import DataTable, { type DataTableColumn } from '../DataTable'
import { isDoorCategory } from '../../lib/internalWarehouse'
import { ORIENTACYJNIE_TITLE } from '../../lib/forecastQuality'
import { oznaczPobranie, useBladPobrania } from '../../lib/bledyPobrania'

type Props = {
  isManager: boolean
}

const LEVEL_LABELS: Record<StockAlert['alert_level'], string> = {
  critical: 'Krytyczny',
  warning: 'Ostrzeżenie',
  observation: 'Obserwacja',
  ok: 'OK',
  no_data: 'Brak danych',
}

const LEVEL_BADGES: Record<StockAlert['alert_level'], string> = {
  critical: 'alert-badge--critical',
  warning: 'alert-badge--warning',
  observation: 'alert-badge--observation',
  ok: 'alert-badge--ok',
  no_data: 'alert-badge--no-data',
}

/** liczba różnych komponentów (wiersze alertów są per półka) */
function skuCount(rows: { component_id: number }[]): number {
  return new Set(rows.map((a) => a.component_id)).size
}

function countClass(base: number, alarm: boolean): string {
  return `alerts-filter-pill-count${alarm && base > 0 ? ' alerts-filter-pill-count--alarm' : ''}`
}

function mapRpcRow(row: Record<string, unknown>): StockAlert {
  return {
    component_id: Number(row.r_component_id),
    component_name: String(row.r_component_name ?? ''),
    component_code: row.r_component_code != null ? String(row.r_component_code) : null,
    product_category: (row.r_product_category as string | null) ?? null,
    warehouse_id: Number(row.r_warehouse_id),
    warehouse_code: String(row.r_warehouse_code ?? ''),
    warehouse_name: String(row.r_warehouse_name ?? ''),
    current_stock: Number(row.r_current_stock ?? 0),
    baseline_monthly: Number(row.r_baseline_monthly ?? 0),
    seasonal_factor: Number(row.r_seasonal_factor ?? 1),
    daily_consumption: Number(row.r_daily_consumption ?? 0),
    days_until_empty: row.r_days_until_empty === null || row.r_days_until_empty === undefined
      ? null
      : Number(row.r_days_until_empty),
    alert_level: row.r_alert_level as StockAlert['alert_level'],
    suggested_order_qty: Number(row.r_suggested_order_qty ?? 0),
    reserved_quantity: Number(row.r_reserved_quantity ?? 0),
    available: Number(row.r_available ?? row.r_current_stock ?? 0),
    incoming_qty: Number(row.r_incoming_qty ?? 0),
    earliest_eta: (row.r_earliest_eta as string | null) ?? null,
    // D7 (b): kolumna od migracji 20261127232800 — bez niej false (jak dotąd)
    forecast_indicative: row.r_forecast_indicative === true,
    // D65: kolumna od migracji 20261128050000 — bez niej 0
    draft_qty: Number(row.r_draft_qty ?? 0) || 0,
  }
}

// 'YYYY-MM-DD' → 'DD.MM'
function formatEtaShort(eta: string | null): string {
  if (!eta) return ''
  const [, m, d] = eta.split('-')
  return m && d ? `${d}.${m}` : eta
}

/** krytyczny i żadna dostawa nie jedzie — najpilniejsze do zamówienia */
function isCriticalNoDelivery(a: StockAlert): boolean {
  return a.alert_level === 'critical' && a.incoming_qty <= 0
}

function AlertsView({ isManager }: Props) {
  const [alerts, setAlerts] = useState<StockAlert[]>([])
  const [thresholds, setThresholds] = useState<AlertThresholds | null>(null)
  const [loading, setLoading] = useState(false)
  const [filterLevel, setFilterLevel] = useState<string>('all_attention')
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'raw' | 'doors_internal'>('all')
  const [editingThresholds, setEditingThresholds] = useState(false)
  const [tCritical, setTCritical] = useState(14)
  const [tWarning, setTWarning] = useState(30)
  const [tObservation, setTObservation] = useState(60)

  const ponowAlerty = useRef<() => void>(() => {})
  const bladAlertow = useBladPobrania('magazyn.alerty')
  const fetchAlerts = useCallback(async () => {
    setLoading(true)
    // alert = półka (komponent × magazyn), ~850+ wierszy — PostgREST ucina do 1000, więc
    // dociągamy porcjami po stabilnym kluczu i odtwarzamy kolejność RPC (poziom → minus → dni → nazwa)
    const { data, error } = await fetchAllPages<Record<string, unknown>>((from, to) =>
      supabase.rpc('get_stock_alerts').order('r_component_id').order('r_warehouse_id').range(from, to),
    )
    setLoading(false)
    // 11.12 (TOP 9): błąd wczytania ≠ „Brak alertów 🎉”
    oznaczPobranie('magazyn.alerty', error, () => ponowAlerty.current())
    if (error) {
      console.error(error)
      return
    }
    const mapped = (data ?? []).map((row) => mapRpcRow(row))
    mapped.sort((a, b) => {
      const d = (LEVEL_RANK[a.alert_level] ?? 9) - (LEVEL_RANK[b.alert_level] ?? 9)
      if (d !== 0) return d
      const na = a.available < 0 ? 0 : 1
      const nb = b.available < 0 ? 0 : 1
      if (na !== nb) return na - nb
      const da = a.days_until_empty ?? Number.POSITIVE_INFINITY
      const db = b.days_until_empty ?? Number.POSITIVE_INFINITY
      if (da !== db) return da - db
      return a.component_name.localeCompare(b.component_name, 'pl')
    })
    setAlerts(mapped)
  }, [])
  ponowAlerty.current = () => void fetchAlerts()

  const fetchThresholds = useCallback(async () => {
    const { data, error } = await supabase.from('alert_thresholds').select('*').eq('id', 1).single()
    if (error) {
      console.error(error)
      return
    }
    if (!data) return
    const row = data as AlertThresholds & { id?: number }
    const next: AlertThresholds = {
      critical_days: Number(row.critical_days),
      warning_days: Number(row.warning_days),
      observation_days: Number(row.observation_days),
    }
    setThresholds(next)
    setTCritical(next.critical_days)
    setTWarning(next.warning_days)
    setTObservation(next.observation_days)
  }, [])

  useEffect(() => {
    void fetchAlerts()
    void fetchThresholds()
  }, [fetchAlerts, fetchThresholds])

  const alertsAfterLevelFilter = useMemo(() => {
    if (filterLevel === 'all') return alerts
    if (filterLevel === 'all_attention') {
      return alerts.filter((a) => ['critical', 'warning'].includes(a.alert_level))
    }
    if (filterLevel === 'critical_no_delivery') {
      return alerts.filter(isCriticalNoDelivery)
    }
    return alerts.filter((a) => a.alert_level === filterLevel)
  }, [alerts, filterLevel])

  const filtered = useMemo(() => {
    let result = alertsAfterLevelFilter
    if (categoryFilter !== 'all') {
      if (categoryFilter === 'raw') {
        result = result.filter((a) => a.product_category === 'raw' || a.product_category == null)
      } else if (categoryFilter === 'doors_internal') {
        result = result.filter((a) =>
          isDoorCategory(a.product_category),
        )
      }
    }
    return result
  }, [alertsAfterLevelFilter, categoryFilter])

  // liczniki po SKU, nie po wierszach (wiersz = półka magazyn × komponent; zwiad #6)
  const counts = useMemo(
    () => ({
      critical: skuCount(alerts.filter((a) => a.alert_level === 'critical')),
      critical_no_delivery: skuCount(alerts.filter(isCriticalNoDelivery)),
      warning: skuCount(alerts.filter((a) => a.alert_level === 'warning')),
      observation: skuCount(alerts.filter((a) => a.alert_level === 'observation')),
      ok: skuCount(alerts.filter((a) => a.alert_level === 'ok')),
      no_data: skuCount(alerts.filter((a) => a.alert_level === 'no_data')),
      total: skuCount(alerts),
    }),
    [alerts],
  )
  const categoryCounts = useMemo(
    () => ({
      all: skuCount(alertsAfterLevelFilter),
      raw: skuCount(alertsAfterLevelFilter.filter((a) => a.product_category === 'raw' || a.product_category == null)),
      doors_internal: skuCount(
        alertsAfterLevelFilter.filter((a) =>
          isDoorCategory(a.product_category),
        ),
      ),
    }),
    [alertsAfterLevelFilter],
  )

  const handleSaveThresholds = async () => {
    if (tCritical >= tWarning || tWarning >= tObservation) {
      void appAlert('Progi muszą być w kolejności: krytyczny < ostrzeżenie < obserwacja')
      return
    }
    const { error } = await supabase
      .from('alert_thresholds')
      .update({
        critical_days: tCritical,
        warning_days: tWarning,
        observation_days: tObservation,
      })
      .eq('id', 1)
    if (error) {
      void appAlert(`Błąd: ${error.message}`)
      return
    }
    setEditingThresholds(false)
    await fetchThresholds()
    await fetchAlerts()
  }

  return (
    <div className="alerts-view">
      {isManager && thresholds && (
        <div className="alerts-thresholds">
          {!editingThresholds ? (
            <>
              <span>
                Progi: <strong>{thresholds.critical_days}</strong> dni krytyczny ·
                <strong> {thresholds.warning_days}</strong> dni ostrzeżenie ·
                <strong> {thresholds.observation_days}</strong> dni obserwacja
              </span>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setEditingThresholds(true)}>
                Edytuj progi
              </button>
            </>
          ) : (
            <>
              <label>
                Krytyczny:{' '}
                <input
                  type="number"
                  min={1}
                  value={tCritical}
                  onChange={(e) => setTCritical(Number(e.target.value))}
                  style={{ width: 60 }}
                />{' '}
                dni
              </label>
              <label>
                Ostrzeżenie:{' '}
                <input
                  type="number"
                  min={1}
                  value={tWarning}
                  onChange={(e) => setTWarning(Number(e.target.value))}
                  style={{ width: 60 }}
                />{' '}
                dni
              </label>
              <label>
                Obserwacja:{' '}
                <input
                  type="number"
                  min={1}
                  value={tObservation}
                  onChange={(e) => setTObservation(Number(e.target.value))}
                  style={{ width: 60 }}
                />{' '}
                dni
              </label>
              <button type="button" className="btn btn-primary" onClick={handleSaveThresholds}>
                Zapisz
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setEditingThresholds(false)
                  setTCritical(thresholds.critical_days)
                  setTWarning(thresholds.warning_days)
                  setTObservation(thresholds.observation_days)
                }}
              >
                Anuluj
              </button>
            </>
          )}
        </div>
      )}

      <div className="alerts-filter-pills">
        <button
          type="button"
          className={`alerts-filter-pill ${filterLevel === 'all_attention' ? 'alerts-filter-pill--active' : ''}`}
          onClick={() => setFilterLevel('all_attention')}
        >
          Wymagające uwagi
          <span className={countClass(counts.critical + counts.warning, true)}>{counts.critical + counts.warning}</span>
        </button>
        <button
          type="button"
          className={`alerts-filter-pill alerts-filter-pill--critical ${filterLevel === 'critical' ? 'alerts-filter-pill--active' : ''}`}
          onClick={() => setFilterLevel('critical')}
        >
          Krytyczne
          <span className={countClass(counts.critical, true)}>{counts.critical}</span>
        </button>
        <button
          type="button"
          className={`alerts-filter-pill alerts-filter-pill--critical ${filterLevel === 'critical_no_delivery' ? 'alerts-filter-pill--active' : ''}`}
          onClick={() => setFilterLevel('critical_no_delivery')}
          title="Krytyczne, dla których NIC nie jedzie z otwartych ZD — zamów w pierwszej kolejności"
        >
          Krytyczne bez dostawy
          <span className={countClass(counts.critical_no_delivery, true)}>{counts.critical_no_delivery}</span>
        </button>
        <button
          type="button"
          className={`alerts-filter-pill alerts-filter-pill--warning ${filterLevel === 'warning' ? 'alerts-filter-pill--active' : ''}`}
          onClick={() => setFilterLevel('warning')}
        >
          Ostrzeżenia
          <span className={countClass(counts.warning, true)}>{counts.warning}</span>
        </button>
        <button
          type="button"
          className={`alerts-filter-pill alerts-filter-pill--observation ${filterLevel === 'observation' ? 'alerts-filter-pill--active' : ''}`}
          onClick={() => setFilterLevel('observation')}
        >
          Obserwacja
          <span className={countClass(counts.observation, false)}>{counts.observation}</span>
        </button>
        <button
          type="button"
          className={`alerts-filter-pill ${filterLevel === 'no_data' ? 'alerts-filter-pill--active' : ''}`}
          onClick={() => setFilterLevel('no_data')}
        >
          Brak danych
          <span className={countClass(counts.no_data, false)}>{counts.no_data}</span>
        </button>
        <button
          type="button"
          className={`alerts-filter-pill ${filterLevel === 'all' ? 'alerts-filter-pill--active' : ''}`}
          onClick={() => setFilterLevel('all')}
        >
          Wszystkie
          <span className={countClass(counts.total, false)}>{counts.total}</span>
        </button>
      </div>
      <div className="alerts-filter-pills" style={{ marginTop: 8 }}>
        <button
          type="button"
          className={`alerts-filter-pill ${categoryFilter === 'all' ? 'alerts-filter-pill--active' : ''}`}
          onClick={() => setCategoryFilter('all')}
        >
          Wszystkie
          <span className={countClass(categoryCounts.all, false)}>{categoryCounts.all}</span>
        </button>
        <button
          type="button"
          className={`alerts-filter-pill ${categoryFilter === 'raw' ? 'alerts-filter-pill--active' : ''}`}
          onClick={() => setCategoryFilter('raw')}
        >
          Surowce
          <span className={countClass(categoryCounts.raw, false)}>{categoryCounts.raw}</span>
        </button>
        <button
          type="button"
          className={`alerts-filter-pill ${categoryFilter === 'doors_internal' ? 'alerts-filter-pill--active' : ''}`}
          onClick={() => setCategoryFilter('doors_internal')}
        >
          Drzwi wewn.
          <span className={countClass(categoryCounts.doors_internal, false)}>{categoryCounts.doors_internal}</span>
        </button>
      </div>

      {loading ? (
        <Spinner center label="Ładowanie…" />
      ) : filtered.length === 0 && !bladAlertow ? (
        <p className="no-results">Brak alertów w wybranej kategorii 🎉</p>
      ) : (
        <DataTable
          zrodlo="magazyn.alerty"
          rows={filtered}
          rowKey={(a) => `${a.component_id}-${a.warehouse_id}`}
          columns={alertColumns}
        />
      )}
    </div>
  )
}

const LEVEL_RANK: Record<StockAlert['alert_level'], number> = {
  critical: 0,
  warning: 1,
  observation: 2,
  ok: 3,
  no_data: 4,
}

const muted = (size: string) => ({ fontSize: size, color: '#6b7280' })

const alertColumns: DataTableColumn<StockAlert>[] = [
  {
    key: 'level',
    label: 'Poziom',
    sortValue: (a) => LEVEL_RANK[a.alert_level],
    render: (a) => <span className={`alert-badge ${LEVEL_BADGES[a.alert_level]}`}>{LEVEL_LABELS[a.alert_level]}</span>,
  },
  {
    key: 'component',
    label: 'Komponent',
    sortValue: (a) => a.component_name,
    render: (a) => (
      <>
        <strong>{a.component_name}</strong>
        {a.component_code && <div style={muted('0.75rem')}>{a.component_code}</div>}
      </>
    ),
  },
  { key: 'warehouse', label: 'Magazyn', stackUnder: 'component', sortValue: (a) => a.warehouse_code, render: (a) => a.warehouse_code },
  { key: 'stock', label: 'Fizyczne', title: 'Stan fizyczny na półce', sortValue: (a) => a.current_stock, render: (a) => a.current_stock },
  {
    key: 'available',
    label: 'Dostępne',
    title: 'Fizyczne − zarezerwowane pod zamówienia',
    sortValue: (a) => a.available,
    render: (a) => (
      <>
        <strong style={a.available < 0 ? { color: '#c62828' } : undefined}>{a.available}</strong>
        {a.available < 0 && (
          <div
            style={{ fontSize: '0.72rem', color: '#c62828', fontWeight: 600 }}
            title="Rezerwacje pod zlecenia przekraczają stan — brakuje towaru już teraz"
          >
            nadrezerwacja
          </div>
        )}
        {a.reserved_quantity > 0 && <div style={muted('0.72rem')}>rez. {a.reserved_quantity}</div>}
      </>
    ),
  },
  {
    key: 'incoming',
    label: 'W drodze',
    title: 'Niedostarczone pozycje z wysłanych ZD',
    sortValue: (a) => a.incoming_qty || null,
    render: (a) =>
      a.incoming_qty > 0 ? (
        <>
          {a.incoming_qty}
          {a.earliest_eta && <div style={muted('0.72rem')}>{formatEtaShort(a.earliest_eta)}</div>}
        </>
      ) : (
        '—'
      ),
  },
  {
    key: 'draft',
    label: 'W szkicu',
    stackUnder: 'incoming',
    title: 'Wpisane w niewysłany szkic ZD — to jeszcze nie zamówienie, nie liczy się jako „w drodze” (D65)',
    sortValue: (a) => a.draft_qty || null,
    render: (a) => ((a.draft_qty ?? 0) > 0 ? <span style={{ color: '#b45309', fontWeight: 600 }}>{a.draft_qty}</span> : '—'),
  },
  {
    key: 'daily',
    label: 'Zużycie dzienne',
    stackUnder: 'days',
    sortValue: (a) => a.daily_consumption,
    render: (a) => (
      <>
        {a.daily_consumption}
        {a.forecast_indicative && (
          <div style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: 600 }} title={ORIENTACYJNIE_TITLE}>
            orientacyjnie
          </div>
        )}
      </>
    ),
  },
  {
    key: 'days',
    label: 'Dni do wyczerpania',
    title: 'Symulacja: dostępne minus dzienne zużycie, dostawy wpadają w swoich terminach',
    sortValue: (a) => a.days_until_empty,
    render: (a) =>
      a.days_until_empty === null ? (
        '—'
      ) : a.forecast_indicative ? (
        <span title={ORIENTACYJNIE_TITLE}>≈ {a.days_until_empty} dni</span>
      ) : (
        `${a.days_until_empty} dni`
      ),
  },
  {
    key: 'suggested',
    label: 'Sugerowane zam.',
    title: 'Ile zamówić dla całej firmy (suma magazynów, do celu) — pokazane przy jednym magazynie komponentu',
    sortValue: (a) => a.suggested_order_qty || null,
    render: (a) => (a.suggested_order_qty > 0 ? <strong>{a.suggested_order_qty}</strong> : '—'),
  },
]

export default AlertsView
