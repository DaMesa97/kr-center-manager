import { useEffect, useMemo, useState } from 'react'
import { Copy, Check, Key, Plus, Power, PowerOff } from 'lucide-react'
import type { ApiKey } from '../types'
import Spinner from './Spinner'
import DataTable, { type DataTableColumn } from './DataTable'
import { appConfirm } from '../lib/appDialogs'

type Filter = 'all' | 'active' | 'inactive'

type GenerateModalState = {
  open: boolean
  name: string
  rateLimit: number
  saving: boolean
  generatedKey: string | null
}

type Props = {
  apiKeys: ApiKey[]
  filteredApiKeys: ApiKey[]
  loading: boolean
  filter: Filter
  setFilter: (f: Filter) => void
  generateModal: GenerateModalState
  setGenerateModal: (patch: (prev: GenerateModalState) => GenerateModalState) => void
  deactivatingId: number | null
  onRefresh: () => void
  onGenerateKey: () => void
  onSetActive: (id: number, active: boolean) => void
  openGenerateModal: () => void
  closeGenerateModal: () => void
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  return (
    <button type="button" className="btn btn-sm btn-secondary" onClick={handleCopy} title="Kopiuj">
      {copied ? <Check size={14} /> : <Copy size={14} />}
      {copied ? 'Skopiowano' : 'Kopiuj'}
    </button>
  )
}

