import { useEffect, useMemo, useState } from 'react'
import { RECIPE_PARTS } from '../../constants'
import type { RecipePart, WarehouseRecipe } from '../../types'
import { supabase } from '../../supabaseClient'
import { getOrderStageDefinitions } from '../../utils'
import Spinner from '../Spinner'
import DataTable, { type DataTableColumn } from '../DataTable'

const RECIPE_CATEGORY_FILTER_VALUES = ['STA', 'Disting', 'ST', 'Techniczne', 'Bastion'] as const

const CATEGORY_COLORS: Record<string, string> = {
  STA: '#9b1c1c',
  Disting: '#0369a1',
  ST: '#15803d',
  Techniczne: '#a16207',
  Bastion: '#6d28d9',
}

function displayCell(value: string | null | undefined): string {
  const t = value?.trim()
  return t ? t : '—'
}

function partLabel(part: RecipePart): string {
  return RECIPE_PARTS.find((p) => p.value === part)?.label ?? part
}

type RecipeComponentLine = {
  id: number
  component_id: number
  quantity: number
  stage_key: string | null
  notes: string | null
  /** magazyn pobrania pozycji (#176); null = wg części */
  pull_warehouse_id: number | null
  code: string
  name: string
  unit: string
}

type RecipesViewProps = {
  isManager: boolean
  recipes: WarehouseRecipe[]
  loading: boolean
  onCreate: () => void
  onEdit: (recipe: WarehouseRecipe) => void
  onDelete: (id: number) => Promise<void>
  onToggleActive: (id: number, active: boolean) => Promise<void>
  showDeleted: boolean
  onToggleShowDeleted: (show: boolean) => void
  onRestore: (id: number) => Promise<void>
}

