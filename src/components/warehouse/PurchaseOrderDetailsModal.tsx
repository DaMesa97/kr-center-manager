import { appConfirm } from '../../lib/appDialogs'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../../supabaseClient'
import type {
  CompanySettings,
  CurrentUser,
  DbProfileRow,
  PurchaseOrder,
  PurchaseOrderItem,
  Supplier,
  ToastVariant,
  Warehouse,
  WarehouseComponent,
} from '../../types'
import { generateZdPdf } from '../../utils/zdPdfGenerator'
import { PURCHASE_ORDER_ITEM_STATUS_LABELS, PURCHASE_ORDER_STATUS_LABELS } from '../../constants'
import DataTable, { type DataTableColumn } from '../DataTable'

type Props = {
  open: boolean
  purchaseOrder: PurchaseOrder | null
  items: PurchaseOrderItem[]
  suppliers: Supplier[]
  components: WarehouseComponent[]
  companySettings: CompanySettings | null
  warehouses: Warehouse[]
  isManager: boolean
  currentUser: CurrentUser | null
  profiles: DbProfileRow[]
  onClose: () => void
  onAfterAction: () => void
  onOpenReceive: (po: PurchaseOrder) => void
  pushToast: (msg: string, type: ToastVariant) => void
}

export default function PurchaseOrderDetailsModal({
  open,
  purchaseOrder,
  items,
  suppliers,
  components,
  companySettings,
  isManager,
  currentUser,
  profiles,
  warehouses,
  onClose,
  onAfterAction,
  onOpenReceive,
  pushToast,
}: Props) {
  const [editing, setEditing] = useState(false)
  const [draftQtyByItem, setDraftQtyByItem] = useState<Record<number, number>>({})
  const [saving, setSaving] = useState(false)
  // #121 (Tymek 9.11): w szkicu ZD można dodawać i usuwać pozycje, nie tylko zmieniać ilości
  const [newComponentId, setNewComponentId] = useState<number | ''>('')
  const [newQty, setNewQty] = useState(1)
  const canOperate =
    isManager ||
    currentUser?.role === 'magazynier' ||
    (currentUser?.role === 'worker' && currentUser.department === 'magazyn')

  useEffect(() => {
    setEditing(false)
    setDraftQtyByItem(
      items.reduce(
        (acc, item) => {
          acc[item.id] = item.quantity_ordered
          return acc
        },
        {} as Record<number, number>,
      ),
    )
  }, [purchaseOrder?.id, items])

  const supplier = useMemo(
    () => suppliers.find((s) => s.id === purchaseOrder?.supplier_id) ?? null,
    [suppliers, purchaseOrder?.supplier_id],
  )
  const componentById = useMemo(() => new Map(components.map((c) => [c.id, c])), [components])
  const profileById = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles])
  const addableComponents = useMemo(() => {
    const present = new Set(items.map((i) => i.component_id))
    const list = components.filter((c) => c.is_active && !present.has(c.id)).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
    const sid = purchaseOrder?.supplier_id ?? null
    return {
      supplier: sid == null ? [] : list.filter((c) => c.supplier_id === sid),
      other: sid == null ? list : list.filter((c) => c.supplier_id !== sid),
    }
  }, [components, items, purchaseOrder?.supplier_id])

  const profileDisplayName = (profile: DbProfileRow): string => {
    const firstLast = `${profile.first_name ?? ''} ${profile.last_name ?? ''}`.trim()
    return firstLast || profile.full_name || profile.initials || profile.email || profile.user_email || '—'
  }

  const resolveUserLabel = (value: string | null) => {
    if (!value) return '—'
    const profile = profileById.get(value)
    if (profile) return profileDisplayName(profile)
    if (currentUser?.id === value) {
      return currentUser.full_name || currentUser.initials || currentUser.email || '—'
    }
    // If DB already stores readable value (e.g. initials/full_name), keep it.
    if (!value.includes('-')) return value
    return '—'
  }

  const totalPallets = useMemo(
    () =>
      items.reduce((sum, item) => {
        const c = componentById.get(item.component_id)
        if (!c?.units_per_pallet || c.units_per_pallet <= 0) return sum
        return sum + Math.ceil(item.quantity_ordered / c.units_per_pallet)
      }, 0),
    [items, componentById],
  )
  const tirFillness = useMemo(() => {
    if (!supplier?.requires_full_tir) return null
    const fill = items.reduce((sum, item) => {
      const c = componentById.get(item.component_id)
      if (!c?.units_per_pallet || !c?.pallets_per_full_tir || c.units_per_pallet <= 0 || c.pallets_per_full_tir <= 0) return sum
      return sum + Math.ceil(item.quantity_ordered / c.units_per_pallet) / c.pallets_per_full_tir
    }, 0)
    return fill
  }, [items, componentById, supplier])

  const generatePdf = async () => {
    if (!purchaseOrder || !supplier || !companySettings) {
      pushToast('Brak danych do wygenerowania PDF', 'error')
      return
    }
    try {
      await generateZdPdf(
        {
          zdNumber: purchaseOrder.zd_number,
          createdAt: purchaseOrder.created_at.slice(0, 10),
          expectedDelivery: purchaseOrder.expected_delivery_date,
          deliveryWarehouse: warehouses.find((w) => w.id === purchaseOrder.warehouse_id)?.name ?? null,
          notes: purchaseOrder.notes,
          company: companySettings,
          supplier,
          items: items.map((item) => {
            const c = componentById.get(item.component_id)
            return {
              component_name: c?.name ?? `SKU #${item.component_id}`,
              component_code: c?.code ?? '—',
              quantity_ordered: item.quantity_ordered,
              units_per_pallet: c?.units_per_pallet ?? null,
              pallets_per_full_tir: c?.pallets_per_full_tir ?? null,
              notes: item.notes,
            }
          }),
          totalPallets,
          tirFillness,
        },
        'download',
      )
    } catch (error) {
      console.error('PDF gen failed (details modal):', error)
      pushToast(`Błąd generowania PDF: ${error instanceof Error ? error.message : 'nieznany błąd'}`, 'error')
    }
  }

  const saveDraftItems = async () => {
    if (!purchaseOrder || saving) return
    setSaving(true)
    for (const item of items) {
      const qty = Math.max(1, Number(draftQtyByItem[item.id] ?? item.quantity_ordered))
      const { error } = await supabase
        .from('purchase_order_items')
        .update({ quantity_ordered: qty })
        .eq('id', item.id)
      if (error) {
        setSaving(false)
        pushToast(`Błąd zapisu pozycji: ${error.message}`, 'error')
        return
      }
    }
    setSaving(false)
    setEditing(false)
    pushToast('Pozycje zamówienia zapisane', 'success')
    onAfterAction()
  }

  const addDraftItem = async () => {
    if (!purchaseOrder || saving || newComponentId === '') return
    if (items.some((i) => i.component_id === newComponentId)) {
      pushToast('Ten komponent już jest w zamówieniu — zmień ilość w jego wierszu', 'error')
      return
    }
    setSaving(true)
    const { error } = await supabase.from('purchase_order_items').insert({
      purchase_order_id: purchaseOrder.id,
      component_id: newComponentId,
      quantity_ordered: Math.max(1, Number(newQty) || 1),
    })
    setSaving(false)
    if (error) {
      pushToast(`Błąd dodawania pozycji: ${error.message}`, 'error')
      return
    }
    setNewComponentId('')
    setNewQty(1)
    pushToast('Pozycja dodana', 'success')
    onAfterAction()
  }

  const removeDraftItem = async (item: PurchaseOrderItem) => {
    if (!purchaseOrder || saving) return
    if (items.length <= 1) {
      pushToast('Zamówienie musi mieć co najmniej jedną pozycję — jeśli nie jest potrzebne, anuluj całe zamówienie', 'error')
      return
    }
    const name = componentById.get(item.component_id)?.name ?? `SKU #${item.component_id}`
    if (!(await appConfirm(`Usunąć pozycję „${name}” ze szkicu zamówienia?`))) return
    setSaving(true)
    const { error } = await supabase.from('purchase_order_items').delete().eq('id', item.id)
    setSaving(false)
    if (error) {
      pushToast(`Błąd usuwania pozycji: ${error.message}`, 'error')
      return
    }
    pushToast('Pozycja usunięta', 'success')
    onAfterAction()
  }

  const markSent = async () => {
    if (!purchaseOrder) return
    // 11.12 (Paczka 4, TOP 8): „wysłane” nie wraca do szkicu — pytamy przed zmianą
    const nrZd = purchaseOrder.zd_number ? ` ${purchaseOrder.zd_number}` : ''
    if (!(await appConfirm(`Oznaczyć zamówienie${nrZd} jako wysłane do dostawcy? Szkicu nie da się już edytować.`, { title: 'Zamówienie wysłane', confirmLabel: 'Oznacz jako wysłane', cancelLabel: 'Nie, zostaw', tone: 'danger' }))) return
    const { error } = await supabase.rpc('mark_purchase_order_sent', { p_po_id: purchaseOrder.id })
    if (error) {
      pushToast(`Błąd: ${error.message}`, 'error')
      return
    }
    pushToast('Zamówienie oznaczone jako wysłane', 'success')
    onAfterAction()
  }

  const cancelOrder = async () => {
    if (!purchaseOrder) return
    if (!(await appConfirm(`Anulować zamówienie do dostawcy${purchaseOrder.zd_number ? ` ${purchaseOrder.zd_number}` : ''}?`, { title: 'Anulowanie zamówienia', confirmLabel: 'Tak, anuluj zamówienie', cancelLabel: 'Nie, zostaw', tone: 'danger' }))) return
    const { error } = await supabase.rpc('cancel_purchase_order', { p_po_id: purchaseOrder.id })
    if (error) {
      pushToast(`Błąd: ${error.message}`, 'error')
      return
    }
    // recenzent (runda 3): po częściowym przyjęciu ZD zamyka się jako „completed” (przyjęte zostaje), a toast mówił „anulowane”
    const { data: po } = await supabase.from('purchase_orders').select('status').eq('id', purchaseOrder.id).maybeSingle()
    pushToast(
      (po as { status?: string } | null)?.status === 'completed'
        ? 'Zamówienie zamknięte — przyjęta część zostaje, reszta pozycji anulowana'
        : 'Zamówienie anulowane',
      'success',
    )
    onAfterAction()
  }

  const cancelItem = async (item: PurchaseOrderItem) => {
    // 11.12 (Paczka 4, TOP 8): zamknięta pozycja nie wraca — reszta nie przyjdzie z tego zamówienia
    const name = componentById.get(item.component_id)?.name ?? `SKU #${item.component_id}`
    const reszta = Math.max(0, Number(item.quantity_ordered ?? 0) - Number(item.quantity_received ?? 0))
    if (!(await appConfirm(`Zamknąć pozycję „${name}”? Nieprzyjęta reszta (${reszta}) nie będzie już przyjmowana z tego zamówienia.`, { title: 'Zamknięcie pozycji', confirmLabel: 'Zamknij pozycję', cancelLabel: 'Nie, zostaw', tone: 'danger' }))) return
    const { error } = await supabase.rpc('cancel_purchase_order_item', { p_po_item_id: item.id })
    if (error) {
      pushToast(`Błąd: ${error.message}`, 'error')
      return
    }
    pushToast('Pozycja zamknięta', 'success')
    onAfterAction()
  }

  if (!open || !purchaseOrder) return null

  const canEditQty = editing && purchaseOrder.status === 'draft' && canOperate
  const itemColumns: DataTableColumn<PurchaseOrderItem>[] = [
    {
      key: 'sku',
      label: 'SKU',
      thStyle: { width: 'auto' },
      sortValue: (item) => componentById.get(item.component_id)?.name ?? '',
      render: (item) => {
        const component = componentById.get(item.component_id)
        return (
          <>
            <div style={{ fontWeight: 600 }}>{component?.name ?? `SKU #${item.component_id}`}</div>
            <div style={{ fontSize: 11, color: '#666' }}>{component?.code ?? '—'}</div>
          </>
        )
      },
    },
    {
      key: 'ordered',
      label: 'Zamów.',
      thStyle: { width: 80 },
      sortValue: (item) => item.quantity_ordered,
      render: (item) =>
        canEditQty ? (
          <input
            type="number"
            min={1}
            className="extension-qty-input"
            value={draftQtyByItem[item.id] ?? item.quantity_ordered}
            onChange={(e) =>
              setDraftQtyByItem((prev) => ({
                ...prev,
                [item.id]: Math.max(1, Number(e.target.value) || 1),
              }))
            }
          />
        ) : (
          item.quantity_ordered
        ),
    },
    {
      key: 'received',
      label: 'Otrzym.',
      thStyle: { width: 80 },
      sortValue: (item) => item.quantity_received,
      render: (item) => item.quantity_received,
    },
    {
      key: 'status',
      label: 'Status',
      thStyle: { width: 120 },
      sortValue: (item) => PURCHASE_ORDER_ITEM_STATUS_LABELS[item.status_per_item],
      render: (item) => (
        <span className={`po-status-badge po-status-badge--item-${item.status_per_item}`}>
          {PURCHASE_ORDER_ITEM_STATUS_LABELS[item.status_per_item]}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Akcje',
      thStyle: { width: 140 },
      render: (item) =>
        canEditQty ? (
          <button type="button" className="btn btn-sm btn-danger" onClick={() => void removeDraftItem(item)} disabled={saving}>
            Usuń
          </button>
        ) : canOperate && purchaseOrder.status !== 'draft' && (item.status_per_item === 'pending' || item.status_per_item === 'partial') ? (
          <button type="button" className="btn btn-sm btn-danger" onClick={() => void cancelItem(item)}>
            Zamknij pozycję
          </button>
        ) : null,
    },
  ]

  return createPortal(
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="order-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 1150 }}>
        <div className="order-modal-header">
          <h2>
            Zamówienie: {purchaseOrder.zd_number}{' '}
            <span className={`po-status-badge po-status-badge--${purchaseOrder.status}`}>
              {PURCHASE_ORDER_STATUS_LABELS[purchaseOrder.status]}
            </span>
          </h2>
          <button type="button" className="btn btn-icon btn-ghost" onClick={onClose}>
            X
          </button>
        </div>
        {/* środek przewijany osobno — ZD z wieloma pozycjami nie mieścił się w modalu */}
        <div className="order-modal-body">
        <p className="reorder-row-meta">
          Data utworzenia: {purchaseOrder.created_at.slice(0, 10)} | Wystawił:{' '}
          {resolveUserLabel(purchaseOrder.created_by)}{' '}
          {purchaseOrder.sent_at ? `| Wysłano: ${purchaseOrder.sent_at.slice(0, 10)}` : ''}
          {purchaseOrder.sent_by ? ` | Wysłał: ${resolveUserLabel(purchaseOrder.sent_by)}` : ''}
        </p>
        {supplier && (
          <div className="reorder-info-banner">
            Dostawca: <strong>{supplier.name}</strong> | Czas realizacji: {supplier.lead_time_days} dni | Pełny TIR:{' '}
            {supplier.requires_full_tir ? 'tak' : 'nie'}
          </div>
        )}
        {purchaseOrder.notes && (
          <div className="reorder-phase-banner" style={{ marginTop: 8 }}>
            Notatki: {purchaseOrder.notes}
          </div>
        )}
        <DataTable rows={items} rowKey={(item) => item.id} columns={itemColumns} emptyText="Brak pozycji." />
        {canEditQty && (
          <div className="orders-filters" style={{ marginTop: 10, gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontWeight: 600 }}>Dodaj pozycję:</span>
            <select
              className="day-filter"
              style={{ minWidth: 320, flex: '1 1 320px' }}
              value={newComponentId === '' ? '' : String(newComponentId)}
              onChange={(e) => setNewComponentId(e.target.value === '' ? '' : Number(e.target.value))}
              disabled={saving}
            >
              <option value="">— wybierz komponent —</option>
              {addableComponents.supplier.length > 0 && (
                <optgroup label={`Dostawca: ${supplier?.name ?? '—'}`}>
                  {addableComponents.supplier.map((c) => (
                    <option key={c.id} value={String(c.id)}>{c.name}{c.code ? ` (${c.code})` : ''}</option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Pozostałe komponenty">
                {addableComponents.other.map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.name}{c.code ? ` (${c.code})` : ''}</option>
                ))}
              </optgroup>
            </select>
            <input
              type="number"
              min={1}
              className="extension-qty-input"
              style={{ width: 90 }}
              value={newQty}
              onChange={(e) => setNewQty(Math.max(1, Number(e.target.value) || 1))}
              disabled={saving}
            />
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void addDraftItem()} disabled={saving || newComponentId === ''}>
              + Dodaj
            </button>
          </div>
        )}
        </div>

        <div className="order-form-actions">
          {purchaseOrder.status === 'draft' && canOperate && (
            <>
              {editing ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void saveDraftItems()}
                  disabled={saving}
                >
                  Zapisz pozycje
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setEditing(true)}
                >
                  Edytuj pozycje
                </button>
              )}
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void markSent()}>
                Oznacz jako wysłane
              </button>
            </>
          )}

          {(purchaseOrder.status === 'sent' || purchaseOrder.status === 'partial') && canOperate && (
            <button type="button" className="btn btn-primary" onClick={() => onOpenReceive(purchaseOrder)}>
              Przyjmij dostawę
            </button>
          )}

          {isManager &&
            (purchaseOrder.status === 'draft' ||
              purchaseOrder.status === 'sent' ||
              purchaseOrder.status === 'partial') && (
              <button type="button" className="btn btn-sm btn-danger" onClick={() => void cancelOrder()}>
                Anuluj zamówienie
              </button>
            )}

          <button type="button" className="btn btn-sm btn-primary" onClick={() => void generatePdf()}>
            Pobierz PDF
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Zamknij
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
