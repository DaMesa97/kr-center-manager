import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../../supabaseClient'
import Spinner from '../Spinner'
import DataTable, { type DataTableColumn } from '../DataTable'
import { appAlert, appConfirm } from '../../lib/appDialogs'
import { pozycjeDoKorekty, sprawdzKorekte, type RuchKorekty } from '../../lib/korektaDokumentu'
import type { ToastVariant } from '../../types'

export type DocumentDetailsModalProps = {
  open: boolean
  referenceDoc: string | null
  movementType: 'PZ' | 'MM' | null
  onClose: () => void
  /** kierownik: „Korekta dokumentu” (correct_warehouse_document — tylko w dół, z powodem, ruch KOR) */
  canCorrect?: boolean
  pushToast?: (msg: string, variant: ToastVariant) => void
  /** po korekcie — odśwież stany, ruchy i listy PZ/MM */
  onCorrected?: () => void
}

type DetailRow = {
  id: number
  component_id: number
  quantity: number
  notes: string | null
  component_code: string | null
  component_name: string | null
  component_unit: string | null
  created_at: string
  created_by: string | null
  created_by_full_name: string | null
  warehouse_from_code: string | null
  warehouse_to_code: string | null
}

function pick<T>(x: T | T[] | null | undefined): T | undefined {
  if (x == null) return undefined
  return Array.isArray(x) ? x[0] : x
}

