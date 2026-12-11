import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../supabaseClient'
import type { AuditLogRow } from '../types'
import { stageLabel } from '../lib/stageSpecial'
import Spinner from './Spinner'

const FIELD_LABELS: Record<string, string> = {
  order_number: 'Numer zamówienia',
  category: 'Kategoria',
  company: 'Firma',
  client_order_number: 'Nr zamówienia klienta',
  system: 'System',
  model: 'Model',
  wing_color: 'Kolor skrzydła',
  frame_color: 'Kolor ościeżnicy',
  width: 'Szerokość',
  height: 'Wysokość',
  direction: 'Kierunek',
  glazing: 'Szklenie',
  decorative_panel: 'Panel dekoracyjny',
  hardware: 'Okucia',
  handle: 'Pochwyt',
  peephole: 'Wizjer',
  electric_strike: 'Elektrozaczep',
  samozamykacz: 'Samozamykacz',
  okapnik: 'Okapnik',
  threshold_color: 'Kolor progu',
  quantity: 'Ilość',
  notes: 'Uwagi',
  notes_internal: 'Uwagi wewnętrzne',
  order_date: 'Data zamówienia',
  release_date: 'Data wydania',
  glass_order_date: 'Data zamówienia szkła',
  glass_received_date: 'Data otrzymania szkła',
  sta_ref: 'Odnośnik STA',
  sta_sheet: 'Arkusz STA',
  st_sheet: 'Arkusz ST',
  disting_sheet: 'Arkusz Disting',
  linked_order_id: 'ID powiązanego zam.',
  stock_status: 'Status magazynu',
  stock_issues: 'Problemy magazynu',
  extra_fields: 'Pola dodatkowe',
  production_stages: 'Etapy produkcji',
  side_panel_a: 'Naświetle A',
  side_panel_b: 'Naświetle B',
  side_panel_a_glazing: 'Szklenie A',
  side_panel_b_glazing: 'Szklenie B',
  extension_a_dim: 'Dostawka A',
  extension_b_dim: 'Dostawka B',
  extension_top_dim: 'Nadstawka',
  extension_qtys: 'Ilości dostawek',
  bastion_item_number: 'Nr pozycji Bastion',
  bastion_item_name: 'Nazwa pozycji Bastion',
  bastion_width: 'Szerokość Bastion',
  bastion_height: 'Wysokość Bastion',
  bastion_depth: 'Głębokość Bastion',
  bastion_weight: 'Waga Bastion',
  bastion_label_count: 'Liczba etykiet Bastion',
  bastion_sticker: 'Naklejka Bastion',
  bastion_production_stage: 'Etap produkcji Bastion',
  bastion_comment: 'Komentarz Bastion',
  bastion_painter: 'Lakiernik Bastion',
  bastion_paint_color: 'Kolor lakieru Bastion',
  salesperson: 'Sprzedawca',
  seller_role: 'Rola sprzedającego',
  created_at: 'Data utworzenia',
  updated_at: 'Data modyfikacji',
  updated_by: 'Zmodyfikowany przez',
  id: 'ID',
}

const OPERATION_LABELS: Record<string, string> = {
  INSERT: 'Utworzono',
  UPDATE: 'Zmieniono',
  DELETE: 'Usunięto',
}

// Operacje magazynowe audytowane pod table_name='stock_reservations'
// (record_id = id zamówienia) — tłumaczymy akcję z new_data na człowieka
const STOCK_ACTION_LABELS: Record<string, string> = {
  release_stage: 'Wydanie z magazynu (etap)',
  release_final: 'Wydanie końcowe z magazynu',
  cancel_reservations: 'Zwolnienie rezerwacji (anulowanie)',
  restore_reservations: 'Przywrócenie rezerwacji',
  stage_not_applicable: 'Etap „nie dotyczy” — zwolnienie rezerwacji etapu',
}