export default function ApiKeysView({
  filteredApiKeys,
  loading,
  filter,
  setFilter,
  generateModal,
  setGenerateModal,
  deactivatingId,
  onRefresh,
  onGenerateKey,
  onSetActive,
  openGenerateModal,
  closeGenerateModal,
}: Props) {
  // Odśwież przy pierwszym montowaniu
  useEffect(() => {
    onRefresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const columns = useMemo<DataTableColumn<ApiKey>[]>(() => {
    const muted = { fontSize: '0.85rem', color: 'var(--color-text-muted, #666)' }
    const num = { fontVariantNumeric: 'tabular-nums' as const }
    return [
      { key: 'name', label: 'Nazwa', sortValue: (k) => k.name, tdStyle: { fontWeight: 500 }, render: (k) => k.name },
      {
        key: 'prefix',
        label: 'Prefiks',
        render: (k) => (
          <code style={{ fontSize: '0.8rem', background: 'var(--color-bg-subtle, #f5f5f5)', padding: '2px 6px', borderRadius: '4px' }}>
            {k.key_prefix ? `${k.key_prefix}...` : '—'}
          </code>
        ),
      },
      {
        key: 'status',
        label: 'Status',
        sortValue: (k) => (k.is_active ? 0 : 1),
        render: (k) =>
          k.is_active ? (
            <span className="badge badge-success">Aktywny</span>
          ) : (
            <span className="badge badge-neutral">Nieaktywny</span>
          ),
      },
      {
        key: 'rate',
        label: 'Limit req/min',
        sortValue: (k) => k.rate_limit_per_minute,
        tdStyle: { textAlign: 'center' },
        render: (k) => k.rate_limit_per_minute,
      },
      {
        key: 'requests',
        label: 'Łączne zapytania',
        align: 'right',
        sortValue: (k) => k.total_requests,
        tdStyle: num,
        render: (k) => k.total_requests.toLocaleString('pl-PL'),
      },
      {
        key: 'orders',
        label: 'Zamówień z API',
        stackUnder: 'requests',
        align: 'right',
        sortValue: (k) => k.total_orders_created,
        tdStyle: num,
        render: (k) => k.total_orders_created.toLocaleString('pl-PL'),
      },
      { key: 'last_used', label: 'Ostatnie użycie', sortValue: (k) => k.last_used_at, tdStyle: muted, render: (k) => formatDate(k.last_used_at) },
      { key: 'created', label: 'Utworzony', stackUnder: 'last_used', sortValue: (k) => k.created_at, tdStyle: muted, render: (k) => formatDate(k.created_at) },
      {
        key: 'action',
        label: 'Akcja',
        align: 'center',
        render: (k) => (
          <button
            type="button"
            className={`btn btn-sm ${k.is_active ? 'btn-danger' : 'btn-secondary'}`}
            onClick={async () => {
              // 11.12 (Paczka 4, TOP 8): dezaktywacja odcina od razu systemy, które używają klucza
              if (k.is_active && !(await appConfirm(`Dezaktywować klucz „${k.name}”? Systemy, które go używają, przestaną działać.`, { title: 'Dezaktywacja klucza API', confirmLabel: 'Dezaktywuj klucz', cancelLabel: 'Nie, zostaw', tone: 'danger' }))) return
              onSetActive(k.id, !k.is_active)
            }}
            disabled={deactivatingId === k.id}
            title={k.is_active ? 'Dezaktywuj klucz' : 'Reaktywuj klucz'}
          >
            {k.is_active ? <PowerOff size={13} /> : <Power size={13} />}
            {deactivatingId === k.id ? '...' : k.is_active ? 'Dezaktywuj' : 'Reaktywuj'}
          </button>
        ),
      },
    ]
  }, [deactivatingId, onSetActive])

  return (
    <div className="config-view" style={{ padding: '1.5rem' }}>
      {/* Nagłówek */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.5rem', gap: '1rem', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <Key size={20} />
          <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 600 }}>Klucze API</h2>
          <span className="badge badge-neutral" style={{ fontSize: '0.75rem' }}>
            {filteredApiKeys.length} {filteredApiKeys.length === 1 ? 'klucz' : 'kluczy'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" className="btn btn-sm btn-secondary" onClick={onRefresh} disabled={loading}>
            {loading ? 'Ładowanie...' : 'Odśwież'}
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={openGenerateModal}>
            <Plus size={14} />
            Nowy klucz
          </button>
        </div>
      </div>

      {/* Filter */}
      <div className="subtab-bar" style={{ marginBottom: '1rem' }}>
        {(['all', 'active', 'inactive'] as Filter[]).map((f) => (
          <button
            key={f}
            type="button"
            className={`btn btn-sm ${filter === f ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setFilter(f)}
          >
            {f === 'all' ? 'Wszystkie' : f === 'active' ? 'Aktywne' : 'Nieaktywne'}
          </button>
        ))}
      </div>

      {/* Tabela */}
      {loading ? (
        <Spinner center label="Ładowanie kluczy API…" />
      ) : filteredApiKeys.length === 0 ? (
        <p className="no-results">Brak kluczy API. Wygeneruj nowy.</p>
      ) : (
        <DataTable
          rows={filteredApiKeys}
          rowKey={(k) => k.id}
          columns={columns}
          wrapperClassName="orders-table-wrapper"
          rowStyle={(k) => ({ opacity: k.is_active ? 1 : 0.55 })}
        />
      )}

      {/* Modal generowania klucza */}
      {generateModal.open && (
        <div className="modal-overlay" onClick={closeGenerateModal}>
          <div className="modal-content" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">
                <Key size={16} />
                Generuj nowy klucz API
              </h3>
              <button type="button" className="modal-close" onClick={closeGenerateModal}>✕</button>
            </div>
            <div className="modal-body">
              {generateModal.generatedKey ? (
                /* Po wygenerowaniu — pokaż klucz */
                <div>
                  <div style={{ background: 'var(--color-warning-bg, #fef9c3)', border: '1px solid var(--color-warning, #ca8a04)', borderRadius: '8px', padding: '1rem', marginBottom: '1rem' }}>
                    <p style={{ margin: '0 0 0.5rem', fontWeight: 600, color: 'var(--color-warning-text, #713f12)' }}>
                      ⚠️ Skopiuj klucz TERAZ — nie zostanie pokazany ponownie!
                    </p>
                    <code style={{ display: 'block', wordBreak: 'break-all', fontSize: '0.85rem', padding: '0.5rem', background: 'white', borderRadius: '4px', border: '1px solid #e5e7eb' }}>
                      {generateModal.generatedKey}
                    </code>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                    <CopyButton text={generateModal.generatedKey} />
                    <button type="button" className="btn btn-sm btn-primary" onClick={closeGenerateModal}>
                      Gotowe — zamknij
                    </button>
                  </div>
                </div>
              ) : (
                /* Formularz */
                <>
                  <div className="form-group">
                    <label className="form-label">Nazwa klucza *</label>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="np. Konfigurator KR Center - prod"
                      value={generateModal.name}
                      onChange={(e) => setGenerateModal((p) => ({ ...p, name: e.target.value }))}
                      autoFocus
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Limit zapytań / minuta</label>
                    <input
                      type="number"
                      className="form-control"
                      min={1}
                      max={1000}
                      value={generateModal.rateLimit}
                      onChange={(e) => setGenerateModal((p) => ({ ...p, rateLimit: Number(e.target.value) }))}
                    />
                    <small style={{ color: 'var(--color-text-muted, #666)' }}>Domyślnie 60 req/min</small>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
                    <button type="button" className="btn btn-sm btn-secondary" onClick={closeGenerateModal} disabled={generateModal.saving}>
                      Anuluj
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={onGenerateKey}
                      disabled={generateModal.saving || !generateModal.name.trim()}
                    >
                      {generateModal.saving ? 'Generowanie...' : 'Generuj klucz'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
