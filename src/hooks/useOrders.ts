import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { supabase } from '../supabaseClient'
import { alertsBadgeThrottled, parseAlertsSummary } from '../lib/alertsBadge'
import { buildPartnerSyncPayload } from '../lib/linkedSync'
import { appConfirm } from '../lib/appDialogs'
import { mirrorStageKey } from '../lib/stageMirror'
import { DATE_FILTER_ALL, type DateRangeFilter } from '../lib/dateRange'
import { isStageDone, isStageNA, isStageSpecial } from '../lib/stageSpecial'
import { markLocalStageWrite } from '../lib/stageWrites'
import { fetchAllPages } from '../lib/fetchPaged'
import {
  EDITABLE_CATEGORIES,
  INITIAL_BASTION_ORDER_FORM,
  INITIAL_FORM_DATA,
  INITIAL_STA_ORDER_FORM,
  INITIAL_ST_ORDER_FORM,
  INITIAL_TECHNICZNE_ORDER_FORM,
  TABS,
} from '../constants'
import {
  applyDefaultConfigValues,
  calcExtensionDims,
  calcGlassDim,
  calcSidePanelHeight,
  calcTopLightWidth,
  createEmptyProductionStages,
  getGlassAllowance,
  getProfileWidth,
  isExtSideActive,
  isReleaseDateEmpty,
  isRushOrderSequence,
  isStaTitanLinked,
  isTitanBastionOrder,
  bastionFormToOrderFields,
  checkOrderQuantity,
  insertOrderWithNumberRetry,
  isUncertainWriteError,
  pickChangedFields,
  isStTitanSystemLabel,
  isTitanSystem,
  mergeOrderExtraFields,
  extraFieldsPoZapisie,
  isOrderFormDirty,
  omitKeys,
  orderToBastionForm,
  orderToLegacyForm,
  orderToStForm,
  orderToStaForm,
  orderToTechniczneForm,
  getOrderStageDefinitions,
  parseProductionStages,
  productionStagesFromLegacyStageFormFields,
  sanitizeOrderPayloadForDb,
  splitWxH,
  validateOrderForm,
} from '../utils'
import { isBotOrder } from '../utils/botOrder'
import { isOrderReleased, mozeAnulowacCalyZestawTitan, RELEASED_CANCEL_MSG, splitCancellableLegs, type ReleaseInfo } from '../lib/orderCancel'
import type {
  BastionOrderFormData,
  Company,
  ConfigOptionRecord,
  DeleteConfirmState,
  DimensionMap,
  GlassAllowance,
  InternalDoorItem,
  NewOrderFormData,
  Order,
  OrderNeedingReview,
  StaConfigRow,
  StaOrderFormData,
  StOrderFormData,
  SubTab,
  TechniczneOrderFormData,
  ToastVariant,
  WarehouseMovementRow,
} from '../types'
import type React from 'react'
import { zarejestrujNiezapisane } from '../lib/useUnsavedGuard'
import type { StockReleaseRow } from './useMyStation'
import { DRZWI_WEW_TYLKO_Z_OPTIMY, isOptimaClosed, isOrderCancelled, moznaEdytowacDrzwiWew } from '../lib/optimaRo'
import { bladZakladkiZapisu, komunikatKonfliktuEdycji, wykryjKonfliktEdycji } from '../lib/konfliktEdycji'
import { titanGroupId } from '../lib/titanGroup'
import { stanSwiezegoOdczytu } from '../lib/orderCancelled'
import { releaseErrorText, releaseFailureMessage } from '../lib/stockReleaseFailure'
import { reportStockReleaseFailure } from '../lib/stockReleaseFailureRpc'
import { ORDER_LIST_COLUMNS, brakKolumnyWLiscie, orderSelect } from '../lib/orderColumns'
import { oznaczPobranie } from '../lib/bledyPobrania'
import { getOrderProblem } from '../lib/orderProblem'
import { clearStationProblem, zapytajCoZrobiono } from '../lib/stationProblemRpc'

/** Dialog braków przy wydaniu z tabeli zamówień / oznaczeniu wydania */
export type StageReleaseShortageState = {
  kind: 'stage' | 'final'
  orderId: number
  stageKey: string
  orderNumber: string
  category: string
  shortages: StockReleaseRow[]
  /** kind='final': data wydania czekająca na potwierdzenie wymuszenia */
  pendingValue?: string | null
  /** kind='stage': inicjały wybrane kafelkiem (wspólny komputer) — nie gubić ich przy „mimo braku" */
  markInitials?: string
}

const emptyOrderMeta = {
  disting_sheet: '',
  sta_sheet: '',
  sta_ref: '',
  st_sheet: '',
  linked_order_id: null as number | null,
  defects: '',
  entered_by: '',
  configurator_value: null as number | null,
  info: '',
  airtable_id: '',
  label: '',
  electric_strike: '',
}

type CurrentUser = {
  id: string
  email: string
  initials: string
  full_name: string
  role: string
  department: string
}

type UseOrdersParams = {
  pushToast: (msg: string, variant: ToastVariant) => void
  touchSession: () => void
  activeTab: (typeof TABS)[number]
  isManager: boolean
  /** Aluminium: otwarcie szczegółów zlecenia (lupka / link z magazynu) — zamiast formularza */
  onOpenAluOrder?: (order: Order) => void
  currentUser: CurrentUser | null
  companies: Company[]
  // z useConfig:
  allConfigDefaults: ConfigOptionRecord[]
  bastionFrameOptions: ConfigOptionRecord[]
  dimensionMap: DimensionMap[]
  glassAllowances: GlassAllowance[]
  extensionProfileWidths: { category: string; profile_width_mm: number }[]
  // z useWarehouse:
  reserveStockForOrderWithToasts: (orderId: number) => Promise<void>
  syncWarehouseStockAfterOrderEdit: (orderId: number, oldOrder: Order, newData: Record<string, unknown>) => Promise<void>
  fetchOrdersNeedingReview: () => Promise<void>
  setOrdersNeedingReview: React.Dispatch<React.SetStateAction<OrderNeedingReview[]>>
  fetchWarehouseStock: () => Promise<void>
  fetchSmartRop: () => Promise<void>
  // z useCompanies:
  setShowCompanyDropdown: React.Dispatch<React.SetStateAction<boolean>>
  setHighlightedIndex: React.Dispatch<React.SetStateAction<number>>
  highlightedIndex: number
  // globalne:
  setDeleteConfirm: (v: DeleteConfirmState | null) => void
  setActiveTab: React.Dispatch<React.SetStateAction<(typeof TABS)[number]>>
  setActiveSubTab: React.Dispatch<React.SetStateAction<SubTab>>
}

/** Pozycje drzwi wewnętrznych z atrybutami komponentu (lista, szczegóły, otwarcie z ruchu magazynowego). */
const INT_DOOR_ITEMS_SELECT =
  '*, warehouse_components(name, product_category, door_model, door_size, door_direction, door_color, door_frame_type, door_frame_code, door_handle_shield, is_stocked)'

function mapIntDoorItemRow(row: Record<string, unknown>): InternalDoorItem {
  const wc = row.warehouse_components as
    | {
        name?: string | null
        product_category?: string | null
        door_model?: string | null
        door_size?: string | null
        door_direction?: string | null
        door_color?: string | null
        door_frame_type?: string | null
        door_frame_code?: string | null
        door_handle_shield?: string | null
        is_stocked?: boolean | null
      }
    | undefined
    | null
  return {
    ...(row as unknown as InternalDoorItem),
    component_name: wc?.name ?? null,
    component_category: wc?.product_category ?? null,
    component_door_model: wc?.door_model ?? null,
    component_door_size: wc?.door_size ?? null,
    component_door_direction: wc?.door_direction ?? null,
    component_door_color: wc?.door_color ?? null,
    component_door_frame_type: wc?.door_frame_type ?? null,
    component_door_frame_code: wc?.door_frame_code ?? null,
    component_door_handle_shield: wc?.door_handle_shield ?? null,
    component_is_stocked: wc ? wc.is_stocked !== false : null,
  } as InternalDoorItem
}