function formatDateTime(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('pl-PL', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const detailColumns: DataTableColumn<DetailRow>[] = [
  { key: 'code', label: 'KOD', sortValue: (r) => r.component_code, render: (r) => r.component_code ?? '—' },
  { key: 'name', label: 'NAZWA', sortValue: (r) => r.component_name, render: (r) => r.component_name ?? '—' },
  { key: 'unit', label: 'JEDNOSTKA', sortValue: (r) => r.component_unit, render: (r) => r.component_unit ?? '—' },
  { key: 'qty', label: 'ILOŚĆ', sortValue: (r) => r.quantity, render: (r) => r.quantity },
  {
    key: 'notes',
    label: 'UWAGI',
    sortValue: (r) => r.notes?.trim() || null,
    render: (r) => (r.notes?.trim() ? r.notes : '—'),
  },
]

export default function DocumentDetailsModal({
  open,
  referenceDoc,
  movementType,
  onClose,
  canCorrect,
  pushToast,
  onCorrected,
}: DocumentDetailsModalProps) {
  const [rows, setRows] = useState<DetailRow[]>([])
  const [korekty, setKorekty] = useState<RuchKorekty[]>([])
  const [loading, setLoading] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [odswiez, setOdswiez] = useState(0)
  /** null = podgląd; obiekt = tryb korekty (wpisane nowe ilości po component_id) */
  const [wpisane, setWpisane] = useState<Record<number, string> | null>(null)
  const [powod, setPowod] = useState('')
  const [zapis, setZapis] = useState(false)

  useEffect(() => {
    if (!open || !referenceDoc || !movementType) {
      setRows([])
      setKorekty([])
      setFetchError(null)
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)
    setFetchError(null)
    setRows([])

    const run = async () => {
      if (referenceDoc !== '(bez dokumentu)') {
        const kor = await supabase.from('warehouse_movements').select('component_id, quantity').eq('movement_type', 'KOR').eq('reference_doc', referenceDoc)
        if (!cancelled) setKorekty(kor.error ? [] : ((kor.data ?? []) as RuchKorekty[]))
      }
      const selectWithProfiles = `
          *,
          warehouse_from:warehouses!warehouse_from_id(code),
          warehouse_to:warehouses!warehouse_to_id(code),
          warehouse_components(code, name, unit),
          profiles!created_by(full_name, initials)
        `
      const selectWithoutProfiles = `
          *,
          warehouse_from:warehouses!warehouse_from_id(code),
          warehouse_to:warehouses!warehouse_to_id(code),
          warehouse_components(code, name, unit)
        `

      const buildBaseQuery = (select: string) => {
        let q = supabase
          .from('warehouse_movements')
          .select(select)
          .eq('movement_type', movementType)
          .order('id', { ascending: true })
        if (referenceDoc === '(bez dokumentu)') {
          q = q.is('reference_doc', null)
        } else {
          q = q.eq('reference_doc', referenceDoc)
        }
        return q
      }

      let { data, error } = await buildBaseQuery(selectWithProfiles)
      let usedProfilesEmbed = true
      if (error) {
        const second = await buildBaseQuery(selectWithoutProfiles)
        data = second.data
        error = second.error
        usedProfilesEmbed = false
      }

      if (cancelled) return
      setLoading(false)
      if (error) {
        setFetchError(error.message)
        setRows([])
        return
      }

      const mapRows = (raw: Record<string, unknown>[], includeProfiles: boolean): DetailRow[] =>
        raw.map((r) => {
          const wf = pick(r.warehouse_from as { code?: string } | { code?: string }[] | null)
          const wt = pick(r.warehouse_to as { code?: string } | { code?: string }[] | null)
          const wc = pick(
            r.warehouse_components as
              | { code?: string; name?: string; unit?: string }
              | { code?: string; name?: string; unit?: string }[]
              | null,
          )
          const prof = includeProfiles
            ? pick(
                r.profiles as
                  | { full_name?: string | null; initials?: string | null }
                  | { full_name?: string | null; initials?: string | null }[]
                  | null,
              )
            : undefined
          const createdBy = (r.created_by as string | null) ?? null
          const fromJoin = prof?.full_name?.trim() ? prof.full_name : null
          return {
            id: r.id as number,
            component_id: Number(r.component_id),
            quantity: Number(r.quantity),
            notes: (r.notes as string | null) ?? null,
            component_code: wc?.code ?? null,
            component_name: wc?.name ?? null,
            component_unit: wc?.unit ?? null,
            created_at: String(r.created_at ?? ''),
            created_by: createdBy,
            created_by_full_name: fromJoin,
            warehouse_from_code: wf?.code ?? null,
            warehouse_to_code: wt?.code ?? null,
          }
        })

      const rawRows = (data ?? []) as unknown as Record<string, unknown>[]
      let mapped = mapRows(rawRows, usedProfilesEmbed)

      const firstRow = mapped[0]
      const createdByUserId = firstRow?.created_by ?? null
      if (createdByUserId && !firstRow.created_by_full_name) {
        const { data: profileData } = await supabase
          .from('profiles')
          .select('full_name, initials')
          .eq('id', createdByUserId)
          .maybeSingle()
        if (!cancelled && profileData?.full_name?.trim()) {
          const name = profileData.full_name.trim()
          mapped = mapped.map((row) =>
            row.created_by === createdByUserId ? { ...row, created_by_full_name: name } : row,
          )
        }
      }

      setRows(mapped)
    }

    void run()
    return () => {
      cancelled = true
    }
  }, [open, referenceDoc, movementType, odswiez])

  const pozycjeKorekty = useMemo(
    () =>
      pozycjeDoKorekty(
        rows.map((r) => ({
          component_id: r.component_id,
          quantity: r.quantity,
          etykieta: [r.component_code, r.component_name].filter(Boolean).join(' — ') || `#${r.component_id}`,
          jednostka: r.component_unit,
        })),
        korekty,
      ),
    [rows, korekty],
  )
  const bylyKorekty = korekty.length > 0
  const moznaKorygowac = !!canCorrect && !!movementType && !!referenceDoc && referenceDoc !== '(bez dokumentu)' && rows.length > 0

  const zapiszKorekte = async () => {
    if (!wpisane || !movementType || !referenceDoc || zapis) return
    const w = sprawdzKorekte(pozycjeKorekty, wpisane)
    if (w.bledy.length) { pushToast?.(w.bledy.join('\n'), 'error'); return }
    if (!w.pozycje.length) { pushToast?.('Nic nie zmieniono — wpisz mniejszą ilość przy pozycji, którą korygujesz', 'error'); return }
    if (powod.trim().length < 3) { pushToast?.('Wpisz powód korekty (co najmniej 3 znaki)', 'error'); return }
    const ok = await appConfirm(
      `Korekta ${movementType} ${referenceDoc}:\n${w.opis.join('\n')}\n\nPowód: ${powod.trim()}\n\n${
        movementType === 'PZ' ? 'Różnica zejdzie ze stanu magazynu' : 'Różnica wróci na magazyn, z którego przesunięto, razem z rezerwacjami zleceń, które się już nie zmieszczą'
      }${movementType === 'PZ' ? ', a przyjęta ilość na zamówieniu ZD (jeśli PZ było z ZD) się zmniejszy — zrealizowane ZD wróci do „częściowo przyjęte” i brakująca ilość znów będzie „w drodze”' : ''}. Zlecenia, którym zabraknie materiału, dostaną znacznik braku. W historii zostanie ruch KOR z powodem. Brakujący towar przyjmuje się nowym PZ.`,
      { title: `Korekta ${movementType} ${referenceDoc}`, confirmLabel: `Tak, koryguj ${referenceDoc}`, cancelLabel: 'Nie, wróć' },
    )
    if (!ok) return
    setZapis(true)
    const wyslij = (force: boolean) =>
      supabase.rpc('correct_warehouse_document', { p_kind: movementType, p_ref: referenceDoc, p_items: w.pozycje, p_powod: powod.trim(), p_force: force })
    let { data, error } = await wyslij(false)
    if (error?.code === 'P0402') {
      const mimo = await appConfirm(`${error.message}\n\nSkorygować mimo to? Stan na magazynie będzie ujemny, aż ktoś go wyrówna spisem z natury.`, {
        title: 'Stan zejdzie poniżej zera',
        confirmLabel: 'Tak, koryguj mimo to',
        cancelLabel: 'Nie, wróć',
      })
      if (!mimo) { setZapis(false); return }
      ({ data, error } = await wyslij(true))
    }
    setZapis(false)
    if (error) {
      // 3.23: blokada spisu (P0423) — komunikat zostaje, aż ktoś go zamknie (dymek znikał, zanim się go przeczytało)
      if (error.code === 'P0423') {
        await appAlert(`Korekta nie zapisana — na magazynie trwa spis z blokadą ruchów.\n\n${error.message}\n\nWpisane ilości zostają w oknie: zapisz korektę po zamknięciu spisu albo zdjęciu blokady (Magazyn → Inwentaryzacja).`)
        return
      }
      pushToast?.(error.code === 'PGRST202' ? 'Korekta niedostępna — brak funkcji w bazie (migracja korekta_pz_mm)' : `Korekta nie zapisana: ${error.message}`, 'error')
      return
    }
    const wynik = (data ?? {}) as { rezerwacje_przeniesione?: number; rezerwacje_zlecen?: number; zd_otwarte?: string[] }
    const dopiski: string[] = []
    if (Number(wynik.rezerwacje_przeniesione) > 0) {
      dopiski.push(`rezerwacje ${wynik.rezerwacje_zlecen ?? ''} zleceń (${Number(wynik.rezerwacje_przeniesione)}) wróciły na magazyn źródłowy`)
    }
    if (wynik.zd_otwarte?.length) dopiski.push(`${wynik.zd_otwarte.join(', ')} wróciło do „częściowo przyjęte” — reszta znów w drodze`)
    pushToast?.(
      `Skorygowano ${referenceDoc} (${w.pozycje.length} poz.) — ruch KOR w historii${dopiski.length ? `. ${dopiski.join('; ')}` : ''}`,
      'success',
    )
    setWpisane(null)
    setPowod('')
    setOdswiez((n) => n + 1)
    onCorrected?.()
  }

  const meta = useMemo(() => {
    if (rows.length === 0) {
      return {
        createdAt: null as string | null,
        createdByName: '—',
        warehouseLine: '—',
      }
    }
    const earliest = rows.reduce((min, r) => (r.created_at < min ? r.created_at : min), rows[0].created_at)
    const first = rows[0]
    const createdByName = first.created_by_full_name ?? first.created_by ?? '—'
    let warehouseLine = '—'
    if (movementType === 'PZ') {
      warehouseLine = first.warehouse_to_code ?? '—'
    } else if (movementType === 'MM') {
      const from = first.warehouse_from_code ?? '—'
      const to = first.warehouse_to_code ?? '—'
      warehouseLine = `${from} → ${to}`
    }
    return {
      createdAt: earliest,
      createdByName,
      warehouseLine,
    }
  }, [rows, movementType])

  // 3.14: „X” / tło w trybie korekty pyta, zanim porzuci wpisane ilości i powód
  const zamknij = async () => {
    if (zapis) return
    if (wpisane) {
      const cosWpisane = Object.keys(wpisane).length > 0 || powod.trim() !== ''
      if (cosWpisane) {
        const ok = await appConfirm('Porzucić korektę? Wpisane ilości i powód nie zostaną zapisane.', {
          title: `Korekta ${movementType ?? ''} ${referenceDoc ?? ''}`.trim(),
          confirmLabel: 'Tak, porzuć',
          cancelLabel: 'Nie, wróć do korekty',
          tone: 'danger',
        })
        if (!ok) return
      }
      setWpisane(null)
      setPowod('')
    }
    onClose()
  }

  if (!open) return null

  const title = movementType === 'PZ' ? 'Podgląd PZ' : movementType === 'MM' ? 'Podgląd MM' : 'Podgląd dokumentu'

  return createPortal(
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      onClick={() => { if (!wpisane) onClose() }}
    >
      <div
        className="order-modal order-modal--sta recipe-editor-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="order-modal-header">
          <h2>{wpisane ? `Korekta ${movementType} ${referenceDoc ?? ''}` : title}</h2>
          <button type="button" className="btn btn-icon btn-ghost" onClick={() => void zamknij()} disabled={zapis} aria-label="Zamknij">
            X
          </button>
        </div>

        <div className="recipe-editor-modal-body">
          <div className="order-form-grid order-form-grid--sta recipe-editor-modal-form-top">
            <div className="order-field-full" style={{ gridColumn: '1 / -1', fontSize: '0.9rem', lineHeight: 1.6 }}>
              <div>
                <strong>Nr dokumentu:</strong> {referenceDoc ?? '—'}
              </div>
              <div>
                <strong>Typ:</strong> {movementType ?? '—'}
              </div>
              <div>
                <strong>Data utworzenia:</strong>{' '}
                {loading ? '…' : meta.createdAt ? formatDateTime(meta.createdAt) : '—'}
              </div>
              <div>
                <strong>Magazyn:</strong> {loading ? '…' : meta.warehouseLine}
              </div>
              <div>
                <strong>Utworzył:</strong> {loading ? '…' : meta.createdByName}
              </div>
            </div>
          </div>

          {fetchError && (
            <p className="order-field-full" style={{ color: 'coral', margin: '0.5rem 1rem' }}>
              {fetchError}
            </p>
          )}

          {wpisane ? (
            <div className="doc-korekta">
              <p className="doc-korekta-info">
                Wpisz, ile <b>faktycznie</b> {movementType === 'PZ' ? 'przyjęto' : 'przesunięto'} — tylko przy pozycjach, które się nie zgadzają.
                Korekta działa tylko w dół; brakujący towar przyjmij nowym PZ.
              </p>
              <table className="doc-korekta-tabela">
                <thead>
                  <tr>
                    <th scope="col">Pozycja</th>
                    <th scope="col">Na dokumencie</th>
                    {bylyKorekty && <th scope="col">Już skorygowano</th>}
                    <th scope="col">Jest</th>
                    <th scope="col">Faktycznie</th>
                  </tr>
                </thead>
                <tbody>
                  {pozycjeKorekty.map((p) => {
                    const v = wpisane[p.component_id] ?? ''
                    return (
                      <tr key={p.component_id}>
                        <td>{p.etykieta}</td>
                        <td>{p.przyjeto}</td>
                        {bylyKorekty && <td>{p.skorygowano || '—'}</td>}
                        <td>{p.teraz}{p.jednostka ? ` ${p.jednostka}` : ''}</td>
                        <td>
                          <input
                            type="text"
                            inputMode="decimal"
                            className="search-input"
                            aria-label={`Faktyczna ilość: ${p.etykieta}`}
                            placeholder={String(p.teraz)}
                            value={v}
                            disabled={zapis}
                            onChange={(e) => setWpisane({ ...wpisane, [p.component_id]: e.target.value })}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <label className="doc-korekta-powod">
                Powód korekty (zostaje w historii)
                <input
                  type="text"
                  className="search-input"
                  value={powod}
                  maxLength={300}
                  disabled={zapis}
                  placeholder="np. dostawca przywiózł 8 zamiast 10, pomyłka przy wpisywaniu"
                  onChange={(e) => setPowod(e.target.value)}
                />
              </label>
            </div>
          ) : (
          <div className="recipe-editor-positions-section">
            <h3 className="order-field-full" style={{ margin: '0.75rem 0 0', gridColumn: '1 / -1' }}>
              Pozycje
            </h3>
            {bylyKorekty && (
              <p className="doc-korekta-info" style={{ margin: '0.25rem 1rem 0' }}>
                Dokument był korygowany ({korekty.length} {korekty.length === 1 ? 'ruch' : 'ruchy'} KOR) — ilości poniżej są z dokumentu, aktualne
                widać w „Korekta dokumentu” i w historii ruchów (typ KOR).
              </p>
            )}
            <div className="recipe-editor-positions-scroll">
              <DataTable
                rows={rows}
                rowKey={(r) => r.id}
                columns={detailColumns}
                className="recipe-editor-positions-table"
                tableStyle={{ width: '100%', tableLayout: 'fixed' }}
                wrapperClassName="recipe-editor-positions-wrap"
                loading={loading}
                loadingText={<Spinner center label="Ładowanie…" />}
                emptyText={fetchError ? 'Nie udało się wczytać pozycji' : 'Brak pozycji'}
              />
            </div>
          </div>
          )}
        </div>

        <div className="order-form-actions">
          {wpisane ? (
            <>
              <button type="button" className="btn btn-sm" disabled={zapis} onClick={() => { setWpisane(null); setPowod('') }}>
                Wróć bez zmian
              </button>
              <button type="button" className="btn btn-sm btn-primary" disabled={zapis} onClick={() => void zapiszKorekte()}>
                {zapis ? 'Zapisuję…' : 'Zapisz korektę'}
              </button>
            </>
          ) : (
            <>
              {fetchError && (
                <button type="button" className="btn btn-sm" onClick={() => setOdswiez((n) => n + 1)}>
                  Spróbuj ponownie
                </button>
              )}
              {moznaKorygowac && !loading && (
                <button
                  type="button"
                  className="btn btn-sm"
                  title="Popraw ilość, gdy przyjęto / przesunięto mniej niż na dokumencie — tylko w dół, z powodem"
                  onClick={() => { setWpisane({}); setPowod('') }}
                >
                  Korekta dokumentu…
                </button>
              )}
              <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>
                Zamknij
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
