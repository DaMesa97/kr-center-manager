import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import { appAlert, appChoice, appConfirm } from '../lib/appDialogs'
import { oznaczPobranie } from '../lib/bledyPobrania'
import { isInventoryLockError } from '../lib/inventory'
import { rebuildSummary } from '../lib/recipeRebuild'
import { mmReservationPrompt, movedReservationsBy, parseMmReservationPreview } from '../lib/mmReservations'
import { fetchAllPages } from '../lib/fetchPaged'
import { alertsBadgeThrottled, parseAlertsSummary } from '../lib/alertsBadge'
import { normalizeStockLevelRow } from '../lib/stockLevels'
import { normalizeReorderProposal } from '../lib/reorder'

/** Ruchy: pierwsza porcja i krok „Wczytaj starsze" */
const MOVEMENTS_PAGE = 500
import { buildRecipeAutoName, isInternalWarehouseCode } from '../utils'
import {
  INITIAL_MM_FORM, INITIAL_PZ_FORM, INITIAL_RECIPE_FORM
} from '../constants'
import type {
  CompanySettings, DeleteConfirmState, IncomingStockRow, MmFormState, MmGroupRow, MmItem,
  StockReservationRow,
  MonthlyConsumptionPivot, MonthlyConsumptionRow, Order, OrderNeedingReview,
  PurchaseOrder, PurchaseOrderItem, PzFormState, PzGroupRow, PzItem, ReorderProposal,
  RecipeFormState, ShoppingListItem, SmartRopRow, StockLevelRow, StockMinimumInput, Supplier,
  ToastVariant, Warehouse, WarehouseComponent, WarehouseComponentCreateInput,
  WarehouseComponentUpdateInput, WarehouseMovementRow, WarehouseRecipe,
  WarehouseRecipeComponent, WarehouseStockRow, WarehouseSubTab, ErpErrorRow } from '../types'
import React from 'react'
import { bezZamknietychBledow, type ErpZamkniecie } from '../lib/erpZamkniete'

type UseWarehouseParams = {
  pushToast: (message: string, variant: ToastVariant) => void
  touchSession: () => void
  activeTab: string
  isWarehouseTab: boolean
  activeWarehouseSubTab: WarehouseSubTab
  setActiveWarehouseSubTab: React.Dispatch<React.SetStateAction<WarehouseSubTab>>
  setOrders: React.Dispatch<React.SetStateAction<Order[]>>
  fetchOrders: () => Promise<void>
  setDeleteConfirm: (state: DeleteConfirmState | null) => void
  setAlertsBadgeCount: (n: number) => void
}

