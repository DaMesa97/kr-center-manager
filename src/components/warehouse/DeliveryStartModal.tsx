import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PurchaseOrder, PurchaseOrderItem, Supplier, Warehouse, WarehouseComponent } from '../../types'
import { PURCHASE_ORDER_STATUS_LABELS } from '../../constants'
import { useBladPobrania } from '../../lib/bledyPobrania'

/**
 * 09.12 (sesje ról, magazyn — uwaga krytyczna): jeden przycisk „Przyjmij dostawę”.
 * Najpierw pytamy, czy dostawa jest do zamówienia u dostawcy (ZD) — wtedy przyjęcie przez ZD
 * (zamyka pozycje „w drodze”), a „Bez ZD” otwiera zwykłe PZ. Wcześniej ręczne PZ na dostawę z ZD
 * liczyło towar podwójnie (półka + w drodze).
 */
type Props = {
  open: boolean
  loading: boolean
  /** magazyn z widoku Stanów — ZD na ten magazyn na górze listy */
  warehouseId?: number
  purchaseOrders: PurchaseOrder[]
  purchaseOrderItems: PurchaseOrderItem[]
  suppliers: Supplier[]
  warehouses: Warehouse[]
  components: WarehouseComponent[]
  onReceiveZd: (po: PurchaseOrder) => void
  onWithoutZd: (warehouseId?: number) => void
  onClose: () => void
}

export default function DeliveryStartModal({
  open,
  loading,
  warehouseId,
  purchaseOrders,
  purchaseOrderItems,
  suppliers,
  warehouses,
  components,
  onReceiveZd,
  onWithoutZd,
  onClose,
}: Props) {
  const [search, setSearch] = useState('')
  useEffect(() => {
    if (open) setSearch('')
  }, [open])

  // 11.12 (U35/U100): błąd wczytania ZD nie może wyglądać jak „brak ZD” — wtedy magazynier przyjmował
  // dostawę do ZD jako zwykłe PZ (towar liczony podwójnie). „Bez ZD” dopiero po udanym wczytaniu.
  const blad = useBladPobrania('magazyn.zd')
  const [wczytanie, setWczytanie] = useState<'czeka' | 'ok' | 'blad'>('czeka')
  const byloLadowanie = useRef(false)
  useEffect(() => {
    if (!open) return
    setWczytanie('czeka')
    byloLadowanie.current = false
  }, [open])
  useEffect(() => {
    if (!open) return
    if (loading) {
      byloLadowanie.current = true
      setWczytanie('czeka')
      return
    }
    if (byloLadowanie.current) setWczytanie(blad ? 'blad' : 'ok')
  }, [open, loading, blad])
  const bezZdZablokowane = wczytanie !== 'ok'

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const supplierById = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers])
  const componentById = useMemo(() => new Map(components.map((c) => [c.id, c])), [components])

  const openZd = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = purchaseOrders
      .filter((po) => po.status === 'sent' || po.status === 'partial')
      .map((po) => {
        const items = purchaseOrderItems.filter(
          (it) => it.purchase_order_id === po.id && (it.status_per_item === 'pending' || it.status_per_item === 'partial'),
        )
        const names = items.map((it) => {
          const c = componentById.get(it.component_id)
          return `${c?.code ?? ''} ${c?.name ?? ''}`
        })
        return { po, left: items.length, hay: `${po.zd_number} ${supplierById.get(po.supplier_id)?.name ?? ''} ${names.join(' ')}`.toLowerCase() }
      })
      .filter((r) => !q || r.hay.includes(q))
    // ZD na wybrany magazyn najpierw, potem najwcześniejsza planowana dostawa
    return list.sort((a, b) => {
      const wa = warehouseId != null && a.po.warehouse_id === warehouseId ? 0 : 1
      const wb = warehouseId != null && b.po.warehouse_id === warehouseId ? 0 : 1
      if (wa !== wb) return wa - wb
      return (a.po.expected_delivery_date ?? '9999').localeCompare(b.po.expected_delivery_date ?? '9999')
    })
  }, [purchaseOrders, purchaseOrderItems, search, supplierById, componentById, warehouseId])

  if (!open) return null

  return createPortal(
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="order-modal" onClick={(e) => e.stopPropagation()} style={{ width: 'min(860px, 96vw)' }}>
        <div className="order-modal-header">
          <h2>Przyjmij dostawę</h2>
          <button type="button" className="btn btn-icon btn-ghost" onClick={onClose}>
            X
          </button>
        </div>

        <p style={{ margin: '4px 0 10px' }}>
          <strong>Czy ta dostawa jest do zamówienia u dostawcy (ZD)?</strong> Jeśli tak — wybierz ZD poniżej. Przyjęcie przez
          ZD zamyka pozycje „w drodze”; zwykłe PZ na taką dostawę liczyłoby towar podwójnie.
        </p>

        <input
          type="search"
          className="search-input"
          style={{ width: '100%', marginBottom: 8 }}
          placeholder="Szukaj: nr ZD, dostawca, komponent…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          autoFocus
        />

        {wczytanie === 'blad' && (
          <div className="pasek-bledu" role="alert">
            <span>
              <b>Nie udało się wczytać ZD — to nie znaczy, że ich nie ma.</b> {blad?.komunikat}
            </span>
            {blad?.ponow && (
              <button type="button" className="btn btn-sm btn-secondary" onClick={blad.ponow}>
                Spróbuj ponownie
              </button>
            )}
          </div>
        )}

        <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
          {(loading || wczytanie === 'czeka') && openZd.length === 0 ? (
            <p style={{ opacity: 0.7 }}>Ładowanie zamówień u dostawców…</p>
          ) : wczytanie === 'blad' && openZd.length === 0 ? null : openZd.length === 0 ? (
            <p style={{ opacity: 0.8 }}>
              {search.trim() ? 'Żadne otwarte ZD nie pasuje do szukania.' : 'Brak otwartych ZD (wysłanych albo częściowo przyjętych).'}
            </p>
          ) : (
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>ZD</th>
                  <th>Dostawca</th>
                  <th>Magazyn</th>
                  <th>Dostawa</th>
                  <th>Do przyjęcia</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {openZd.map(({ po, left }) => (
                  <tr key={po.id}>
                    <td>
                      <strong>{po.zd_number}</strong>
                      <div style={{ fontSize: 11, opacity: 0.7 }}>{PURCHASE_ORDER_STATUS_LABELS[po.status]}</div>
                    </td>
                    <td>{supplierById.get(po.supplier_id)?.name ?? '—'}</td>
                    <td>{warehouses.find((w) => w.id === po.warehouse_id)?.code ?? '—'}</td>
                    <td>{po.expected_delivery_date ?? '—'}</td>
                    <td>{left} poz.</td>
                    <td>
                      <button type="button" className="btn btn-sm btn-success" onClick={() => onReceiveZd(po)}>
                        Przyjmij z tego ZD
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="order-form-actions">
          {bezZdZablokowane && (
            <span className="muted" style={{ marginRight: 'auto', fontSize: 13 }}>
              {wczytanie === 'blad'
                ? '„Bez ZD” będzie dostępne po wczytaniu listy ZD.'
                : 'Wczytuję listę ZD — „Bez ZD” za chwilę.'}
            </span>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={bezZdZablokowane}
            title={bezZdZablokowane ? 'Najpierw musi się wczytać lista ZD — dostawa do ZD przyjęta zwykłym PZ liczy towar podwójnie' : undefined}
            onClick={() => onWithoutZd(warehouseId)}
          >
            Bez ZD — zwykłe przyjęcie (PZ)
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Wróć
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