/** runda 8: wpisy zbiorcze (bez changed_fields) — nazwa akcji zamiast „Brak listy zmienionych pól” */
const BULK_ACTION_LABELS: Record<string, string> = {
  bastion_height_from_excel: 'Wysokość Bastion uzupełniona z Excela (operacja zbiorcza)',
  bastion_rules_backfill: 'Reguły Bastion zastosowane wstecz (operacja zbiorcza)',
  bulk_cancel_legacy: 'Zbiorcze anulowanie starych zleceń',
  bulk_close_legacy: 'Zbiorcze zamknięcie starych zleceń',
  erp_test_cleared: 'Wyczyszczony testowy status Optimy',
}

function renderStockEntry(newData: Record<string, unknown> | null): string {
  const action = String(newData?.action ?? '')
  const label = STOCK_ACTION_LABELS[action] ?? `Operacja magazynowa: ${action || '?'}`
  const items = Array.isArray(newData?.items) ? (newData?.items as Array<Record<string, unknown>>) : []
  const stage = typeof newData?.stage_key === 'string' ? ` — etap ${String(newData.stage_key).toUpperCase()}` : ''
  const forced = newData?.forced === true ? ' [WYMUSZONE — braki]' : ''
  const parts = items
    .slice(0, 6)
    .map((i) => `${String(i.component_code ?? '?')}×${String(i.qty ?? '?')}`)
    .join(', ')
  const more = items.length > 6 ? ` i ${items.length - 6} więcej` : ''
  const counts =
    typeof newData?.cancelled_count === 'number'
      ? ` (${newData.cancelled_count} pozycji)`
      : typeof newData?.restored_count === 'number'
        ? ` (${newData.restored_count} pozycji)`
        : ''
  return `${label}${stage}${forced}${counts}${parts ? `: ${parts}${more}` : ''}`
}

const labelFor = (field: string): string => FIELD_LABELS[field] ?? field

type Props = {
  open: boolean
  orderId: number | null
  orderNumber: string | null
  onClose: () => void
}

function formatDateTime(value: string): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function renderFieldValue(field: string, value: unknown): string {
  if (value === null || value === undefined) return '—'

  if (field === 'production_stages' && typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const obj = value as Record<string, string>
    // "Zrobione" = KAŻDA niepusta wartość (etapy trzymają inicjały pracownika,
    // nie tylko 'T') — pokazujemy etap z inicjałami, np. E3(TW)
    const setStages = Object.entries(obj)
      .filter(([, v]) => String(v ?? '').trim() !== '')
      .map(([k, v]) => `${k.toUpperCase()}(${stageLabel(v)})`)
    return setStages.length > 0 ? setStages.join(', ') : '(brak)'
  }

  if (field === 'stock_issues' && Array.isArray(value)) {
    return `${value.length} problem(ów)`
  }

  if (typeof value === 'object') {
    return JSON.stringify(value, null, 2)
  }

  if (typeof value === 'string') return value

  return String(value)
}