export function useWarehouse({
  pushToast,
  touchSession,
  setAlertsBadgeCount,
  activeTab,
  isWarehouseTab,
  activeWarehouseSubTab,
  setActiveWarehouseSubTab,
  setOrders,
  fetchOrders,
  setDeleteConfirm,
}: UseWarehouseParams) {
  const [warehouseComponents, setWarehouseComponents] = useState<WarehouseComponent[]>([])
  const [warehouseComponentsLoading, setWarehouseComponentsLoading] = useState(false)
  const [warehouseRecipes, setWarehouseRecipes] = useState<WarehouseRecipe[]>([])
  const [warehouseRecipesLoading, setWarehouseRecipesLoading] = useState(false)
  const [showDeletedRecipes, setShowDeletedRecipes] = useState(false)
  const [warehouses, setWarehouses] = useState<Warehouse[]>([])
  const [warehouseStock, setWarehouseStock] = useState<WarehouseStockRow[]>([])
  const [warehouseStockLoading, setWarehouseStockLoading] = useState(false)
  const [warehouseMovements, setWarehouseMovements] = useState<WarehouseMovementRow[]>([])
  const [warehouseMovementsLoading, setWarehouseMovementsLoading] = useState(false)
  /** lista Ruchów pokazuje tylko ostatnie N — true, gdy są starsze do doczytania */
  const [warehouseMovementsTruncated, setWarehouseMovementsTruncated] = useState(false)
  const movementsLimitRef = useRef(MOVEMENTS_PAGE)
  const [pzGroups, setPzGroups] = useState<PzGroupRow[]>([])
  const [pzGroupsLoading, setPzGroupsLoading] = useState(false)
  const [pzFormOpen, setPzFormOpen] = useState(false)
  const [pzFormData, setPzFormData] = useState<PzFormState>(INITIAL_PZ_FORM)
  const [pzSaving, setPzSaving] = useState(false)
  const [mmGroups, setMmGroups] = useState<MmGroupRow[]>([])
  const [mmGroupsLoading, setMmGroupsLoading] = useState(false)
  const [monthlyConsumption, setMonthlyConsumption] = useState<MonthlyConsumptionPivot[]>([])
  const [monthlyConsumptionMonths, setMonthlyConsumptionMonths] = useState<string[]>([])
  const [monthlyConsumptionLoading, setMonthlyConsumptionLoading] = useState(false)
  const [monthlyConsumptionRange, setMonthlyConsumptionRange] = useState(12)
  const [mmFormOpen, setMmFormOpen] = useState(false)
  const [mmFormData, setMmFormData] = useState<MmFormState>(INITIAL_MM_FORM)
  const [mmSaving, setMmSaving] = useState(false)
  // testy 27.11 (runda 3): blokada przed podwójnym kliknięciem już przed sprawdzeniem stanu źródła (było: dwa MM)
  const mmWToku = useRef(false)
  const pzWToku = useRef(false)
  const [doorComponentModal, setDoorComponentModal] = useState<{
    open: boolean
    mode: 'add' | 'edit'
    component: WarehouseComponent | null
  }>({ open: false, mode: 'add', component: null })
  const [componentHistoryModal, setComponentHistoryModal] = useState<{
    open: boolean
    component: WarehouseComponent | null
  }>({ open: false, component: null })
  /** audyt UX #9: „Spróbuj ponownie” w tabelach magazynu → najnowsze funkcje pobierania (przypisane niżej) */
  const ponowMagazyn = useRef<Record<string, () => void>>({})
  const [docDetailsModal, setDocDetailsModal] = useState<{
    open: boolean
    referenceDoc: string | null
    movementType: 'PZ' | 'MM' | null
  }>({ open: false, referenceDoc: null, movementType: null })
  const [recipeEditorOpen, setRecipeEditorOpen] = useState(false)
  const [recipeEditorMode, setRecipeEditorMode] = useState<'create' | 'edit'>('create')
  const [recipeFormData, setRecipeFormData] = useState<RecipeFormState>(INITIAL_RECIPE_FORM)
  const [recipeSaving, setRecipeSaving] = useState(false)
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [suppliersLoading, setSuppliersLoading] = useState(false)
  const [supplierModal, setSupplierModal] = useState<{
    open: boolean
    mode: 'add' | 'edit'
    supplier: Supplier | null
  }>({ open: false, mode: 'add', supplier: null })
  const [shoppingList, setShoppingList] = useState<ShoppingListItem[]>([])
  const [shoppingListModalOpen, setShoppingListModalOpen] = useState(false)
  const [smartRopData, setSmartRopData] = useState<SmartRopRow[]>([])
  /** Poziomy braków per półka — liczy baza (v_stock_levels); odświeżane razem ze stanami */
  const [stockLevels, setStockLevels] = useState<StockLevelRow[]>([])
  /** D9: „ile zamówić” na komponent (get_reorder_proposals); null = baza bez funkcji → ekrany liczą po staremu */
  const [reorderProposals, setReorderProposals] = useState<ReorderProposal[] | null>(null)
  const [smartRopLoading, setSmartRopLoading] = useState(false)
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([])
  const [purchaseOrderItems, setPurchaseOrderItems] = useState<PurchaseOrderItem[]>([])
  const [purchaseOrdersLoading, setPurchaseOrdersLoading] = useState(false)
  const [poDetailsModal, setPoDetailsModal] = useState<{ open: boolean; po: PurchaseOrder | null }>({
    open: false,
    po: null,
  })
  const [poReceiveModal, setPoReceiveModal] = useState<{ open: boolean; po: PurchaseOrder | null }>({
    open: false,
    po: null,
  })
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null)
  const [companySettingsLoading, setCompanySettingsLoading] = useState(false)
  const [warehouseEditRequestComponent, setWarehouseEditRequestComponent] = useState<WarehouseComponent | null>(null)
  const [ordersNeedingReview, setOrdersNeedingReview] = useState<OrderNeedingReview[]>([])
  const [reviewLoading, setReviewLoading] = useState(false)
  // Błędy zakładania RO w Optimie (orders.erp_status = NIEPOMYŚLNY) — ta sama pętla odświeżania co weryfikacja
  const [erpErrors, setErpErrors] = useState<ErpErrorRow[]>([])

  // ---------------------------------------------------------------------------
  // Fetch functions
  // ---------------------------------------------------------------------------

  const fetchWarehouseComponents = useCallback(async () => {
    touchSession()
    setWarehouseComponentsLoading(true)
    // Paginacja — PostgREST tnie po 1000 wierszy (kartoteka rośnie)
    const all: WarehouseComponent[] = []
    let from = 0
    const PAGE = 1000
    let fetchError: { message: string } | null = null
    for (;;) {
      const { data, error } = await supabase
        .from('warehouse_components')
        .select('*')
        .eq('is_active', true)
        // tylko trzymane na magazynie — kartoteki w tle (~2,5 tys. z Optimy) stronami w BackgroundComponentsPanel
        .eq('is_stocked', true)
        .order('code')
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) { fetchError = error; break }
      if (!data || data.length === 0) break
      all.push(...(data as WarehouseComponent[]))
      if (data.length < PAGE) break
      from += PAGE
    }
    setWarehouseComponentsLoading(false)
    oznaczPobranie('magazyn.komponenty', fetchError, () => ponowMagazyn.current.komponenty?.())
    if (fetchError) {
      pushToast(`Błąd: ${fetchError.message}`, 'error')
      return
    }
    setWarehouseComponents(all)
  }, [pushToast, touchSession])

  const fetchWarehouseRecipes = useCallback(async () => {
    touchSession()
    setWarehouseRecipesLoading(true)
    let query = supabase
      .from('warehouse_recipes')
      .select(
        `
        *,
        components_count:warehouse_recipe_components(count)
      `,
      )
      .order('category')
      .order('part')
      .order('name', { nullsFirst: false })

    if (!showDeletedRecipes) {
      query = query.eq('is_active', true)
    }

    const { data, error } = await query
    setWarehouseRecipesLoading(false)
    if (error) {
      pushToast(`Błąd: ${error.message}`, 'error')
      return
    }
    const mapped = (data ?? []).map((r: Record<string, unknown>) => ({
      ...r,
      components_count: (r.components_count as { count: number }[] | undefined)?.[0]?.count ?? 0,
    })) as WarehouseRecipe[]
    setWarehouseRecipes(mapped)
  }, [pushToast, showDeletedRecipes, touchSession])

  const fetchWarehouses = useCallback(async () => {
    touchSession()
    const { data, error } = await supabase.from('warehouses').select('*').eq('is_active', true).order('code')
    if (error) {
      pushToast(`Błąd: ${error.message}`, 'error')
      return
    }
    setWarehouses((data ?? []) as Warehouse[])
  }, [pushToast, touchSession])

  const fetchWarehouseStock = useCallback(async () => {
    touchSession()
    setWarehouseStockLoading(true)
    // Paginacja — stany = komponenty × magazyny, sufit 1000 pęka szybko
    const rows: Record<string, unknown>[] = []
    let from = 0
    const PAGE = 1000
    let fetchError: { message: string } | null = null
    for (;;) {
      const { data, error } = await supabase
        .from('warehouse_stock')
        .select(
          `
          *,
          warehouses(code),
          warehouse_components(code, name, unit, min_stock_level, category)
        `,
        )
        .order('warehouse_id')
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) { fetchError = error; break }
      if (!data || data.length === 0) break
      rows.push(...(data as Record<string, unknown>[]))
      if (data.length < PAGE) break
      from += PAGE
    }
    setWarehouseStockLoading(false)
    oznaczPobranie('magazyn.stany', fetchError, () => ponowMagazyn.current.stany?.())
    if (fetchError) {
      pushToast(`Błąd: ${fetchError.message}`, 'error')
      return
    }
    const mapped = rows.map((r: Record<string, unknown>) => {
      const wh = r.warehouses as { code?: string } | { code?: string }[] | null | undefined
      const wc = r.warehouse_components as
        | {
            code?: string
            name?: string
            unit?: string
            min_stock_level?: number | null
            category?: string | null
          }
        | Array<{
            code?: string
            name?: string
            unit?: string
            min_stock_level?: number | null
            category?: string | null
          }>
        | null
        | undefined
      const whObj = Array.isArray(wh) ? wh[0] : wh
      const wcObj = Array.isArray(wc) ? wc[0] : wc
      return {
        id: r.id as number,
        warehouse_id: r.warehouse_id as number,
        component_id: r.component_id as number,
        quantity: Number(r.quantity),
        reserved_quantity: Number(r.reserved_quantity ?? 0),
        available_quantity: Number(r.quantity) - Number(r.reserved_quantity ?? 0),
        // 24.11 (Tymek): minimum półki ze Stanów — lista zakupowa (Zamawianie) sumuje je po komponencie, gdy karta nie ma minimum;
        // dotąd select brał `*`, ale mapowanie gubiło tę kolumnę i lista zawsze pokazywała „—”
        min_quantity: r.min_quantity == null ? null : Number(r.min_quantity),
        updated_at: String(r.updated_at ?? ''),
        warehouse_code: whObj?.code,
        component_code: wcObj?.code,
        component_name: wcObj?.name,
        component_unit: wcObj?.unit,
        component_category: wcObj?.category ?? null,
        component_min_stock_level: wcObj?.min_stock_level ?? null,
      } as WarehouseStockRow
    })
    mapped.sort((a, b) => {
      const wa = (a.warehouse_code ?? '').localeCompare(b.warehouse_code ?? '')
      if (wa !== 0) return wa
      return (a.component_code ?? '').localeCompare(b.component_code ?? '')
    })
    setWarehouseStock(mapped)
    // Poziomy braków (krytyczny / pokryty dostawą / niski / OK / nieaktywny) + „do zamówienia”
    // — jedno zapytanie do widoku v_stock_levels, reguły wyłącznie w bazie (stock_level / stock_shortage)
    // D9: równolegle jedna reguła „ile zamówić” (komponent, suma magazynów) — get_reorder_proposals
    const [lv, rp] = await Promise.all([
      fetchAllPages<Record<string, unknown>>((from, to) =>
        supabase.from('v_stock_levels').select('*').order('stock_id').range(from, to),
      ),
      fetchAllPages<Record<string, unknown>>((from, to) =>
        // bez komponentów „pustych” (stan, rezerwacje, w drodze, szkice = 0, bez minimum i celu) — dla nich
        // Zamawianie i tak pokazuje „brak progu” bez sugestii (stara arytmetyka daje to samo); ~3,1 tys. → ~0,5 tys.
        supabase
          .rpc('get_reorder_proposals')
          .or('r_stock.neq.0,r_reserved.neq.0,r_incoming.neq.0,r_draft_qty.neq.0,r_min.not.is.null,r_target.not.is.null')
          .order('r_component_id')
          .range(from, to),
      ),
    ])
    oznaczPobranie('magazyn.poziomy', lv.error, () => ponowMagazyn.current.stany?.())
    if (lv.error) pushToast(`Błąd poziomów stanów: ${lv.error.message}`, 'error')
    else setStockLevels((lv.data ?? []).map(normalizeStockLevelRow))
    if (rp.error) {
      // PGRST202 = baza bez migracji 20261128050000 → ekrany liczą po staremu (bez komunikatu)
      if ((rp.error as { code?: string }).code !== 'PGRST202') console.error('get_reorder_proposals', rp.error)
      setReorderProposals(null)
    } else setReorderProposals((rp.data ?? []).map(normalizeReorderProposal))
  }, [pushToast, touchSession])

  /** Minimum półki (magazyn × komponent); null = nie pilnujemy. RPC set_stock_minimums — tylko kierownik. */
  const setStockMinimums = useCallback(
    async (items: StockMinimumInput[]): Promise<boolean> => {
      touchSession()
      if (items.length === 0) return true
      const { data, error } = await supabase.rpc('set_stock_minimums', { p_items: items })
      if (error) {
        pushToast(`Nie udało się zapisać minimum: ${error.message}`, 'error')
        return false
      }
      const n = Number(data ?? items.length)
      pushToast(n === 1 ? 'Zapisano minimum półki' : `Zapisano minimum dla ${n} półek`, 'success')
      await fetchWarehouseStock()
      return true
    },
    [pushToast, touchSession, fetchWarehouseStock],
  )

  const fetchWarehouseMovements = useCallback(async () => {
    touchSession()
    setWarehouseMovementsLoading(true)
    // ostatnie N ruchów (N rośnie przez „Wczytaj starsze"); PostgREST ucina do 1000 na porcję,
    // stąd range() zamiast limit() — stabilne sortowanie created_at + id
    const limit = movementsLimitRef.current
    const { data, error } = await fetchAllPages<Record<string, unknown>>(
      (from, to) =>
        supabase
          .from('warehouse_movements')
          .select(
            `
      *,
      warehouse_from:warehouses!warehouse_from_id(code),
      warehouse_to:warehouses!warehouse_to_id(code),
      warehouse_components(code, name, unit),
      orders(order_number)
    `,
          )
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to),
      { max: limit },
    )
    setWarehouseMovementsLoading(false)
    oznaczPobranie('magazyn.ruchy', error, () => ponowMagazyn.current.ruchy?.())
    if (error) {
      pushToast(`Błąd: ${error.message}`, 'error')
      return
    }
    const pick = <T,>(x: T | T[] | null | undefined): T | undefined => {
      if (x == null) return undefined
      return Array.isArray(x) ? x[0] : x
    }
    const mapped = (data ?? []).map((r: Record<string, unknown>) => {
      const wf = pick(r.warehouse_from as { code?: string } | { code?: string }[] | null)
      const wt = pick(r.warehouse_to as { code?: string } | { code?: string }[] | null)
      const wc = pick(
        r.warehouse_components as
          | { code?: string; name?: string; unit?: string }
          | { code?: string; name?: string; unit?: string }[]
          | null,
      )
      const ord = pick(r.orders as { order_number?: string } | { order_number?: string }[] | null)
      return {
        id: r.id as number,
        movement_type: r.movement_type,
        warehouse_from_id: r.warehouse_from_id as number | null | undefined,
        warehouse_to_id: r.warehouse_to_id as number | null | undefined,
        component_id: r.component_id as number,
        quantity: Number(r.quantity),
        order_id: r.order_id as number | null | undefined,
        reference_doc: r.reference_doc as string | null | undefined,
        notes: r.notes as string | null | undefined,
        created_by: r.created_by as string | null | undefined,
        created_at: String(r.created_at ?? ''),
        warehouse_from_code: wf?.code ?? null,
        warehouse_to_code: wt?.code ?? null,
        component_code: wc?.code ?? null,
        component_name: wc?.name ?? null,
        component_unit: wc?.unit ?? null,
        // po archiwizacji zlecenia order_id = null — numer zostaje w samym ruchu
        order_number: ord?.order_number ?? (r.order_number as string | null | undefined) ?? null,
      } as WarehouseMovementRow
    })
    setWarehouseMovements(mapped)
    setWarehouseMovementsTruncated(mapped.length >= limit)
  }, [pushToast, touchSession])

  const loadMoreWarehouseMovements = useCallback(async () => {
    movementsLimitRef.current += MOVEMENTS_PAGE
    await fetchWarehouseMovements()
  }, [fetchWarehouseMovements])

  const fetchPzGroups = useCallback(async () => {
    touchSession()
    setPzGroupsLoading(true)
    const { data, error } = await supabase
      .from('warehouse_movements')
      .select(
        `
      reference_doc, warehouse_to_id, created_at, created_by, quantity,
      warehouses!warehouse_to_id(code)
    `,
      )
      .eq('movement_type', 'PZ')
      .order('created_at', { ascending: false })
      .limit(1000)
    setPzGroupsLoading(false)
    oznaczPobranie('magazyn.pz', error, () => ponowMagazyn.current.pz?.())
    if (error) {
      pushToast(`Błąd: ${error.message}`, 'error')
      return
    }
    const pick = <T,>(x: T | T[] | null | undefined): T | undefined => {
      if (x == null) return undefined
      return Array.isArray(x) ? x[0] : x
    }
    const map = new Map<string, PzGroupRow>()
    for (const r of data ?? []) {
      const row = r as Record<string, unknown>
      const wh = pick(row.warehouses as { code?: string } | { code?: string }[] | null)
      const ref = (row.reference_doc as string | null) ?? '(bez dokumentu)'
      const existing = map.get(ref)
      if (existing) {
        existing.items_count += 1
        existing.total_quantity += Number(row.quantity)
      } else {
        map.set(ref, {
          reference_doc: ref,
          warehouse_id: row.warehouse_to_id as number,
          warehouse_code: wh?.code ?? '',
          created_at: String(row.created_at ?? ''),
          created_by: (row.created_by as string | null) ?? null,
          items_count: 1,
          total_quantity: Number(row.quantity),
        })
      }
    }
    setPzGroups(Array.from(map.values()))
  }, [pushToast, touchSession])

  const fetchMmGroups = useCallback(async () => {
    touchSession()
    setMmGroupsLoading(true)
    const { data, error } = await supabase
      .from('warehouse_movements')
      .select(
        `
      reference_doc, warehouse_from_id, warehouse_to_id,
      created_at, created_by, quantity,
      warehouse_from:warehouses!warehouse_from_id(code),
      warehouse_to:warehouses!warehouse_to_id(code)
    `,
      )
      .eq('movement_type', 'MM')
      .order('created_at', { ascending: false })
      .limit(1000)
    setMmGroupsLoading(false)
    oznaczPobranie('magazyn.mm', error, () => ponowMagazyn.current.mm?.())
    if (error) {
      pushToast(`Błąd: ${error.message}`, 'error')
      return
    }
    const pick = <T,>(x: T | T[] | null | undefined): T | undefined => {
      if (x == null) return undefined
      return Array.isArray(x) ? x[0] : x
    }
    const map = new Map<string, MmGroupRow>()
    for (const r of data ?? []) {
      const row = r as Record<string, unknown>
      const wf = pick(row.warehouse_from as { code?: string } | { code?: string }[] | null)
      const wt = pick(row.warehouse_to as { code?: string } | { code?: string }[] | null)
      const ref = (row.reference_doc as string | null) ?? '(bez dokumentu)'
      const existing = map.get(ref)
      if (existing) {
        existing.items_count += 1
        existing.total_quantity += Number(row.quantity)
      } else {
        map.set(ref, {
          reference_doc: ref,
          warehouse_from_id: row.warehouse_from_id as number,
          warehouse_from_code: wf?.code ?? '',
          warehouse_to_id: row.warehouse_to_id as number,
          warehouse_to_code: wt?.code ?? '',
          created_at: String(row.created_at ?? ''),
          created_by: (row.created_by as string | null) ?? null,
          items_count: 1,
          total_quantity: Number(row.quantity),
        })
      }
    }
    setMmGroups(Array.from(map.values()))
  }, [pushToast, touchSession])

  const fetchMonthlyConsumption = useCallback(async (months: number) => {
    touchSession()
    setMonthlyConsumptionLoading(true)
    // Raport = komponenty × miesiące (12 mies. ≈ 1600+ wierszy) — bez stronicowania
    // PostgREST ucinał do 1000 i kategorie z końca alfabetu (SKRZYDŁA…) ginęły (12.11).
    const { data, error } = await fetchAllPages<MonthlyConsumptionRow>((from, to) =>
      supabase.rpc('monthly_consumption_report', { p_months: months }).order('r_component_id').order('r_month').range(from, to),
    )
    setMonthlyConsumptionLoading(false)
    if (error) {
      pushToast(`Błąd: ${error.message}`, 'error')
      return
    }

    const rows = (data ?? []) as MonthlyConsumptionRow[]
    const monthSet = new Set<string>()
    for (const row of rows) {
      const m = row.r_month
      if (typeof m === 'string' && m.length >= 7) {
        monthSet.add(m.substring(0, 7))
      }
    }
    const monthsList = Array.from(monthSet).sort()

    const pivot = new Map<number, MonthlyConsumptionPivot>()
    for (const row of rows) {
      const monthKey =
        typeof row.r_month === 'string' && row.r_month.length >= 7
          ? row.r_month.substring(0, 7)
          : ''
      if (!monthKey) continue
      const qty = Number(row.r_net_consumption) || 0
      const existing = pivot.get(row.r_component_id)
      if (existing) {
        existing.byMonth[monthKey] = (existing.byMonth[monthKey] ?? 0) + qty
        existing.total += qty
      } else {
        pivot.set(row.r_component_id, {
          component_id: row.r_component_id,
          component_code: row.r_component_code,
          component_name: row.r_component_name,
          component_unit: row.r_component_unit,
          component_category: row.r_component_category,
          byMonth: { [monthKey]: qty },
          total: qty,
          average: 0,
        })
      }
    }

    const pivotList = Array.from(pivot.values()).map((p) => ({
      ...p,
      average: monthsList.length > 0 ? p.total / monthsList.length : 0,
    }))

    const filtered = pivotList.filter((p) => p.total !== 0)

    setMonthlyConsumption(filtered)
    setMonthlyConsumptionMonths(monthsList)
  }, [pushToast, touchSession])

  const fetchSuppliers = useCallback(async () => {
    touchSession()
    setSuppliersLoading(true)
    const { data, error } = await supabase.from('suppliers').select('*').order('name', { ascending: true })
    setSuppliersLoading(false)
    if (error) {
      pushToast(`Błąd pobierania dostawców: ${error.message}`, 'error')
      return
    }
    setSuppliers((data ?? []) as Supplier[])
  }, [pushToast, touchSession])

  const fetchCompanySettings = useCallback(async () => {
    setCompanySettingsLoading(true)
    const { data, error } = await supabase.from('company_settings').select('*').eq('id', 1).single()
    setCompanySettingsLoading(false)
    if (error) {
      pushToast(`Błąd pobierania danych firmy: ${error.message}`, 'error')
      return
    }
    setCompanySettings(data as CompanySettings)
  }, [pushToast])

  const fetchPurchaseOrders = useCallback(async () => {
    setPurchaseOrdersLoading(true)
    // testy 27.11 (2. seria): bez stronicowania PostgREST ucinał do 1000 wierszy — przy rosnącym sortowaniu odpadałyby
    // NAJNOWSZE pozycje ZD („Brak pozycji do przyjęcia”); obie listy dociągamy porcjami
    const [poRes, itemsRes] = await Promise.all([
      fetchAllPages<Record<string, unknown>>((from, to) =>
        supabase.from('purchase_orders').select('*').order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, to),
      ),
      fetchAllPages<Record<string, unknown>>((from, to) =>
        supabase.from('purchase_order_items').select('*').order('id', { ascending: true }).range(from, to),
      ),
    ])
    setPurchaseOrdersLoading(false)
    oznaczPobranie('magazyn.zd', poRes.error ?? itemsRes.error, () => ponowMagazyn.current.zd?.())
    if (poRes.error) {
      pushToast(`Błąd: ${poRes.error.message}`, 'error')
      return
    }
    if (itemsRes.error) {
      pushToast(`Błąd: ${itemsRes.error.message}`, 'error')
      return
    }
    setPurchaseOrders((poRes.data ?? []) as PurchaseOrder[])
    setPurchaseOrderItems((itemsRes.data ?? []) as PurchaseOrderItem[])
  }, [pushToast])

  const fetchSmartRop = useCallback(async () => {
    setSmartRopLoading(true)
    const { data, error } = await fetchAllPages<SmartRopRow>((from, to) =>
      supabase.rpc('get_all_smart_rop').order('component_id').range(from, to),
    )
    setSmartRopLoading(false)
    if (error) {
      pushToast(`Błąd smart ROP: ${error.message}`, 'error')
      return
    }
    setSmartRopData((data ?? []) as SmartRopRow[])
  }, [pushToast])

  const fetchOrdersNeedingReviewInternal = useCallback(async () => {
    setReviewLoading(true)
    const { data, error } = await fetchAllPages<Record<string, unknown>>((from, to) =>
      supabase.rpc('get_orders_needing_review').order('id').range(from, to),
    )
    setReviewLoading(false)
    if (error) {
      pushToast(`Błąd: ${error.message}`, 'error')
      return
    }
    const mapped: OrderNeedingReview[] = ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      id: Number(row.id ?? 0),
      order_number: String(row.order_number ?? ''),
      category: String(row.category ?? ''),
      client_order_number: row.client_order_number == null ? null : String(row.client_order_number),
      company: row.company == null ? null : String(row.company),
      model: row.model == null ? null : String(row.model),
      bot_received_at: row.bot_received_at == null ? null : String(row.bot_received_at),
      warnings: Array.isArray(row.warnings) ? row.warnings.map((w) => String(w)) : [],
      api_key_id: row.api_key_id == null ? null : Number(row.api_key_id),
      raw_payload:
        row.raw_payload && typeof row.raw_payload === 'object'
          ? (row.raw_payload as Record<string, unknown>)
          : null,
      source: row.source == null ? null : String(row.source),
    }))
    // kolejność jak w RPC (najstarsze z bota pierwsze); stronicujemy po id, więc sortujemy tu
    mapped.sort((a, b) => (a.bot_received_at ?? '9').localeCompare(b.bot_received_at ?? '9') || a.id - b.id)
    setOrdersNeedingReview(mapped)

    // Błędy ERP — najnowsze na górze; kolumny erp_* pisze wyłącznie Make
    const { data: erpData, error: erpErr } = await supabase
      .from('orders')
      .select('id, order_number, category, company, client_order_number, erp_ro_number, erp_status, erp_error, erp_updated_at')
      .eq('erp_status', 'NIEPOMYŚLNY')
      .or('extra_fields->>cancelled.is.null,extra_fields->>cancelled.eq.false')
      .order('erp_updated_at', { ascending: false, nullsFirst: false })
      .limit(300)
    if (erpErr) {
      console.error('[erpErrors]', erpErr)
    } else {
      const rows = (erpData ?? []) as ErpErrorRow[]
      // #175: błędy zamknięte przez kierownika („rozwiązane poza systemem”) — bez tabeli (brak migracji) lista pełna
      let zamkniecia: ErpZamkniecie[] = []
      if (rows.length) {
        const { data: zData, error: zErr } = await supabase
          .from('erp_bledy_zamkniete')
          .select('order_id, erp_updated_at')
          .in('order_id', rows.map((r) => r.id))
        if (zErr) console.error('[erp_bledy_zamkniete]', zErr)
        else zamkniecia = (zData ?? []) as ErpZamkniecie[]
      }
      setErpErrors(bezZamknietychBledow(rows, zamkniecia))
    }
  }, [pushToast])

  // ---------------------------------------------------------------------------
  // Component CRUD
  // ---------------------------------------------------------------------------

  const handleCreateWarehouseComponent = useCallback(
    async (data: WarehouseComponentCreateInput, warehouseIds?: number[]) => {
      const { data: created, error } = await supabase
        .from('warehouse_components')
        .insert([data])
        .select('id')
        .single()
      if (error) {
        pushToast(`Błąd: ${error.message}`, 'error')
        return
      }
      if (created?.id) {
        // Półki zakładamy tylko w wybranych magazynach; brak wyboru => wszystkie aktywne (zgodność wstecz)
        let targetIds = warehouseIds ?? []
        if (targetIds.length === 0) {
          const { data: warehousesData } = await supabase
            .from('warehouses')
            .select('id')
            .eq('is_active', true)
          targetIds = (warehousesData ?? []).map((w) => w.id as number)
        }

        if (targetIds.length > 0) {
          const stockRows = targetIds.map((id) => ({
            warehouse_id: id,
            component_id: created.id,
            quantity: 0,
          }))
          const { error: stockError } = await supabase.from('warehouse_stock').insert(stockRows)
          if (stockError) {
            pushToast(`Błąd zapisu stanów: ${stockError.message}`, 'error')
          }
        }
      }
      pushToast('Komponent dodany', 'success')
      await fetchWarehouseComponents()
      await fetchWarehouseStock()
    },
    [pushToast, fetchWarehouseComponents, fetchWarehouseStock],
  )

  // Ustaw przynależność komponentu do magazynów (edycja): dodaj brakujące półki,
  // usuń odznaczone — ale tylko jeśli mają stan 0 (nie kasujemy realnych zapasów).
  const handleSetComponentWarehouses = useCallback(
    async (componentId: number, warehouseIds: number[]) => {
      const { data: existing, error: exErr } = await supabase
        .from('warehouse_stock')
        .select('id, warehouse_id, quantity, reserved_quantity')
        .eq('component_id', componentId)
      if (exErr) {
        pushToast(`Błąd: ${exErr.message}`, 'error')
        return
      }
      const existingRows = (existing ?? []) as Array<{
        id: number
        warehouse_id: number
        quantity: number
        reserved_quantity: number
      }>
      const existingIds = new Set(existingRows.map((r) => r.warehouse_id))
      const target = new Set(warehouseIds)

      const toAdd = warehouseIds.filter((id) => !existingIds.has(id))
      const toRemove = existingRows.filter((r) => !target.has(r.warehouse_id))
      // Usuwalna TYLKO półka bez stanu I bez rezerwacji — skasowanie wiersza
      // z rezerwacjami gubiło licznik reserved_quantity (rezerwacje w
      // stock_reservations dalej istnieją i "Dostępne" kłamało)
      const removable = toRemove.filter((r) => Number(r.quantity) === 0 && Number(r.reserved_quantity ?? 0) === 0)
      const blocked = toRemove.filter((r) => Number(r.quantity) !== 0 || Number(r.reserved_quantity ?? 0) !== 0)

      if (toAdd.length > 0) {
        const rows = toAdd.map((id) => ({ warehouse_id: id, component_id: componentId, quantity: 0 }))
        const { error } = await supabase.from('warehouse_stock').insert(rows)
        if (error) {
          pushToast(`Błąd dodawania półek: ${error.message}`, 'error')
          return
        }
      }
      if (removable.length > 0) {
        // warunek zerowości powtórzony w DELETE — między odczytem a usunięciem
        // mogła zdążyć wejść rezerwacja/przyjęcie na tej półce
        const { error } = await supabase
          .from('warehouse_stock')
          .delete()
          .in('id', removable.map((r) => r.id))
          .eq('quantity', 0)
          .eq('reserved_quantity', 0)
        if (error) {
          pushToast(`Błąd usuwania półek: ${error.message}`, 'error')
          return
        }
      }
      if (blocked.length > 0) {
        pushToast(
          `Pominięto ${blocked.length} magazyn(y) z niezerowym stanem lub aktywnymi rezerwacjami — najpierw wyzeruj stan i zwolnij rezerwacje.`,
          'error',
        )
      }
      await fetchWarehouseStock()
    },
    [pushToast, fetchWarehouseStock],
  )

  // Masowe czyszczenie: usuń zerowe półki tam, gdzie komponent nie pasuje do magazynu.
  // Reguła: magazyny wewnętrzne (WEW*) trzymają tylko drzwi wewnętrzne (door_*), pozostałe tylko surowce (raw/null).
  const handleCleanupOrphanStock = useCallback(async () => {
    const { data: whData, error: whErr } = await supabase.from('warehouses').select('id, code')
    if (whErr) {
      pushToast(`Błąd: ${whErr.message}`, 'error')
      return
    }
    const internalIds = new Set(
      (whData ?? []).filter((w) => isInternalWarehouseCode(String(w.code))).map((w) => w.id as number),
    )

    const { data: stockData, error: stErr } = await supabase
      .from('warehouse_stock')
      .select('id, warehouse_id, quantity, reserved_quantity, warehouse_components(product_category)')
    if (stErr) {
      pushToast(`Błąd: ${stErr.message}`, 'error')
      return
    }
    const toDelete: number[] = []
    for (const r of (stockData ?? []) as Array<Record<string, unknown>>) {
      // półka z rezerwacjami NIE jest sierotą — jej usunięcie gubi licznik
      if (Number(r.quantity) !== 0 || Number(r.reserved_quantity ?? 0) !== 0) continue
      const wc = r.warehouse_components as { product_category?: string | null } | { product_category?: string | null }[] | null
      const wcObj = Array.isArray(wc) ? wc[0] : wc
      const cat = wcObj?.product_category ?? 'raw'
      const isDoor = cat !== 'raw'
      const isInternalWh = internalIds.has(r.warehouse_id as number)
      // niedopasowanie: drzwi poza WEWNETRZNE lub surowiec w WEWNETRZNE
      if ((isDoor && !isInternalWh) || (!isDoor && isInternalWh)) {
        toDelete.push(r.id as number)
      }
    }

    if (toDelete.length === 0) {
      pushToast('Brak błędnych półek do usunięcia', 'success')
      return
    }
    // usuwamy partiami po 200 id; warunek zerowości POWTÓRZONY w samym DELETE —
    // między odczytem a usunięciem ktoś mógł zdążyć zarezerwować na tej półce
    for (let i = 0; i < toDelete.length; i += 200) {
      const batch = toDelete.slice(i, i + 200)
      const { error } = await supabase
        .from('warehouse_stock')
        .delete()
        .in('id', batch)
        .eq('quantity', 0)
        .eq('reserved_quantity', 0)
      if (error) {
        pushToast(`Błąd usuwania: ${error.message}`, 'error')
        return
      }
    }
    pushToast(`Usunięto ${toDelete.length} błędnych półek`, 'success')
    await fetchWarehouseStock()
  }, [pushToast, fetchWarehouseStock])

  const handleUpdateWarehouseComponent = useCallback(
    async (id: number, data: WarehouseComponentUpdateInput) => {
      const { error } = await supabase
        .from('warehouse_components')
        .update({ ...data, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) {
        pushToast(`Błąd: ${error.message}`, 'error')
        return
      }
      pushToast('Komponent zaktualizowany', 'success')
      await fetchWarehouseComponents()
    },
    [pushToast, fetchWarehouseComponents],
  )

  // ---------------------------------------------------------------------------
  // Alert badge count
  // ---------------------------------------------------------------------------

  const fetchAlertsBadgeCount = useCallback(async (opts: { fresh?: boolean } = {}) => {
    // Lekki licznik (get_stock_alerts_summary) zamiast pełnych alertów —
    // pełne get_stock_alerts (840 wierszy + symulacja) było wołane przy
    // KAŻDYM zdarzeniu realtime magazynu i zjadało godziny czasu bazy
    // 26.11: i tak był to najcięższy klient bazy (3,5 tys. wywołań / 6,5 h) —
    // odpowiedź trzymana 15 s (lib/alertsBadge), równoległe wywołania dzielą jedno zapytanie
    const count = await alertsBadgeThrottled(async (fresh) => {
      const { data, error } = await supabase.rpc('get_stock_alerts_summary', { p_fresh: fresh })
      if (error) {
        console.warn('[Alerts] badge count fetch error:', error.message)
        return null
      }
      return parseAlertsSummary(data)
    }, opts)
    if (count != null) setAlertsBadgeCount(count)
  }, [setAlertsBadgeCount])

  // ---------------------------------------------------------------------------
  // Stock operations
  // ---------------------------------------------------------------------------

  // NOWY FLOW (rezerwacje): przy tworzeniu zamówienia rezerwujemy zamiast
  // zdejmować fizycznie. Wydanie (WZ) następuje przy "Zrobione" na etapie.
  const reserveStockForOrderWithToasts = useCallback(
    async (insertedOrderId: number | null | undefined) => {
      if (!insertedOrderId) return
      try {
        const { data: result, error } = await supabase.rpc('reserve_stock_for_order', {
          p_order_id: insertedOrderId,
        })

        if (error) {
          pushToast(`Ostrzeżenie: błąd rezerwacji magazynowej: ${error.message}`, 'error')
        } else if (result && Array.isArray(result) && result.length > 0) {
          type Row = {
            r_status?: string
            r_component_name?: string
            r_available_after?: number
            r_incoming_qty?: number
            r_earliest_eta?: string | null
          }
          const rows = result as Row[]
          const already = rows.some((r) => r.r_status === 'already_reserved')
          const noRecipe = rows.some((r) => r.r_status === 'no_recipe')
          const insufficient = rows.filter((r) => r.r_status === 'insufficient')
          const ok = rows.filter((r) => r.r_status === 'ok')

          if (already) {
            // retry-safe: nic nie dublujemy, cicho
          } else if (noRecipe) {
            pushToast('Brak receptur dla tego zlecenia — nic nie zarezerwowano', 'info')
          } else if (insufficient.length > 0) {
            const covered = insufficient.filter(
              (r) => Number(r.r_incoming_qty ?? 0) + Number(r.r_available_after ?? 0) >= 0,
            ).length
            pushToast(
              `Zarezerwowano ${rows.length} pozycji — ${insufficient.length} ponad dostępny stan` +
                (covered > 0 ? ` (${covered} pokryje dostawa w drodze)` : ''),
              'info',
            )
          } else {
            pushToast(`Zarezerwowano w magazynie ${ok.length} pozycji`, 'success')
          }
        }

        if (!error) {
          const { data: updatedOrder } = await supabase
            .from('orders').select('*').eq('id', insertedOrderId).single()
          if (updatedOrder) {
            setOrders((prev) =>
              prev.map((o) => (o.id === insertedOrderId ? { ...o, ...(updatedOrder as Order) } : o)),
            )
          }
        }
      } catch (err) {
        console.error('reserve_stock_for_order error:', err)
        pushToast('Ostrzeżenie: nie udało się zarezerwować w magazynie', 'error')
      }
      if (activeTab === 'Stany') {
        await fetchWarehouseStock()
      }
      void fetchAlertsBadgeCount()
    },
    [activeTab, fetchWarehouseStock, fetchAlertsBadgeCount, pushToast, setOrders],
  )

  // consumeStockForOrderWithToasts USUNIĘTE (porządki 2026-10-20): wrapper na
  // consume_stock_for_order nie był nigdzie wywoływany — model pobrań to
  // rezerwacja → WZ (reserve_stock_for_order + release_stock_for_stage).

  const syncWarehouseStockAfterOrderEdit = useCallback(
    async (orderId: number, baseline: Order | null, newData: Partial<Order>) => {
      if (!baseline) return

      // WSZYSTKIE pola, po których mogą dobierać się receptury (kryteria w
      // constants.ts + pochodne wymiarów w matcherze). Wcześniej lista była
      // niepełna — zmiana np. progu, wysokości czy dołożenie dostawki nie
      // przerezerwowywały komponentów.
      const relevantFields: string[] = [
        'quantity',
        'category',
        'system',
        'model',
        'wing_color',
        'frame_color',
        'threshold_color',
        'width',
        'height',
        'glazing',
        'direction',
        'opening',
        'decorative_panel',
        'hardware',
        'handle',
        'peephole',
        'electric_strike',
        'zaczep',
        'oslonki',
        'samozamykacz',
        'okapnik',
        'prog',
        'intarsja',
        'wentylacja',
        'extension',
        'top_light',
        'top_light_glazing',
        'side_panel',
        'side_panel_glazing',
        'side_panel_a',
        'side_panel_b',
        'side_panel_a_glazing',
        'side_panel_b_glazing',
        'bastion_frame_type',
        'bastion_frame_range',
      ]

      const baseRec = baseline as unknown as Record<string, unknown>
      const newRec = newData as unknown as Record<string, unknown>
      const changed = relevantFields.some((field) => {
        // Pole nieobecne w payloadzie edycji (undefined) = formularz go nie
        // dotykał — nie traktuj jako zmiany na null
        if (!(field in newRec) || newRec[field] === undefined) return false
        const oldVal = baseRec[field] ?? null
        const newVal = newRec[field] ?? null
        return String(oldVal ?? '') !== String(newVal ?? '')
      })

      if (!changed) return

      // NOWY FLOW: edycja przerezerwowuje (cancel + reserve). Jeśli COKOLWIEK
      // zostało już fizycznie wydane, nie ruszamy automatem — kierownik dostaje
      // ostrzeżenie i koryguje ręcznie (wydane komponenty nie wracają same).
      const { data: released, error: releasedErr } = await supabase
        .from('stock_reservations')
        .select('id')
        .eq('order_id', orderId)
        .in('status', ['released', 'partially_released'])
        .limit(1)
      if (releasedErr) {
        pushToast(`Nie sprawdzono rezerwacji zlecenia — nie przeliczono: ${releasedErr.message}`, 'error')
        return
      }
      if (released && released.length > 0) {
        pushToast(
          'Zlecenie ma już wydane komponenty — rezerwacje NIE zostały przeliczone. Zweryfikuj recepturowo ręcznie.',
          'error',
        )
        return
      }
      // p_reason 'superseded': to unieważnienie po edycji, nie anulowanie zlecenia —
      // restore_order_reservations (przywrócenie anulowanego zlecenia) tych wierszy
      // NIE przywraca (zwiad #6: przywrócenie podwajało rezerwacje)
      const { error: cancelErr } = await supabase.rpc('cancel_order_reservations', {
        p_order_id: orderId,
        p_reason: 'superseded',
      })
      if (cancelErr) {
        // bez anulowania nowa rezerwacja trafiłaby na "already_reserved" i po cichu nic nie zrobiła
        pushToast(`Nie przeliczono rezerwacji po edycji: ${cancelErr.message}`, 'error')
        return
      }
      await reserveStockForOrderWithToasts(orderId)
    },
    [reserveStockForOrderWithToasts, pushToast],
  )

  // ── "W drodze" — niedostarczone pozycje z otwartych ZD ──────────────
  const [incomingStock, setIncomingStock] = useState<IncomingStockRow[]>([])
  const [incomingStockLoading, setIncomingStockLoading] = useState(false)
  const fetchIncomingStock = useCallback(async () => {
    setIncomingStockLoading(true)
    const { data, error } = await supabase.rpc('get_incoming_stock_per_component')
    setIncomingStockLoading(false)
    if (error) {
      pushToast(`Błąd pobierania "w drodze": ${error.message}`, 'error')
      return
    }
    setIncomingStock(
      ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        component_id: Number(r.r_component_id),
        incoming_qty: Number(r.r_incoming_qty ?? 0),
        earliest_eta: (r.r_earliest_eta as string | null) ?? null,
        latest_eta: (r.r_latest_eta as string | null) ?? null,
        open_pos: Number(r.r_open_pos ?? 0),
        draft_qty: Number(r.r_draft_qty ?? 0),
      })),
    )
  }, [pushToast])

  // ── Rezerwacje magazynowe (podzakładka) ─────────────────────────────
  const [stockReservations, setStockReservations] = useState<StockReservationRow[]>([])
  const [stockReservationsLoading, setStockReservationsLoading] = useState(false)
  const fetchStockReservations = useCallback(async () => {
    setStockReservationsLoading(true)
    // Paginacja jak w stanach — limit 1000 PostgREST
    const rows: Record<string, unknown>[] = []
    let from = 0
    const PAGE = 1000
    let fetchError: { message: string } | null = null
    for (;;) {
      const { data, error } = await supabase
        .from('stock_reservations')
        .select(
          `
          *,
          orders(order_number, category, company),
          warehouse_components(code, name, unit),
          warehouses(code)
        `,
        )
        .order('id', { ascending: false })
        .range(from, from + PAGE - 1)
      if (error) { fetchError = error; break }
      if (!data || data.length === 0) break
      rows.push(...(data as Record<string, unknown>[]))
      if (data.length < PAGE) break
      from += PAGE
    }
    setStockReservationsLoading(false)
    // 11.12 (TOP 9): błąd wczytania widać w tabeli Rezerwacji (zamiast „Brak rezerwacji…”)
    oznaczPobranie('magazyn.rezerwacje', fetchError, () => ponowMagazyn.current.rezerwacje?.())
    if (fetchError) {
      pushToast(`Błąd pobierania rezerwacji: ${fetchError.message}`, 'error')
      return
    }
    const one = <T,>(v: T | T[] | null | undefined): T | undefined =>
      Array.isArray(v) ? v[0] : (v ?? undefined)
    setStockReservations(
      rows.map((r) => {
        const o = one(r.orders as { order_number?: string; category?: string; company?: string } | null)
        const c = one(r.warehouse_components as { code?: string; name?: string; unit?: string } | null)
        const w = one(r.warehouses as { code?: string } | null)
        return {
          id: r.id as number,
          order_id: r.order_id as number,
          warehouse_id: r.warehouse_id as number,
          component_id: r.component_id as number,
          stage_key: (r.stage_key as string | null) ?? null,
          quantity_reserved: Number(r.quantity_reserved),
          quantity_released: Number(r.quantity_released ?? 0),
          status: r.status as StockReservationRow['status'],
          created_at: String(r.created_at ?? ''),
          updated_at: String(r.updated_at ?? ''),
          order_number: o?.order_number,
          order_category: o?.category,
          order_company: o?.company,
          component_code: c?.code,
          component_name: c?.name,
          component_unit: c?.unit,
          warehouse_code: w?.code,
        } as StockReservationRow
      }),
    )
  }, [pushToast])

  // Ręczne zwolnienie pojedynczej rezerwacji (kierownik, z audytem)
  const releaseReservationById = useCallback(
    async (reservationId: number) => {
      const { data, error } = await supabase.rpc('cancel_reservation', {
        p_reservation_id: reservationId,
      })
      if (error) {
        pushToast(`Błąd zwolnienia rezerwacji: ${error.message}`, 'error')
        return
      }
      pushToast(`Zwolniono rezerwację (${Number(data ?? 0)} szt. wróciło do dostępnych)`, 'success')
      await fetchStockReservations()
      void fetchWarehouseStock()
    },
    [pushToast, fetchStockReservations, fetchWarehouseStock],
  )

  // Anulowanie zamówienia — zwalnia niewydane rezerwacje (wydane zostają: audit)
  const cancelOrderReservations = useCallback(
    async (orderId: number): Promise<boolean> => {
      const { error } = await supabase.rpc('cancel_order_reservations', { p_order_id: orderId })
      if (error) {
        pushToast(`Ostrzeżenie: nie udało się zwolnić rezerwacji: ${error.message}`, 'error')
        return false
      }
      return true
    },
    [pushToast],
  )

  // ---------------------------------------------------------------------------
  // Recipe operations
  // ---------------------------------------------------------------------------

  // Zmiana receptury → przeliczenie rezerwacji otwartych zleceń jej kategorii.
  //
  // #139 (Dawid, 12.11.2026): przy dokładaniu receptur Disting co kilkanaście sekund
  // leciał „limit czasu”. Przyczyna: KAŻDY zapis receptury od razu przeliczał
  // wszystkie otwarte zlecenia kategorii porcjami po 120, a jedno zlecenie to
  // ~110 ms (pomiar 14.11: 20 zleceń Disting = 2,3 s) → porcja 120 = ~13 s przy
  // limicie 8 s na zapytanie dla zalogowanego. Teraz:
  //  - porcje po 40 (~4,5 s), a po przekroczeniu limitu porcja maleje o połowę
  //    i ta sama porcja idzie jeszcze raz zamiast przerywać całość;
  //  - przeliczenie startuje dopiero REBUILD_DEBOUNCE_MS po OSTATNIEJ zmianie
  //    receptury w danej kategorii (seria zapisów = jedno przeliczenie);
  //  - gdy przeliczenie trwa, kolejna zmiana tylko zaznacza kategorię jako
  //    „do powtórki” i po zakończeniu idzie następny przebieg.
  // Zlecenia, z których coś już wydano: od D15 (migracja 20261128030400) baza przelicza
  // w nich tylko niezrobione etapy (r_partial_rebuilt); stara baza je pomija (r_skipped_released).
  const REBUILD_DEBOUNCE_MS = 15_000
  const REBUILD_CHUNK = 40
  const REBUILD_CHUNK_MIN = 10
  const rebuildTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const rebuildRunningRef = useRef<Set<string>>(new Set())
  const rebuildDirtyRef = useRef<Set<string>>(new Set())

  const isStatementTimeout = (err: { code?: string; message?: string } | null | undefined) =>
    !!err && (err.code === '57014' || /statement timeout|canceling statement/i.test(err.message ?? ''))

  const runRebuildNow = useCallback(
    async (category: string) => {
      if (rebuildRunningRef.current.has(category)) {
        rebuildDirtyRef.current.add(category)
        return
      }
      rebuildRunningRef.current.add(category)
      pushToast(`Przeliczam rezerwacje otwartych zleceń ${category}…`, 'info')
      let rebuilt = 0
      let partial = 0
      let skipped = 0
      let failed = 0
      const failedOrders: string[] = []
      let aborted: string | null = null
      try {
        let afterId = 0
        let limit = REBUILD_CHUNK
        for (;;) {
          const { data, error } = await supabase.rpc('rebuild_reservations_for_category', {
            p_category: category,
            p_after_id: afterId,
            p_limit: limit,
          })
          if (error) {
            // limit 8 s: zmniejsz porcję i powtórz TĘ SAMĄ porcję (nic nie przepada —
            // każde zlecenie jest przeliczane w całości albo wcale)
            if (isStatementTimeout(error) && limit > REBUILD_CHUNK_MIN) {
              limit = Math.max(REBUILD_CHUNK_MIN, Math.floor(limit / 2))
              continue
            }
            aborted = error.message
            break
          }
          const row = ((data ?? []) as Array<{
            r_rebuilt: number
            r_skipped_released: number
            r_failed: number
            r_failed_orders: string[] | null
            r_last_id: number
            r_done: boolean
            /** D15 (migracja 20261128030400): przeliczone tylko w niezrobionych etapach */
            r_partial_rebuilt?: number
          }>)[0]
          if (!row) break
          rebuilt += row.r_rebuilt
          partial += Number(row.r_partial_rebuilt ?? 0)
          skipped += row.r_skipped_released
          failed += row.r_failed
          failedOrders.push(...(row.r_failed_orders ?? []))
          if (row.r_done || row.r_last_id <= afterId) break
          afterId = row.r_last_id
        }
      } finally {
        rebuildRunningRef.current.delete(category)
      }
      if (aborted) {
        pushToast(
          `Nie przeliczono wszystkich rezerwacji ${category} (${rebuilt} zrobionych): ${aborted}. Zapisz dowolną recepturę tej kategorii jeszcze raz, żeby wznowić.`,
          'error',
        )
      } else {
        // D15: zlecenia w produkcji — przeliczone tylko etapy jeszcze niezrobione (zrobione zostają jak były)
        const summary = rebuildSummary(category, { rebuilt, partial, skipped, failed, failedOrders })
        pushToast(summary.text, summary.variant)
      }
      await fetchWarehouseStock()
      // w trakcie przeliczania zmieniono kolejną recepturę tej kategorii → jeszcze raz
      if (rebuildDirtyRef.current.delete(category)) void runRebuildNow(category)
    },
    [pushToast, fetchWarehouseStock],
  )

  const rebuildReservationsForCategories = useCallback(
    (categories: Array<string | null | undefined>) => {
      const cats = [...new Set(categories.filter((c): c is string => !!c && c.trim() !== ''))]
      if (cats.length === 0) return
      for (const category of cats) {
        const prev = rebuildTimersRef.current.get(category)
        if (prev) clearTimeout(prev)
        rebuildTimersRef.current.set(
          category,
          setTimeout(() => {
            rebuildTimersRef.current.delete(category)
            void runRebuildNow(category)
          }, REBUILD_DEBOUNCE_MS),
        )
      }
      pushToast(
        `Rezerwacje ${cats.join(', ')} przeliczą się za ${Math.round(REBUILD_DEBOUNCE_MS / 1000)} s — kolejne zmiany receptur w tym czasie wejdą do tego samego przeliczenia.`,
        'info',
      )
    },
    [pushToast, runRebuildNow],
  )

  // odmontowanie (wylogowanie) — nie odpalaj zaplanowanych przeliczeń bez sesji
  useEffect(() => {
    const timers = rebuildTimersRef.current
    return () => {
      for (const t of timers.values()) clearTimeout(t)
      timers.clear()
    }
  }, [])

  const handleDeleteRecipe = useCallback(
    async (id: number) => {
      touchSession()
      const recipe = warehouseRecipes.find((r) => r.id === id)
      const recipeName = recipe?.name || `#${id}`

      setDeleteConfirm({
        title: 'Usuń recepturę',
        confirmLabel: 'Usuń',
        cancelLabel: 'Anuluj',
        message: `Czy na pewno chcesz usunąć recepturę "${recipeName}"?`,
        runDelete: async () => {
          touchSession()
          const { error } = await supabase.from('warehouse_recipes').update({ is_active: false }).eq('id', id)
          if (error) {
            pushToast(`Błąd: ${error.message}`, 'error')
            return
          }
          pushToast('Receptura usunięta', 'success')
          await fetchWarehouseRecipes()
          void rebuildReservationsForCategories([recipe?.category])
        },
      })
    },
    [pushToast, fetchWarehouseRecipes, warehouseRecipes, setDeleteConfirm, touchSession, rebuildReservationsForCategories],
  )

  const handleToggleRecipeActive = useCallback(
    async (id: number, active: boolean) => {
      const { error } = await supabase.from('warehouse_recipes').update({ is_active: active }).eq('id', id)
      if (error) {
        pushToast(`Błąd: ${error.message}`, 'error')
        return
      }
      await fetchWarehouseRecipes()
      void rebuildReservationsForCategories([warehouseRecipes.find((r) => r.id === id)?.category])
    },
    [pushToast, fetchWarehouseRecipes, warehouseRecipes, rebuildReservationsForCategories],
  )

  const handleRestoreRecipe = useCallback(
    async (id: number) => {
      const { error } = await supabase.from('warehouse_recipes').update({ is_active: true }).eq('id', id)
      if (error) {
        pushToast(`Błąd: ${error.message}`, 'error')
        return
      }
      pushToast('Receptura przywrócona', 'success')
      await fetchWarehouseRecipes()
      void rebuildReservationsForCategories([warehouseRecipes.find((r) => r.id === id)?.category])
    },
    [pushToast, fetchWarehouseRecipes, warehouseRecipes, rebuildReservationsForCategories],
  )

  const handleOpenRecipeEditor = useCallback(() => {
    setRecipeEditorMode('create')
    setRecipeFormData({ ...INITIAL_RECIPE_FORM })
    setRecipeEditorOpen(true)
  }, [])

  const handleEditRecipe = useCallback(
    async (recipe: WarehouseRecipe) => {
      const [{ data: components, error }, { data: criteriaRows, error: critError }] = await Promise.all([
        supabase.from('warehouse_recipe_components').select('*').eq('recipe_id', recipe.id),
        supabase.from('warehouse_recipe_criteria').select('*').eq('recipe_id', recipe.id).order('id'),
      ])
      if (error) {
        pushToast(`Błąd: ${error.message}`, 'error')
        return
      }
      if (critError) {
        pushToast(`Błąd kryteriów: ${critError.message}`, 'error')
        return
      }
      setRecipeEditorMode('edit')
      setRecipeFormData({
        id: recipe.id,
        name: recipe.name ?? '',
        category: recipe.category,
        part: recipe.part,
        criteria: ((criteriaRows ?? []) as Array<{ field: string; allowed_values: string[] }>).map((c) => ({
          field: c.field,
          values: Array.isArray(c.allowed_values) ? c.allowed_values : [],
        })),
        system: recipe.system ?? '',
        model: recipe.model ?? '',
        wing_color: recipe.wing_color ?? '',
        frame_color: recipe.frame_color ?? '',
        width: recipe.width ?? '',
        glazing: recipe.glazing ?? '',
        direction: recipe.direction ?? '',
        decorative_panel: recipe.decorative_panel ?? '',
        hardware: recipe.hardware ?? '',
        handle: recipe.handle ?? '',
        peephole: recipe.peephole ?? '',
        electric_strike: recipe.electric_strike ?? '',
        is_active: recipe.is_active,
        notes: recipe.notes ?? '',
        components: (components ?? []) as WarehouseRecipeComponent[],
      })
      setRecipeEditorOpen(true)
    },
    [pushToast],
  )

  const handleRecipeFormChange = useCallback((field: keyof RecipeFormState, value: unknown) => {
    setRecipeFormData((prev) => ({ ...prev, [field]: value }))
  }, [])

  const handleRecipeComponentChange = useCallback(
    (index: number, field: keyof WarehouseRecipeComponent, value: unknown) => {
      setRecipeFormData((prev) => ({
        ...prev,
        components: prev.components.map((c, i) => (i === index ? { ...c, [field]: value } : c)),
      }))
    },
    [],
  )

  const handleAddRecipeComponent = useCallback(() => {
    setRecipeFormData((prev) => ({
      ...prev,
      components: [...prev.components, { component_id: 0, quantity: 1, notes: '', stage_key: null, pull_warehouse_id: null }],
    }))
  }, [])

  const handleRemoveRecipeComponent = useCallback((index: number) => {
    setRecipeFormData((prev) => ({
      ...prev,
      components: prev.components.filter((_, i) => i !== index),
    }))
  }, [])

  const handleSaveRecipe = useCallback(async () => {
    touchSession()
    setRecipeSaving(true)
    try {
      // Kryteria dopasowania żyją teraz w warehouse_recipe_criteria (dynamiczne);
      // starych kolumn atrybutów już nie zapisujemy.
      const payload = {
        name: buildRecipeAutoName(recipeFormData).trim() || null,
        category: recipeFormData.category,
        part: recipeFormData.part,
        is_active: recipeFormData.is_active,
        notes: recipeFormData.notes.trim() || null,
        updated_at: new Date().toISOString(),
      }

      let recipeId = recipeFormData.id

      if (recipeEditorMode === 'create') {
        const { data, error } = await supabase.from('warehouse_recipes').insert(payload).select('id').single()
        if (error) {
          pushToast(`Błąd: ${error.message}`, 'error')
          return
        }
        recipeId = data?.id as number
      } else {
        const { error } = await supabase.from('warehouse_recipes').update(payload).eq('id', recipeFormData.id!)
        if (error) {
          pushToast(`Błąd: ${error.message}`, 'error')
          return
        }
        await supabase.from('warehouse_recipe_components').delete().eq('recipe_id', recipeId!)
      }

      // Kryteria dopasowania (pole + wartości; puste pomijamy).
      // ODPORNOŚĆ NA BŁĄD W POŁOWIE (np. zanik internetu): receptura bez kryteriów
      // pasuje do CAŁEJ kategorii i zjada magazyn — nie wolno zostawić sieroty.
      const validCriteria = (recipeFormData.criteria ?? []).filter(
        (c) => c.field.trim() && c.values.some((v) => v.trim()),
      )
      if (validCriteria.length > 0) {
        // upsert: przy edycji stare kryteria zostają nietknięte, jeśli zapis padnie
        const { error: critErr } = await supabase.from('warehouse_recipe_criteria').upsert(
          validCriteria.map((c) => ({
            recipe_id: recipeId,
            field: c.field.trim(),
            allowed_values: c.values.map((v) => v.trim()).filter(Boolean),
          })),
          { onConflict: 'recipe_id,field' },
        )
        if (critErr) {
          if (recipeEditorMode === 'create') {
            // wycofaj świeżo utworzoną recepturę — bez kryteriów łapałaby wszystko
            await supabase.from('warehouse_recipes').delete().eq('id', recipeId!)
          }
          pushToast(`Błąd zapisu kryteriów — receptura NIE została zapisana: ${critErr.message}`, 'error')
          return
        }
        // dopiero po udanym zapisie sprzątamy kryteria usunięte w edytorze
        const keepFields = validCriteria.map((c) => c.field.trim())
        await supabase
          .from('warehouse_recipe_criteria')
          .delete()
          .eq('recipe_id', recipeId!)
          .not('field', 'in', `(${keepFields.join(',')})`)
      } else if (recipeEditorMode === 'edit') {
        // świadome wyczyszczenie wszystkich kryteriów (receptura na całą kategorię)
        await supabase.from('warehouse_recipe_criteria').delete().eq('recipe_id', recipeId!)
      }

      const valid = recipeFormData.components.filter((c) => c.component_id > 0 && c.quantity > 0)
      if (valid.length > 0) {
        const { error } = await supabase.from('warehouse_recipe_components').insert(
          valid.map((c) => ({
            recipe_id: recipeId,
            component_id: c.component_id,
            quantity: c.quantity,
            notes: c.notes?.trim() || null,
            stage_key: c.stage_key || null,
            pull_warehouse_id: c.pull_warehouse_id ?? null,
          })),
        )
        if (error) {
          pushToast(`Błąd zapisu pozycji: ${error.message}`, 'error')
          return
        }
      }

      pushToast(
        recipeEditorMode === 'create' ? 'Receptura utworzona' : 'Receptura zaktualizowana',
        'success',
      )
      setRecipeEditorOpen(false)
      await fetchWarehouseRecipes()
      // zmiana kategorii receptury dotyka obu kategorii (stara traci, nowa zyskuje)
      const prevCategory = warehouseRecipes.find((r) => r.id === recipeId)?.category
      void rebuildReservationsForCategories([recipeFormData.category, prevCategory])
    } finally {
      setRecipeSaving(false)
    }
  }, [recipeFormData, recipeEditorMode, pushToast, fetchWarehouseRecipes, touchSession, warehouseRecipes, rebuildReservationsForCategories])

  // ---------------------------------------------------------------------------
  // Door component modals
  // ---------------------------------------------------------------------------

  const openAddDoorComponent = useCallback(() => {
    setDoorComponentModal({ open: true, mode: 'add', component: null })
  }, [])

  const openEditDoorComponent = useCallback((c: WarehouseComponent) => {
    setDoorComponentModal({ open: true, mode: 'edit', component: c })
  }, [])

  const openComponentHistory = useCallback((component: WarehouseComponent) => {
    setComponentHistoryModal({ open: true, component })
  }, [])

  const closeComponentHistory = useCallback(() => {
    setComponentHistoryModal({ open: false, component: null })
  }, [])

  // ---------------------------------------------------------------------------
  // PZ (goods received)
  // ---------------------------------------------------------------------------

  const handleOpenPzForm = useCallback((warehouseId?: number) => {
    setPzFormData({
      ...INITIAL_PZ_FORM,
      warehouse_id: warehouseId ?? null,
    })
    setPzFormOpen(true)
  }, [])

  const handlePzFormChange = useCallback((field: keyof PzFormState, value: unknown) => {
    setPzFormData((prev) => ({ ...prev, [field]: value }))
  }, [])

  const handlePzItemChange = useCallback((index: number, field: keyof PzItem, value: unknown) => {
    setPzFormData((prev) => ({
      ...prev,
      items: prev.items.map((it, i) => (i === index ? { ...it, [field]: value } : it)),
    }))
  }, [])

  const handleAddPzItem = useCallback(() => {
    setPzFormData((prev) => ({
      ...prev,
      items: [...prev.items, { component_id: 0, quantity: 0, notes: '' }],
    }))
  }, [])

  const handleRemovePzItem = useCallback((index: number) => {
    setPzFormData((prev) => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== index),
    }))
  }, [])

  const handleSavePz = useCallback(async () => {
    touchSession()
    if (!pzFormData.warehouse_id) {
      pushToast('Wybierz magazyn', 'error')
      return
    }
    // testy 27.11 (runda 3): wiersze z ilością 0 (np. 0,4 szt. zaokrąglone) albo bez towaru były po cichu
    // pomijane, a toast mówił „zapisane (2 poz.)” — teraz zatrzymujemy z listą pozycji do poprawy
    const nazwaTowaru = (id: number) => warehouseComponents.find((c) => c.id === id)?.name ?? `#${id}`
    const bezIlosci = pzFormData.items
      .map((it, i) => ({ it, nr: i + 1 }))
      .filter(({ it }) => it.component_id > 0 && !(it.quantity > 0))
    const bezTowaru = pzFormData.items
      .map((it, i) => ({ it, nr: i + 1 }))
      .filter(({ it }) => !(it.component_id > 0) && it.quantity > 0)
    if (bezIlosci.length || bezTowaru.length) {
      const linie = [
        ...bezIlosci.map(({ it, nr }) => `poz. ${nr} (${nazwaTowaru(it.component_id)}): ilość 0 — wpisz ilość albo usuń wiersz`),
        ...bezTowaru.map(({ nr }) => `poz. ${nr}: wpisana ilość bez wybranego towaru`),
      ]
      pushToast(`Popraw pozycje przyjęcia: ${linie.join('; ')}`, 'error')
      return
    }
    const validItems = pzFormData.items.filter((it) => it.component_id > 0 && it.quantity > 0)
    if (validItems.length === 0) {
      pushToast('Dodaj co najmniej jedną pozycję', 'error')
      return
    }
    if (pzWToku.current) return
    pzWToku.current = true
    setPzSaving(true)
    try {
      // testy 27.11 (runda 3): ten sam numer faktury drugi raz (np. ponowienie po zerwanym połączeniu) przechodził bez słowa
      const ref = pzFormData.reference_doc.trim()
      if (ref) {
        const { data: juz, error: blJuz } = await supabase.from('warehouse_movements').select('id, created_at')
          .eq('movement_type', 'PZ').eq('reference_doc', ref).limit(1)
        if (blJuz) {
          pushToast(`Nie zapisano: nie udało się sprawdzić w bazie, czy ten dokument nie był już przyjęty (${blJuz.message}) — spróbuj ponownie`, 'error')
          return
        }
        if (juz && juz.length > 0) {
          const kiedy = new Date(String((juz[0] as { created_at: string }).created_at)).toLocaleString('pl-PL')
          const ok = await appConfirm(
            `Przyjęcie z dokumentem „${ref}” już jest w programie (zapisane ${kiedy}).\n\nJeśli poprzedni zapis pokazał błąd połączenia, mógł się jednak udać — sprawdź listę PZ. Zapisać drugie przyjęcie z tym samym dokumentem?`,
            { title: 'Ten dokument już przyjęto', confirmLabel: 'Zapisz drugie przyjęcie', tone: 'danger' },
          )
          if (!ok) return
        }
      }
      const { data, error } = await supabase.rpc('create_pz_document', {
        p_warehouse_id: pzFormData.warehouse_id,
        p_items: validItems,
        p_reference_doc: pzFormData.reference_doc.trim() || null,
        p_notes: pzFormData.notes.trim() || null,
      })
      if (error) {
        // D14: trwa spis z blokadą — okno zamiast znikającego komunikatu
        if (isInventoryLockError(error)) void appAlert(error.message)
        else pushToast(`Błąd: ${error.message}`, 'error')
        return
      }
      const rows = Array.isArray(data) ? data : data != null ? [data as Record<string, unknown>] : []
      const totalRevalidated = rows.reduce(
        (sum: number, r: Record<string, unknown>) => sum + Number(r.r_revalidated_orders ?? 0),
        0,
      )
      if (totalRevalidated > 0) {
        pushToast(
          `Przyjęcie zapisane (${validItems.length} poz.) — zaktualizowano ${totalRevalidated} zleceń`,
          'success',
        )
      } else {
        pushToast(`Przyjęcie zapisane (${validItems.length} poz.)`, 'success')
      }
      setPzFormOpen(false)
      await fetchPzGroups()
      await fetchWarehouseStock()
      await fetchOrders()
      await fetchOrdersNeedingReviewInternal()
      void fetchAlertsBadgeCount({ fresh: true }) // własna operacja — licznik od razu świeży, bez pamięci 15 s / 60 s
    } finally {
      pzWToku.current = false
      setPzSaving(false)
    }
  }, [pzFormData, warehouseComponents, pushToast, fetchPzGroups, fetchWarehouseStock, fetchOrders, fetchOrdersNeedingReviewInternal, fetchAlertsBadgeCount, touchSession])

  const handlePzPreview = useCallback((referenceDoc: string) => {
    setDocDetailsModal({ open: true, referenceDoc, movementType: 'PZ' })
  }, [])

  const handleCloseDocDetails = useCallback(() => {
    setDocDetailsModal({ open: false, referenceDoc: null, movementType: null })
  }, [])

  // ---------------------------------------------------------------------------
  // MM (warehouse transfers)
  // ---------------------------------------------------------------------------

  const handleOpenMmForm = useCallback(() => {
    setMmFormData(INITIAL_MM_FORM)
    setMmFormOpen(true)
  }, [])

  const handleMmFormChange = useCallback((field: keyof MmFormState, value: unknown) => {
    setMmFormData((prev) => ({ ...prev, [field]: value }))
  }, [])

  const handleMmItemChange = useCallback((index: number, field: keyof MmItem, value: unknown) => {
    setMmFormData((prev) => ({
      ...prev,
      items: prev.items.map((it, i) => (i === index ? { ...it, [field]: value } : it)),
    }))
  }, [])

  const handleAddMmItem = useCallback(() => {
    setMmFormData((prev) => ({
      ...prev,
      items: [...prev.items, { component_id: 0, quantity: 0, notes: '' }],
    }))
  }, [])

  const handleRemoveMmItem = useCallback((index: number) => {
    setMmFormData((prev) => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== index),
    }))
  }, [])

  const zapiszMm = useCallback(async () => {
    touchSession()
    if (!mmFormData.warehouse_from_id || !mmFormData.warehouse_to_id) {
      pushToast('Wybierz oba magazyny', 'error')
      return
    }
    if (mmFormData.warehouse_from_id === mmFormData.warehouse_to_id) {
      pushToast('Magazyny muszą być różne', 'error')
      return
    }
    const validItems = mmFormData.items.filter((it) => it.component_id > 0 && it.quantity > 0)
    if (validItems.length === 0) {
      pushToast('Dodaj co najmniej jedną pozycję', 'error')
      return
    }

    // Miękka kontrola dostępności w magazynie źródłowym: ostrzega (lista braków),
    // ale NIE blokuje — fizycznie towar mógł już pojechać, a stan bywa nieaktualny.
    const { data: srcStock, error: srcErr } = await supabase
      .from('warehouse_stock')
      .select('component_id, quantity, reserved_quantity')
      .eq('warehouse_id', mmFormData.warehouse_from_id)
      .in('component_id', validItems.map((it) => it.component_id))
    if (srcErr) {
      pushToast(`Nie sprawdzono stanu magazynu źródłowego: ${srcErr.message}`, 'error')
      return
    }
    const stockBy = new Map(
      ((srcStock ?? []) as Array<{ component_id: number; quantity: number; reserved_quantity: number }>).map((s) => [
        s.component_id,
        s,
      ]),
    )
    // D16: towar zarezerwowany pod zlecenia — pytanie, czy rezerwacje idą razem z nim
    // (podglad_rezerwacji_mm, migracja 20261128030300; bez niej — nie pytamy, jak dotąd)
    let moveReservations = false
    let movedBy = new Map<number, number>()
    const { data: rezData, error: rezErr } = await supabase.rpc('podglad_rezerwacji_mm', {
      p_warehouse_from_id: mmFormData.warehouse_from_id,
      p_items: validItems,
    })
    const rezRows = rezErr ? [] : parseMmReservationPreview(rezData)
    if (rezErr && rezErr.code !== 'PGRST202') console.error('podglad_rezerwacji_mm', rezErr)
    if (rezRows.length > 0) {
      // 09.12 (sesje ról, magazyn): „Anuluj” NIE przerywało — zapisywało MM bez rezerwacji. Teraz trzy przyciski.
      const wybor = await appChoice(
        mmReservationPrompt(rezRows, (id) => warehouseComponents.find((c) => c.id === id)?.name ?? `#${id}`),
        { title: 'Rezerwacje przy przesunięciu', confirmLabel: 'Przesuń z rezerwacjami', altLabel: 'Przesuń bez rezerwacji', cancelLabel: 'Przerwij' },
      )
      if (wybor === null) return
      moveReservations = wybor === 'ok'
      if (moveReservations) movedBy = movedReservationsBy(rezRows)
    }

    const shortages = validItems.flatMap((it) => {
      const s = stockBy.get(it.component_id)
      const onHand = Number(s?.quantity ?? 0)
      const available = onHand - Number(s?.reserved_quantity ?? 0) + (movedBy.get(it.component_id) ?? 0)
      if (it.quantity <= available) return []
      const name = warehouseComponents.find((c) => c.id === it.component_id)?.name ?? `#${it.component_id}`
      return [`• ${name}: przesuwasz ${it.quantity}, na stanie ${onHand}, wolne ${available}`]
    })
    if (shortages.length > 0) {
      const ok = await appConfirm(
        `W magazynie źródłowym brakuje wolnego towaru:\n${shortages.join('\n')}\n\nPo przesunięciu stan / dostępne zejdą poniżej zera. Przesunąć mimo to?`,
        { title: 'Brak na magazynie źródłowym', confirmLabel: 'Przesuń mimo to' },
      )
      if (!ok) return
    }

    setMmSaving(true)
    try {
      const mmArgs = {
        p_warehouse_from_id: mmFormData.warehouse_from_id,
        p_warehouse_to_id: mmFormData.warehouse_to_id,
        p_items: validItems,
        p_reference_doc: mmFormData.reference_doc.trim() || null,
        p_notes: mmFormData.notes.trim() || null,
      }
      let { data, error } = moveReservations
        ? await supabase.rpc('create_mm_document', { ...mmArgs, p_move_reservations: true })
        : await supabase.rpc('create_mm_document', mmArgs)
      if (moveReservations && error?.code === 'PGRST202') {
        // baza bez migracji D16 — przesunięcie bez rezerwacji, jak dotąd
        const ponow = await supabase.rpc('create_mm_document', mmArgs)
        data = ponow.data
        error = ponow.error
        if (!error) pushToast('Rezerwacje zostały na magazynie źródłowym (przenoszenie będzie po aktualizacji bazy)', 'info')
      }
      if (error) {
        // D14: trwa spis z blokadą na magazynie źródłowym lub docelowym
        if (isInventoryLockError(error)) void appAlert(error.message)
        else pushToast(`Błąd: ${error.message}`, 'error')
        return
      }
      const rows = Array.isArray(data) ? data : data != null ? [data as Record<string, unknown>] : []
      const totalRevalidated = rows.reduce(
        (sum: number, r: Record<string, unknown>) => sum + Number(r.r_revalidated_orders ?? 0),
        0,
      )
      if (totalRevalidated > 0) {
        pushToast(
          `Przesunięcie zapisane (${validItems.length} poz.) — zaktualizowano ${totalRevalidated} zleceń`,
          'success',
        )
      } else {
        pushToast(`Przesunięcie zapisane (${validItems.length} poz.)`, 'success')
      }
      setMmFormOpen(false)
      await fetchMmGroups()
      await fetchWarehouseStock()
      await fetchOrders()
      void fetchAlertsBadgeCount({ fresh: true })
    } finally {
      setMmSaving(false)
    }
  }, [mmFormData, warehouseComponents, pushToast, fetchMmGroups, fetchWarehouseStock, fetchOrders, fetchAlertsBadgeCount, touchSession])

  const handleSaveMm = useCallback(async () => {
    if (mmWToku.current) return
    mmWToku.current = true
    setMmSaving(true)
    try {
      await zapiszMm()
    } finally {
      mmWToku.current = false
      setMmSaving(false)
    }
  }, [zapiszMm])

  const handleMmPreview = useCallback((referenceDoc: string) => {
    setDocDetailsModal({ open: true, referenceDoc, movementType: 'MM' })
  }, [])

  // ---------------------------------------------------------------------------
  // Supplier
  // ---------------------------------------------------------------------------

  const openCreateSupplier = useCallback(() => {
    setSupplierModal({ open: true, mode: 'add', supplier: null })
  }, [])

  const openEditSupplier = useCallback((supplier: Supplier) => {
    setSupplierModal({ open: true, mode: 'edit', supplier })
  }, [])

  const closeSupplierModal = useCallback(() => {
    setSupplierModal((prev) => ({ ...prev, open: false }))
  }, [])

  const toggleSupplierActive = useCallback(
    async (supplier: Supplier) => {
      const { error } = await supabase
        .from('suppliers')
        .update({ is_active: !supplier.is_active, updated_at: new Date().toISOString() })
        .eq('id', supplier.id)
      if (error) {
        pushToast(`Błąd: ${error.message}`, 'error')
        return
      }
      pushToast(supplier.is_active ? 'Dostawca dezaktywowany' : 'Dostawca aktywowany', 'success')
      await fetchSuppliers()
    },
    [fetchSuppliers, pushToast],
  )

  // ---------------------------------------------------------------------------
  // Shopping list
  // ---------------------------------------------------------------------------

  const handleAddToShoppingList = useCallback(
    (item: ShoppingListItem) => {
      setShoppingList((prev) => {
        if (prev.some((p) => p.component_id === item.component_id)) return prev
        pushToast(`Dodano do listy zakupowej: ${item.component_name}`, 'success')
        return [...prev, item]
      })
    },
    [pushToast],
  )

  const handleRemoveFromShoppingList = useCallback((componentId: number) => {
    setShoppingList((prev) => prev.filter((p) => p.component_id !== componentId))
  }, [])

  const handleUpdateShoppingListQuantity = useCallback((componentId: number, newQty: number) => {
    if (newQty < 1) return
    setShoppingList((prev) =>
      prev.map((item) => (item.component_id === componentId ? { ...item, quantity: newQty } : item)),
    )
  }, [])

  const handleClearShoppingList = useCallback(() => {
    setShoppingList([])
    pushToast('Lista wyczyszczona', 'info')
  }, [pushToast])

  // ---------------------------------------------------------------------------
  // Purchase order modals
  // ---------------------------------------------------------------------------

  const openPoDetails = useCallback((po: PurchaseOrder) => {
    setPoDetailsModal({ open: true, po })
  }, [])

  const closePoDetails = useCallback(() => {
    setPoDetailsModal({ open: false, po: null })
  }, [])

  const openPoReceive = useCallback((po: PurchaseOrder) => {
    setPoDetailsModal({ open: false, po: null })
    setPoReceiveModal({ open: true, po })
  }, [])

  const closePoReceive = useCallback(() => {
    setPoReceiveModal({ open: false, po: null })
  }, [])

  const onPoAfterAction = useCallback(async () => {
    await fetchPurchaseOrders()
    await fetchWarehouseStock()
    await fetchWarehouseMovements()
    await fetchSmartRop()
    // „w drodze" maleje po przyjęciu — bez tego Stany/Zamawianie pokazywały starą ilość (zwiad #6)
    await fetchIncomingStock()
  }, [fetchPurchaseOrders, fetchWarehouseStock, fetchWarehouseMovements, fetchSmartRop, fetchIncomingStock])

  // ---------------------------------------------------------------------------
  // Other
  // ---------------------------------------------------------------------------

  const openComponentEditFromDashboard = useCallback(
    (component: WarehouseComponent) => {
      if (component.product_category === 'raw' || component.product_category == null) {
        setActiveWarehouseSubTab('Komponenty')
        setWarehouseEditRequestComponent(component)
      } else {
        setDoorComponentModal({ open: true, mode: 'edit', component })
      }
    },
    [setActiveWarehouseSubTab],
  )

  // ---------------------------------------------------------------------------
  // useEffect triggers
  // ---------------------------------------------------------------------------

  // Odśwież badge przy starcie (niezależnie od aktywnej zakładki)
  useEffect(() => {
    void fetchAlertsBadgeCount()
  }, [fetchAlertsBadgeCount])

  useEffect(() => {
    if (!isWarehouseTab) return
    void fetchWarehouseComponents()
  }, [isWarehouseTab, fetchWarehouseComponents])

  useEffect(() => {
    if (isWarehouseTab) {
      void fetchWarehouses()
    }
  }, [isWarehouseTab, fetchWarehouses])

  useEffect(() => {
    if (isWarehouseTab) {
      void fetchWarehouseStock()
    }
  }, [isWarehouseTab, fetchWarehouseStock])

  useEffect(() => {
    if (isWarehouseTab) {
      void fetchSmartRop()
    }
  }, [isWarehouseTab, fetchSmartRop])

  useEffect(() => {
    if (isWarehouseTab) {
      void fetchPurchaseOrders()
    }
  }, [isWarehouseTab, fetchPurchaseOrders])

  useEffect(() => {
    if (isWarehouseTab && activeWarehouseSubTab === 'Receptury') {
      void fetchWarehouseRecipes()
    }
  }, [isWarehouseTab, activeWarehouseSubTab, fetchWarehouseRecipes, showDeletedRecipes])

  useEffect(() => {
    if (isWarehouseTab) {
      void fetchWarehouseMovements()
    }
  }, [isWarehouseTab, fetchWarehouseMovements])

  useEffect(() => {
    if (isWarehouseTab && activeWarehouseSubTab === 'Przyjęcia') {
      void fetchPzGroups()
    }
  }, [isWarehouseTab, activeWarehouseSubTab, fetchPzGroups])

  useEffect(() => {
    if (isWarehouseTab && activeWarehouseSubTab === 'Przesunięcia') {
      void fetchMmGroups()
    }
  }, [isWarehouseTab, activeWarehouseSubTab, fetchMmGroups])

  useEffect(() => {
    if (isWarehouseTab && activeWarehouseSubTab === 'Komponenty') {
      void fetchWarehouseComponents()
    }
  }, [isWarehouseTab, activeWarehouseSubTab, fetchWarehouseComponents])

  // ---------------------------------------------------------------------------
  // Realtime — magazyn
  // ---------------------------------------------------------------------------

  useEffect(() => {
    if (!isWarehouseTab) return

    // DEBOUNCE: wydanie etapu to seria N UPDATE'ów stanów + N INSERT'ów ruchów,
    // a każde zdarzenie odpalało pełny refetch (stany + alerty). Zbieramy
    // zdarzenia i odświeżamy raz, 1,5 s po ostatnim.
    let stockTimer: ReturnType<typeof setTimeout> | null = null
    let movTimer: ReturnType<typeof setTimeout> | null = null
    const refreshStock = () => {
      if (stockTimer) clearTimeout(stockTimer)
      stockTimer = setTimeout(() => {
        void fetchWarehouseStock()
        void fetchAlertsBadgeCount()
      }, 1500)
    }
    const refreshMovements = () => {
      if (movTimer) clearTimeout(movTimer)
      movTimer = setTimeout(() => {
        void fetchWarehouseMovements()
        void fetchWarehouseStock()
        void fetchAlertsBadgeCount()
        if (activeWarehouseSubTab === 'Przyjęcia') void fetchPzGroups()
        if (activeWarehouseSubTab === 'Przesunięcia') void fetchMmGroups()
      }, 1500)
    }

    // warehouse_stock → odśwież stany + alerty
    const stockChannel = supabase
      .channel('warehouse:stock:realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'warehouse_stock' },
        refreshStock,
      )
      .subscribe()

    // warehouse_movements → odśwież ruchy + stany
    const movChannel = supabase
      .channel('warehouse:movements:realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'warehouse_movements' },
        refreshMovements,
      )
      .subscribe()

    // purchase_orders / purchase_order_items → odśwież zamówienia u dostawców (Tymek 24.11: Dorota nie widziała
    // na żywo zamówienia, które Tymek właśnie wygenerował — lista odświeżała się tylko przy wejściu w Magazyn)
    let poTimer: ReturnType<typeof setTimeout> | null = null
    const refreshPurchaseOrders = () => {
      if (poTimer) clearTimeout(poTimer)
      poTimer = setTimeout(() => {
        void fetchPurchaseOrders()
      }, 1500)
    }
    const poChannel = supabase
      .channel('warehouse:purchase-orders:realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'purchase_orders' }, refreshPurchaseOrders)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'purchase_order_items' }, refreshPurchaseOrders)
      .subscribe()

    return () => {
      if (stockTimer) clearTimeout(stockTimer)
      if (movTimer) clearTimeout(movTimer)
      if (poTimer) clearTimeout(poTimer)
      void supabase.removeChannel(stockChannel)
      void supabase.removeChannel(movChannel)
      void supabase.removeChannel(poChannel)
    }
  }, [
    isWarehouseTab,
    activeWarehouseSubTab,
    fetchWarehouseStock,
    fetchWarehouseMovements,
    fetchAlertsBadgeCount,
    fetchPzGroups,
    fetchMmGroups,
    fetchPurchaseOrders,
  ])

  ponowMagazyn.current = {
    komponenty: () => void fetchWarehouseComponents(),
    stany: () => void fetchWarehouseStock(),
    ruchy: () => void fetchWarehouseMovements(),
    pz: () => void fetchPzGroups(),
    mm: () => void fetchMmGroups(),
    zd: () => void fetchPurchaseOrders(),
    rezerwacje: () => void fetchStockReservations(),
  }

  // ---------------------------------------------------------------------------
  // Return
  // ---------------------------------------------------------------------------

  return {
    // State
    warehouseComponents,
    setWarehouseComponents,
    warehouseComponentsLoading,
    warehouseRecipes,
    warehouseRecipesLoading,
    showDeletedRecipes,
    setShowDeletedRecipes,
    warehouses,
    warehouseStock,
    warehouseStockLoading,
    warehouseMovements,
    warehouseMovementsLoading,
    pzGroups,
    pzGroupsLoading,
    pzFormOpen,
    setPzFormOpen,
    pzFormData,
    pzSaving,
    mmGroups,
    mmGroupsLoading,
    mmFormOpen,
    setMmFormOpen,
    mmFormData,
    mmSaving,
    monthlyConsumption,
    monthlyConsumptionMonths,
    monthlyConsumptionLoading,
    monthlyConsumptionRange,
    setMonthlyConsumptionRange,
    doorComponentModal,
    setDoorComponentModal,
    componentHistoryModal,
    docDetailsModal,
    recipeEditorOpen,
    setRecipeEditorOpen,
    recipeEditorMode,
    recipeFormData,
    recipeSaving,
    suppliers,
    suppliersLoading,
    supplierModal,
    setSupplierModal,
    shoppingList,
    shoppingListModalOpen,
    setShoppingListModalOpen,
    smartRopData,
    smartRopLoading,
    stockLevels,
    reorderProposals,
    setStockMinimums,
    purchaseOrders,
    purchaseOrderItems,
    purchaseOrdersLoading,
    poDetailsModal,
    poReceiveModal,
    companySettings,
    companySettingsLoading,
    warehouseEditRequestComponent,
    setWarehouseEditRequestComponent,
    ordersNeedingReview,
    erpErrors,
    setOrdersNeedingReview,
    reviewLoading,
    // Fetch functions
    fetchWarehouseComponents,
    fetchWarehouseRecipes,
    fetchWarehouses,
    fetchWarehouseStock,
    fetchWarehouseMovements,
    warehouseMovementsTruncated,
    loadMoreWarehouseMovements,
    fetchPzGroups,
    fetchMmGroups,
    fetchMonthlyConsumption,
    fetchSuppliers,
    fetchCompanySettings,
    fetchPurchaseOrders,
    fetchSmartRop,
    fetchOrdersNeedingReview: fetchOrdersNeedingReviewInternal,
    // Component CRUD
    handleCreateWarehouseComponent,
    handleUpdateWarehouseComponent,
    handleSetComponentWarehouses,
    handleCleanupOrphanStock,
    // Stock operations
    reserveStockForOrderWithToasts,
    cancelOrderReservations,
    incomingStock,
    incomingStockLoading,
    fetchIncomingStock,
    stockReservations,
    stockReservationsLoading,
    fetchStockReservations,
    releaseReservationById,
    syncWarehouseStockAfterOrderEdit,
    // Recipe operations
    handleDeleteRecipe,
    handleToggleRecipeActive,
    handleRestoreRecipe,
    handleOpenRecipeEditor,
    handleEditRecipe,
    handleRecipeFormChange,
    handleRecipeComponentChange,
    handleAddRecipeComponent,
    handleRemoveRecipeComponent,
    handleSaveRecipe,
    // Door component modals
    openAddDoorComponent,
    openEditDoorComponent,
    openComponentHistory,
    closeComponentHistory,
    // PZ
    handleOpenPzForm,
    handlePzFormChange,
    handlePzItemChange,
    handleAddPzItem,
    handleRemovePzItem,
    handleSavePz,
    handlePzPreview,
    handleCloseDocDetails,
    // MM
    handleOpenMmForm,
    handleMmFormChange,
    handleMmItemChange,
    handleAddMmItem,
    handleRemoveMmItem,
    handleSaveMm,
    handleMmPreview,
    // Supplier
    openCreateSupplier,
    openEditSupplier,
    closeSupplierModal,
    toggleSupplierActive,
    // Shopping list
    handleAddToShoppingList,
    handleRemoveFromShoppingList,
    handleUpdateShoppingListQuantity,
    handleClearShoppingList,
    // Purchase order modals
    openPoDetails,
    closePoDetails,
    openPoReceive,
    closePoReceive,
    onPoAfterAction,
    // Other
    openComponentEditFromDashboard,
  }
}