function RecipesView({
  isManager,
  recipes,
  loading,
  onCreate,
  onEdit,
  onDelete,
  onToggleActive,
  showDeleted,
  onToggleShowDeleted,
  onRestore,
}: RecipesViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('')
  const [partFilter, setPartFilter] = useState<'' | RecipePart>('')
  const [search, setSearch] = useState('')
  const [expandedId, setExpandedId] = useState<number | null>(null)
  const [componentsCache, setComponentsCache] = useState<Record<number, RecipeComponentLine[]>>({})
  const [componentsLoadingId, setComponentsLoadingId] = useState<number | null>(null)
  // nazwy magazynów do podglądu pozycji z ustawionym magazynem pobrania (#176)
  const [warehouseNames, setWarehouseNames] = useState<Map<number, string>>(new Map())
  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase.from('warehouses').select('id, name')
      if (error) return
      setWarehouseNames(new Map(((data ?? []) as Array<{ id: number; name: string }>).map((w) => [w.id, w.name])))
    })()
  }, [])

  // Indeks składników do wyszukiwania: receptura → "nazwy + kody komponentów"
  // (zgłoszenie #55 Dawida: wpisuję "SKRZYDŁO DS68 STRATUS..." i widzę
  // wszystkie receptury, które pobierają ten towar)
  const [componentIndex, setComponentIndex] = useState<Map<number, string>>(new Map())
  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase
        .from('warehouse_recipe_components')
        .select('recipe_id, warehouse_components(name, code)')
      if (error) {
        console.error(error)
        return
      }
      const idx = new Map<number, string>()
      for (const r of (data ?? []) as Array<Record<string, unknown>>) {
        const wc = r.warehouse_components as { name?: string; code?: string } | { name?: string; code?: string }[] | null
        const c = Array.isArray(wc) ? wc[0] : wc
        const rid = r.recipe_id as number
        idx.set(rid, `${idx.get(rid) ?? ''} ${(c?.name ?? '').toLowerCase()} ${(c?.code ?? '').toLowerCase()}`)
      }
      setComponentIndex(idx)
    })()
  }, [recipes])

  const toggleExpand = (recipeId: number) => {
    if (expandedId === recipeId) {
      setExpandedId(null)
      return
    }
    setExpandedId(recipeId)
    if (componentsCache[recipeId]) return
    setComponentsLoadingId(recipeId)
    void (async () => {
      const { data, error } = await supabase
        .from('warehouse_recipe_components')
        .select('id, component_id, quantity, stage_key, notes, pull_warehouse_id, warehouse_components(code, name, unit)')
        .eq('recipe_id', recipeId)
      setComponentsLoadingId(null)
      if (error) {
        console.error(error)
        return
      }
      const lines = ((data ?? []) as Array<Record<string, unknown>>).map((r) => {
        const wc = r.warehouse_components as
          | { code?: string; name?: string; unit?: string }
          | Array<{ code?: string; name?: string; unit?: string }>
          | null
        const c = Array.isArray(wc) ? wc[0] : wc
        return {
          id: r.id as number,
          component_id: r.component_id as number,
          quantity: Number(r.quantity),
          stage_key: (r.stage_key as string | null) ?? null,
          notes: (r.notes as string | null) ?? null,
          pull_warehouse_id: (r.pull_warehouse_id as number | null) ?? null,
          code: c?.code ?? '',
          name: c?.name ?? `#${r.component_id}`,
          unit: c?.unit ?? '',
        } as RecipeComponentLine
      })
      lines.sort((a, b) => a.name.localeCompare(b.name, 'pl'))
      setComponentsCache((prev) => ({ ...prev, [recipeId]: lines }))
    })()
  }

  const stageHeaderFor = (category: string, stageKey: string | null): string => {
    if (!stageKey) return 'pierwszy ukończony'
    const def = getOrderStageDefinitions(category).find((d) => d.key === stageKey)
    return def ? def.header : stageKey
  }

  const filteredRecipes = useMemo(() => {
    const q = search.trim().toLowerCase()
    return recipes.filter((r) => {
      if (categoryFilter && r.category !== categoryFilter) return false
      if (partFilter && r.part !== partFilter) return false
      if (!q) return true
      const hay = [r.name, r.model, r.wing_color, r.frame_color]
        .map((x) => (x ?? '').toLowerCase())
        .join(' ')
      if (hay.includes(q)) return true
      // szukanie po SKŁADNIKU — receptury pobierające dany komponent
      return (componentIndex.get(r.id) ?? '').includes(q)
    })
  }, [recipes, categoryFilter, partFilter, search, componentIndex])

  const recipeColumns = useMemo((): DataTableColumn<WarehouseRecipe>[] => {
    const cols: DataTableColumn<WarehouseRecipe>[] = [
      {
        key: 'name',
        label: 'NAZWA (kryteria dopasowania)',
        thStyle: { width: '46%' },
        tdStyle: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        tdTitle: (row) => row.name ?? '',
        render: (row) => (
          <>
            <span style={{ marginRight: 6 }}>{expandedId === row.id ? '▾' : '▸'}</span>
            {displayCell(row.name)}
          </>
        ),
      },
      {
        key: 'category',
        label: 'KATEGORIA',
        thStyle: { width: '10%' },
        render: (row) => (
          <span style={{ color: CATEGORY_COLORS[row.category] ?? 'inherit', fontWeight: 700 }}>
            {displayCell(row.category)}
          </span>
        ),
      },
      { key: 'part', label: 'CZĘŚĆ', thStyle: { width: '14%' }, render: (row) => partLabel(row.part) },
      {
        key: 'count',
        label: 'POZYCJI',
        title: 'Liczba pozycji — kliknij wiersz, aby zobaczyć skład',
        thStyle: { width: '8%' },
        render: (row) => row.components_count ?? 0,
      },
    ]
    if (isManager) {
      cols.push({
        key: 'actions',
        label: 'AKCJE',
        thStyle: { width: '22%' },
        // klik w akcje nie rozwija wiersza
        render: (row) => (
          <div className="contractor-actions" onClick={(e) => e.stopPropagation()}>
            {row.is_active ? (
              <>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => onEdit(row)}>
                  Edytuj
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => void onToggleActive(row.id, false)}
                >
                  Wyłącz
                </button>
                <button type="button" className="btn btn-sm btn-danger" onClick={() => void onDelete(row.id)}>
                  Usuń
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void onRestore(row.id)}>
                Przywróć
              </button>
            )}
          </div>
        ),
      })
    }
    return cols
  }, [expandedId, isManager, onEdit, onToggleActive, onDelete, onRestore])

  return (
    <>
      <div className="orders-filters" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <label className="day-filter" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span>Kategoria</span>
          <select
            className="day-filter"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="">Wszystkie</option>
            {RECIPE_CATEGORY_FILTER_VALUES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="day-filter" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span>Część</span>
          <select
            className="day-filter"
            value={partFilter}
            onChange={(e) => setPartFilter((e.target.value || '') as '' | RecipePart)}
          >
            <option value="">Wszystkie</option>
            {RECIPE_PARTS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <input
          type="text"
          className="search-input"
          placeholder="Szukaj po nazwie, kolorze lub SKŁADNIKU (np. kod/nazwa komponentu)…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ minWidth: 220, flex: '1 1 200px' }}
        />
        <span style={{ alignSelf: 'center', fontSize: 13, color: 'var(--color-text-muted, #64748b)' }}>
          Receptur: <strong>{filteredRecipes.length}</strong>
        </span>
        {isManager && (
          <label className="filter-checkbox">
            <input
              type="checkbox"
              checked={showDeleted}
              onChange={(e) => onToggleShowDeleted(e.target.checked)}
            />
            Pokaż usunięte
          </label>
        )}
        {isManager && (
          <button type="button" className="btn btn-success" onClick={onCreate}>
            Nowa receptura
          </button>
        )}
      </div>
      <p className="muted" style={{ margin: '-4px 0 10px', fontSize: '0.82rem' }}>
        Z każdej części do zlecenia schodzi jedna receptura — ta z największą liczbą kryteriów (remis: nowsza).
        Wyjątek: <b>Inne</b> — schodzą wszystkie pasujące (np. okapnik i samozamykacz razem); dwie receptury na tę samą rzecz
        (np. „samozamykacz” i „samozamykacz + kierunek”) dalej się wykluczają i wygrywa dokładniejsza.
        Gdy dwie różne rzeczy mają ten sam zestaw kryteriów (np. okapnik i listwa, obie tylko po modelu), daj drugą do części <b>Inne 2</b> (… <b>Inne 5</b>) — każda część schodzi osobno.
      </p>
      {loading ? (
        <Spinner center label="Ładowanie receptur…" />
      ) : (
        <DataTable
          rows={filteredRecipes}
          rowKey={(row) => row.id}
          columns={recipeColumns}
          tableStyle={{ tableLayout: 'fixed', width: '100%' }}
          emptyText="Brak receptur spełniających kryteria."
          rowClassName={(row) => (row.is_active ? '' : 'recipe-row--deleted')}
          rowTitle={() => 'Kliknij, aby zobaczyć skład receptury'}
          onRowClick={(row) => toggleExpand(row.id)}
          renderAfterRow={(row) => {
            if (expandedId !== row.id) return null
            const lines = componentsCache[row.id]
            return (
              <tr>
                <td colSpan={isManager ? 5 : 4} style={{ background: 'var(--color-bg-muted, #f8fafc)', padding: '8px 16px' }}>
                  {componentsLoadingId === row.id && !lines ? (
                    <Spinner center label="Ładowanie składu…" />
                  ) : !lines || lines.length === 0 ? (
                    <em style={{ color: 'var(--color-text-muted, #64748b)' }}>
                      Receptura nie ma pozycji.
                    </em>
                  ) : (
                    <table style={{ width: '100%', fontSize: '0.85rem', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr style={{ textAlign: 'left', color: 'var(--color-text-muted, #64748b)' }}>
                          <th style={{ padding: '2px 8px', fontWeight: 600 }}>KOMPONENT</th>
                          <th style={{ padding: '2px 8px', fontWeight: 600, width: 90 }}>ILOŚĆ</th>
                          <th style={{ padding: '2px 8px', fontWeight: 600, width: 140 }}>ETAP WYDANIA</th>
                          <th style={{ padding: '2px 8px', fontWeight: 600 }}>UWAGI</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lines.map((l) => (
                          <tr key={l.id} style={{ borderTop: '1px solid var(--color-border, #e2e8f0)' }}>
                            <td style={{ padding: '4px 8px' }}>
                              {l.name}
                              {l.code && !l.name.toUpperCase().includes(l.code.toUpperCase()) ? ` (${l.code})` : ''}
                              {l.pull_warehouse_id != null && (
                                <span
                                  className="component-category-badge"
                                  style={{ marginLeft: 6 }}
                                  title="Magazyn pobrania tej pozycji"
                                >
                                  {warehouseNames.get(l.pull_warehouse_id) ?? `magazyn #${l.pull_warehouse_id}`}
                                </span>
                              )}
                            </td>
                            <td style={{ padding: '4px 8px' }}>
                              {l.quantity} {l.unit}
                            </td>
                            <td style={{ padding: '4px 8px' }}>{stageHeaderFor(row.category, l.stage_key)}</td>
                            <td style={{ padding: '4px 8px', color: 'var(--color-text-muted, #64748b)' }}>
                              {l.notes ?? ''}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </td>
              </tr>
            )
          }}
        />
      )}
    </>
  )
}

export default RecipesView