export function useOrders({
  pushToast,
  touchSession,
  onOpenAluOrder,
  activeTab,
  isManager,
  currentUser,
  companies,
  allConfigDefaults,
  bastionFrameOptions: _bastionFrameOptions,
  dimensionMap,
  glassAllowances,
  extensionProfileWidths,
  reserveStockForOrderWithToasts,
  syncWarehouseStockAfterOrderEdit,
  fetchOrdersNeedingReview,
  setOrdersNeedingReview: _setOrdersNeedingReview,
  fetchWarehouseStock,
  fetchSmartRop,
  setShowCompanyDropdown,
  setHighlightedIndex,
  highlightedIndex,
  setDeleteConfirm,
  setActiveTab,
  setActiveSubTab,
}: UseOrdersParams) {
  void _bastionFrameOptions
  void extensionProfileWidths
  void _setOrdersNeedingReview

  const [alertsBadgeCount, setAlertsBadgeCount] = useState(0)
  const [orders, setOrders] = useState<Order[]>([])
  // Najnowsza żądana kategoria — chroni fetchOrders przed race przy przełączaniu zakładek
  const latestFetchTabRef = useRef(activeTab)
  /** „Spróbuj ponownie” w tabeli (rejestr błędów pobierania) — zawsze najnowsze fetchOrders */
  const fetchOrdersRef = useRef<(() => Promise<void>) | null>(null)
  // Guard przeciw podwójnemu zapisowi zamówienia (double-click zanim isSaving zadziała)
  const isSavingRef = useRef(false)
  const [internalDoorItems, setInternalDoorItems] = useState<InternalDoorItem[]>([])
  const [linkedOrders, setLinkedOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [internalDoorOrderModal, setInternalDoorOrderModal] = useState<{
    open: boolean
    mode: 'create' | 'edit'
    order: Order | null
  }>({ open: false, mode: 'create', order: null })
  const [internalDoorDetailsModal, setInternalDoorDetailsModal] = useState<{
    open: boolean
    order: Order | null
  }>({ open: false, order: null })
  const [editingOrderId, setEditingOrderId] = useState<number | null>(null)
  const [editingOrderBaseline, setEditingOrderBaseline] = useState<Order | null>(null)
  const [orderFormOpenSnapshot, setOrderFormOpenSnapshotRaw] = useState<Record<string, unknown> | null>(null)
  // recenzent (runda 4, KRYTYCZNY): poprawki automatyczne (szerokość naświetla, wysokość dostawki, etykiety Bastion,
  // zakres ościeżnicy) trafiają do zrzutu z otwarcia (żeby nie pytać o „niezapisane”) — ale łatka „tylko zmienione
  // pola” (5753752) liczona z tego zrzutu uznawała je za „bez zmian” i NIE zapisywała. Osobny, nietknięty zrzut
  // z chwili otwarcia jest bazą łatki; zrzut z poprawkami służy tylko do pytania o niezapisane zmiany.
  const [zrzutDoLatki, setZrzutDoLatki] = useState<Record<string, unknown> | null>(null)
  const setOrderFormOpenSnapshot = useCallback((v: Record<string, unknown> | null) => {
    setOrderFormOpenSnapshotRaw(v)
    setZrzutDoLatki(v)
  }, [])
  const [isSaving, setIsSaving] = useState(false)
  const [formData, setFormData] = useState<NewOrderFormData>(INITIAL_FORM_DATA)
  const [staFormData, setStaFormData] = useState<StaOrderFormData>(INITIAL_STA_ORDER_FORM)
  const [stFormData, setStFormData] = useState<StOrderFormData>(INITIAL_ST_ORDER_FORM)
  const [bastionFormData, setBastionFormData] = useState<BastionOrderFormData>(INITIAL_BASTION_ORDER_FORM)
  const [techniczneFormData, setTechniczneFormData] = useState<TechniczneOrderFormData>(INITIAL_TECHNICZNE_ORDER_FORM)
  const [orderFormErrors, setOrderFormErrors] = useState<string[]>([])
  const [orderModalConfigRows, setOrderModalConfigRows] = useState<StaConfigRow[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedProductionDay, setSelectedProductionDay] = useState('Wszystkie dni')
  const [hideCompletedOrders, setHideCompletedOrdersState] = useState(true)
  // 26.11: z serwera ciągniemy tylko to, co lista i tak pokaże. Przy włączonym „Ukryj wydane” (domyślnie)
  // = zlecenia bez daty wydania (ok. 2,2 tys. zamiast 23,6 tys.; same RO drzwi wewnętrznych zamknięte
  // w Optimie to 11 tys. wierszy / 10 MB). Wydane dociągają się po odznaczeniu filtra.
  // Ref, nie domknięcie: fetchOrders woła też kanał realtime ze starym closure (deps [authUserId, activeTab]).
  const hideCompletedRef = useRef(hideCompletedOrders)
  hideCompletedRef.current = hideCompletedOrders
  // testy 27.11 (2. seria): ref ustawiamy od razu — efekt zmiany zakładki woła fetchOrders w tym samym przebiegu,
  // zanim render zaktualizuje ref (powrót „Ukryj wydane” po Ctrl+K ładował całą kategorię)
  const setHideCompletedOrders = useCallback((v: boolean) => {
    hideCompletedRef.current = v
    setHideCompletedOrdersState(v)
  }, [])
  const loadedOnlyOpenRef = useRef(true)
  const [showCancelledOrders, setShowCancelledOrders] = useState(false)
  const [sourceFilter, setSourceFilter] = useState<'all' | 'manual' | 'bot'>('all')
  // filtr dat zamówienia (presety: dziś / tydzień / miesiąc / zakres) — lib/dateRange
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>(DATE_FILTER_ALL)
  const [stageRevertTarget, setStageRevertTarget] = useState<{
    orderId: number
    stageKey: string
  } | null>(null)
  const [productionStageUpdating, setProductionStageUpdating] = useState<string | null>(null)
  const [releaseClearTarget, setReleaseClearTarget] = useState<{ orderId: number } | null>(null)
  const [releaseDateUpdating, setReleaseDateUpdating] = useState<number | null>(null)
  const [rushUpdatingOrderId, setRushUpdatingOrderId] = useState<number | null>(null)
  const [historyModal, setHistoryModal] = useState<{
    open: boolean
    orderId: number | null
    orderNumber: string | null
  }>({ open: false, orderId: null, orderNumber: null })

  const fetchAlertsBadgeCount = useCallback(async () => {
    if (!isManager) return
    // odpowiedź wspólna z useWarehouse i ważna 15 s (lib/alertsBadge) — patrz komentarz tam
    const count = await alertsBadgeThrottled(async (fresh) => {
      const { data, error } = await supabase.rpc('get_stock_alerts_summary', { p_fresh: fresh })
      if (error) {
        console.error(error)
        return null
      }
      return parseAlertsSummary(data)
    })
    if (count != null) setAlertsBadgeCount(count)
  }, [isManager])

  const submitOnEnterInInput = useCallback(
    (e: ReactKeyboardEvent<HTMLElement>, action: () => void) => {
      if (e.key !== 'Enter') return
      const target = e.target
      if (!(target instanceof HTMLInputElement)) return
      if (target.classList.contains('search-input')) return
      const inputType = target.type.toLowerCase()
      if (
        inputType !== 'text' &&
        inputType !== 'number' &&
        inputType !== 'email' &&
        inputType !== 'password'
      ) {
        return
      }
      e.preventDefault()
      action()
    },
    [],
  )

  const applyProductionStagesUpdate = useCallback(
    async (orderId: number, stageKey: string, stageValue: string) => {
      setProductionStageUpdating(String(orderId))
      markLocalStageWrite(orderId, stageKey)
      // wynik: {freed, restored} = rezerwacje etapu zwolnione przez „nie dotyczy" / przywrócone
      const { data, error } = await supabase.rpc('update_order_stage', {
        p_order_id: orderId,
        p_stage_key: stageKey,
        p_stage_value: stageValue,
      })
      if (error) {
        pushToast(`Wystąpił błąd: ${error.message}`, 'error')
        setProductionStageUpdating(null)
        return null
      }
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== orderId) return o
          const current = parseProductionStages(o.production_stages, o.category)
          return { ...o, production_stages: { ...current, [stageKey]: stageValue } }
        }),
      )
      setProductionStageUpdating(null)
      const d = (data ?? null) as { freed?: number; restored?: number } | null
      return { freed: Number(d?.freed ?? 0), restored: Number(d?.restored ?? 0) }
    },
    [pushToast],
  )

  const syncMirrorStagesToLinkedOrder = useCallback(
    async (sourceOrder: Order, stageKey: string, value: string) => {
      const linkedId = sourceOrder.linked_order_id
      if (linkedId == null) return

      // Jedno źródło prawdy mapowania mirrorów — lib/stageMirror (ta sama mapa
      // co Moje stanowisko i mobile; wcześniej wisiała tu własna kopia).
      const mirrorKey = mirrorStageKey(sourceOrder.category, stageKey)
      if (!mirrorKey) return

      markLocalStageWrite(linkedId, mirrorKey)
      const { error: upErr } = await supabase.rpc('update_order_stage', {
        p_order_id: linkedId,
        p_stage_key: mirrorKey,
        p_stage_value: value,
      })
      if (upErr) {
        pushToast(`Błąd synchronizacji etapu: ${upErr.message}`, 'error')
        return
      }
      const applyMirror = (o: Order) => {
        if (o.id !== linkedId) return o
        const current = parseProductionStages(o.production_stages, o.category)
        return { ...o, production_stages: { ...current, [mirrorKey]: value } }
      }
      setOrders((prev) => prev.map(applyMirror))
      setLinkedOrders((prev) => prev.map(applyMirror))
    },
    [pushToast],
  )

  // ── Fizyczne wydanie z magazynu (rezerwacje → WZ) ───────────────────
  // Wspólne dla: oznaczania etapu w tabeli i wydania końcowego zamówienia.
  // stageKey=null → release_remaining_for_order (wszystko co zostało).
  // Braki bez force → { shortage } (UI pokazuje dialog "Wydaj mimo braku").
  // Błąd RPC nie blokuje operacji — produkcja ważniejsza niż magazyn.
  // D41 (28.11): błąd → { status: 'ok', failed } — wołający PO udanym zapisie etapu / daty zgłasza
  // zlecenie do Weryfikacji (reportReleaseFailure) i pokazuje „etap zapisany, magazyn do sprawdzenia”.
  const runStockRelease = useCallback(
    async (
      orderId: number,
      stageKey: string | null,
      force: boolean,
    ): Promise<{ status: 'ok'; failed?: string } | { status: 'shortage'; shortages: StockReleaseRow[] }> => {
      try {
        const { data, error } = stageKey === null
          ? await supabase.rpc('release_remaining_for_order', {
              p_order_id: orderId,
              p_force: force,
            })
          : await supabase.rpc('release_stock_for_stage', {
              p_order_id: orderId,
              p_stage_key: stageKey,
              p_force: force,
            })
        if (error) {
          console.error('stock release error:', error)
          return { status: 'ok', failed: releaseErrorText(error) }
        }
        const rows = (data ?? []) as StockReleaseRow[]
        const shortages = rows.filter((r) => r.r_status === 'insufficient')
        if (shortages.length > 0) return { status: 'shortage', shortages }
        const released = rows.filter((r) => r.r_status === 'released').length
        const forced = rows.filter((r) => r.r_status === 'released' && r.r_shortage > 0).length
        if (forced > 0) {
          pushToast(
            `Wydano ${released} pozycji z magazynu — w tym ${forced} MIMO BRAKU (stan na minusie)`,
            'info',
          )
        } else if (released > 0) {
          pushToast(`Wydano z magazynu ${released} pozycji`, 'success')
        }
        return { status: 'ok' }
      } catch (err) {
        console.error('stock release error:', err)
        return { status: 'ok', failed: releaseErrorText(err) }
      }
    },
    [pushToast],
  )

  // D41: po zapisanym etapie / dacie wydania — wpis do Weryfikacji + komunikat
  const reportReleaseFailure = useCallback(
    async (orderId: number, stageKey: string | null, failed: string) => {
      const zgloszone = await reportStockReleaseFailure({
        orderId,
        kind: stageKey === null ? 'wydanie' : 'etap',
        stageKey,
        error: failed,
        source: stageKey === null ? 'komputer: wydanie' : 'komputer: tabela',
      })
      pushToast(releaseFailureMessage(zgloszone, stageKey === null ? 'wydanie' : 'etap', failed), 'error')
    },
    [pushToast],
  )

  const [stageReleaseShortage, setStageReleaseShortage] = useState<StageReleaseShortageState | null>(null)
  const cancelStageRelease = useCallback(() => setStageReleaseShortage(null), [])

  const applyReleaseDateCore = useCallback(
    async (orderId: number, value: string | null): Promise<boolean> => {
      setReleaseDateUpdating(orderId)
      // runda 4: anulowanego zlecenia nie wydajemy (wyczyszczenie daty — wolno)
      let zapytanie = supabase.from('orders').update({ release_date: value }).eq('id', orderId)
      if (value !== null) zapytanie = zapytanie.or('extra_fields->>cancelled.is.null,extra_fields->>cancelled.neq.true')
      const { data, error } = await zapytanie.select('id')
      if (error) {
        pushToast(`Wystąpił błąd: ${error.message}`, 'error')
        setReleaseDateUpdating(null)
        return false
      }
      // RLS odrzuca update bez błędu (0 wierszy) — bez tego UI pokazałby wydanie
      if (!data || data.length === 0) {
        pushToast('Nie zapisano daty wydania — zlecenie jest anulowane albo brak uprawnień (odśwież listę)', 'error')
        setReleaseDateUpdating(null)
        return false
      }
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? { ...o, release_date: value === null ? null : value } : o,
        ),
      )
      setReleaseDateUpdating(null)
      return true
    },
    [pushToast],
  )

  // Oznaczenie wydania = WZ na wszystkie pozostałe rezerwacje (catch-all,
  // także dla kategorii bez etapów). Czyszczenie daty niczego nie cofa.
  const applyReleaseDateUpdate = useCallback(
    async (orderId: number, value: string | null) => {
      // Najpierw uprawnienia: WZ (release_remaining_for_order) zdejmuje magazyn
      // ZANIM zapiszemy datę — nie-kierownikowi RLS odrzuci datę po fakcie
      if (!isManager) {
        pushToast('Wydanie zlecenia oznacza kierownik', 'error')
        return
      }
      const order = orders.find((o) => o.id === orderId)
      const marking =
        value != null && String(value).trim() !== '' &&
        (!order || isReleaseDateEmpty(order.release_date))
      let failed: string | undefined
      if (marking) {
        const rel = await runStockRelease(orderId, null, false)
        if (rel.status === 'shortage') {
          setStageReleaseShortage({
            kind: 'final',
            orderId,
            stageKey: '',
            orderNumber: String(order?.order_number ?? orderId),
            category: String(order?.category ?? ''),
            shortages: rel.shortages,
            pendingValue: value,
          })
          return
        }
        failed = rel.failed
      }
      const saved = await applyReleaseDateCore(orderId, value)
      if (saved && failed) await reportReleaseFailure(orderId, null, failed)
    },
    [isManager, pushToast, orders, runStockRelease, applyReleaseDateCore, reportReleaseFailure],
  )

  // Ręczny znacznik odbioru ościeżnicy na Marklowickiej (Disting Plus) — niezależny od etapów.
  // Kierownik (Paweł) klika sam, na wypadek błędów komunikacji. Trzymany w extra_fields.osc_received (inicjały).
  const toggleOscReceived = useCallback(
    async (order: Order) => {
      const id = order.id
      if (id == null) return
      const ef = (order.extra_fields as Record<string, unknown>) ?? {}
      const isSet = Boolean(ef.osc_received)
      const initials = (currentUser?.initials ?? '').trim() || 'T'
      // Merge po stronie bazy (RPC) — nie nadpisujemy całego extra_fields
      // lokalną kopią, żeby nie skasować zmian z innych stanowisk
      const { data: newExtra, error } = await supabase.rpc('merge_order_extra_fields', {
        p_order_id: id,
        p_patch: {
          osc_received: isSet ? '' : initials,
          osc_received_at: isSet ? '' : new Date().toISOString(),
        },
      })
      if (error) {
        pushToast(`Wystąpił błąd: ${error.message}`, 'error')
        return
      }
      setOrders((prev) =>
        prev.map((o) => (o.id === id ? { ...o, extra_fields: (newExtra as Order['extra_fields']) ?? o.extra_fields } : o)),
      )
    },
    [pushToast, currentUser?.initials],
  )

  const fetchNextOrderNumber = useCallback(
    async (category: string, opts: { silent?: boolean } = {}): Promise<string> => {
      touchSession()
      // RPC w SQL — bez limitu 1000 wierszy PostgREST (stary wariant liczył
      // MAX z obciętego tysiąca → duble numerów, np. STA 2388 x89)
      const { data, error } = await supabase.rpc('get_next_order_number', {
        p_category: category,
      })
      if (error || !data) {
        console.error(error)
        // testy 27.11 (runda 3): pole numeru jest tylko do odczytu — nie każemy wpisywać
        // ręcznie; zapis sam spróbuje pobrać numer jeszcze raz
        if (!opts.silent) {
          pushToast(
            `Nie udało się pobrać numeru zlecenia: ${error?.message ?? 'brak danych'}. Numer zostanie pobrany przy zapisie.`,
            'error',
          )
        }
        return ''
      }
      return String(data)
    },
    [pushToast, touchSession],
  )

  // id zlecenia otwartego w szczegółach — jego pozycje zostają przy odświeżaniu listy
  const intDoorDetailsIdRef = useRef<number | null>(null)

  const fetchInternalDoorItemsForVisibleOrders = useCallback(async (visibleOrders: Order[], opts: { onlyOpen?: boolean } = {}) => {
    // Zakładka Drzwi wewnętrzne (onlyOpen): RO zrealizowane / zamknięte w Optimie (tysiące z importu
    // całego roku) nie potrzebują pozycji na liście — dociągają się przy otwarciu szczegółów
    const orderIds = visibleOrders
      .filter((order) => !opts.onlyOpen || !isOptimaClosed(order))
      .map((order) => order.id)
      .filter((id): id is number => id !== undefined)
    const keepFor = intDoorDetailsIdRef.current
    if (orderIds.length === 0) {
      setInternalDoorItems((prev) => (keepFor == null ? [] : prev.filter((it) => it.order_id === keepFor)))
      return
    }
    // porcje po 150 id (długość URL) i każda porcja stronicowana (PostgREST ucina odpowiedź do 1000 wierszy)
    const CHUNK = 150
    const itemsData: Array<Record<string, unknown>> = []
    let itemsError: { message: string } | null = null
    for (let i = 0; i < orderIds.length && !itemsError; i += CHUNK) {
      const ids = orderIds.slice(i, i + CHUNK)
      const res = await fetchAllPages<Record<string, unknown>>((from, to) =>
        supabase
          .from('order_internal_door_items')
          .select(INT_DOOR_ITEMS_SELECT)
          .in('order_id', ids)
          .order('id')
          .range(from, to),
      )
      itemsData.push(...res.data)
      itemsError = res.error
    }
    if (itemsError) {
      console.error(itemsError)
      setInternalDoorItems([])
      return
    }
    const mapped = itemsData.map(mapIntDoorItemRow)
    const fetched = new Set(orderIds)
    setInternalDoorItems((prev) => (keepFor != null && !fetched.has(keepFor) ? [...mapped, ...prev.filter((it) => it.order_id === keepFor)] : mapped))
  }, [])

  /** Pozycje jednego zlecenia (szczegóły RO zamkniętego w Optimie — lista ich nie ładuje). */
  const ensureInternalDoorItems = useCallback(async (orderId: number) => {
    const { data, error } = await supabase.from('order_internal_door_items').select(INT_DOOR_ITEMS_SELECT).eq('order_id', orderId).order('id')
    if (error) {
      console.error('[drzwi wewnętrzne] pozycje zlecenia', orderId, error)
      return
    }
    const mapped = ((data ?? []) as Array<Record<string, unknown>>).map(mapIntDoorItemRow)
    setInternalDoorItems((prev) => [...prev.filter((it) => it.order_id !== orderId), ...mapped])
  }, [])

  /**
   * Pozycje WSKAZANYCH zleceń (realtime: import z Optimy podmienił pozycje zlecenia).
   * 26.11: dotąd każde zdarzenie na orders ściągało pozycje całej listy (3,3 tys. wierszy
   * w 5 porcjach, na każdym otwartym komputerze) — teraz tylko zmienione zlecenia.
   */
  const refreshInternalDoorItems = useCallback(async (orderIds: number[]) => {
    const ids = [...new Set(orderIds)].filter((n) => Number.isFinite(n))
    if (ids.length === 0) return
    const CHUNK = 150
    const rows: Array<Record<string, unknown>> = []
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK)
      const res = await fetchAllPages<Record<string, unknown>>((from, to) =>
        supabase.from('order_internal_door_items').select(INT_DOOR_ITEMS_SELECT).in('order_id', chunk).order('id').range(from, to),
      )
      if (res.error) {
        console.error('[drzwi wewnętrzne] pozycje zleceń (realtime)', res.error)
        return
      }
      rows.push(...res.data)
    }
    const mapped = rows.map(mapIntDoorItemRow)
    const changed = new Set(ids)
    setInternalDoorItems((prev) => [...prev.filter((it) => !changed.has(it.order_id)), ...mapped])
  }, [])

  const fetchOrders = useCallback(async () => {
    touchSession()
    setLoading(true)
    // Snapshot kategorii — chroni przed race przy szybkim przełączaniu zakładek
    const fetchTab = activeTab
    latestFetchTabRef.current = fetchTab
    // Sortowanie: data malejąco, potem numer zlecenia malejąco (numerycznie)
    const sortOrders = (arr: Order[]) =>
      [...arr].sort((a, b) => {
        const dateA = a.order_date ?? ''
        const dateB = b.order_date ?? ''
        if (dateA !== dateB) return dateB.localeCompare(dateA)
        const numA = parseInt(String(a.order_number ?? '0'), 10) || 0
        const numB = parseInt(String(b.order_number ?? '0'), 10) || 0
        return numB - numA
      })

    // Progresywne ładowanie — pierwsza partia pokazuje się od razu i wyłącza
    // spinner; kolejne dochodzą w tle (szybciej odczuwalnie na słabym necie).
    // Domyślnie tylko otwarte (release_date IS NULL, indeks idx_orders_open) — patrz hideCompletedRef.
    const onlyOpen = hideCompletedRef.current
    loadedOnlyOpenRef.current = onlyOpen
    const allOrders: Order[] = []
    let from = 0
    const PAGE = 1000 // maksimum PostgREST — otwarte zlecenia kategorii mieszczą się w 1 porcji
    let fetchError = null
    let firstPaint = true
    // D48: lista kolumn zamiast * (bez starych, nieczytanych pól); przy 42703 ponowienie z *
    const pobierzPorcje = (od: number) => {
      let pageQuery = supabase.from('orders').select(orderSelect(ORDER_LIST_COLUMNS)).eq('category', fetchTab)
      if (onlyOpen) pageQuery = pageQuery.is('release_date', null)
      return pageQuery.order('id', { ascending: false }).range(od, od + PAGE - 1)
    }
    for (;;) {
      let { data, error: pageError } = await pobierzPorcje(from)
      if (pageError && brakKolumnyWLiscie(pageError)) ({ data, error: pageError } = await pobierzPorcje(from))
      if (pageError) { fetchError = pageError; break }
      if (!data || data.length === 0) break
      allOrders.push(...(data as unknown as Order[]))
      // Jeśli user przełączył kategorię w trakcie — porzuć (nie nadpisuj)
      if (latestFetchTabRef.current !== fetchTab) return
      // Pokaż to co już mamy (po pierwszej partii zdejmij spinner)
      setOrders(sortOrders(allOrders))
      if (firstPaint) { setLoading(false); firstPaint = false }
      if (data.length < PAGE) break
      from += PAGE
    }
    if (latestFetchTabRef.current !== fetchTab) return
    const error = fetchError
    const ordersData = allOrders
    // audyt UX #9: błąd widać w tabeli (DataTable zrodlo="zlecenia") z „Spróbuj ponownie”, nie tylko w toaście
    oznaczPobranie('zlecenia', error, () => { void fetchOrdersRef.current?.() })
    if (error) {
      console.error(error)
      pushToast(`Nie udało się wczytać zamówień: ${error.message}`, 'error')
      // lista z poprzedniej kategorii nie może udawać tej, której nie wczytano
      if (allOrders.length === 0) setOrders((prev) => (prev.length > 0 && prev[0].category !== fetchTab ? [] : prev))
      setLoading(false)
    } else {
      const loaded = sortOrders(ordersData as Order[])
      setOrders(loaded)

      if (activeTab === 'DrzwiWewnetrzne') {
        await fetchInternalDoorItemsForVisibleOrders(loaded, { onlyOpen: true })
      } else {
        // 11.12 (U4): szczegóły DW otwarte z szukania na innej zakładce — ich pozycje zostają
        const keepFor = intDoorDetailsIdRef.current
        setInternalDoorItems((prev) => (keepFor == null ? [] : prev.filter((it) => it.order_id === keepFor)))
      }

      if (activeTab === 'STA') {
        const linkedIds = loaded
          .map((o) => o.linked_order_id)
          .filter((id): id is number => id != null)
        if (linkedIds.length > 0) {
          // runda 6 (wydajność): porcje po 150 — przy ok. 1000+ powiązanych adres zapytania przekroczyłby limit (414)
          const linkedData: Order[] = []
          for (let i = 0; i < linkedIds.length; i += 150) {
            const czesc = linkedIds.slice(i, i + 150)
            const pobierz = () => supabase.from('orders').select(orderSelect(ORDER_LIST_COLUMNS)).in('id', czesc)
            let res = await pobierz()
            if (res.error && brakKolumnyWLiscie(res.error)) res = await pobierz()
            linkedData.push(...((res.data || []) as unknown as Order[]))
          }
          setLinkedOrders(linkedData)
        } else {
          setLinkedOrders([])
        }
      } else if (activeTab === 'Bastion') {
        // Titan: Bastion potrzebuje statusu rodzeństwa — STA (skrzydło, id = titan_group)
        // oraz ST (ościeżnica, linked_order_id = titan_group). Czytamy ich wydanie.
        const groupIds = Array.from(
          new Set(
            loaded
              .map((o) => Number((o.extra_fields as Record<string, unknown> | null)?.titan_group))
              .filter((n) => Number.isFinite(n) && n > 0),
          ),
        )
        if (groupIds.length > 0) {
          // runda 6 (wydajność): porcje po 150 (limit długości adresu)
          const rodzenstwo: Order[] = []
          for (let i = 0; i < groupIds.length; i += 150) {
            const czesc = groupIds.slice(i, i + 150)
            const [staRes, stRes] = await Promise.all([
              supabase.from('orders').select('id, order_number, category, release_date, extra_fields').in('id', czesc),
              supabase.from('orders').select('id, order_number, category, release_date, linked_order_id, extra_fields').in('linked_order_id', czesc).eq('category', 'ST'),
            ])
            rodzenstwo.push(...((staRes.data || []) as Order[]), ...((stRes.data || []) as Order[]))
          }
          setLinkedOrders(rodzenstwo)
        } else {
          setLinkedOrders([])
        }
      } else {
        setLinkedOrders([])
      }
    }
    setLoading(false)
  }, [activeTab, fetchInternalDoorItemsForVisibleOrders, touchSession, pushToast])
  fetchOrdersRef.current = fetchOrders

  // Odznaczenie „Ukryj wydane” przy liście załadowanej tylko z otwartych — dociągnij całość.
  // Zaznaczenie z powrotem niczego nie ładuje (filtr w przeglądarce chowa wydane jak dotąd).
  useEffect(() => {
    if (!hideCompletedOrders && loadedOnlyOpenRef.current) void fetchOrders()
  }, [hideCompletedOrders, fetchOrders])

  const markProductionStageWithProfileInitials = useCallback(
    async (orderId: number, stageKey: string, opts?: { initials?: string }) => {
      // opts.initials = osoba wybrana kafelkiem „Kto zrobił?" (wspólny komputer
      // stanowiska); bez wyboru — inicjały zalogowanego
      const initials = (opts?.initials ?? currentUser?.initials ?? '').trim()
      if (!initials) {
        pushToast('Twoje konto nie ma inicjałów — zgłoś to kierownikowi.', 'error')
        return
      }
      const order = orders.find((o) => o.id === orderId)
      if (!order) return

      // Blokada wiersza OD RAZU (nie dopiero po wydaniu z magazynu) — dwuklik
      // w komórkę wołał release_stock_for_stage dwa razy
      setProductionStageUpdating(String(orderId))
      try {
        // Oznaczenie etapu w TABELI wydaje z magazynu tak samo jak Moje stanowisko
        // (tylko przejście pusty → zrobione; mirrory NIE wydają — robota fizycznie
        // dzieje się na zamówieniu źródłowym).
        const current = parseProductionStages(order.production_stages, order.category)
        const wasEmpty = !isStageDone(current[stageKey])
        let failed: string | undefined
        if (wasEmpty) {
          const rel = await runStockRelease(orderId, stageKey, false)
          if (rel.status === 'shortage') {
            setStageReleaseShortage({
              kind: 'stage',
              orderId,
              stageKey,
              orderNumber: String(order.order_number ?? orderId),
              category: order.category,
              shortages: rel.shortages,
              markInitials: initials,
            })
            return
          }
          failed = rel.failed
        }

        const saved = await applyProductionStagesUpdate(orderId, stageKey, initials)
        await syncMirrorStagesToLinkedOrder(order, stageKey, initials)
        if (saved && failed) await reportReleaseFailure(orderId, stageKey, failed)
        // Pracownik hali patrzy na tabelę, nie na róg ekranu — krótkie „zapisano"
        // z numerem i inicjałami (kierownik ma zieloną komórkę i tyle)
        if (!isManager) {
          const def = getOrderStageDefinitions(order.category).find((d) => d.key === stageKey)
          pushToast(`Zapisano: ${order.order_number ?? orderId} · ${def?.header ?? stageKey} · ${initials}`, 'success')
        }
      } finally {
        setProductionStageUpdating(null)
      }
    },
    [currentUser?.initials, isManager, orders, applyProductionStagesUpdate, syncMirrorStagesToLinkedOrder, pushToast, runStockRelease, reportReleaseFailure],
  )

  // Stan specjalny etapu (kierownik, menu na komórce): '#ND' nie dotyczy,
  // '#WS:powód' wstrzymane, '' = zdjęcie stanu. Bez wydania z magazynu (nikt nic
  // nie robi), z lustrem na partnera pary — żeby Disting Plus widział to samo.
  const setProductionStageSpecial = useCallback(
    async (orderId: number, stageKey: string, value: string) => {
      const order = orders.find((o) => o.id === orderId)
      if (!order) return
      const current = String(parseProductionStages(order.production_stages, order.category)[stageKey] ?? '').trim()
      if (current !== '' && !isStageSpecial(current) && value !== '') {
        pushToast(`Etap ma już wpis „${current}" — najpierw cofnij etap, potem ustaw stan.`, 'error')
        return
      }
      const res = await applyProductionStagesUpdate(orderId, stageKey, value)
      if (!res) return
      await syncMirrorStagesToLinkedOrder(order, stageKey, value)
      const def = getOrderStageDefinitions(order.category).find((d) => d.key === stageKey)
      const what = `${order.order_number ?? orderId} · ${def?.header ?? stageKey}`
      // „nie dotyczy" zwalnia rezerwację części na ten etap; zdjęcie — przywraca
      const stock =
        res.freed > 0 ? ` — zwolniono rezerwację (${res.freed} poz.)` : res.restored > 0 ? ` — przywrócono rezerwację (${res.restored} poz.)` : ''
      pushToast(
        (value === '' ? `${what}: etap wrócił do pustego` : isStageNA(value) ? `${what}: nie dotyczy` : `${what}: wstrzymane`) + stock,
        'success',
      )
      if (res.freed > 0 || res.restored > 0) await fetchWarehouseStock()
    },
    [orders, applyProductionStagesUpdate, syncMirrorStagesToLinkedOrder, pushToast, fetchWarehouseStock],
  )

  // "Wydaj mimo braku" z dialogu braków (tabela zamówień / oznaczenie wydania)
  const confirmStageReleaseForce = useCallback(async () => {
    const t = stageReleaseShortage
    if (!t) return
    setStageReleaseShortage(null)
    const rel = await runStockRelease(t.orderId, t.kind === 'stage' ? t.stageKey : null, true)
    const failed = rel.status === 'ok' ? rel.failed : undefined
    if (t.kind === 'stage') {
      const order = orders.find((o) => o.id === t.orderId)
      const initials = (t.markInitials ?? currentUser?.initials ?? '').trim() || 'X'
      const saved = await applyProductionStagesUpdate(t.orderId, t.stageKey, initials)
      if (order) await syncMirrorStagesToLinkedOrder(order, t.stageKey, initials)
      if (saved && failed) await reportReleaseFailure(t.orderId, t.stageKey, failed)
    } else {
      const saved = await applyReleaseDateCore(t.orderId, t.pendingValue ?? null)
      if (saved && failed) await reportReleaseFailure(t.orderId, null, failed)
    }
  }, [
    stageReleaseShortage,
    orders,
    currentUser?.initials,
    runStockRelease,
    applyProductionStagesUpdate,
    syncMirrorStagesToLinkedOrder,
    applyReleaseDateCore,
    reportReleaseFailure,
  ])

  const handleFormChange = (field: keyof NewOrderFormData, value: string) => {
    if (field === 'quantity') {
      setFormData((prev) => ({ ...prev, quantity: Number(value) || 1 }))
      return
    }
    setFormData((prev) => ({ ...prev, [field]: value }))
  }

  const handleCompanySelect = (item: Company) => {
    setHighlightedIndex(-1)
    setFormData((prev) => ({
      ...prev,
      company: item.name,
      production_day: item.production_day || prev.production_day,
    }))
    setShowCompanyDropdown(false)
  }

  const handleStaCompanySelect = (item: Company) => {
    setHighlightedIndex(-1)
    setOrderFormErrors((prev) => prev.filter((e) => e !== 'company'))
    setStaFormData((prev) => ({
      ...prev,
      company: item.name,
      production_day: item.production_day || prev.production_day,
    }))
    setShowCompanyDropdown(false)
  }

  const handleStaFormChange = <K extends keyof StaOrderFormData>(field: K, value: StaOrderFormData[K]) => {
    setStaFormData((prev) => ({ ...prev, [field]: value }))
  }

  const handleStFormChange = <K extends keyof StOrderFormData>(field: K, value: StOrderFormData[K]) => {
    setStFormData((prev) => ({ ...prev, [field]: value }))
  }

  const handleBastionFormChange = <K extends keyof BastionOrderFormData>(
    field: K,
    value: BastionOrderFormData[K],
  ) => {
    setBastionFormData((prev) => ({ ...prev, [field]: value }))
  }

  // AUTOMATYCZNE poprawki formularza (szerokość naświetla / wysokość dostawki z
  // wymiarów, czyszczenie szkleń bez wymiarów, ilość etykiet Bastionu ze słownika,
  // zakres ościeżnicy) to nie zmiana użytkownika — idą też do zrzutu z otwarcia,
  // inaczej zamknięcie BEZ zmian zawsze pytało o „niezapisane dane”.
  const autoPatchStaForm = useCallback((patch: Partial<StaOrderFormData>) => {
    setStaFormData((prev) => ({ ...prev, ...patch }))
    setOrderFormOpenSnapshotRaw((s) => (s ? { ...s, ...patch } : s))
  }, [])
  const autoPatchBastionForm = useCallback((patch: Partial<BastionOrderFormData>) => {
    setBastionFormData((prev) => ({ ...prev, ...patch }))
    setOrderFormOpenSnapshotRaw((s) => (s ? { ...s, ...patch } : s))
  }, [])

  const handleStCompanySelect = (item: Company) => {
    setHighlightedIndex(-1)
    setOrderFormErrors((prev) => prev.filter((e) => e !== 'company'))
    setStFormData((prev) => ({
      ...prev,
      company: item.name,
      production_day: item.production_day || prev.production_day,
    }))
    setShowCompanyDropdown(false)
  }

  const handleBastionCompanySelect = (item: Company) => {
    setHighlightedIndex(-1)
    setOrderFormErrors((prev) => prev.filter((e) => e !== 'company'))
    setBastionFormData((prev) => ({
      ...prev,
      company: item.name,
      production_day: item.production_day || prev.production_day,
    }))
    setShowCompanyDropdown(false)
  }

  const handleTechniczneFormChange = <K extends keyof TechniczneOrderFormData>(
    field: K,
    value: TechniczneOrderFormData[K],
  ) => {
    setTechniczneFormData((prev) => ({ ...prev, [field]: value }))
  }

  const handleTechniczneCompanySelect = (item: Company) => {
    setHighlightedIndex(-1)
    setOrderFormErrors((prev) => prev.filter((e) => e !== 'company'))
    setTechniczneFormData((prev) => ({
      ...prev,
      company: item.name,
      production_day: item.production_day || prev.production_day,
    }))
    setShowCompanyDropdown(false)
  }

  const handleCompanyAutocompleteKeyDown = useCallback(
    (suggestions: Company[], onSelect: (item: Company) => void) =>
      (e: ReactKeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'ArrowDown') {
          if (suggestions.length === 0) return
          e.preventDefault()
          setHighlightedIndex((prev) => Math.min(prev + 1, suggestions.length - 1))
          return
        }
        if (e.key === 'ArrowUp') {
          if (suggestions.length === 0) return
          e.preventDefault()
          setHighlightedIndex((prev) => Math.max(prev - 1, -1))
          return
        }
        if (e.key === 'Escape') {
          setShowCompanyDropdown(false)
          setHighlightedIndex(-1)
          return
        }
        if (e.key === 'Enter') {
          // Zawsze zatrzymaj Enter w polu firmy — nie pozwól na przedwczesny zapis formularza
          e.preventDefault()
          e.stopPropagation()
          if (suggestions.length === 0) return
          const pickIndex =
            highlightedIndex >= 0 ? Math.min(highlightedIndex, suggestions.length - 1) : 0
          onSelect(suggestions[pickIndex])
          setHighlightedIndex(-1)
        }
      },
    [highlightedIndex, setHighlightedIndex, setShowCompanyDropdown],
  )

  const filteredCompanies = (() => {
    const query = formData.company.trim().toLowerCase()
    if (query.length < 2) return []
    return companies.filter((item) => item.name.toLowerCase().includes(query)).slice(0, 10)
  })()

  const filteredStaCompanies = (() => {
    const query = staFormData.company.trim().toLowerCase()
    if (query.length < 2) return []
    return companies.filter((item) => item.name.toLowerCase().includes(query)).slice(0, 10)
  })()

  const filteredStCompanies = (() => {
    const query = stFormData.company.trim().toLowerCase()
    if (query.length < 2) return []
    return companies.filter((item) => item.name.toLowerCase().includes(query)).slice(0, 10)
  })()

  const filteredBastionCompanies = (() => {
    const query = bastionFormData.company.trim().toLowerCase()
    if (query.length < 2) return []
    return companies.filter((item) => item.name.toLowerCase().includes(query)).slice(0, 10)
  })()

  const filteredTechniczneCompanies = (() => {
    const query = techniczneFormData.company.trim().toLowerCase()
    if (query.length < 2) return []
    return companies.filter((item) => item.name.toLowerCase().includes(query)).slice(0, 10)
  })()

  const sendGlassOrderWebhook = useCallback(
    async (order: Order) => {
      // Webhook idzie do szklarza PRZED stemplem daty — nie-kierownikowi RLS
      // odrzuciłby stempel po cichu i szyba wróciłaby jako „niezamówiona”
      if (!isManager) {
        pushToast('Szyby zamawia kierownik', 'error')
        return
      }
      const topAllowance = getGlassAllowance(glassAllowances, order.category, 'top_light')
      const sideAllowance = getGlassAllowance(glassAllowances, order.category, 'side_panel')
      const top = splitWxH(order.top_light)
      const sideA = splitWxH(order.side_panel_a || order.side_panel)
      const sideB = splitWxH(order.side_panel_b || '')
      const topGlassDim = calcGlassDim(
        Number(top.w) || 0,
        Number(top.h) || 0,
        topAllowance.w,
        topAllowance.h,
      )
      const sideAGlassDim = calcGlassDim(
        Number(sideA.w) || 0,
        Number(sideA.h) || 0,
        sideAllowance.w,
        sideAllowance.h,
      )
      const sideBGlassDim = calcGlassDim(
        Number(sideB.w) || 0,
        Number(sideB.h) || 0,
        sideAllowance.w,
        sideAllowance.h,
      )
      if (order.id === undefined) {
        pushToast('Błąd: brak identyfikatora zamówienia', 'error')
        return
      }

      const payload = {
        order_number: order.order_number,
        company: order.company,
        production_day: order.production_day,
        system: order.system,
        model: order.model,
        wing_color: order.wing_color,
        frame_color: order.frame_color,
        threshold_color: order.threshold_color,
        width: order.width,
        direction: order.direction,
        height: order.height,
        opening: order.opening,
        glazing: order.glazing,
        decorative_panel: order.decorative_panel,
        top_light: order.top_light,
        top_light_glazing: order.top_light_glazing,
        // Obliczone wymiary szyb z naddatkami (do zamówienia u dostawcy szkła)
        top_light_glass_dim: topGlassDim,
        side_panel_a_glass_dim: sideAGlassDim,
        side_panel_b_glass_dim: sideBGlassDim,
        side_panel_a: order.side_panel_a || order.side_panel,
        side_panel_b: order.side_panel_b,
        side_panel_a_glazing: order.side_panel_a_glazing || order.side_panel_glazing,
        side_panel_b_glazing: order.side_panel_b_glazing,
        peephole: order.peephole,
        hardware: order.hardware,
        handle: order.handle,
        electric_strike: order.electric_strike,
        oslonki: order.oslonki,
        samozamykacz: order.samozamykacz,
        okapnik: order.okapnik,
        quantity: order.quantity,
        notes: order.notes,
        client_order_number: order.client_order_number,
      }

      // runda 10 (tester równoczesnej pracy): druga osoba / druga zakładka pary klikała „Zamów” zanim doszło
      // odświeżenie na żywo i szklarz dostawał dubel — przed wysyłką sprawdzamy datę w bazie
      const { data: swiezy, error: swiezyErr } = await supabase
        .from('orders')
        .select('glass_order_date')
        .eq('id', order.id)
        .maybeSingle()
      if (swiezyErr) {
        pushToast(`Nie wysłano zamówienia szyby — nie udało się sprawdzić zlecenia: ${swiezyErr.message}`, 'error')
        return
      }
      if (swiezy?.glass_order_date) {
        pushToast(`Szyba do zlecenia ${order.order_number ?? ''} jest już zamówiona (${swiezy.glass_order_date}) — nie wysłano drugi raz`, 'error')
        void fetchOrders()
        return
      }

      try {
        // Webhook Make idzie przez edge function glass-order-webhook — URL
        // webhooka nie siedzi już w kliencie, a wysyłka wymaga zalogowania.
        // Timeout 15 s obejmuje bramkę + 10 s, które funkcja daje Make'owi.
        const invokePromise = supabase.functions.invoke('glass-order-webhook', { body: payload })
        const { data: fnData, error: fnError } = await Promise.race([
          invokePromise,
          new Promise<{ data: null; error: Error }>((resolve) =>
            setTimeout(() => resolve({ data: null, error: new Error('AbortError-timeout') }), 15000),
          ),
        ])
        const response = {
          ok: !fnError && (fnData as { ok?: boolean } | null)?.ok === true,
        }
        if (fnError && String(fnError.message ?? fnError).includes('AbortError-timeout')) {
          throw Object.assign(new Error('timeout'), { name: 'AbortError' })
        }
        if (response.ok) {
          const today = new Date().toLocaleDateString('sv-SE') // lokalna data
          const { data: stampRows, error: stampErr, status: stampStatus } = await supabase
            .from('orders')
            .update({ glass_order_date: today })
            .eq('id', order.id)
            .is('glass_order_date', null)
            .select('id')
          if (stampErr && isUncertainWriteError(stampErr, stampStatus)) {
            // testy 27.11 (runda 3): brak odpowiedzi ≠ porażka — data mogła się zapisać
            pushToast(
              'Szyba zamówiona u szklarza, ale serwer nie potwierdził zapisu daty — NIE wiadomo, czy się zapisała. Nie zamawiaj ponownie: lista się odświeży, sprawdź datę.',
              'error',
            )
            void fetchOrders()
          } else if (stampErr || !stampRows || stampRows.length === 0) {
            // Webhook POSZEDŁ — bez daty w bazie zamówienie wróci jako
            // "niezamówione" i grozi podwójnym zamówieniem u szklarza
            pushToast(
              `UWAGA: szyba zamówiona u szklarza, ale NIE zapisała się data zamówienia (${stampErr?.message ?? 'brak uprawnień albo już oznaczone'}). Nie zamawiaj ponownie — uzupełnij datę po odświeżeniu.`,
              'error',
            )
          }
          // Disting Plus: para dzieli te same naświetla/dostawki — stemplujemy
          // też partnera, żeby ta sama szyba nie wyszła drugi raz z drugiej zakładki
          let partnerBezDaty = false
          if (order.linked_order_id != null) {
            const { error: linkStampErr } = await supabase
              .from('orders')
              .update({ glass_order_date: today })
              .eq('id', order.linked_order_id)
              .is('glass_order_date', null)
            // runda 6 (tester błędów): błąd był tylko w konsoli, a partner lokalnie wyglądał na „zamówiony” —
            // po odświeżeniu druga zakładka pokazywała szybę jako niezamówioną (ryzyko drugiego zamówienia)
            if (linkStampErr) {
              console.error('glass_order_date (partner):', linkStampErr)
              partnerBezDaty = true
            }
          }
          setOrders((prev) =>
            prev.map((o) =>
              o.id === order.id || (!partnerBezDaty && order.linked_order_id != null && o.id === order.linked_order_id)
                ? { ...o, glass_order_date: today }
                : o,
            ),
          )
          if (partnerBezDaty) pushToast('Zamówienie szyby wysłane — UWAGA: nie zapisano daty zamówienia u zlecenia powiązanego (Disting Plus); NIE zamawiaj szyby drugi raz z tamtej zakładki, odśwież listę', 'error')
          else pushToast('Zamówienie szyby wysłane', 'success')
        } else {
          pushToast('Błąd wysyłania zamówienia szyby', 'error')
        }
      } catch (error) {
        console.error(error)
        const isTimeout = error instanceof Error && error.name === 'AbortError'
        // Po timeoucie NIE wiadomo, czy Make przyjął zamówienie (serwer mógł wysłać po
        // porzuceniu czekania) — ponowna wysyłka groziłaby drugą szybą u szklarza
        pushToast(
          isTimeout
            ? 'Brak odpowiedzi z Make.com w 15 s — NIE wiadomo, czy zamówienie doszło. Sprawdź u szklarza / w Make, zanim wyślesz ponownie.'
            : 'Błąd połączenia z Make.com — zamówienie szyby NIE zostało wysłane',
          'error',
        )
      }
    },
    [isManager, pushToast, glassAllowances, fetchOrders],
  )

  // Stempel „szyba zamówiona” BEZ webhooka — po zbiorczym PDF dla szklarza
  // (PDF jest zamówieniem; webhook per zamówienie zamawiałby drugi raz).
  // Jeden UPDATE na wszystkie zamówienia + partnerów Disting Plus.
  // testy 27.11 (runda 3): zwraca id rekordów, którym data faktycznie się zapisała
  // (PDF powstaje tylko z nich, nie z całego zaznaczenia). Brak odpowiedzi serwera
  // (504/timeout/zerwane połączenie) = „nie wiadomo, czy się zapisało” — odświeżamy
  // listę zamiast zachęcać do drugiego kliknięcia (podwójne zamówienie u szklarza).
  const stampGlassOrdered = useCallback(
    async (toStamp: Order[]): Promise<number[]> => {
      const ids = new Set<number>()
      for (const o of toStamp) {
        if (o.id !== undefined) ids.add(o.id)
        if (o.linked_order_id != null) ids.add(o.linked_order_id)
      }
      if (ids.size === 0) return []
      const today = new Date().toLocaleDateString('sv-SE') // lokalna data (UTC dawało wczoraj po północy)
      const { data, error, status } = await supabase
        .from('orders')
        .update({ glass_order_date: today })
        .in('id', Array.from(ids))
        .is('glass_order_date', null)
        .select('id')
      if (error) {
        if (isUncertainWriteError(error, status)) {
          pushToast(
            'Serwer nie odpowiedział — NIE wiadomo, czy data zamówienia szyb się zapisała. PDF NIE został wygenerowany. Lista się odświeży: sprawdź kolumnę daty, zanim klikniesz ponownie.',
            'error',
          )
          void fetchOrders()
          return []
        }
        pushToast(`Nie zapisano daty zamówienia szyb: ${error.message}. PDF NIE został wygenerowany — spróbuj ponownie.`, 'error')
        return []
      }
      const stamped = new Set((data ?? []).map((r: { id: number }) => r.id))
      if (stamped.size === 0) {
        // RLS (brak uprawnień do zmiany zamówień) albo ktoś właśnie ostemplował — nie udawaj sukcesu
        pushToast('Nie oznaczono żadnego zamówienia (brak uprawnień albo już oznaczone przez kogoś innego). PDF NIE został wygenerowany.', 'error')
        return []
      }
      setOrders((prev) => prev.map((o) => (o.id !== undefined && stamped.has(o.id) ? { ...o, glass_order_date: today } : o)))
      const skipped = ids.size - stamped.size
      pushToast(
        `Oznaczono ${stamped.size} rekordów jako „szyba zamówiona” (${today})${skipped > 0 ? ` — ${skipped} pominięto (już oznaczone)` : ''}`,
        'success',
      )
      return Array.from(stamped)
    },
    [pushToast, fetchOrders],
  )

  // #23 — Disting Plus (STA↔Disting) oraz Titan (STA↔ST): edycja jednego rekordu
  // przenosi wspólne pola produktowe na powiązany rekord (kolor, wymiar, model itd.).
  // Lista pól + budowa payloadu: src/lib/linkedSync.ts (testowane).
  // Intarsja żyje na całej trójce Titana (STA frezuje skrzydło, Bastion klei
  // intarsję) — zmiana na dowolnej nodze przepisuje wartość na wszystkie
  // rekordy grupy (titan_group w extra_fields).
  const syncIntarsjaAcrossTitanGroup = async (
    baseline: Order,
    newIntarsja: unknown,
  ): Promise<void> => {
    const group = titanGroupId(baseline)
    if (group == null) return
    const next = String(newIntarsja ?? '')
    if (String(baseline.intarsja ?? '') === next) return
    const { error } = await supabase
      .from('orders')
      .update({ intarsja: next })
      .eq('extra_fields->>titan_group', String(group))
    if (error) {
      console.error('syncIntarsjaAcrossTitanGroup:', error.message)
      // runda 6: użytkownik dostawał „Zamówienie zaktualizowane”, a Bastion kleił starą intarsję
      pushToast(`Intarsja nie została przepisana na pozostałe zlecenia zestawu Titan (${error.message}) — zmień ją tam ręcznie`, 'error')
      return
    }
    setOrders((prev) =>
      prev.map((o) => {
        return titanGroupId(o) === group ? { ...o, intarsja: next } : o
      }),
    )
  }

  const syncSharedFieldsToLinkedPartner = async (
    baseline: Order,
    mapped: Record<string, unknown>,
  ): Promise<void> => {
    const partnerId = baseline.linked_order_id
    if (partnerId == null) return
    const partnerPayload = buildPartnerSyncPayload(mapped)
    if (Object.keys(partnerPayload).length === 0) return
    const { error } = await supabase.from('orders').update(partnerPayload).eq('id', partnerId)
    if (error) {
      pushToast(`Powiązany rekord nie zsynchronizowany: ${error.message}`, 'error')
      return
    }
    setOrders((prev) => prev.map((o) => (o.id === partnerId ? ({ ...o, ...partnerPayload } as Order) : o)))
  }

  // Titan: noga Bastion jest spięta tylko extra_fields.titan_group (bez
  // linked_order_id), więc edycja STA/ST jej nie dotykała — Bastion okuwał
  // stary wymiar/kolor. Wspólne pola idą na resztę grupy (jak przy tworzeniu
  // trójki: Bastion dostaje te same pola co STA/ST) + przeliczenie rezerwacji.
  const syncSharedFieldsToTitanGroup = async (
    baseline: Order,
    mapped: Record<string, unknown>,
  ): Promise<void> => {
    const group = titanGroupId(baseline)
    if (group == null) return
    const payload = buildPartnerSyncPayload(mapped)
    if (Object.keys(payload).length === 0) return
    const skip = new Set([baseline.id, baseline.linked_order_id].filter((id) => id != null))
    const { data: legs, error: legsErr } = await supabase
      .from('orders')
      .select('*')
      .eq('extra_fields->>titan_group', String(group))
    if (legsErr) {
      pushToast(`Noga Bastion Titana nie zsynchronizowana: ${legsErr.message}`, 'error')
      return
    }
    for (const leg of (legs ?? []) as Order[]) {
      if (leg.id == null || skip.has(leg.id)) continue
      const { error } = await supabase.from('orders').update(payload).eq('id', leg.id)
      if (error) {
        pushToast(`Noga ${leg.category} ${leg.order_number} nie zsynchronizowana: ${error.message}`, 'error')
        continue
      }
      setOrders((prev) => prev.map((o) => (o.id === leg.id ? ({ ...o, ...payload } as Order) : o)))
      // testy 27.11 (runda 3): anulowana noga nie dostaje nowych rezerwacji
      if (!isOrderCancelled(leg)) await syncWarehouseStockAfterOrderEdit(leg.id, leg, payload)
    }
  }

  // testy 27.11 (runda 3): przeliczenie rezerwacji partnera (Disting Plus / Titan)
  // tylko gdy partner nie jest anulowany — inaczej dostawał nowe rezerwacje
  const resyncLinkedPartnerStock = async (baseline: Order, newData: Record<string, unknown>): Promise<void> => {
    const partnerId = baseline.linked_order_id
    if (partnerId == null) return
    const { data, error: blPartner } = await supabase.from('orders').select('extra_fields').eq('id', partnerId).maybeSingle()
    // runda 6: bez pewności, że partner nie jest anulowany, nie przeliczamy mu rezerwacji
    // D51: brak partnera w bazie (usunięty / w archiwum) też nie przelicza (wcześniej przepuszczało)
    const stan = stanSwiezegoOdczytu(data as Pick<Order, 'extra_fields'> | null, blPartner)
    if (stan === 'blad') {
      pushToast(`Nie przeliczono rezerwacji powiązanego zlecenia (${blPartner?.message}) — otwórz je i zapisz ponownie`, 'error')
      return
    }
    if (stan !== 'aktywne') return
    await syncWarehouseStockAfterOrderEdit(partnerId, baseline, newData)
  }

  // testy 27.11 (runda 3): wspólny zapis NOWEGO zlecenia (wszystkie formularze i nogi
  // Titana / Disting Plus). Numer pobrany przy otwarciu okna mógł w międzyczasie zająć
  // bot/Excel → surowy błąd 23505. Teraz: pusty numer pobieramy przy zapisie (bez numeru
  // nie zapisujemy), a zajęty — pobieramy nowy i ponawiamy (do 3 razy).
  // testy 27.11 (runda 3): zapis edycji jako łatka; pusta łatka nic nie wysyła
  // (PostgREST nie przyjmuje pustego UPDATE), w odpowiedzi świeży wiersz z bazy
  const updateOrderPatch = async (
    orderId: number,
    payload: Record<string, unknown>,
  ): Promise<{ ok: true; row: Partial<Order> | null } | { ok: false; message: string }> => {
    if (Object.keys(payload).length === 0) return { ok: true, row: null }
    const { data, error } = await supabase.from('orders').update(payload).eq('id', orderId).select('*').maybeSingle()
    if (error) return { ok: false, message: error.message }
    return { ok: true, row: (data as Partial<Order> | null) ?? null }
  }

  /** runda 5: kontrola „takie samo zlecenie zapisane przed chwilą” — raz na jedno kliknięcie „Zapisz” (pary / Titan) */
  const dubelSprawdzonyRef = useRef(false)
  const insertOrderRow = async (
    payload: Record<string, unknown>,
    select: string,
  ): Promise<{ data: Record<string, unknown> | null; error: { message: string; code?: string } | null }> => {
    // testy 27.11 (runda 3): kolumna WPISAŁ — inicjały użytkownika (jak w Excelu), gdy formularz nic nie podał
    const enteredBy = String(currentUser?.initials || currentUser?.full_name || (currentUser?.email ?? '').split('@')[0] || '').trim()
    const row = String(payload.entered_by ?? '').trim() ? payload : { ...payload, entered_by: enteredBy }
    // runda 5 (recenzent): nogi pary Disting Plus / Titana dostają numer przy zapisie, więc ponowne „Dodaj” po zerwanym
    // połączeniu nie trafiało na zajęty numer i dubel powstawał bez pytania. Przed zapisem: identyczne zlecenie
    // (kategoria, firma, model, wymiary, kierunek, ilość) zapisane z tego konta w ostatnich 15 min → pytanie (raz na zapis).
    if (!dubelSprawdzonyRef.current) {
      const od = new Date(Date.now() - 15 * 60 * 1000).toISOString()
      const { data: podobne, error: blPodobne } = await supabase.from('orders')
        .select('order_number, company, model, width, height, direction, quantity, created_at, extra_fields')
        .eq('category', String(row.category || activeTab)).eq('entered_by', String(row.entered_by ?? '')).gte('created_at', od).limit(50)
      // runda 6 (tester błędów): kontrola istnieje właśnie na słabe łącze — nieudany odczyt nie może jej przepuszczać
      if (blPodobne) return { data: null, error: { message: `nie udało się sprawdzić w bazie, czy to zlecenie nie jest już zapisane (${blPodobne.message}) — sprawdź połączenie i spróbuj ponownie` } }
      const norm = (v: unknown) => String(v ?? '').trim().toLowerCase()
      const firmy = (x: { company?: unknown; extra_fields?: unknown }) => [norm(x.company), norm((x.extra_fields as Record<string, unknown> | null)?.company_as_received)].filter(Boolean)
      const taki = ((podobne ?? []) as Array<Record<string, unknown>>).find((x) =>
        firmy(x).some((f) => firmy(row as { company?: unknown; extra_fields?: unknown }).includes(f)) &&
        (['model', 'width', 'height', 'direction'] as const).every((k) => norm(x[k]) === norm(row[k])) &&
        Number(x.quantity) === Number(row.quantity),
      )
      if (taki) {
        const ok = await appConfirm(
          `Takie samo zlecenie (nr ${taki.order_number}, ${taki.company ?? ''}) zapisałeś z tego konta o ${new Date(String(taki.created_at)).toLocaleTimeString('pl-PL')}.\n\nJeśli poprzedni zapis pokazał błąd połączenia, to najpewniej on — dodać DRUGIE takie samo zlecenie?`,
          { title: 'To zlecenie chyba już jest zapisane', confirmLabel: 'Dodaj drugie zlecenie', tone: 'danger' },
        )
        if (!ok) return { data: null, error: { message: `takie samo zlecenie już jest zapisane (nr ${taki.order_number}) — nie dodano drugiego; odśwież listę` } }
      }
      dubelSprawdzonyRef.current = true
    }
    const res = await insertOrderWithNumberRetry(row, {
      fallbackCategory: activeTab,
      fetchNumber: (category) => fetchNextOrderNumber(category, { silent: true }),
      insert: async (row) => {
        const { data, error } = await supabase.from('orders').insert([row]).select(select).single()
        return { data: (data as unknown as Record<string, unknown> | null) ?? null, error }
      },
      // runda 4: zajęty numer z tą samą firmą, wpisany przez nas w ostatnich 15 min = najpewniej nasz poprzedni zapis
      confirmTaken: async (nr, r) => {
        const { data: ist, error: blIst } = await supabase.from('orders').select('company, entered_by, created_at, extra_fields')
          .eq('category', String(r.category || activeTab)).eq('order_number', nr).maybeSingle()
        // runda 6: przy nieudanym odczycie nie zgadujemy — pytamy człowieka
        if (blIst) {
          return appConfirm(
            `Numer ${nr} jest już zajęty, a nie udało się sprawdzić, czy to nie Twój poprzedni zapis (${blIst.message}).\n\nJeśli przed chwilą był błąd połączenia, najpierw odśwież listę. Zapisać z nowym numerem?`,
            { title: 'Numer zajęty', confirmLabel: 'Zapisz z nowym numerem', tone: 'danger' },
          )
        }
        const x = ist as { company?: string | null; entered_by?: string | null; created_at?: string | null; extra_fields?: Record<string, unknown> | null } | null
        if (!x) return true
        // runda 5: trigger apply_company_alias zamienia pisownię na nazwę z kartoteki — porównujemy też z oryginałem
        const wpisana = String(r.company ?? '').trim().toLowerCase()
        const ef = (x as { extra_fields?: Record<string, unknown> | null }).extra_fields
        const takaSamaFirma = String(x.company ?? '').trim().toLowerCase() === wpisana || String(ef?.company_as_received ?? '').trim().toLowerCase() === wpisana
        const nasz = String(x.entered_by ?? '').trim() === String(r.entered_by ?? '').trim()
        const swieze = x.created_at ? Date.now() - new Date(x.created_at).getTime() < 15 * 60 * 1000 : false
        if (!(takaSamaFirma && nasz && swieze)) return true
        return appConfirm(
          `Zlecenie nr ${nr} dla firmy „${x.company ?? ''}” zostało właśnie zapisane z Twojego konta (${new Date(x.created_at as string).toLocaleTimeString('pl-PL')}).\n\nTo najpewniej Twój poprzedni zapis, którego potwierdzenie nie doszło (zerwane połączenie). Dodać DRUGIE takie samo zlecenie z nowym numerem?`,
          { title: 'To zlecenie chyba już jest zapisane', confirmLabel: 'Dodaj drugie zlecenie', tone: 'danger' },
        )
      },
    })
    if (res.renumberedFrom) {
      pushToast(`Numer ${res.renumberedFrom} był zajęty — zapisano jako ${res.orderNumber}`, 'info')
    }
    return { data: res.data, error: res.error }
  }

  const handleSaveOrderImpl = async () => {
    setIsSaving(true)
    dubelSprawdzonyRef.current = false

    const isEditing = editingOrderId !== null && editingOrderBaseline !== null
    if (!isManager) {
      pushToast(isEditing ? 'Brak uprawnień do edycji zamówień' : 'Brak uprawnień do zakładania zamówień', 'error')
      setIsSaving(false)
      return
    }
    const editId = editingOrderId!

    // 11.12 (T1): bezpiecznik — zakładka nie pasuje do formularza zlecenia (np. otwarty z karty w Hali)
    {
      const blad = bladZakladkiZapisu(activeTab, editingOrderBaseline?.category, isEditing)
      if (blad) {
        pushToast(blad, 'error')
        setIsSaving(false)
        return
      }
    }

    // testy 27.11 (runda 3): anulowanego zlecenia nie zapisujemy — przeliczenie
    // rezerwacji po edycji zakładało mu nowe rezerwacje. Świeży odczyt z bazy:
    // łapie też anulowanie przez kogoś innego w trakcie edycji.
    if (isEditing) {
      // D29: cały wiersz (z updated_at, gdy migracja 20261128053100 jest wgrana) — do wykrycia zmiany w międzyczasie
      const { data: fresh, error: freshErr } = await supabase
        .from('orders')
        .select('*')
        .eq('id', editId)
        .maybeSingle()
      if (freshErr || !fresh) {
        pushToast(
          `Nie udało się sprawdzić zlecenia przed zapisem: ${freshErr?.message ?? 'nie ma go w bazie'}. Spróbuj ponownie.`,
          'error',
        )
        setIsSaving(false)
        return
      }
      if (isOrderCancelled(fresh as Pick<Order, 'extra_fields'>)) {
        pushToast(
          isOrderCancelled(editingOrderBaseline)
            ? 'Zlecenie anulowane — najpierw przywróć, potem edytuj. Zmiany nie zostały zapisane.'
            : 'Ktoś anulował to zlecenie w trakcie Twojej edycji — zmiany nie zostały zapisane. Najpierw przywróć zlecenie.',
          'error',
        )
        setIsSaving(false)
        return
      }
      // D29: ktoś zmienił zlecenie po otwarciu formularza (przed migracją brak updated_at → bez porównania)
      const konflikt = wykryjKonfliktEdycji(
        editingOrderBaseline as unknown as Record<string, unknown>,
        fresh as Record<string, unknown>,
      )
      if (konflikt.konflikt) {
        const mimoTo = await appConfirm(komunikatKonfliktuEdycji(konflikt.pola), {
          title: 'Zlecenie zmienione w międzyczasie',
          confirmLabel: 'Zapisz mimo to',
        })
        if (!mimoTo) {
          void fetchOrders()
          setIsSaving(false)
          return
        }
      }
    }

    // testy 27.11 (runda 3): ilość — tylko liczba całkowita 1…1000, powyżej 50 pytamy.
    // Przy edycji sprawdzamy tylko, gdy ilość zmieniono (stare zlecenia nie blokują zapisu).
    {
      const activeForm: { quantity?: unknown } =
        activeTab === 'STA' || activeTab === 'Disting'
          ? staFormData
          : activeTab === 'ST'
            ? stFormData
            : activeTab === 'Techniczne'
              ? techniczneFormData
              : activeTab === 'Bastion'
                ? bastionFormData
                : formData
      const qtyChanged =
        !isEditing || String(activeForm.quantity ?? '').trim() !== String(zrzutDoLatki?.quantity ?? '').trim()
      if (qtyChanged) {
        const q = checkOrderQuantity(activeForm.quantity)
        if (!q.ok) {
          setOrderFormErrors(['quantity'])
          pushToast(q.message, 'error')
          setIsSaving(false)
          return
        }
        if (q.needsConfirm) {
          const sure = await appConfirm(`Na pewno ${q.value} szt.? Tyle sztuk zarezerwuje magazyn według receptury.`, {
            title: 'Duża ilość',
            confirmLabel: `Tak, ${q.value} szt.`,
          })
          if (!sure) {
            setIsSaving(false)
            return
          }
        }
      }
    }

    if (activeTab === 'STA' || activeTab === 'Disting') {
      const errors = validateOrderForm(activeTab, {
        company: staFormData.company,
        system: staFormData.system,
        model: staFormData.model,
        wing_color: staFormData.wing_color,
        frame_color: staFormData.frame_color,
        threshold_color: staFormData.threshold_color,
        width: staFormData.width,
        direction: staFormData.direction,
        opening: staFormData.opening,
        height: staFormData.height,
        glazing: staFormData.glazing,
        hardware: staFormData.hardware,
        handle: staFormData.handle,
      })
      if (errors.length > 0) {
        setOrderFormErrors(errors)
        pushToast('Uzupełnij wszystkie wymagane pola', 'error')
        setIsSaving(false)
        return
      }
      setOrderFormErrors([])

      // testy 27.11 (runda 3): mapowanie jako funkcja — liczone też dla stanu z otwarcia (łatka zmian)
      const buildStaMapped = (f: StaOrderFormData) => {
        const topLight =
          f.top_light_h_mm.trim()
            ? `${f.top_light_w_mm.trim()}×${f.top_light_h_mm.trim()}`
            : ''
        const sidePanelA =
          f.side_panel_a_w_mm.trim()
            ? `${f.side_panel_a_w_mm.trim()}×${f.side_panel_h_mm.trim()}`
            : ''
        const sidePanelB =
          f.side_panel_b_w_mm.trim()
            ? `${f.side_panel_b_w_mm.trim()}×${f.side_panel_h_mm.trim()}`
            : ''
        const { sideDim, topDim } = calcExtensionDims(
          f.width,
          f.height,
          activeTab,
          dimensionMap,
        )
        const profileWidth = getProfileWidth(extensionProfileWidths, activeTab)
        void profileWidth

        const buildExtLabel = (side: string) => {
          const sideQtys = f.extension_qtys[side] ?? {}
          return Object.entries(sideQtys)
            .filter(([, qty]) => qty > 0)
            .map(([w, qty]) => `${qty}×${w}mm`)
            .join('+')
        }

        const extALabel = buildExtLabel('a')
        const extBLabel = buildExtLabel('b')
        const extTopLabel = buildExtLabel('top')

        const mapped = {
          order_number: f.order_number,
          company: f.company,
          order_date: isEditing
            ? editingOrderBaseline.order_date
            : new Date().toLocaleDateString('sv-SE'),
          production_day: f.production_day,
          quantity: f.quantity,
          sequence: isEditing ? editingOrderBaseline.sequence : '',
          system: f.system,
          model: f.model,
          wing_color: f.wing_color,
          frame_color: f.frame_color,
          threshold_color: f.threshold_color,
          width: f.width,
          direction: f.direction,
          opening: f.opening,
          height: f.height,
          glazing: f.glazing,
          decorative_panel: f.decorative_panel,
          hardware: f.hardware,
          handle: f.handle,
          peephole: f.peephole,
          top_light: topLight,
          top_light_glazing: f.top_light_glazing,
          side_panel: sidePanelA,
          side_panel_glazing: f.side_panel_a_glazing,
          side_panel_a: sidePanelA,
          side_panel_b: sidePanelB,
          side_panel_a_glazing: f.side_panel_a_glazing,
          side_panel_b_glazing: f.side_panel_b_glazing,
          extension_qtys: f.extension_qtys,
          extension_a_dim: isExtSideActive(f.extension_qtys, 'a') ? sideDim : '',
          extension_b_dim: isExtSideActive(f.extension_qtys, 'b') ? sideDim : '',
          extension_top_dim: isExtSideActive(f.extension_qtys, 'top') ? topDim : '',
          extension:
            [
              extALabel ? `A:${extALabel}(${sideDim}mm)` : '',
              extBLabel ? `B:${extBLabel}(${sideDim}mm)` : '',
              extTopLabel ? `G:${extTopLabel}(${topDim}mm)` : '',
            ]
              .filter(Boolean)
              .join(' / ') || '',
          notes: f.notes,
          client_order_number: f.client_order_number,
          category: f.category || activeTab,
          oslonki: f.oslonki,
          samozamykacz: f.samozamykacz,
          okapnik: f.okapnik,
          // #57: jedno pole "Zaczep" w UI zapisuje OBA (electric_strike = źródło
          // dla tabeli/receptur/DoP; zaczep = legacy, trzymane w sync)
          zaczep: f.zaczep,
          electric_strike: f.zaczep,
          intarsja: f.intarsja,
          extra_fields: mergeOrderExtraFields(
            isEditing ? editingOrderBaseline.extra_fields : null,
            { wykonawca: f.wykonawca || '', podwalina: f.podwalina.trim() },
          ),
          production_stages: productionStagesFromLegacyStageFormFields(
            activeTab,
            {
              stage1: f.stage1,
              stage2_1: f.stage2_1,
              stage2_2: f.stage2_2,
              stage3: f.stage3,
              stage4: f.stage4,
              stage5: f.stage5,
            },
            isEditing
              ? parseProductionStages(
                  editingOrderBaseline.production_stages,
                  editingOrderBaseline.category,
                )
              : null,
          ),
        }
        return mapped
      }
      const mapped = buildStaMapped(staFormData)

      if (isEditing) {
        // UPDATE wysyła TYLKO pola formularza — bez snapshotu całego zamówienia
        // (orderMetaForUpdate nadpisywało m.in. etapy, wydanie i anulowanie
        // ustawione w międzyczasie przez inne stanowiska starą kopią).
        // sequence/order_date to snapshot z chwili otwarcia okna (nie pola
        // formularza) — wysyłane nadpisywały PILNE ustawione w międzyczasie
        const mergedStages = mapped.production_stages
        const staNotFields = ['production_stages', 'extra_fields', 'sequence', 'order_date'] as const
        const formFields = omitKeys(mapped, staNotFields)
        // testy 27.11 (runda 3): tylko pola zmienione względem stanu z chwili otwarcia —
        // update_order_form zmienia wyłącznie podane kolumny, więc zmiany innej osoby
        // w polach, których tu nie ruszano, zostają (wcześniej wygrywał ostatni zapis)
        const openSta = zrzutDoLatki as unknown as StaOrderFormData | null
        const changed = pickChangedFields(
          formFields,
          openSta ? omitKeys(buildStaMapped(openSta), staNotFields) : null,
        )
        const payload = sanitizeOrderPayloadForDb(changed)
        const extraPatch: Record<string, string> = {}
        const nextWykonawca = staFormData.wykonawca || ''
        const nextPodwalina = staFormData.podwalina.trim()
        if (!openSta || (openSta.wykonawca || '') !== nextWykonawca) extraPatch.wykonawca = nextWykonawca
        if (!openSta || String(openSta.podwalina ?? '').trim() !== nextPodwalina) extraPatch.podwalina = nextPodwalina
        // Etapy: merge po stronie bazy TYLKO kluczy zmienionych w formularzu
        const baselineStages = parseProductionStages(
          editingOrderBaseline.production_stages,
          editingOrderBaseline.category,
        )
        const stagePatch: Record<string, string> = {}
        for (const [k, v] of Object.entries(mergedStages as Record<string, string>)) {
          if ((baselineStages[k] ?? '') !== v) stagePatch[k] = v
        }
        // JEDEN UPDATE (RPC): pola formularza + patch etapów + wykonawca —
        // atomowo i z jednym broadcastem realtime (było 3 osobne zapisy).
        const { data: updatedRow, error } = await supabase.rpc('update_order_form', {
          p_order_id: editId,
          p_fields: payload,
          p_stage_patch: stagePatch,
          p_extra_patch: extraPatch,
        })
        if (error) {
          pushToast(`Wystąpił błąd: ${error.message}`, 'error')
          setIsSaving(false)
          return
        }
        // RPC zwraca świeży wiersz z bazy (po merge'ach) — używamy go wprost
        const merged = { ...editingOrderBaseline, ...(updatedRow as Partial<Order>) } as Order
        setOrders((prev) => prev.map((o) => (o.id === editId ? merged : o)))
        // Partner / grupa Titana dostają tylko zmienione pola (nie nadpisujemy ich starą kopią)
        await syncSharedFieldsToLinkedPartner(editingOrderBaseline, changed)
        await syncSharedFieldsToTitanGroup(editingOrderBaseline, changed)
        if ('intarsja' in changed) await syncIntarsjaAcrossTitanGroup(editingOrderBaseline, changed.intarsja)
        await syncWarehouseStockAfterOrderEdit(editId, editingOrderBaseline, changed)
        // Partner (Disting Plus / Titan) dostał te same zmiany pól przez sync —
        // jego rezerwacje też trzeba przeliczyć (wcześniej trzymał stare)
        await resyncLinkedPartnerStock(editingOrderBaseline, changed)
        if (isBotOrder(editingOrderBaseline)) {
          await supabase.rpc('revalidate_bot_order', { p_order_id: editId })
          await fetchOrdersNeedingReview()
          const nextCategory = String(mapped.category ?? activeTab)
          pushToast(`Zamówienie przeniesione do ${nextCategory}`, 'info')
          if ((EDITABLE_CATEGORIES as readonly string[]).includes(nextCategory)) {
            setActiveTab(nextCategory as (typeof TABS)[number])
          }
        }
        pushToast('Zamówienie zaktualizowane', 'success')
        setIsModalOpen(false)
        setEditingOrderId(null)
        setEditingOrderBaseline(null)
        setStaFormData(INITIAL_STA_ORDER_FORM)
        setIsSaving(false)
        return
      }

      const payload = sanitizeOrderPayloadForDb({
        ...emptyOrderMeta,
        ...mapped,
      })

      // ── STA TITAN (CORE/GUARD) → trójka rekordów ────────────────────────────
      // Skrzydło frezowane = STA (bazowy), ościeżnica = ST, skrzydło okuwane = Bastion.
      // MVP: trzy rekordy, każdy w swojej zakładce. Grupę trzymamy w extra_fields.titan_group.
      // STA↔ST łączymy też przez linked_order_id (istniejące wyświetlanie pary). Mirror — później.
      const isStaTitanNew = activeTab === 'STA' && isTitanSystem(staFormData.system)
      if (isStaTitanNew) {
        // 1) STA bazowy
        const { data: staRow, error: staErr } = await insertOrderRow(payload, 'id, order_number')
        if (staErr || !staRow) {
          pushToast(`Wystąpił błąd: ${staErr?.message ?? 'brak danych'}`, 'error')
          setIsSaving(false)
          return
        }
        const staId = Number((staRow as { id: number }).id)
        const staNr = String((staRow as { order_number: string }).order_number ?? '')
        const group = staId
        const groupExtra = (cat: string) => {
          const merged = mergeOrderExtraFields(payload.extra_fields, {
            titan_group: group,
            titan_role: cat,
          }) as Record<string, unknown>
          // Nogi tworzy człowiek w formularzu — nie dziedziczą flagi weryfikacji
          // bota (⚠️ wisiał na ST/Bastion mimo zweryfikowania bazowego STA)
          delete merged.needs_review
          return merged
        }

        // 2) ST (ościeżnica)
        const stNrNext = await fetchNextOrderNumber('ST')
        const stPayload = sanitizeOrderPayloadForDb({
          ...emptyOrderMeta, ...mapped,
          order_number: stNrNext,
          category: 'ST' as const,
          linked_order_id: staId,
          sta_ref: staNr,
          st_sheet: '',
          production_stages: createEmptyProductionStages('ST'),
          extra_fields: groupExtra('ST'),
        })
        const { data: stRow, error: stErr } = await insertOrderRow(stPayload, 'id, order_number')
        if (stErr || !stRow) {
          await supabase.from('orders').delete().eq('id', staId)
          pushToast(`Nie udało się utworzyć powiązanego ST: ${stErr?.message ?? 'błąd'}`, 'error')
          setIsSaving(false)
          return
        }
        const stId = Number((stRow as { id: number }).id)
        const stNr = String((stRow as { order_number: string }).order_number ?? '')

        // 3) Bastion (skrzydło do okuwania)
        const bastionNrNext = await fetchNextOrderNumber('Bastion')
        const bastionPayload = sanitizeOrderPayloadForDb({
          ...emptyOrderMeta, ...mapped,
          order_number: bastionNrNext,
          category: 'Bastion' as const,
          linked_order_id: null,
          production_stages: createEmptyProductionStages('Bastion'),
          extra_fields: groupExtra('Bastion'),
        })
        const { data: bastionRow, error: bastionErr } = await insertOrderRow(bastionPayload, 'id, order_number')
        if (bastionErr) {
          pushToast(`ST i STA zapisane, ale Bastion nie: ${bastionErr.message}`, 'error')
        }

        // 4) Dopnij linki na STA (partner ST + grupa)
        const { error: linkErr } = await supabase
          .from('orders')
          .update({ linked_order_id: stId, st_sheet: stNr, extra_fields: groupExtra('STA') })
          .eq('id', staId)
        if (linkErr) pushToast(`Powiązanie STA↔ST nie zapisane: ${linkErr.message}`, 'error')

        await reserveStockForOrderWithToasts(staId)
        await reserveStockForOrderWithToasts(stId)
        // Bastion też rezerwuje (intarsja/okucia są przypisane do Bastionu) —
        // wcześniej noga powstawała bez id i bez rezerwacji
        if (bastionRow) await reserveStockForOrderWithToasts(Number((bastionRow as { id: number }).id))

        const bastionNr = bastionRow ? String(bastionRow.order_number ?? bastionNrNext) : '—'
        pushToast(`Utworzono Titan: STA ${staNr} + ST ${stNr} + Bastion ${bastionNr}`, 'success')
        setIsModalOpen(false)
        setStaFormData(INITIAL_STA_ORDER_FORM)
        await fetchOrders()
        setIsSaving(false)
        return
      }

      // Normalizujemy porównanie — wartość systemu pochodzi ze słownika konfiguracji
      // i drobny rozjazd (spacja/wielkość liter) nie może po cichu zerwać parowania.
      const isDistingPlusPair =
        activeTab === 'Disting' &&
        staFormData.system.trim().toUpperCase().replace(/\s+/g, ' ') === 'DISTING PLUS'

      if (isDistingPlusPair) {
        const distNrNext = await fetchNextOrderNumber('Disting')
        const staNrNext = await fetchNextOrderNumber('STA')
        const distMapped = { ...mapped, order_number: distNrNext }
        const distPayload = sanitizeOrderPayloadForDb({ ...emptyOrderMeta, ...distMapped })

        const { data: distRow, error: distErr } = await insertOrderRow(distPayload, '*')

        if (distErr || !distRow) {
          pushToast(`Wystąpił błąd: ${distErr?.message ?? 'brak danych'}`, 'error')
          setIsSaving(false)
          return
        }

        const distId = Number((distRow as { id: number }).id)
        const distNr = String((distRow as { order_number: string }).order_number ?? '')

        const staMapped = {
          ...mapped,
          order_number: staNrNext,
          category: 'STA' as const,
          disting_sheet: distNr,
          linked_order_id: distId,
          production_stages: createEmptyProductionStages('STA'),
        }
        const staPayload = sanitizeOrderPayloadForDb({ ...emptyOrderMeta, ...staMapped })

        const { data: staRow, error: staErr } = await insertOrderRow(staPayload, '*')

        if (staErr || !staRow) {
          await supabase.from('orders').delete().eq('id', distId)
          pushToast(
            `Zamówienie Disting zapisano, ale utworzenie STA nie powiodło się: ${staErr?.message ?? 'błąd'}`,
            'error',
          )
          setIsSaving(false)
          return
        }

        const staId = Number((staRow as { id: number }).id)
        const staNr = String((staRow as { order_number: string }).order_number ?? '')

        // AUTO-wysyłka szyb przy tworzeniu WYŁĄCZONA (decyzja Tymka 2026-10-22):
        // szyby zamawia się wyłącznie świadomie z zakładki Szyby (PDF/przycisk
        // z potwierdzeniem) — zapis zlecenia nie strzela już do szklarza

        const { error: linkErr } = await supabase
          .from('orders')
          .update({ linked_order_id: staId, sta_sheet: staNr })
          .eq('id', distId)

        if (linkErr) {
          pushToast(`Powiązanie zamówień nie zostało zapisane: ${linkErr.message}`, 'error')
        }

        await reserveStockForOrderWithToasts(distId)
        await reserveStockForOrderWithToasts(staId)

        pushToast(`Utworzono powiązane zamówienie w STA nr ${staNr}`, 'success')
        setIsModalOpen(false)
        setStaFormData(INITIAL_STA_ORDER_FORM)
        await fetchOrders()
        setIsSaving(false)
        return
      }

      const { data: savedOrder, error } = await insertOrderRow(payload, '*')

      if (error) {
        pushToast(`Wystąpił błąd: ${error.message}`, 'error')
        setIsSaving(false)
        return
      }

      pushToast(`Zamówienie dodane — nr ${String((savedOrder as Order | null)?.order_number ?? '')}`, 'success')

      const savedId = (savedOrder as Order).id
      await reserveStockForOrderWithToasts(savedId!)

      // AUTO-wysyłka szyb przy tworzeniu WYŁĄCZONA (decyzja Tymka 2026-10-22)
      // — zamawianie tylko z zakładki Szyby (świadomy klik z potwierdzeniem)

      setIsModalOpen(false)
      setStaFormData(INITIAL_STA_ORDER_FORM)
      await fetchOrders()
      setIsSaving(false)
      return
    }

    if (activeTab === 'ST') {
      const errors = validateOrderForm('ST', {
        company: stFormData.company,
        system: stFormData.system,
        model: stFormData.model,
        wing_color: stFormData.wing_color,
        frame_color: '',
        threshold_color: stFormData.threshold_color,
        width: stFormData.width,
        direction: stFormData.direction,
        opening: stFormData.opening,
        height: stFormData.height,
        glazing: stFormData.glazing,
        hardware: stFormData.hardware,
        handle: stFormData.handle,
      })
      if (errors.length > 0) {
        setOrderFormErrors(errors)
        pushToast('Uzupełnij wszystkie wymagane pola', 'error')
        setIsSaving(false)
        return
      }
      setOrderFormErrors([])

      // testy 27.11 (runda 3): mapowanie jako funkcja — liczone też dla stanu z otwarcia (łatka zmian)
      const isTitanNew = !isEditing && isStTitanSystemLabel(stFormData.system)
      const buildStMapped = (f: StOrderFormData) => {
        const mapped = {
          order_number: f.order_number,
          company: f.company,
          order_date: isEditing
            ? editingOrderBaseline.order_date
            : new Date().toLocaleDateString('sv-SE'),
          production_day: f.production_day,
          quantity: f.quantity,
          sequence: isEditing ? editingOrderBaseline.sequence : '',
          system: f.system,
          model: f.model,
          wing_color: f.wing_color,
          frame_color: '',
          threshold_color: f.threshold_color,
          width: f.width,
          direction: f.direction,
          opening: f.opening,
          height: f.height,
          glazing: f.glazing,
          decorative_panel: '',
          hardware: f.hardware,
          handle: f.handle,
          peephole: f.peephole,
          top_light: '',
          top_light_glazing: '',
          side_panel: '',
          side_panel_glazing: '',
          extension: f.extension,
          notes: f.notes,
          client_order_number: f.client_order_number,
          category: f.category || 'ST',
          linked_order_id: isEditing ? editingOrderBaseline.linked_order_id ?? null : null,
          sta_ref: isEditing ? String(editingOrderBaseline.sta_ref ?? '').trim() : '',
          st_sheet: isEditing ? String(editingOrderBaseline.st_sheet ?? '').trim() : '',
          production_stages: isEditing
            ? editingOrderBaseline.production_stages
            : createEmptyProductionStages('ST'),
        }
        return mapped
      }
      const mapped = buildStMapped(stFormData)

      if (isEditing) {
        // UPDATE wysyła TYLKO pola formularza ST — bez snapshotu zamówienia
        // (etapy, wydanie, linki zostają nietknięte w bazie).
        // Formularz ST nie ma pól ościeżnicy/panelu/naświetla/dostawki — wysyłał
        // je jako puste stringi i KASOWAŁ dane z konfiguratora (bot: kolor
        // ościeżnicy, panel) u siebie i u partnera STA (Titan).
        const stNotFields = [
          'frame_color', 'decorative_panel', 'top_light', 'top_light_glazing', 'side_panel', 'side_panel_glazing',
          'production_stages', 'linked_order_id', 'sta_ref', 'st_sheet', 'sequence', 'order_date',
        ] as const
        // testy 27.11 (runda 3): tylko pola zmienione względem stanu z chwili otwarcia
        // (te same pola idą do partnera STA i grupy Titana)
        const openSt = zrzutDoLatki as unknown as StOrderFormData | null
        const stSyncFields = pickChangedFields(
          omitKeys(mapped, stNotFields),
          openSt ? omitKeys(buildStMapped(openSt), stNotFields) : null,
        )
        const payload = sanitizeOrderPayloadForDb(stSyncFields)
        const saved = await updateOrderPatch(editId, payload)
        if (!saved.ok) {
          pushToast(`Wystąpił błąd: ${saved.message}`, 'error')
          setIsSaving(false)
          return
        }
        const merged = { ...editingOrderBaseline, ...payload, ...(saved.row ?? {}) } as Order
        setOrders((prev) => prev.map((o) => (o.id === editId ? merged : o)))
        await syncSharedFieldsToLinkedPartner(editingOrderBaseline, stSyncFields)
        await syncSharedFieldsToTitanGroup(editingOrderBaseline, stSyncFields)
        await syncWarehouseStockAfterOrderEdit(editId, editingOrderBaseline, stSyncFields)
        // Partner STA (Titan) dostał zmiany wspólnych pól — przelicz też jego rezerwacje
        await resyncLinkedPartnerStock(editingOrderBaseline, stSyncFields)
        if (isBotOrder(editingOrderBaseline)) {
          await supabase.rpc('revalidate_bot_order', { p_order_id: editId })
          await fetchOrdersNeedingReview()
          const nextCategory = String(mapped.category ?? activeTab)
          pushToast(`Zamówienie przeniesione do ${nextCategory}`, 'info')
          if ((EDITABLE_CATEGORIES as readonly string[]).includes(nextCategory)) {
            setActiveTab(nextCategory as (typeof TABS)[number])
          }
        }
        pushToast('Zamówienie zaktualizowane', 'success')
        setIsModalOpen(false)
        setEditingOrderId(null)
        setEditingOrderBaseline(null)
        setStFormData(INITIAL_ST_ORDER_FORM)
        setIsSaving(false)
        return
      }

      if (isTitanNew) {
        const staNrNext = await fetchNextOrderNumber('STA')
        const stInsertPayload = sanitizeOrderPayloadForDb({
          ...emptyOrderMeta,
          ...mapped,
          linked_order_id: null,
          sta_ref: '',
          st_sheet: '',
        })
        const { data: stRow, error: stErr } = await insertOrderRow(stInsertPayload, 'id, order_number')

        if (stErr || !stRow) {
          pushToast(`Wystąpił błąd: ${stErr?.message ?? 'brak danych'}`, 'error')
          setIsSaving(false)
          return
        }
        const stId = Number((stRow as { id: number }).id)
        const stNr = String((stRow as { order_number: string }).order_number ?? '')

        const staMapped = sanitizeOrderPayloadForDb({
          ...emptyOrderMeta,
          ...mapped,
          order_number: staNrNext,
          category: 'STA' as const,
          frame_color: '',
          decorative_panel: '',
          top_light: '',
          top_light_glazing: '',
          side_panel: '',
          side_panel_glazing: '',
          extension: '',
          electric_strike: '',
          oslonki: '',
          samozamykacz: '',
          okapnik: '',
          zaczep: '',
          linked_order_id: stId,
          st_sheet: stNr,
          disting_sheet: '',
          sta_sheet: '',
          production_stages: createEmptyProductionStages('STA'),
        })

        const { data: staRow, error: staErr } = await insertOrderRow(staMapped, 'id, order_number')

        if (staErr || !staRow) {
          await supabase.from('orders').delete().eq('id', stId)
          pushToast(
            `Zapisano ST, lecz utworzenie powiązanej STA nie powiodło się: ${staErr?.message ?? 'błąd'}`,
            'error',
          )
          setIsSaving(false)
          return
        }
        const staId = Number((staRow as { id: number }).id)
        const staNr = String((staRow as { order_number: string }).order_number ?? '')

        const { error: linkErr } = await supabase
          .from('orders')
          .update({ linked_order_id: staId, sta_ref: staNr })
          .eq('id', stId)

        if (linkErr) {
          pushToast(`Powiązanie ST↔STA nie zostało zapisane: ${linkErr.message}`, 'error')
        }

        // 3) Bastion (skrzydło do okuwania) + titan_group — spójnie z formularzem
        // STA i intakem. Wcześniej Titan tworzony od strony ST NIE dostawał nogi
        // Bastion (okuwanie/montaż/pakowanie) ani grupy titan_group.
        const group = staId
        const bastionNrNext = await fetchNextOrderNumber('Bastion')
        const bastionPayload = sanitizeOrderPayloadForDb({
          ...emptyOrderMeta,
          ...mapped,
          order_number: bastionNrNext,
          category: 'Bastion' as const,
          linked_order_id: null,
          sta_ref: '',
          st_sheet: '',
          production_stages: createEmptyProductionStages('Bastion'),
          extra_fields: { titan_group: group, titan_role: 'Bastion' },
        })
        const { data: bastionRow, error: bastionErr } = await insertOrderRow(bastionPayload, 'id, order_number')
        if (bastionErr) {
          pushToast(`ST i STA zapisane, ale Bastion nie: ${bastionErr.message}`, 'error')
        }
        // noc 28.11 (analiza duplikacji): błędy oznaczenia grupy były ignorowane — bez titan_group nogi nie widzą się
        // nawzajem (etapy, anulowanie, intarsja), a użytkownik dostawał „Utworzono Titan”
        const [{ error: stGrErr }, { error: staGrErr }] = await Promise.all([
          supabase.rpc('merge_order_extra_fields', { p_order_id: stId, p_patch: { titan_group: group, titan_role: 'ST' } }),
          supabase.rpc('merge_order_extra_fields', { p_order_id: staId, p_patch: { titan_group: group, titan_role: 'STA' } }),
        ])
        if (stGrErr || staGrErr) {
          pushToast(`Zestaw Titan zapisany, ale nie oznaczono grupy na ${stGrErr ? 'ST' : ''}${stGrErr && staGrErr ? ' i ' : ''}${staGrErr ? 'STA' : ''} (${(stGrErr ?? staGrErr)?.message}) — zgłoś administratorowi (nogi zestawu nie są połączone)`, 'error')
        }

        await reserveStockForOrderWithToasts(stId)
        await reserveStockForOrderWithToasts(staId)
        if (bastionRow) await reserveStockForOrderWithToasts(Number((bastionRow as { id: number }).id))

        const bastionNr = bastionRow ? String(bastionRow.order_number ?? bastionNrNext) : '—'
        pushToast(`Utworzono Titan: ST ${stNr} + STA ${staNr} + Bastion ${bastionNr}`, 'success')
        setIsModalOpen(false)
        setStFormData(INITIAL_ST_ORDER_FORM)
        await fetchOrders()
        setIsSaving(false)
        return
      }

      const payload = sanitizeOrderPayloadForDb({ ...emptyOrderMeta, ...mapped })
      const { data: stInserted, error } = await insertOrderRow(payload, 'id, order_number')

      if (error) {
        pushToast(`Wystąpił błąd: ${error.message}`, 'error')
        setIsSaving(false)
        return
      }

      // testy 27.11 (runda 3): potwierdzenie z numerem jak w STA
      pushToast(`Zamówienie dodane — nr ${String(stInserted?.order_number ?? '')}`, 'success')
      await reserveStockForOrderWithToasts(Number((stInserted as { id: number }).id))

      setIsModalOpen(false)
      setStFormData(INITIAL_ST_ORDER_FORM)
      await fetchOrders()
      setIsSaving(false)
      return
    }

    if (activeTab === 'Techniczne') {
      const errors = validateOrderForm('Techniczne', {
        company: techniczneFormData.company,
        system: techniczneFormData.system,
        model: techniczneFormData.model,
        wing_color: techniczneFormData.wing_color,
        frame_color: '',
        threshold_color: techniczneFormData.threshold_color,
        width: techniczneFormData.width,
        direction: techniczneFormData.direction,
        opening: techniczneFormData.opening,
        height: techniczneFormData.height,
        glazing: techniczneFormData.glazing,
        hardware: techniczneFormData.hardware,
        handle: techniczneFormData.handle,
      })
      if (errors.length > 0) {
        setOrderFormErrors(errors)
        pushToast('Uzupełnij wszystkie wymagane pola', 'error')
        setIsSaving(false)
        return
      }
      setOrderFormErrors([])

      // testy 27.11 (runda 3): mapowanie jako funkcja — liczone też dla stanu z otwarcia (łatka zmian)
      const buildTechMapped = (f: TechniczneOrderFormData) => {
        const mapped = {
          order_number: f.order_number,
          company: f.company,
          order_date: isEditing
            ? editingOrderBaseline.order_date
            : new Date().toLocaleDateString('sv-SE'),
          production_day: f.production_day,
          quantity: f.quantity,
          sequence: isEditing ? editingOrderBaseline.sequence : '',
          system: f.system,
          model: f.model,
          wing_color: f.wing_color,
          frame_color: '',
          threshold_color: f.threshold_color,
          width: f.width,
          direction: f.direction,
          opening: f.opening,
          height: f.height,
          glazing: f.glazing,
          decorative_panel: '',
          hardware: f.hardware,
          handle: f.handle,
          peephole: f.peephole,
          wentylacja: f.wentylacja,
          top_light: '',
          top_light_glazing: '',
          side_panel: '',
          side_panel_glazing: '',
          extension: '',
          notes: f.notes,
          client_order_number: f.client_order_number,
          info: '',
          category: f.category || 'Techniczne',
          production_stages: createEmptyProductionStages('Techniczne'),
        }
        return mapped
      }
      const mapped = buildTechMapped(techniczneFormData)

      if (isEditing) {
        // UPDATE wysyła TYLKO pola formularza — bez etapów (stary kod wysyłał
        // tu PUSTE etapy createEmptyProductionStages i zerował oznaczone!)
        // i bez pól, których formularz Techniczne nie ma (puste stringi
        // kasowały np. INFO, przedłużenie, kolor ościeżnicy).
        const techNotFields = [
          'production_stages', 'sequence', 'order_date',
          'frame_color', 'decorative_panel', 'top_light', 'top_light_glazing', 'side_panel', 'side_panel_glazing',
          'extension', 'info',
        ] as const
        // testy 27.11 (runda 3): tylko pola zmienione względem stanu z chwili otwarcia
        const openTech = zrzutDoLatki as unknown as TechniczneOrderFormData | null
        const formFields = pickChangedFields(
          omitKeys(mapped, techNotFields),
          openTech ? omitKeys(buildTechMapped(openTech), techNotFields) : null,
        )
        const payload = sanitizeOrderPayloadForDb(formFields)
        const saved = await updateOrderPatch(editId, payload)
        if (!saved.ok) {
          pushToast(`Wystąpił błąd: ${saved.message}`, 'error')
          setIsSaving(false)
          return
        }
        const merged = { ...editingOrderBaseline, ...payload, ...(saved.row ?? {}) } as Order
        setOrders((prev) => prev.map((o) => (o.id === editId ? merged : o)))
        await syncSharedFieldsToLinkedPartner(editingOrderBaseline, formFields)
        await syncWarehouseStockAfterOrderEdit(editId, editingOrderBaseline, formFields)
        if (isBotOrder(editingOrderBaseline)) {
          await supabase.rpc('revalidate_bot_order', { p_order_id: editId })
          await fetchOrdersNeedingReview()
          const nextCategory = String(mapped.category ?? activeTab)
          pushToast(`Zamówienie przeniesione do ${nextCategory}`, 'info')
          if ((EDITABLE_CATEGORIES as readonly string[]).includes(nextCategory)) {
            setActiveTab(nextCategory as (typeof TABS)[number])
          }
        }
        pushToast('Zamówienie zaktualizowane', 'success')
        setIsModalOpen(false)
        setEditingOrderId(null)
        setEditingOrderBaseline(null)
        setTechniczneFormData(INITIAL_TECHNICZNE_ORDER_FORM)
        setIsSaving(false)
        return
      }

      const payload = sanitizeOrderPayloadForDb({ ...emptyOrderMeta, ...mapped })
      const { data: techInserted, error } = await insertOrderRow(payload, 'id, order_number')

      if (error) {
        pushToast(`Wystąpił błąd: ${error.message}`, 'error')
        setIsSaving(false)
        return
      }

      // testy 27.11 (runda 3): potwierdzenie z numerem jak w STA
      pushToast(`Zamówienie dodane — nr ${String(techInserted?.order_number ?? '')}`, 'success')
      await reserveStockForOrderWithToasts(Number((techInserted as { id: number }).id))

      setIsModalOpen(false)
      setTechniczneFormData(INITIAL_TECHNICZNE_ORDER_FORM)
      await fetchOrders()
      setIsSaving(false)
      return
    }

    if (activeTab === 'Bastion') {
      const errors = validateOrderForm('Bastion', {
        company: bastionFormData.company,
        system: bastionFormData.system,
        model: bastionFormData.model,
        wing_color: bastionFormData.wing_color,
        frame_color: bastionFormData.frame_color,
        threshold_color: bastionFormData.threshold_color,
        width: bastionFormData.width,
        direction: bastionFormData.direction,
        opening: bastionFormData.opening,
        height: bastionFormData.height,
        glazing: bastionFormData.glazing,
        hardware: bastionFormData.hardware,
        handle: 'ok',
      })
      if (errors.length > 0) {
        setOrderFormErrors(errors)
        pushToast('Uzupełnij wszystkie wymagane pola', 'error')
        setIsSaving(false)
        return
      }
      setOrderFormErrors([])

      // testy 27.11 (runda 3): mapowanie w utils (testowane); noga Titana nie
      // nadpisuje decorative_panel/extension (panel i dostawka z STA)
      const isTitanLeg = isEditing && isTitanBastionOrder(editingOrderBaseline)
      const mapped: Record<string, unknown> = {
        ...bastionFormToOrderFields(bastionFormData, { isTitanLeg }),
        order_date: isEditing
          ? editingOrderBaseline.order_date
          : new Date().toLocaleDateString('sv-SE'),
        sequence: isEditing ? editingOrderBaseline.sequence : '',
        production_stages: isEditing
          ? editingOrderBaseline.production_stages
          : createEmptyProductionStages('Bastion'),
      }

      if (isEditing) {
        // UPDATE wysyła TYLKO pola formularza — bez snapshotu etapów z chwili
        // otwarcia okna (kasował etapy oznaczone w międzyczasie przez halę)
        // i bez pól, których formularz Bastion nie ma (pusta klamka/naświetle
        // kasowały dane z konfiguratora).
        const bastionFormOnly = [
          'production_stages', 'sequence', 'order_date',
          'handle', 'top_light', 'top_light_glazing', 'side_panel', 'side_panel_glazing',
        ] as const
        const formFields = omitKeys(mapped, bastionFormOnly)
        // Te same pola policzone ze stanu formularza z chwili otwarcia — do łatki zmian
        const openFormFields = zrzutDoLatki
          ? omitKeys(
              bastionFormToOrderFields(zrzutDoLatki as unknown as BastionOrderFormData, { isTitanLeg }),
              ['handle', 'top_light', 'top_light_glazing', 'side_panel', 'side_panel_glazing'],
            )
          : null
        const changedFields = pickChangedFields(formFields, openFormFields)
        // testy 27.11 (runda 3): do bazy tylko pola zmienione względem stanu z chwili otwarcia
        const payload = sanitizeOrderPayloadForDb(changedFields)
        const saved = await updateOrderPatch(editId, payload)
        if (!saved.ok) {
          pushToast(`Wystąpił błąd: ${saved.message}`, 'error')
          setIsSaving(false)
          return
        }
        const merged = { ...editingOrderBaseline, ...payload, ...(saved.row ?? {}) } as Order
        setOrders((prev) => prev.map((o) => (o.id === editId ? merged : o)))
        await syncSharedFieldsToLinkedPartner(editingOrderBaseline, changedFields)
        // testy 27.11 (runda 3): jak przy edycji STA/ST Titana — wspólne pola idą na
        // resztę grupy (STA + ST) i przeliczają ich rezerwacje. Tylko pola zmienione
        // w tym formularzu (system/model z Bastionu nie nadpisują STA bez potrzeby).
        if (isTitanLeg) await syncSharedFieldsToTitanGroup(editingOrderBaseline, changedFields)
        if ('intarsja' in changedFields) await syncIntarsjaAcrossTitanGroup(editingOrderBaseline, changedFields.intarsja)
        await syncWarehouseStockAfterOrderEdit(editId, editingOrderBaseline, changedFields)
        if (isBotOrder(editingOrderBaseline)) {
          await supabase.rpc('revalidate_bot_order', { p_order_id: editId })
          await fetchOrdersNeedingReview()
          const nextCategory = String(mapped.category ?? activeTab)
          pushToast(`Zamówienie przeniesione do ${nextCategory}`, 'info')
          if ((EDITABLE_CATEGORIES as readonly string[]).includes(nextCategory)) {
            setActiveTab(nextCategory as (typeof TABS)[number])
          }
        }
        pushToast('Zamówienie zaktualizowane', 'success')
        setIsModalOpen(false)
        setEditingOrderId(null)
        setEditingOrderBaseline(null)
        setBastionFormData(INITIAL_BASTION_ORDER_FORM)
        setIsSaving(false)
        return
      }

      const payload = sanitizeOrderPayloadForDb({ ...emptyOrderMeta, ...mapped })
      const { data: bastionInserted, error } = await insertOrderRow(payload, 'id, order_number')

      if (error) {
        pushToast(`Wystąpił błąd: ${error.message}`, 'error')
        setIsSaving(false)
        return
      }

      // testy 27.11 (runda 3): potwierdzenie z numerem jak w STA
      pushToast(`Zamówienie dodane — nr ${String(bastionInserted?.order_number ?? '')}`, 'success')
      await reserveStockForOrderWithToasts(Number((bastionInserted as { id: number }).id))

      setIsModalOpen(false)
      setBastionFormData(INITIAL_BASTION_ORDER_FORM)
      await fetchOrders()
      setIsSaving(false)
      return
    }

    if (isEditing && editingOrderBaseline) {
      // UPDATE wysyła TYLKO pola formularza — etapy zostają nietknięte w bazie
      // (snapshot z chwili otwarcia kasował zmiany innych stanowisk).
      const buildLegacyMapped = (f: NewOrderFormData): Record<string, unknown> => ({
        ...f,
        category: f.category || activeTab,
        order_date: f.order_date || editingOrderBaseline.order_date,
      })
      const mapped = buildLegacyMapped(formData)
      // testy 27.11 (runda 3): tylko pola zmienione względem stanu z chwili otwarcia
      const openLegacy = zrzutDoLatki as unknown as NewOrderFormData | null
      const changed = pickChangedFields(mapped, openLegacy ? buildLegacyMapped(openLegacy) : null)
      const payload = sanitizeOrderPayloadForDb(changed)
      const saved = await updateOrderPatch(editId, payload)
      if (!saved.ok) {
        pushToast(`Wystąpił błąd: ${saved.message}`, 'error')
        setIsSaving(false)
        return
      }
      const merged = { ...editingOrderBaseline, ...payload, ...(saved.row ?? {}) } as Order
      setOrders((prev) => prev.map((o) => (o.id === editId ? merged : o)))
      await syncWarehouseStockAfterOrderEdit(editId, editingOrderBaseline, changed)
      if (isBotOrder(editingOrderBaseline)) {
        await supabase.rpc('revalidate_bot_order', { p_order_id: editId })
        await fetchOrdersNeedingReview()
        const nextCategory = String(mapped.category ?? activeTab)
        pushToast(`Zamówienie przeniesione do ${nextCategory}`, 'info')
        if ((EDITABLE_CATEGORIES as readonly string[]).includes(nextCategory)) {
          setActiveTab(nextCategory as (typeof TABS)[number])
        }
      }
      pushToast('Zamówienie zaktualizowane', 'success')
      setIsModalOpen(false)
      setEditingOrderId(null)
      setEditingOrderBaseline(null)
      setFormData(INITIAL_FORM_DATA)
      setIsSaving(false)
      return
    }

    const { data: genericInserted, error } = await insertOrderRow(
      sanitizeOrderPayloadForDb({
        // emptyOrderMeta PRZED formData — pole WPISAŁ z formularza nie może być kasowane pustym ''
        ...emptyOrderMeta,
        ...formData,
        category: formData.category || activeTab,
        order_date: formData.order_date || new Date().toLocaleDateString('sv-SE'),
        production_stages: createEmptyProductionStages(activeTab),
      } as Record<string, unknown>),
      'id, order_number',
    )

    if (error) {
      pushToast(`Wystąpił błąd: ${error.message}`, 'error')
      setIsSaving(false)
      return
    }

    pushToast(`Zamówienie dodane — nr ${String(genericInserted?.order_number ?? '')}`, 'success')
    await reserveStockForOrderWithToasts(Number((genericInserted as { id: number }).id))

    setIsModalOpen(false)
    setFormData(INITIAL_FORM_DATA)
    await fetchOrders()
    setIsSaving(false)
  }

  // Wrapper — blokuje równoległe wywołania (double-click na „Zapisz")
  const handleSaveOrder = async () => {
    if (isSavingRef.current) return
    isSavingRef.current = true
    try {
      await handleSaveOrderImpl()
    } finally {
      isSavingRef.current = false
    }
  }

  const openNewOrderModal = async () => {
    // zakładanie zleceń tylko dla kierowników (przycisk też ukryty)
    if (!isManager) return
    setEditingOrderId(null)
    setEditingOrderBaseline(null)
    setOrderFormErrors([])
    const nextNr = await fetchNextOrderNumber(activeTab)
    if (activeTab === 'STA' || activeTab === 'Disting') {
      setStaFormData(
        applyDefaultConfigValues(
          { ...INITIAL_STA_ORDER_FORM, order_number: nextNr, category: activeTab },
          activeTab,
          allConfigDefaults,
        ),
      )
    } else if (activeTab === 'ST') {
      setStFormData(
        applyDefaultConfigValues(
          { ...INITIAL_ST_ORDER_FORM, order_number: nextNr, category: activeTab },
          activeTab,
          allConfigDefaults,
        ),
      )
    } else if (activeTab === 'Techniczne') {
      setTechniczneFormData(
        applyDefaultConfigValues(
          { ...INITIAL_TECHNICZNE_ORDER_FORM, order_number: nextNr, category: activeTab },
          activeTab,
          allConfigDefaults,
        ),
      )
    } else if (activeTab === 'Bastion') {
      setBastionFormData(
        applyDefaultConfigValues(
          { ...INITIAL_BASTION_ORDER_FORM, order_number: nextNr, category: activeTab },
          activeTab,
          allConfigDefaults,
        ),
      )
    } else {
      setFormData(
        applyDefaultConfigValues(
          { ...INITIAL_FORM_DATA, order_number: nextNr, category: activeTab },
          activeTab,
          allConfigDefaults,
        ),
      )
    }
    const snapshot =
      activeTab === 'STA' || activeTab === 'Disting'
        ? applyDefaultConfigValues(
            { ...INITIAL_STA_ORDER_FORM, order_number: nextNr, category: activeTab },
            activeTab,
            allConfigDefaults,
          )
        : activeTab === 'ST'
          ? applyDefaultConfigValues(
              { ...INITIAL_ST_ORDER_FORM, order_number: nextNr, category: activeTab },
              activeTab,
              allConfigDefaults,
            )
          : activeTab === 'Techniczne'
            ? applyDefaultConfigValues(
                { ...INITIAL_TECHNICZNE_ORDER_FORM, order_number: nextNr, category: activeTab },
                activeTab,
                allConfigDefaults,
              )
            : activeTab === 'Bastion'
              ? applyDefaultConfigValues(
                  { ...INITIAL_BASTION_ORDER_FORM, order_number: nextNr, category: activeTab },
                  activeTab,
                  allConfigDefaults,
                )
              : applyDefaultConfigValues(
                  { ...INITIAL_FORM_DATA, order_number: nextNr, category: activeTab },
                  activeTab,
                  allConfigDefaults,
                )
    setOrderFormOpenSnapshot(snapshot as Record<string, unknown>)
    setShowCompanyDropdown(false)
    setIsModalOpen(true)
  }

  // D40: zlecenia drzwi wewnętrznych tylko z Optimy — bez ręcznego zakładania; edycja tylko zleceń z importu RO
  const openCreateInternalDoorOrder = () => {
    pushToast(DRZWI_WEW_TYLKO_Z_OPTIMY, 'info')
  }

  const openEditInternalDoorOrder = (order: Order) => {
    if (!isManager) return
    if (!moznaEdytowacDrzwiWew(order)) {
      pushToast(DRZWI_WEW_TYLKO_Z_OPTIMY, 'info')
      return
    }
    setInternalDoorOrderModal({ open: true, mode: 'edit', order })
  }

  const openInternalDoorDetails = useCallback((order: Order) => {
    intDoorDetailsIdRef.current = order.id ?? null
    setInternalDoorDetailsModal({ open: true, order })
    if (order.id != null && isOptimaClosed(order)) void ensureInternalDoorItems(order.id)
  }, [ensureInternalDoorItems])

  const closeInternalDoorDetails = () => {
    intDoorDetailsIdRef.current = null
    setInternalDoorDetailsModal({ open: false, order: null })
  }

  /**
   * PILNE (sequence 'X'). 11.12 (Paczka 4, U110/T5): zwraca, czy zmiana jest w bazie — `.select('id')`
   * wykrywa zapis, który RLS po cichu pominął (0 wierszy, bez błędu). `cicho` = akcja masowa: jedno
   * podsumowanie robi wywołujący, bez komunikatu na każde zlecenie.
   */
  const handleRushToggle = useCallback(
    async (order: Order, checked: boolean, opts?: { cicho?: boolean }): Promise<boolean> => {
      if (!isManager) return false
      const id = order.id
      if (id === undefined) {
        if (!opts?.cicho) pushToast('Brak identyfikatora zlecenia', 'error')
        return false
      }
      const nextSeq = checked ? 'X' : ''
      const wasRush = isRushOrderSequence(order.sequence)
      if (wasRush === checked) return true
      setRushUpdatingOrderId(id)
      const { data, error } = await supabase.from('orders').update({ sequence: nextSeq }).eq('id', id).select('id')
      setRushUpdatingOrderId(null)
      if (error) {
        if (!opts?.cicho) pushToast(`Wystąpił błąd: ${error.message}`, 'error')
        return false
      }
      if (!data || data.length === 0) {
        if (!opts?.cicho) pushToast(`Nie zmieniono PILNE w zleceniu ${order.order_number ?? id} — brak uprawnień albo zlecenie zniknęło`, 'error')
        return false
      }
      setOrders((prev) =>
        prev.map((o) => (o.id === id ? { ...o, sequence: nextSeq } : o)),
      )
      return true
    },
    [isManager, pushToast],
  )

  /**
   * #87 (Mariusz): flaga „problem" na zleceniu — powód + kiedy + kto.
   * `reason` null = zdejmij. Może każdy zalogowany (hala zgłasza brak materiału
   * z Mojego stanowiska), zdejmuje zwykle kierownik z menu Akcje.
   * Zapis przez merge_order_extra_fields (nie nadpisujemy całego JSONB).
   */
  const handleProblemToggle = useCallback(
    async (order: Order, reason: string | null) => {
      const id = order.id
      if (id === undefined) {
        pushToast('Brak identyfikatora zamówienia', 'error')
        return
      }
      const problem = reason && reason.trim()
        ? { reason: reason.trim(), at: new Date().toISOString(), by: (currentUser?.initials ?? '').trim() || (currentUser?.full_name ?? '') }
        : null
      // 09.12: set_station_problem (security definer) — hala nie ma prawa UPDATE na orders,
      // więc merge_order_extra_fields kończył się błędem uprawnień; funkcja zmienia tylko klucz problem
      // 11.12 (Paczka 3): zdjęcie — okno „Co zrobiono” i wpis w historii problemu (clearStationProblem)
      let zBazy: unknown = null
      if (problem) {
        const res = await supabase.rpc('set_station_problem', { p_target: 'order', p_id: id, p_problem: problem })
        if (res.error) {
          pushToast(`Nie zapisano flagi problemu: ${res.error.message}`, 'error')
          return
        }
        zBazy = res.data
      } else {
        const stary = getOrderProblem(order)
        const co = await zapytajCoZrobiono(`zlecenie ${order.order_number ?? ''}`, stary?.reason ?? 'problem')
        if (co === null) return
        const res = await clearStationProblem('order', id, co)
        if (res.error) {
          pushToast(`Nie zdjęto flagi problemu: ${res.error}`, 'error')
          return
        }
        zBazy = res.extra
      }
      // D51: wynik z bazy (z równoległymi zmianami innych stanowisk), nie lokalne scalenie
      setOrders((prev) =>
        prev.map((o) => (o.id !== id ? o : { ...o, extra_fields: extraFieldsPoZapisie(o.extra_fields, zBazy, { problem }) as Order['extra_fields'] })),
      )
      pushToast(problem ? `Zlecenie ${order.order_number} oznaczone jako problem` : `Zdjęto flagę problemu ze zlecenia ${order.order_number}`, 'success')
    },
    [pushToast, currentUser?.initials, currentUser?.full_name],
  )

  const handleBastionSalesChangesUpdate = useCallback(
    async (orderId: number, value: string) => {
      const { error } = await supabase
        .from('orders')
        .update({ bastion_sales_changes: value })
        .eq('id', orderId)
      if (error) {
        pushToast(`Wystąpił błąd: ${error.message}`, 'error')
        return
      }
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? ({ ...o, bastion_sales_changes: value } as Order) : o,
        ),
      )
    },
    [pushToast],
  )

  const handleBastionProductionPriorityUpdate = useCallback(
    async (orderId: number, value: string) => {
      if (!isManager) return
      const { error } = await supabase
        .from('orders')
        .update({ bastion_production_priority: value })
        .eq('id', orderId)
      if (error) {
        pushToast(`Wystąpił błąd: ${error.message}`, 'error')
        return
      }
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? ({ ...o, bastion_production_priority: value } as Order) : o,
        ),
      )
    },
    [isManager, pushToast],
  )

  const handleBastionLabelToggle = useCallback(async (orderId: number, current: string) => {
    const newValue = current ? '' : new Date().toLocaleDateString('sv-SE')
    const { error } = await supabase
      .from('orders')
      .update({ label: newValue })
      .eq('id', orderId)
    if (error) {
      pushToast(`Błąd: ${error.message}`, 'error')
      return
    }
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, label: newValue } : o)))
  }, [pushToast])

  // Noga Bastion Titana jest spięta tylko extra_fields.titan_group (bez
  // linked_order_id) — anulowanie/przywracanie pary STA↔ST musi ją objąć osobno.
  const findTitanBastionLegIds = useCallback(async (order: Order): Promise<number[]> => {
    // D51: tylko poprawna grupa (dodatnia liczba); zapytanie z oryginalną wartością (liczba / tekst jak w bazie)
    if (titanGroupId(order) == null) return []
    const group = (order.extra_fields as Record<string, unknown>).titan_group
    const { data, error } = await supabase
      .from('orders')
      .select('id')
      .eq('category', 'Bastion')
      .contains('extra_fields', { titan_group: group })
    if (error || !data) return []
    return data.map((r) => Number((r as { id: number }).id)).filter((n) => n !== order.id)
  }, [])

  const handleRestoreOrder = useCallback(
    async (order: Order) => {
      if (!isManager) return
      const id = order.id
      if (id === undefined) {
        pushToast('Brak identyfikatora zamówienia', 'error')
        return
      }
      const linkedId = order.linked_order_id
      const isTitanLinked = isStaTitanLinked(order, [...orders, ...linkedOrders])
      const isDistingPlusLink =
        linkedId != null &&
        (order.category === 'Disting' || (order.category === 'STA' && !isTitanLinked))
      const isTitanLink =
        linkedId != null && (order.category === 'ST' || isTitanLinked)

      // Merge po stronie bazy (RPC) — nie nadpisujemy całego extra_fields
      // lokalną kopią, żeby nie skasować zmian z innych stanowisk
      const restorePatch = { cancelled: false, cancelled_at: '', cancelled_by: '' }
      const { error: upErr } = await supabase.rpc('merge_order_extra_fields', {
        p_order_id: id,
        p_patch: restorePatch,
      })
      if (upErr) {
        pushToast(`Wystąpił błąd: ${upErr.message}`, 'error')
        return
      }

      // Najpierw próbujemy ODWRÓCIĆ anulowanie rezerwacji (działa też po
      // częściowym wydaniu — reserve_stock_for_order widział wtedy wiersze
      // 'released' i nic nie robił); świeża rezerwacja tylko gdy nie było czego przywrócić
      const restoreReservations = async (orderId: number) => {
        const { data: restored, error: resErr } = await supabase.rpc('restore_order_reservations', {
          p_order_id: orderId,
        })
        if (resErr) {
          pushToast(`Ostrzeżenie: przywracanie rezerwacji: ${resErr.message}`, 'error')
          return
        }
        if (Number(restored ?? 0) > 0) {
          pushToast(`Przywrócono ${restored} rezerwacji magazynowych`, 'success')
        } else {
          await reserveStockForOrderWithToasts(orderId)
        }
      }
      await restoreReservations(id)

      if ((isDistingPlusLink || isTitanLink) && linkedId != null) {
        const { error: linkErr } = await supabase.rpc('merge_order_extra_fields', {
          p_order_id: linkedId,
          p_patch: restorePatch,
        })
        if (linkErr) {
          pushToast(`Nie udało się przywrócić powiązania: ${linkErr.message}`, 'error')
          void fetchOrders()
          return
        }
      }

      // Noga Bastion Titana (titan_group) — przywracamy razem z parą STA↔ST
      if (isTitanLink || isTitanLinked) {
        const bastionIds = await findTitanBastionLegIds(order)
        for (const bid of bastionIds) {
          await supabase.rpc('merge_order_extra_fields', { p_order_id: bid, p_patch: restorePatch })
          await restoreReservations(bid)
        }
      }

      if ((isDistingPlusLink || isTitanLink) && linkedId != null) {
        await restoreReservations(linkedId)
      }

      await fetchWarehouseStock()
      void fetchOrders()
    },
    [isManager, orders, linkedOrders, fetchOrders, pushToast, reserveStockForOrderWithToasts, fetchWarehouseStock, findTitanBastionLegIds],
  )

  const handleCancelOrderClick = useCallback((order: Order, opts?: { tylkoNogaBastion?: boolean; dodatkowe?: Order[] }) => {
    if (!isManager) return
    const id = order.id
    if (id === undefined) {
      pushToast('Brak identyfikatora zamówienia', 'error')
      return
    }
    // D43: wydanego zlecenia nie anulujemy (menu chowa akcję; tu obrona dla innych wejść, np. Weryfikacja)
    if (isOrderReleased(order)) {
      pushToast(RELEASED_CANCEL_MSG, 'error')
      return
    }
    // D28 (28.11): noga Bastion zestawu Titan — anulowanie z zakładki Bastion anulowało tylko ją (STA i ST
    // zostawały w produkcji). Pytamy: cały zestaw (anulowanie STA, które kaskadowo obejmuje ST i nogi Bastion)
    // czy tylko Bastion (jak dotąd).
    if (!opts?.tylkoNogaBastion && isTitanBastionOrder(order)) {
      // titan_group = id bazowego STA (sprawdzone na produkcji: 71/71 zestawów)
      const bazaId = titanGroupId(order)
      void (async () => {
        const { data: bazaRow } = await supabase.from('orders').select('*').eq('id', bazaId).maybeSingle()
        const baza = bazaRow as Order | null
        const { data: partnerRow } = baza?.linked_order_id != null
          ? await supabase.from('orders').select('*').eq('id', baza.linked_order_id).maybeSingle()
          : { data: null }
        const partner = partnerRow as Order | null
        if (!baza || !partner || !mozeAnulowacCalyZestawTitan(baza, partner)) {
          // brak bazowego STA / pary STA↔ST (np. zarchiwizowane), już anulowane albo wydane — tylko noga Bastion
          handleCancelOrderClick(order, { tylkoNogaBastion: true })
          return
        }
        setDeleteConfirm({
          title: 'Anuluj zestaw Titan',
          confirmLabel: 'Anuluj cały zestaw',
          altLabel: 'Tylko Bastion',
          cancelLabel: 'Wróć',
          message:
            `Zlecenie nr ${order.order_number} to noga Bastion zestawu Titan (STA nr ${baza.order_number ?? '—'}). ` +
            'Anulować cały zestaw (STA, ST i Bastion)? „Tylko Bastion” anuluje samą nogę Bastion — STA i ST zostaną w produkcji.',
          runAlt: () => handleCancelOrderClick(order, { tylkoNogaBastion: true }),
          // anulowanie STA z pełną kaskadą (ST + nogi Bastion) — z jego własnym potwierdzeniem
          runDelete: async () => { handleCancelOrderClick(baza, { tylkoNogaBastion: true, dodatkowe: [partner] }) },
        })
      })()
      return
    }
    const linkedId = order.linked_order_id
    // D28: przy anulowaniu całego zestawu z zakładki Bastion para STA↔ST nie jest na liście — dokładamy ją z bazy
    const pula = [...orders, ...linkedOrders, ...(opts?.dodatkowe ?? [])]
    const isTitanLinked = isStaTitanLinked(order, pula)
    const isDistingPlusLink =
      linkedId != null &&
      (order.category === 'Disting' || (order.category === 'STA' && !isTitanLinked))

    const isTitanLink =
      linkedId != null && (order.category === 'ST' || isTitanLinked)
    // D43: wydany partner pary / Titana zostaje bez zmian (kaskada go pomija);
    // tu stan z listy — do komunikatu; przed zapisem sprawdzamy jeszcze w bazie
    const linkedLocal = linkedId != null ? pula.find((o) => o.id === linkedId) : undefined
    const linkedReleasedLocal = isOrderReleased(linkedLocal)

    const linkedTabLabel = order.category === 'Disting' ? 'STA' : 'Disting'
    const linkedOrderNr =
      order.category === 'Disting'
        ? String(order.sta_sheet ?? '').trim()
        : order.category === 'STA' && isTitanLink
          ? String(order.st_sheet ?? '').trim()
          : order.category === 'ST'
            ? String(order.sta_ref ?? '').trim()
            : String(order.disting_sheet ?? '').trim()
    const linkedNrDisplay = linkedOrderNr || '—'
    const baseMsg = `Czy na pewno chcesz anulować zamówienie nr ${order.order_number}?`
    const linkedReleasedMsg = `To zamówienie jest powiązane z zamówieniem nr ${linkedNrDisplay}, które jest już wydane — powiązane zostaje bez zmian. ${baseMsg}`
    const message = (isDistingPlusLink || isTitanLink) && linkedReleasedLocal
      ? linkedReleasedMsg
      : isDistingPlusLink
      ? `To zamówienie jest powiązane z zamówieniem nr ${linkedNrDisplay} w ${linkedTabLabel}. Zamówienie powiązane zostanie oznaczone jako anulowane. ${baseMsg}`
      : isTitanLink && order.category === 'STA'
        ? `To zamówienie jest powiązane z zamówieniem Titan nr ${linkedNrDisplay} w ST. Zamówienie powiązane zostanie oznaczone jako anulowane. ${baseMsg}`
        : isTitanLink && order.category === 'ST'
          ? `To zamówienie jest powiązane z zamówieniem STA nr ${linkedNrDisplay}. Zamówienie powiązane zostanie oznaczone jako anulowane. ${baseMsg}`
          : baseMsg

    setDeleteConfirm({
      title: 'Anuluj zamówienie',
      confirmLabel: 'Anuluj zamówienie',
      cancelLabel: 'Wróć',
      message,
      runDelete: async () => {
        const cancelledAt = new Date().toISOString()
        const cancelledBy = currentUser?.initials ?? ''
        // D43: partner pary / Titana anulujemy tylko, gdy nie jest wydany (świeży stan z bazy)
        let cascadeLinked = (isDistingPlusLink || isTitanLink) && linkedId != null
        if (cascadeLinked && linkedId != null) {
          const { data: linkedRow } = await supabase.from('orders').select('id, release_date').eq('id', linkedId).maybeSingle()
          if (isOrderReleased((linkedRow as ReleaseInfo | null) ?? linkedLocal)) cascadeLinked = false
        }
        // Merge po stronie bazy (RPC) — nie nadpisujemy całego extra_fields
        // lokalną kopią, żeby nie skasować zmian z innych stanowisk
        const { data: currentExtra, error } = await supabase.rpc('merge_order_extra_fields', {
          p_order_id: id,
          p_patch: { cancelled: true, cancelled_at: cancelledAt, cancelled_by: cancelledBy },
        })
        if (error) {
          pushToast(`Wystąpił błąd: ${error.message}`, 'error')
          return
        }

        const { error: clearStockErr } = await supabase
          .from('orders')
          .update({ stock_status: null, stock_issues: null })
          .eq('id', id)
        if (clearStockErr) {
          pushToast(`Wystąpił błąd: ${clearStockErr.message}`, 'error')
          return
        }

        if (cascadeLinked && linkedId != null) {
          const { error: linkUpErr } = await supabase.rpc('merge_order_extra_fields', {
            p_order_id: linkedId,
            // noc 28.11 (analiza duplikacji): partner dostaje ten sam pełny znacznik (kto, kiedy) co zlecenie główne
            p_patch: { cancelled: true, cancelled_at: cancelledAt, cancelled_by: cancelledBy },
          })
          if (linkUpErr) {
            pushToast(`Nie udało się oznaczyć powiązania: ${linkUpErr.message}`, 'error')
            // supabase-js nie rzuca wyjątku przy błędzie RPC — try/catch niczego nie łapał
            const { error: zwolnErr } = await supabase.rpc('cancel_order_reservations', { p_order_id: id })
            if (zwolnErr) pushToast(`Nie zwolniono rezerwacji zlecenia: ${zwolnErr.message} — zrób to w Magazynie → Rezerwacje`, 'error')
            await fetchWarehouseStock()
            void fetchOrders()
            return
          }

          const { error: clearLinkedStockErr } = await supabase
            .from('orders')
            .update({ stock_status: null, stock_issues: null })
            .eq('id', linkedId)
          if (clearLinkedStockErr) {
            pushToast(`Wystąpił błąd: ${clearLinkedStockErr.message}`, 'error')
            return
          }
        }

        // Noga Bastion Titana (titan_group) — anulujemy razem z parą STA↔ST
        // (wcześniej Bastion zostawał w produkcji po anulowaniu Titana!)
        if (isTitanLink || isTitanLinked) {
          const bastionAll = await findTitanBastionLegIds(order)
          // D43: wydane nogi Bastion zostają bez zmian
          let bastionIds = bastionAll
          if (bastionAll.length > 0) {
            const { data: bRows, error: bRowsErr } = await supabase.from('orders').select('id, release_date').in('id', bastionAll)
            if (!bRowsErr && bRows) bastionIds = splitCancellableLegs(bRows as ReleaseInfo[]).cancel
          }
          for (const bid of bastionIds) {
            // noc 28.11 (analiza duplikacji): błędy nogi Bastion były ignorowane (try/catch nie łapie błędu RPC) —
            // noga mogła zostać w produkcji z rezerwacjami bez żadnego komunikatu
            const { error: bMergeErr } = await supabase.rpc('merge_order_extra_fields', {
              p_order_id: bid,
              p_patch: { cancelled: true, cancelled_at: cancelledAt, cancelled_by: cancelledBy },
            })
            if (bMergeErr) {
              pushToast(`Nie anulowano nogi Bastion zestawu Titan (${bMergeErr.message}) — anuluj ją ręcznie w zakładce Bastion`, 'error')
              continue
            }
            await supabase.from('orders').update({ stock_status: null, stock_issues: null }).eq('id', bid)
            const { error: bResErr } = await supabase.rpc('cancel_order_reservations', { p_order_id: bid })
            if (bResErr) pushToast(`Nie zwolniono rezerwacji nogi Bastion: ${bResErr.message} — zrób to w Magazynie → Rezerwacje`, 'error')
          }
        }

        try {
          const { error: retErr } = await supabase.rpc('cancel_order_reservations', { p_order_id: id })
          if (retErr) {
            pushToast(`Ostrzeżenie: błąd zwolnienia rezerwacji: ${retErr.message}`, 'error')
          }
        } catch (err) {
          console.error('cancel_order_reservations error:', err)
          pushToast('Ostrzeżenie: nie udało się zwolnić rezerwacji magazynowych', 'error')
        }
        if (cascadeLinked && linkedId != null) {
          try {
            const { error: retErr2 } = await supabase.rpc('cancel_order_reservations', { p_order_id: linkedId })
            if (retErr2) {
              pushToast(`Ostrzeżenie: błąd zwolnienia rezerwacji (powiązane): ${retErr2.message}`, 'error')
            }
          } catch (err) {
            console.error('cancel_order_reservations error (linked):', err)
            pushToast('Ostrzeżenie: nie udało się zwolnić rezerwacji magazynowych (powiązane)', 'error')
          }
        }
        await fetchWarehouseStock()
        await fetchSmartRop()
        await fetchOrders()

        pushToast('Zamówienie zostało anulowane', 'success')
        setOrders((prev) =>
          prev.map((o) => {
            if (o.id === id) {
              return {
                ...o,
                extra_fields: (currentExtra as Order['extra_fields']) ?? o.extra_fields,
                stock_status: null,
                stock_issues: null,
              }
            }
            if (linkedId != null && o.id === linkedId && cascadeLinked) {
              return {
                ...o,
                extra_fields: mergeOrderExtraFields(o.extra_fields, { cancelled: true }),
                stock_status: null,
                stock_issues: null,
              }
            }
            return o
          }),
        )
      },
    })
  }, [isManager, orders, linkedOrders, fetchOrders, fetchWarehouseStock, fetchSmartRop, pushToast, currentUser, setDeleteConfirm, findTitanBastionLegIds])

  // Wypełnia formularz właściwej kategorii danymi zlecenia i zwraca dokładnie to,
  // co trafiło do formularza — to jest zrzut do pytania o niezapisane zmiany
  // (porównanie z surowym zleceniem pytało zawsze: formularz ST/Bastion nie ma
  // części pól zlecenia, a domyślne wartości różnią się od pustych w bazie).
  const fillFormFromOrder = useCallback(
    (category: string, order: Order, patch: Record<string, unknown> = {}): Record<string, unknown> => {
      if (category === 'STA' || category === 'Disting') {
        const f = { ...orderToStaForm(order), ...patch } as StaOrderFormData
        setStaFormData(f)
        return f
      }
      if (category === 'ST') {
        const f = { ...orderToStForm(order), ...patch } as StOrderFormData
        setStFormData(f)
        return f
      }
      if (category === 'Techniczne') {
        const f = { ...orderToTechniczneForm(order), ...patch } as TechniczneOrderFormData
        setTechniczneFormData(f)
        return f
      }
      if (category === 'Bastion') {
        const f = { ...orderToBastionForm(order), ...patch } as BastionOrderFormData
        setBastionFormData(f)
        return f
      }
      const f = { ...orderToLegacyForm(order), ...patch } as NewOrderFormData
      setFormData(f)
      return f
    },
    [],
  )

  // 09.12 (decyzja Tymka): zlecenie OTWIERA każdy (biuro, hala) — do podglądu; edycja i zapis tylko kierownik
  // (OrderFormModal: readOnlyView = !isManager → pola zablokowane, bez „Zapisz”)
  const openEditOrderModal = useCallback((order: Order) => {
    if (order.id === undefined) {
      pushToast('Brak identyfikatora zamówienia — nie można edytować', 'error')
      return
    }
    setEditingOrderId(order.id)
    setEditingOrderBaseline(order)
    setShowCompanyDropdown(false)
    const rawCategory = String(order.category ?? '')
    const isKnownCategory = (TABS as readonly string[]).includes(rawCategory)
    const resolvedCategory =
      isKnownCategory
        ? rawCategory
        : rawCategory.toLowerCase().includes('bastion')
          ? 'Bastion'
          : 'Disting'
    setOrderFormOpenSnapshot(fillFormFromOrder(resolvedCategory, order))
    setIsModalOpen(true)
  }, [isManager, pushToast, setShowCompanyDropdown, fillFormFromOrder, setOrderFormOpenSnapshot])

  const handleDuplicateOrder = useCallback(async (order: Order) => {
    if (!isManager) return
    const rawCategory = String(order.category ?? '')
    const isKnownCategory = (TABS as readonly string[]).includes(rawCategory)
    const resolvedCategory = isKnownCategory
      ? rawCategory
      : rawCategory.toLowerCase().includes('bastion')
        ? 'Bastion'
        : 'Disting'

    const newNr = await fetchNextOrderNumber(resolvedCategory)

    setEditingOrderId(null)
    setEditingOrderBaseline(null)
    setShowCompanyDropdown(false)

    const isSta = resolvedCategory === 'STA' || resolvedCategory === 'Disting'
    setOrderFormOpenSnapshot(
      fillFormFromOrder(resolvedCategory, order, {
        order_number: newNr,
        // Wyczyść etapy produkcji — nowe zamówienie zaczyna od zera
        ...(isSta ? { stage1: '', stage2_1: '', stage2_2: '', stage3: '', stage4: '', stage5: '' } : {}),
      }),
    )
    setIsModalOpen(true)
    pushToast(`Duplikowanie zamówienia — nowy nr ${newNr}`, 'info')
  }, [isManager, fetchNextOrderNumber, pushToast, setShowCompanyDropdown, fillFormFromOrder, setOrderFormOpenSnapshot])

  const closeNewOrderModal = useCallback(() => {
    if (isSaving) {
      return
    }
    setOrderFormErrors([])
    setIsModalOpen(false)
    setEditingOrderId(null)
    setEditingOrderBaseline(null)
  }, [isSaving])

  // testy 27.11 (runda 3): zamknięcie całego okna programu z otwartym, zmienionym formularzem zlecenia pyta
  // (Electron: will-prevent-unload) — to samo porównanie co przy zamykaniu samego okna zlecenia
  const zlecenieZmienioneRef = useRef<() => boolean>(() => false)
  zlecenieZmienioneRef.current = () => {
    if (!isModalOpen) return false
    const active =
      activeTab === 'STA' || activeTab === 'Disting' ? staFormData
        : activeTab === 'ST' ? stFormData
          : activeTab === 'Techniczne' ? techniczneFormData
            : activeTab === 'Bastion' ? bastionFormData
              : formData
    return isOrderFormDirty(orderFormOpenSnapshot, active as Record<string, unknown>)
  }
  useEffect(() => zarejestrujNiezapisane(() => zlecenieZmienioneRef.current()), [])

  const handleRequestCloseOrderModal = useCallback(() => {
    if (isSaving) return
    const isDirty = (() => {
      const active =
        activeTab === 'STA' || activeTab === 'Disting'
          ? staFormData
          : activeTab === 'ST'
            ? stFormData
            : activeTab === 'Techniczne'
              ? techniczneFormData
              : activeTab === 'Bastion'
                ? bastionFormData
                : formData

      // Zrzut formularza z chwili otwarcia (nowe / edycja / duplikat / weryfikacja)
      // — porównujemy WSZYSTKIE pola formularza, nie wybraną listę
      return isOrderFormDirty(orderFormOpenSnapshot, active as Record<string, unknown>)
    })()

    if (!isDirty) {
      closeNewOrderModal()
      return
    }

    setDeleteConfirm({
      title: 'Zamknij formularz',
      confirmLabel: 'Zamknij bez zapisu',
      cancelLabel: 'Wróć do formularza',
      message: 'Formularz zawiera niezapisane dane. Czy na pewno chcesz go zamknąć?',
      runDelete: async () => {
        closeNewOrderModal()
      },
    })
  }, [
    isSaving,
    activeTab,
    orderFormOpenSnapshot,
    staFormData,
    stFormData,
    techniczneFormData,
    bastionFormData,
    formData,
    closeNewOrderModal,
    setDeleteConfirm,
  ])

  const handleOpenReviewOrder = useCallback(
    async (orderId: number) => {
      let order = orders.find((o) => o.id === orderId)
      if (!order) {
        const { data, error } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle()
        if (error || !data) {
          console.error('handleOpenReviewOrder fetch failed', error)
          pushToast('Nie znaleziono zamówienia w bazie', 'error')
          return
        }
        order = data as Order
      }

      const category = String(order.category ?? '')
      if ((EDITABLE_CATEGORIES as readonly string[]).includes(category)) {
        setActiveTab(category as (typeof TABS)[number])
      } else {
        pushToast(
          `Zamówienie ma fikcyjną kategorię "${category}". Otwieram modal w Bastion — wybierz poprawną kategorię i zapisz.`,
          'info',
        )
        setActiveTab('Bastion')
      }
      setActiveSubTab('Zamówienia')
      setTimeout(() => openEditOrderModal(order!), 100)
    },
    [orders, pushToast, openEditOrderModal, setActiveTab, setActiveSubTab],
  )

  const handleMarkVerified = useCallback(
    async (orderId: number) => {
      // appConfirm zamiast window.confirm — natywny dialog w Electronie
      // potrafił zabić fokus klawiatury w całej apce (zgłoszenie #56)
      const confirmed = await appConfirm(
        'Czy na pewno oznaczyć zamówienie jako zweryfikowane? Zniknie z listy weryfikacji.',
        { title: 'Weryfikacja zamówienia', confirmLabel: 'Oznacz jako zweryfikowane' },
      )
      if (!confirmed) return
      const { error } = await supabase.rpc('mark_bot_order_verified', { p_order_id: orderId })
      if (error) {
        pushToast(`Błąd: ${error.message}`, 'error')
        return
      }
      pushToast('Zamówienie oznaczone jako zweryfikowane', 'success')
      await fetchOrdersNeedingReview()
      await fetchOrders()
    },
    [fetchOrders, fetchOrdersNeedingReview, pushToast],
  )

  const handleCancelReviewOrder = useCallback(
    async (orderId: number) => {
      // Zakładka Weryfikacja nie trzyma zamówień w stanie `orders` (to stan
      // aktywnej kategorii) — find zawsze pudłował i „Anuluj" kończył się
      // błędem „Nie znaleziono zamówienia". Dociągamy wiersz z bazy.
      let order = orders.find((o) => o.id === orderId)
      if (!order) {
        const { data, error } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle()
        if (error || !data) {
          pushToast(`Nie znaleziono zamówienia${error ? `: ${error.message}` : ''}`, 'error')
          return
        }
        order = data as Order
      }
      handleCancelOrderClick(order)
    },
    [orders, pushToast, handleCancelOrderClick],
  )

  const openOrderFromWarehouseMovement = useCallback(
    async (movement: WarehouseMovementRow) => {
      if (!movement.order_id) return
      const { data, error } = await supabase.from('orders').select('*').eq('id', movement.order_id).single()
      if (error || !data) {
        pushToast(`Nie udało się otworzyć zamówienia: ${error?.message ?? 'brak danych'}`, 'error')
        return
      }
      const order = data as Order
      const category = order.category as (typeof TABS)[number]
      setActiveTab(category)
      setActiveSubTab('Zamówienia')

      // Aluminium nie ma formularza — szczegóły (pozycje, PDF-y) otwiera App
      if (category === 'Aluminium') {
        onOpenAluOrder?.(order)
        return
      }

      if (category === 'DrzwiWewnetrzne') {
        const { data: itemsData, error: itemsError } = await supabase
          .from('order_internal_door_items')
          .select(INT_DOOR_ITEMS_SELECT)
          .eq('order_id', movement.order_id)
        if (!itemsError) {
          const mapped = ((itemsData ?? []) as Array<Record<string, unknown>>).map(mapIntDoorItemRow)
          setInternalDoorItems(mapped)
        }
        openInternalDoorDetails(order)
        return
      }

      if (!isManager) return
      if (order.id === undefined) return
      setEditingOrderId(order.id)
      setEditingOrderBaseline(order)
      setShowCompanyDropdown(false)
      setOrderFormOpenSnapshot(fillFormFromOrder(category, order))
      setIsModalOpen(true)
    },
    [isManager, openInternalDoorDetails, pushToast, setActiveTab, setActiveSubTab, setShowCompanyDropdown, fillFormFromOrder, onOpenAluOrder, setOrderFormOpenSnapshot],
  )

  const handleShowOrderHistory = useCallback((order: Order) => {
    setHistoryModal({
      open: true,
      orderId: order.id ?? null,
      orderNumber: order.order_number ?? null,
    })
  }, [])

  const handleGlassReceived = useCallback(
    async (orderId: number) => {
      const today = new Date().toLocaleDateString('sv-SE') // lokalna data
      // Disting Plus: para dzieli te same szyby — odbiór także u partnera,
      // inaczej druga strona dalej świeci „Brak szkła”
      const partnerId = orders.find((o) => o.id === orderId)?.linked_order_id ?? null
      const ids = partnerId != null ? [orderId, partnerId] : [orderId]
      const { data, error } = await supabase
        .from('orders')
        .update({ glass_received: true, glass_received_date: today })
        .in('id', ids)
        .is('glass_received_date', null)
        .select('id')
      if (error) {
        pushToast(`Nie zapisano odbioru szyby: ${error.message}`, 'error')
        return
      }
      if (!data || data.length === 0) {
        pushToast('Nie zapisano odbioru (brak uprawnień albo już oznaczone)', 'error')
        return
      }
      const done = new Set(data.map((r: { id: number }) => r.id))
      setOrders((prev) =>
        prev.map((o) =>
          o.id !== undefined && done.has(o.id) ? { ...o, glass_received: true, glass_received_date: today } : o,
        ),
      )
      pushToast('Szyba oznaczona jako odebrana', 'success')
    },
    [pushToast, orders],
  )

  const confirmProductionStageRevert = useCallback(async () => {
    if (!stageRevertTarget) return
    const order = orders.find((o) => o.id === stageRevertTarget.orderId)
    if (!order || order.id === undefined) {
      // Zamówienie zniknęło (np. odświeżenie/usunięcie) — zamknij popup, nie zostawiaj go wiszącego
      setStageRevertTarget(null)
      return
    }
    // Zwrot wydanych pozycji etapu (ZWR) + wyczyszczenie etapu w JEDNEJ transakcji
    // (revert_order_stage) — pomyłkowe oznaczenie nie mogło zostawić towaru zdjętego
    // ze stanu; wcześniej pracownik czyścił etap, a zwrot odrzucało „Tylko kierownik”
    const stageKey = stageRevertTarget.stageKey
    setProductionStageUpdating(String(order.id))
    markLocalStageWrite(order.id, stageKey)
    const { data: zwr, error: revertErr } = await supabase.rpc('revert_order_stage', {
      p_order_id: order.id,
      p_stage_key: stageKey,
    })
    setProductionStageUpdating(null)
    if (revertErr) {
      pushToast(`Nie cofnięto etapu: ${revertErr.message}`, 'error')
      setStageRevertTarget(null)
      return
    }
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== order.id) return o
        const current = parseProductionStages(o.production_stages, o.category)
        return { ...o, production_stages: { ...current, [stageKey]: '' } }
      }),
    )
    await syncMirrorStagesToLinkedOrder(order, stageKey, '')
    if ((zwr ?? []).length > 0) {
      pushToast(`Etap cofnięty — zwrócono na magazyn ${(zwr as unknown[]).length} pozycji (ZWR)`, 'success')
      await fetchWarehouseStock()
    }
    setStageRevertTarget(null)
  }, [stageRevertTarget, orders, syncMirrorStagesToLinkedOrder, pushToast, fetchWarehouseStock])

  const confirmReleaseClear = useCallback(async () => {
    if (!releaseClearTarget) return
    await applyReleaseDateUpdate(releaseClearTarget.orderId, null)
    // Zwrot pozycji wydanych wydaniem końcowym (etapy oznaczone jako zrobione
    // zostają zużyte) — wcześniej cofnięcie wydania nie oddawało nic na stan
    try {
      const { data: zwr, error: zwrErr } = await supabase.rpc('return_remaining_for_order', {
        p_order_id: releaseClearTarget.orderId,
      })
      if (zwrErr) {
        pushToast(`Ostrzeżenie: zwrot na magazyn nie powiódł się: ${zwrErr.message}`, 'error')
      } else if ((zwr ?? []).length > 0) {
        pushToast(`Zwrócono na magazyn ${(zwr as unknown[]).length} pozycji (ZWR)`, 'success')
        await fetchWarehouseStock()
      }
    } catch (err) {
      console.error('return_remaining_for_order error:', err)
    }
    setReleaseClearTarget(null)
  }, [releaseClearTarget, applyReleaseDateUpdate, pushToast, fetchWarehouseStock])

  // Computed values used in App.tsx as memos
  const topLightDimsFilled =
    staFormData.top_light_w_mm.trim() !== '' || staFormData.top_light_h_mm.trim() !== ''
  const sidePanelAFilled = staFormData.side_panel_a_w_mm.trim() !== ''
  const sidePanelBFilled = staFormData.side_panel_b_w_mm.trim() !== ''

  const autoTopLightWidth = (() => {
    if (activeTab !== 'STA' && activeTab !== 'Disting') return ''
    return calcTopLightWidth(staFormData, activeTab, dimensionMap)
  })()

  const autoSidePanelHeight = (() => {
    if (activeTab !== 'STA' && activeTab !== 'Disting') return ''
    return calcSidePanelHeight(staFormData, activeTab, dimensionMap)
  })()

  const isReleaseDateEmptyFn = isReleaseDateEmpty

  return {
    // state
    alertsBadgeCount,
    setAlertsBadgeCount,
    orders,
    setOrders,
    internalDoorItems,
    setInternalDoorItems,
    linkedOrders,
    setLinkedOrders,
    loading,
    setLoading,
    isModalOpen,
    setIsModalOpen,
    internalDoorOrderModal,
    setInternalDoorOrderModal,
    internalDoorDetailsModal,
    setInternalDoorDetailsModal,
    editingOrderId,
    setEditingOrderId,
    editingOrderBaseline,
    setEditingOrderBaseline,
    orderFormOpenSnapshot,
    setOrderFormOpenSnapshot,
    isSaving,
    setIsSaving,
    formData,
    setFormData,
    staFormData,
    setStaFormData,
    stFormData,
    setStFormData,
    bastionFormData,
    setBastionFormData,
    techniczneFormData,
    setTechniczneFormData,
    orderFormErrors,
    setOrderFormErrors,
    orderModalConfigRows,
    setOrderModalConfigRows,
    searchTerm,
    setSearchTerm,
    selectedProductionDay,
    setSelectedProductionDay,
    hideCompletedOrders,
    setHideCompletedOrders,
    showCancelledOrders,
    setShowCancelledOrders,
    sourceFilter,
    dateFilter,
    setDateFilter,
    setSourceFilter,
    stageRevertTarget,
    setStageRevertTarget,
    productionStageUpdating,
    setProductionStageUpdating,
    releaseClearTarget,
    setReleaseClearTarget,
    releaseDateUpdating,
    setReleaseDateUpdating,
    rushUpdatingOrderId,
    setRushUpdatingOrderId,
    historyModal,
    setHistoryModal,
    // computed
    topLightDimsFilled,
    sidePanelAFilled,
    sidePanelBFilled,
    autoTopLightWidth,
    autoSidePanelHeight,
    filteredCompanies,
    filteredStaCompanies,
    filteredStCompanies,
    filteredBastionCompanies,
    filteredTechniczneCompanies,
    isReleaseDateEmptyFn,
    // functions
    fetchAlertsBadgeCount,
    submitOnEnterInInput,
    applyProductionStagesUpdate,
    syncMirrorStagesToLinkedOrder,
    applyReleaseDateUpdate,
    stageReleaseShortage,
    confirmStageReleaseForce,
    cancelStageRelease,
    toggleOscReceived,
    fetchNextOrderNumber,
    markProductionStageWithProfileInitials,
    setProductionStageSpecial,
    fetchInternalDoorItemsForVisibleOrders,
    refreshInternalDoorItems,
    fetchOrders,
    handleFormChange,
    handleCompanySelect,
    handleStaCompanySelect,
    handleStaFormChange,
    handleStFormChange,
    handleStCompanySelect,
    handleBastionFormChange,
    autoPatchStaForm,
    autoPatchBastionForm,
    handleBastionCompanySelect,
    handleTechniczneFormChange,
    handleTechniczneCompanySelect,
    handleCompanyAutocompleteKeyDown,
    sendGlassOrderWebhook,
    stampGlassOrdered,
    handleSaveOrder,
    openNewOrderModal,
    openCreateInternalDoorOrder,
    openEditInternalDoorOrder,
    openInternalDoorDetails,
    closeInternalDoorDetails,
    ensureInternalDoorItems,
    handleRushToggle,
    handleProblemToggle,
    handleBastionSalesChangesUpdate,
    handleBastionProductionPriorityUpdate,
    handleBastionLabelToggle,
    handleRestoreOrder,
    handleCancelOrderClick,
    openEditOrderModal,
    handleDuplicateOrder,
    closeNewOrderModal,
    handleRequestCloseOrderModal,
    handleOpenReviewOrder,
    handleMarkVerified,
    handleCancelReviewOrder,
    openOrderFromWarehouseMovement,
    handleShowOrderHistory,
    handleGlassReceived,
    confirmProductionStageRevert,
    confirmReleaseClear,
  }
}