export default function OrderHistoryModal({ open, orderId, orderNumber, onClose }: Props) {
  const [rows, setRows] = useState<AuditLogRow[]>([])
  const [loading, setLoading] = useState(false)
  const [orderCreatedAt, setOrderCreatedAt] = useState<string | null>(null)
  // 11.12 (Paczka 4, U115): błąd odczytu ≠ „brak wpisów”
  const [blad, setBlad] = useState(false)
  const [ponow, setPonow] = useState(0)

  useEffect(() => {
    if (!open || !orderId) {
      setRows([])
      setOrderCreatedAt(null)
      setBlad(false)
      return
    }
    let cancelled = false

    const run = async () => {
      setLoading(true)
      // Historia = zmiany zamówienia + operacje magazynowe (wydania/zwroty/
      // rezerwacje audytowane jako table_name='stock_reservations')
      const [{ data, error }, { data: orderData }] = await Promise.all([
        supabase
          .from('audit_log')
          .select('*')
          .in('table_name', ['orders', 'stock_reservations'])
          .eq('record_id', String(orderId))
          .order('created_at', { ascending: false }),
        supabase.from('orders').select('created_at, order_date').eq('id', orderId).single(),
      ])

      if (!cancelled) {
        setBlad(!!error)
        if (error) {
          console.error('historia zlecenia (audit_log):', error)
          setRows([])
        } else {
          setRows((data ?? []) as AuditLogRow[])
        }
        const createdAt =
          (orderData?.created_at as string | null | undefined) ??
          (orderData?.order_date as string | null | undefined) ??
          null
        setOrderCreatedAt(createdAt)
        setLoading(false)
      }
    }

    void run()
    return () => {
      cancelled = true
    }
  }, [open, orderId, ponow])

  const timelineRows = useMemo(() => rows, [rows])
  const createdMeta = useMemo(() => {
    if (orderCreatedAt) return formatDateTime(orderCreatedAt)
    const insertRow = rows.find((r) => r.operation === 'INSERT')
    if (!insertRow) return null
    const payloadCreated = insertRow.new_data?.created_at
    if (typeof payloadCreated === 'string' && payloadCreated.trim()) {
      return formatDateTime(payloadCreated)
    }
    return formatDateTime(insertRow.created_at)
  }, [orderCreatedAt, rows])

  if (!open) return null

  return createPortal(
    <div className="modal-overlay" role="presentation" onClick={onClose}>
      <div className="order-history-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="audit-details-header">
          <h2>Historia zmian zlecenia nr {orderNumber ?? '-'}</h2>
          <button type="button" className="btn btn-icon btn-ghost" onClick={onClose}>
            X
          </button>
        </div>
        <p className="audit-details-meta">Data utworzenia zlecenia: {createdMeta ?? '—'}</p>

        {loading ? (
          <Spinner center label="Ładowanie historii…" />
        ) : blad ? (
          <p className="no-results">
            Nie udało się wczytać historii.{' '}
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => setPonow((n) => n + 1)}>
              Spróbuj ponownie
            </button>
          </p>
        ) : timelineRows.length === 0 ? (
          <p className="no-results">Brak wpisów historii dla tego zlecenia.</p>
        ) : (
          <div>
            {timelineRows.map((row) => {
              const changedFields = row.changed_fields ?? []
              const oldData = row.old_data ?? {}
              const newData = row.new_data ?? {}
              const isStockEntry = row.table_name === 'stock_reservations'

              return (
                <div
                  key={row.id}
                  className={`order-history-entry order-history-entry--${isStockEntry ? 'stock' : row.operation.toLowerCase()}`}
                >
                  <div className="order-history-entry-header">
                    <span>{formatDateTime(row.created_at)}</span>
                    <span>{row.user_email || '(brak użytkownika)'}</span>
                    <span className={`audit-op-badge audit-op-badge--${isStockEntry ? 'update' : row.operation.toLowerCase()}`}>
                      {isStockEntry ? 'Magazyn' : OPERATION_LABELS[row.operation] ?? row.operation}
                    </span>
                  </div>

                  {isStockEntry && (
                    <div className="order-history-changes">{renderStockEntry(newData as Record<string, unknown>)}</div>
                  )}

                  {!isStockEntry && row.operation === 'INSERT' && (
                    <div className="order-history-changes">Utworzono zamówienie</div>
                  )}
                  {!isStockEntry && row.operation === 'DELETE' && (
                    <div className="order-history-changes">Usunięto zamówienie</div>
                  )}

                  {!isStockEntry && row.operation === 'UPDATE' && (
                    <div className="order-history-changes">
                      <div>Zmienione pola:</div>
                      {changedFields.length === 0 ? (
                        <div className="order-history-change-item">
                          {(() => {
                            const akcja = String((newData as Record<string, unknown> | null)?.action ?? '')
                            return akcja ? (BULK_ACTION_LABELS[akcja] ?? `Operacja: ${akcja}`) : 'Brak listy zmienionych pól'
                          })()}
                        </div>
                      ) : (
                        changedFields.map((field) => (
                          <div key={field} className="order-history-change-item">
                            <span className="order-history-change-field">{labelFor(field)}:</span>{' '}
                            <span className="order-history-change-old">{renderFieldValue(field, oldData[field])}</span>{' '}
                            → <span className="order-history-change-new">{renderFieldValue(field, newData[field])}</span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        <div className="order-form-actions">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Zamknij
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
