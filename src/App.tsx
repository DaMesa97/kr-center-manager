import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type MouseEvent,
} from 'react'
import './App.css'
import { supabase } from './supabaseClient'
import { useToasts } from './hooks/useToasts'
import { useAuth } from './hooks/useAuth'
import { useWarehouse } from './hooks/useWarehouse'
import { useConfig } from './hooks/useConfig'
import { useAudit } from './hooks/useAudit'
import { useArchive } from './hooks/useArchive'
import { useMyStation } from './hooks/useMyStation'
import { useOrderComments } from './hooks/useOrderComments'
import { useStats } from './hooks/useStats'
import { useUsers } from './hooks/useUsers'
import { useCompanies } from './hooks/useCompanies'
import { useShipping } from './hooks/useShipping'
import { useComplaints } from './hooks/useComplaints'
import { useOrders } from './hooks/useOrders'
import { useApiKeys } from './hooks/useApiKeys'
import {
  CONFIG_DICTIONARIES,
  EDITABLE_CATEGORIES,
  EXCLUSION_FIELD_LABELS,
  EXCLUSION_FIELD_TO_OPTION_TYPE,
  INITIAL_COMPLAINT_FORM_DATA,
  INITIAL_USER_FORM,
  ST_MIXED_STAGE_DEFS,
  ST_STAGE_DEFS,
  ST_TITAN_STAGE_DEFS,
  TABS,
  WAREHOUSE_TABS,
  WAREHOUSE_TAB_SUBTABS,
  isWarehouseTabName,
} from './constants'
import type { WarehouseTab } from './constants'
import {
  canEditBastionSalesChanges,
  calcExtensionDims,
  getExtQty,
  getOrderAgeStatus,
  getOrderStageDefinitions,
  parseProductionStages,
  getTableStageDefinitions,
  isExtSideActive,
  isAppVersionOlder,
  isFieldValueExcluded,
  isReleaseDateEmpty,
  isRushOrderSequence,
  bastionFrameOptionForOrder,
  isStTitanOrder,
  isStTitanSystemLabel,
  profileDepartmentLabel,
  profileRoleLabel,
  setExtQty,
  tabsForUserDepartment,
} from './utils'
import DeleteConfirmDialog from './components/DeleteConfirmDialog'
import StockShortageDialog from './components/StockShortageDialog'
import { AppDialogHost, appPrompt } from './lib/appDialogs'
import GlobalSpinner from './components/GlobalSpinner'
import ToastStack from './components/ToastStack'
import StageRevertPopup from './components/StageRevertPopup'
import StageSpecialMenu from './components/StageSpecialMenu'
import { useErpRetry } from './hooks/useErpRetry'
import { useExcelSync } from './hooks/useExcelSync'
import type { ReviewFocus } from './components/OrdersNeedingReviewView'
import { STAGE_NA, holdValue } from './lib/stageSpecial'
import { screwingBlockedByOrderId } from './lib/bastionBatches'
import { DATE_FILTER_ALL, dateInRange, isDateFilterActive, resolveDateRange } from './lib/dateRange'

/** Zakładki, w których filtr dnia produkcji jest widoczny (i tylko tam działa) — testy 27.11 (runda 3). */
const pokazFiltrDnia = (tab: string) => tab !== 'Aluminium' && tab !== 'DrzwiWewnetrzne'
/** Zakładki z filtrem źródła bot / ręczne. */
const pokazFiltrZrodla = (tab: string) => ['STA', 'Disting', 'ST', 'Techniczne', 'Bastion'].includes(tab)
/** Kategorie, dla których jest karta zlecenia (DW i Aluminium mają własne okna). */
const KATEGORIE_Z_KARTA: readonly string[] = ['STA', 'Disting', 'ST', 'Bastion', 'Techniczne']
/** #178: filtr System / Model (dokładna wartość) — Techniczne mają jeden system, DW i Aluminium żadnego. */
const pokazFiltrKolumn = (tab: string) => ['STA', 'Disting', 'ST', 'Bastion'].includes(tab)
import ReleaseClearPopup from './components/ReleaseClearPopup'
import UsersView from './components/UsersView'
import ContractorsView from './components/ContractorsView'
import GlassView from './components/GlassView'
import ConfigView from './components/ConfigView'
import ComplaintsView from './components/ComplaintsView'
import StOrdersTableView from './components/StOrdersTableView'
import TechniczneOrdersTableView from './components/TechniczneOrdersTableView'
import StaDistingOrdersTableView from './components/StaDistingOrdersTableView'
import BastionOrdersTableView from './components/BastionOrdersTableView'
import BastionBatchesPanel from './components/BastionBatchesPanel'
import { useBastionBatches } from './hooks/useBastionBatches'
import BastionExtrasPanel from './components/BastionExtrasPanel'
import { useBastionExtras } from './hooks/useBastionExtras'
import InternalDoorOrdersTable from './components/InternalDoorOrdersTable'
import InternalDoorFiltersBar from './components/InternalDoorFiltersBar'
import { useOrderPicks } from './hooks/useOrderPicks'
import { canPick, canPickIntDoor } from './lib/orderPicks'
import { zkpCanDisableOrderZkp } from './lib/aluDossier'
import { ZKP_PIN_WLACZONY } from './lib/zkpPin'
import { INT_DOOR_FILTER_DEFAULT, canMapOptimaCodes, isOptimaClosed, isOrderCancelled, matchesIntDoorFilter, summarizeItems, type IntDoorFilter, type ItemsSummary } from './lib/optimaRo'
import { isOptimaImportedComponent } from './lib/internalWarehouse'
import AluOrdersTable from './components/AluOrdersTable'
import AluOrderDetailsModal from './components/AluOrderDetailsModal'
import ArchivedOrderDetailsModal from './components/ArchivedOrderDetailsModal'
import AluImportModal, { type AluImportOpts } from './components/AluImportModal'
import { useAluOrders } from './hooks/useAluOrders'
import type { AluLpParseResult, AluPosition, OrderDocumentKind } from './types'
import OrderFormModal from './components/OrderFormModal'
import StatsView from './components/StatsView'
import WarehouseView from './components/WarehouseView'
import DocumentDetailsModal from './components/warehouse/DocumentDetailsModal'
import MmFormModal from './components/warehouse/MmFormModal'
import PzFormModal from './components/warehouse/PzFormModal'
import RecipeEditorModal from './components/warehouse/RecipeEditorModal'
import FinishedDoorComponentFormModal from './components/warehouse/FinishedDoorComponentFormModal'
import ComponentHistoryModal from './components/warehouse/ComponentHistoryModal'
import SessionWarningModal from './components/SessionWarningModal'
import AuditLogView from './components/AuditLogView'
import OrderHistoryModal from './components/OrderHistoryModal'
import KartaZlecenia, { type ZakladkaKarty } from './components/KartaZlecenia'
import ArchiveView from './components/ArchiveView'
import ShippingView from './components/ShippingView'
import LogisticsDeskView from './components/LogisticsDeskView'
import ShippingDetailsModal from './components/ShippingDetailsModal'
import WorkerStagesModal from './components/WorkerStagesModal'
import HalaView from './components/HalaView'
import PlanProdukcjiView from './components/PlanProdukcjiView'
import SzybkieFiltryPasek from './components/SzybkieFiltryPasek'
import MasoweEtapyDialog, { etapyZlecenia, type TrybMasowy } from './components/MasoweEtapyDialog'
import ZmienDzienDialog from './components/ZmienDzienDialog'
import { UKLADY_KOLUMN, ustawUkladKolumn, useUkladKolumn } from './lib/ukladKolumn'
import {
  SZYBKIE_FILTRY,
  czytajWidoki,
  dodajWidok,
  filtrujSzybkie,
  licznikiSzybkich as policzSzybkie,
  normalizujFiltry,
  opcjeKolumny,
  pasujeDoKolumny,
  takieSameFiltry,
  zapiszWidoki,
  type StanFiltrow,
  type SzybkiFiltr,
  type ZapisanyWidok,
} from './lib/szybkieFiltry'
import { podsumowaniePilnych } from './lib/pilneMasowo'
import { ackStationProblem, clearStationProblem, zapytajCoZrobiono } from './lib/stationProblemRpc'
import { getOrderProblem } from './lib/orderProblem'
import MyStationView from './components/MyStationView'
import StageWorkerConfirmDialog from './components/StageWorkerConfirmDialog'
import { workersForStage } from './lib/stationLogic'
import OrderCommentsPanel from './components/OrderCommentsPanel'
import AppHeader from './components/AppHeader'
import Sidebar from './components/Sidebar'
import { czytajZapisanyStart, domyslnyStart, startZalezyOdStanowiska, wybierzStart, zapiszStart } from './lib/ekranStartowy'
import LabelsView from './components/LabelsView'
import HelpView from './components/HelpView'
import FeedbackView from './components/FeedbackView'
import ZkpView from './components/zkp/ZkpView'
import ShipmentsView from './components/shipments/ShipmentsView'
import CrmView from './components/crm/CrmView'
import { useCrmAccess } from './hooks/useCrmAccess'
import FeedbackFab from './components/FeedbackFab'
import PrintLabelModal from './components/PrintLabelModal'
import BatchPrintComboModal from './components/BatchPrintComboModal'
import { can, canCreateComplaintRole, canEditPrintTemplates, canManageUsers, isAdminRole, isCategoryScoped, isManagerRole, isSuperadminRole, scopeByCategory, usersScopeFor } from './lib/permissions'
import { findCompanyInfo } from './lib/companyMatch'
import { ORDER_LIST_COLUMNS, brakKolumnyWLiscie, orderSelect } from './lib/orderColumns'
import { mergeIncomingStages } from './lib/stageWrites'
import InternalDoorOrderModal from './components/InternalDoorOrderModal'
import InternalDoorOrderDetailsModal from './components/InternalDoorOrderDetailsModal'
import OrdersNeedingReviewView from './components/OrdersNeedingReviewView'
import { findSuspectedDuplicates, type DuplicateCandidate } from './lib/duplicateDetect'
import SupplierFormModal from './components/config/SupplierFormModal'
import ShoppingListModal from './components/warehouse/ShoppingListModal'
import PurchaseOrderDetailsModal from './components/warehouse/PurchaseOrderDetailsModal'
import PurchaseOrderReceiveModal from './components/warehouse/PurchaseOrderReceiveModal'
import DeliveryStartModal from './components/warehouse/DeliveryStartModal'
import ContractorModal from './components/ContractorModal'
import ConfigOptionModal from './components/ConfigOptionModal'
import UserModal from './components/UserModal'
import ComplaintFormModal from './components/ComplaintFormModal'
import OrdersFilters from './components/OrdersFilters'
import IntegrationsView from './components/IntegrationsView'
import UpdateBanner from './components/UpdateBanner'
import UpdateBlocker from './components/UpdateBlocker'
import OverdueBanner from './components/OverdueBanner'
import OrdersRowLegend from './components/OrdersRowLegend'
import GlobalSearch, { type SearchResult } from './components/GlobalSearch'
import { useWersjaKalendarza } from './hooks/usePrzerwyFirmy'
import DashboardView from './components/DashboardView'
import Spinner from './components/Spinner'
import type {
  ArchivedOrder,
  WarehouseMovementRow,
  Complaint,
  ConfigExclusion,
  ConfigOptionRecord,
  DeleteConfirmState,
  Order,
  StaConfigRow,
  SubTab,
  WarehouseSubTab,
} from './types'
import { isExtraCancelled } from './lib/orderCancelled'
import { titanGroupId } from './lib/titanGroup'

function LoginScreen({
  username,
  password,
  submitting,
  error,
  onUsernameChange,
  onPasswordChange,
  onSubmit,
}: {
  username: string
  password: string
  submitting: boolean
  /** błąd ostatniej próby — na stałe pod formularzem, do następnej próby */
  error: string | null
  onUsernameChange: (v: string) => void
  onPasswordChange: (v: string) => void
  onSubmit: (e: FormEvent) => void
}) {
  const [showPassword, setShowPassword] = useState(false)
  return (
    <main className="login-screen">
      <div className="login-card">
        <h1 className="login-title">KR Center Manager</h1>
        <form className="login-form" onSubmit={onSubmit}>
          <label className="login-field">
            <span className="login-label">Nazwa użytkownika</span>
            <input
              type="text"
              className="login-input"
              autoComplete="username"
              autoFocus
              value={username}
              onChange={(e) => onUsernameChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.currentTarget.form?.requestSubmit()
                }
              }}
              disabled={submitting}
            />
          </label>
          <label className="login-field">
            <span className="login-label">Hasło</span>
            <span className="login-password-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                className="login-input"
                autoComplete="current-password"
                value={password}
                onChange={(e) => onPasswordChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    e.currentTarget.form?.requestSubmit()
                  }
                }}
                disabled={submitting}
              />
              <button
                type="button"
                className="login-password-toggle"
                onClick={() => setShowPassword((v) => !v)}
                title={showPassword ? 'Ukryj hasło' : 'Pokaż hasło'}
                aria-label={showPassword ? 'Ukryj hasło' : 'Pokaż hasło'}
                tabIndex={-1}
              >
                {showPassword ? 'Ukryj' : 'Pokaż'}
              </button>
            </span>
          </label>
          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}
          <button type="submit" className="btn btn-success login-submit-btn" disabled={submitting}>
            {submitting ? 'Logowanie…' : 'Zaloguj się'}
          </button>
        </form>
      </div>
    </main>
  )
}

function App() {
  const [activeTab, setActiveTab] = useState<(typeof TABS)[number]>('STA')
  const [activeSubTab, setActiveSubTab] = useState<SubTab>('Zamówienia')
  // 09.12: podzakładka do ustawienia po zmianie kategorii (menu „Szkło” → STA/Disting + Naświetla)
  const pendingSubTabRef = useRef<SubTab | null>(null)
  // Bastion: przełącznik „Tylko TITAN" (#117) — nogi Bastion trójek Titan (modele G-)
  const [bastionTitanOnly, setBastionTitanOnly] = useState(false)
  const [activeWarehouseSubTab, setActiveWarehouseSubTab] = useState<WarehouseSubTab>('Stany')
  const { toasts, pushToast, dismissToast } = useToasts()
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState | null>(null)
  const [globalLoading, setGlobalLoading] = useState(false)
  const [wykonawcaFilter, setWykonawcaFilter] = useState<string[]>([])
  // #178 (Tymek 16.12): System / Model — dokładna wartość (szukajka „disting” łapie też DISTING PLUS)
  const [systemFilter, setSystemFilter] = useState('')
  const [modelFilter, setModelFilter] = useState('')
  // audyt UX etap 5: szybkie filtry nad listą (Pilne, Problem z hali, Wstrzymane, Po terminie, Zbliża się)
  const [szybkie, setSzybkie] = useState<SzybkiFiltr[]>([])
  const [isFilterPending, startFilterTransition] = useTransition()
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false)
  const didSetDefaultTabRef = useRef(false)

  // Refs for circular dependency between useWarehouse <-> useOrders
  const fetchOrdersRef = useRef(async () => {})
  const setOrdersRef = useRef<React.Dispatch<React.SetStateAction<Order[]>>>(() => {})
  const setAlertsBadgeCountRef = useRef<(n: number) => void>(() => {})

  const {
    activeConfigSubTab,
    setActiveConfigSubTab,
    selectedConfigCategory,
    setSelectedConfigCategory,
    selectedConfigDictKey,
    setSelectedConfigDictKey,
    selectedConfigDict,
    selectedConfigDictType,
    configOptionsList,
    internalDoorConfigOptions,
    allConfigDefaults,
    bastionFrameOptions,
    configOptions,
    configOptionsLoading,
    isConfigOptionModalOpen,
    setIsConfigOptionModalOpen,
    isConfigOptionSaving,
    editingConfigOption,
    setEditingConfigOption,
    configOptionForm,
    setConfigOptionForm,
    configAddStep,
    setConfigAddStep,
    pendingRozmiarValue,
    setPendingRozmiarValue,
    draggedItemId,
    setDraggedItemId,
    dragOverItemId,
    setDragOverItemId,
    exclusions,
    exclusionForm,
    setExclusionForm,
    exclusionSourceFilter,
    setExclusionSourceFilter,
    activeExclusionCategory,
    setActiveExclusionCategory,
    exclusionSearch,
    setExclusionSearch,
    dimensionMap,
    dimensionMapForm,
    setDimensionMapForm,
    dimensionModalForm,
    setDimensionModalForm,
    glassAllowances,
    extensionProfileForm,
    setExtensionProfileForm,
    extensionProfileWidths,
    fetchExclusions,
    fetchDimensionMap,
    fetchExtensionProfileWidths,
    fetchGlassAllowances,
    fetchAllConfigDefaults,
    fetchBastionFrameOptions,
    fetchConfigOptionsList,
    fetchInternalDoorConfigOptions,
    fetchConfigOptionsForExclusions,
    handleReorderConfigOptions,
    handleToggleConfigOptionDefault,
    handleUpdateLabelMultiplier,
    handleUpdateAddToBatch,
    handleSaveConfigOption,
    handleDeleteConfigOption,
    handleSaveExclusion,
    handleDeleteExclusion,
    handleDeleteExclusionGroup,
    handleSaveDimensionMap,
    handleSaveRozmiarWithDimensions,
    handleDeleteDimensionMap,
    handleUpdateGlassAllowance,
    handleUpdateExtensionProfileWidth,
    handleSaveExtensionProfile,
    handleDeleteExtensionProfile,
    leadTimeRules: leadTimeRulesBaza,
    fetchLeadTimeRules,
    handleSaveLeadTimeRule,
    handleDeleteLeadTimeRule,
    handleToggleLeadTimeRuleActive,
  } = useConfig({ pushToast, setGlobalLoading, setDeleteConfirm })

  const resetAppStateAfterLogoutRef = useRef<() => void>(() => {})

  const {
    authSession,
    authReady,
    currentUser,
    loginUsername,
    setLoginUsername,
    loginPassword,
    setLoginPassword,
    loginSubmitting,
    loginError,
    clearLoginError,
    sessionWarningOpen,
    touchSession,
    handleLoginSubmit,
    handleSignOut,
    handleExtendSession,
    handleAutoLogout,
    reloadProfile,
    profileError,
  } = useAuth({ pushToast, onLogout: () => resetAppStateAfterLogoutRef.current() })

  // Stabilny klucz sesji do zależności efektów: obiekt authSession zmienia się
  // przy KAŻDYM odświeżeniu tokenu (~co godzinę), przez co efekty z [authSession]
  // resetowały podzakładki, zwijały tabele spinnerem i przepinały kanały
  // realtime w trakcie pracy. user.id zmienia się tylko przy login/logout.
  const authUserId = authSession?.user?.id ?? null
  // 11.12 (U44): Termin liczy dni robocze bez świąt i przerw firmy. Przerwy dochodzą z bazy po zalogowaniu —
  // nowa tablica reguł przy zmianie wersji kalendarza przelicza wszystkie listy i liczniki zależne od reguł.
  const wersjaKalendarza = useWersjaKalendarza(authUserId)
  const leadTimeRules = useMemo(() => {
    void wersjaKalendarza
    return [...leadTimeRulesBaza]
  }, [leadTimeRulesBaza, wersjaKalendarza])

  // Ładowanie konfiguracji przy starcie sesji
  useEffect(() => {
    if (!authSession) return
    void fetchExclusions()
    void fetchDimensionMap()
    void fetchExtensionProfileWidths()
    void fetchGlassAllowances()
    void fetchAllConfigDefaults()
    void fetchBastionFrameOptions()
    void fetchLeadTimeRules()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUserId])

  const isManager = isManagerRole(currentUser?.role)
  // Drzwi wewnętrzne z Optimy: baza / źródło / „bez komponentu" (reszta filtrów jak w innych zakładkach)
  const [intDoorFilter, setIntDoorFilter] = useState<IntDoorFilter>(INT_DOOR_FILTER_DEFAULT)
  // CRM Po Drzwi: widoczność WYŁĄCZNIE z rpc current_user_has_crm() (superadmin
  // albo wpis w crm.dostep). Brak funkcji w bazie / brak dostępu = brak zakładki.
  const { hasCrm, wczytane: crmWczytane, refreshCrmAccess } = useCrmAccess(currentUser?.id)
  // Ceny: legacy role bez zmian (manager/worker/sprzedawca widzą), nowe role wg uprawnień
  const canSeePrices = (() => {
    const r = currentUser?.role ?? ''
    if (r === '' || r === 'manager' || r === 'worker' || r === 'sprzedawca') return true
    return can(r, 'prices.view')
  })()
  const canSeeReorderTab =
    isManager || (currentUser?.role === 'worker' && currentUser?.department === 'magazyn')
  const canSeePurchaseOrdersTab = canSeeReorderTab

  // Magazyn = pięć pozycji menu (Stany / Komponenty / Dokumenty / Zamawianie / Inwentaryzacja),
  // każda otwiera WarehouseView z własnym zestawem podzakładek (WAREHOUSE_TAB_SUBTABS)
  const isWarehouseTab = isWarehouseTabName(activeTab)
  const isWarehouseDataTab = isWarehouseTab

  const {
    warehouseComponents,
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
    shoppingList,
    shoppingListModalOpen,
    setShoppingListModalOpen,
    smartRopData,
    stockLevels,
    reorderProposals,
    setStockMinimums,
    smartRopLoading,
    purchaseOrders,
    purchaseOrderItems,
    purchaseOrdersLoading,
    poDetailsModal,
    poReceiveModal,
    companySettings,
    companySettingsLoading,
    warehouseEditRequestComponent,
    setWarehouseEditRequestComponent,
    ordersNeedingReview: ordersNeedingReviewAll,
    erpErrors: erpErrorsAll,
    setOrdersNeedingReview,
    reviewLoading,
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
    fetchOrdersNeedingReview,
    handleCreateWarehouseComponent,
    handleUpdateWarehouseComponent,
    handleSetComponentWarehouses,
    handleCleanupOrphanStock,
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
    openAddDoorComponent,
    openEditDoorComponent,
    openComponentHistory,
    closeComponentHistory,
    handleOpenPzForm,
    handlePzFormChange,
    handlePzItemChange,
    handleAddPzItem,
    handleRemovePzItem,
    handleSavePz,
    handlePzPreview,
    handleCloseDocDetails,
    handleOpenMmForm,
    handleMmFormChange,
    handleMmItemChange,
    handleAddMmItem,
    handleRemoveMmItem,
    handleSaveMm,
    handleMmPreview,
    openCreateSupplier,
    openEditSupplier,
    closeSupplierModal,
    toggleSupplierActive,
    handleAddToShoppingList,
    handleRemoveFromShoppingList,
    handleUpdateShoppingListQuantity,
    handleClearShoppingList,
    openPoDetails,
    closePoDetails,
    openPoReceive,
    closePoReceive,
    onPoAfterAction,
    openComponentEditFromDashboard,
  } = useWarehouse({
    pushToast,
    touchSession,
    activeTab,
    isWarehouseTab: isWarehouseDataTab,
    activeWarehouseSubTab,
    setActiveWarehouseSubTab,
    setOrders: (v) => setOrdersRef.current(v),
    fetchOrders: () => fetchOrdersRef.current(),
    setDeleteConfirm,
    setAlertsBadgeCount: (n) => setAlertsBadgeCountRef.current(n),
  })

  // 09.12: jeden „Przyjmij dostawę” (Stany, Przyjęcia) — najpierw wybór: do ZD czy bez ZD
  const [deliveryStart, setDeliveryStart] = useState<{ open: boolean; warehouseId?: number }>({ open: false })
  const handleStartDelivery = useCallback(
    (warehouseId?: number) => {
      setDeliveryStart({ open: true, warehouseId })
      void fetchPurchaseOrders()
    },
    [fetchPurchaseOrders],
  )

  const {
    auditLog,
    auditLoading,
    auditFilters,
    setAuditFilters,
    fetchAuditLog,
  } = useAudit({ pushToast, touchSession })

  const {
    archivedOrders,
    archivedOrdersLoading,
    archiveRunLogs,
    fetchArchivedOrders,
  } = useArchive({ pushToast, touchSession })

  // ── Stolarka aluminiowa: pozycje/PDF-y zleceń + import LP ──
  const {
    aluPositionsByOrder,
    markAluPiece,
    undoAluPiece,
    aluStageBusyOrderId,
    documentsByOrder: aluDocumentsByOrder,
    constructionsByOrder: aluConstructionsByOrder,
    productionByOrder: aluProductionByOrder,
    startAluProduction,
    withdrawOrderDocument,
    fetchAluDossier,
    importMaterialList,
    fetchMaterialList,
    setAluOrderZkp,
    setDossierNa,
    revokeDossierNa,
    aluLoading,
    fetchAluData,
    importAluOrder,
    previewAluOverwrite,
    uploadOrderDocument,
    openOrderDocument,
    findAluOrderByNumber,
    findCancelledAluOrder,
    restoreAluOrder,
  } = useAluOrders({ pushToast, touchSession })
  const [aluImportOpen, setAluImportOpen] = useState(false)
  const [aluReimportNumber, setAluReimportNumber] = useState<string | null>(null)
  const [aluDetailsOrderId, setAluDetailsOrderId] = useState<number | null>(null)
  const [aluUploading, setAluUploading] = useState(false)

  const {
    myStationOrders,
    myStationComplaints,
    allWorkerStages,
    stationProfiles,
    myStationLoading,
    workerStagesForCurrent,
    workerStagesModal,
    setWorkerStagesModal,
    fetchMyWorkerStages,
    fetchMyStationOrders,
    fetchStationComplaints,
    applyStationOrderEvent,
    handleStageComplete,
    handleComplaintStageComplete,
    handleStationProblem,
    handleStageUndo,
    aluPositionsByOrder: stationAluPositions,
    applyAluPositionEvent,
    handleAluStageClick,
  } = useMyStation({ pushToast, currentUser })

  // Bastion: partie ościeżnic regulowanych (widok „Ościeżnice regulowane")
  const bastionBatches = useBastionBatches(pushToast, activeTab === 'Bastion')
  // Bastion: „Reszta" (progi, opaski, zabudowy bez drzwi)
  const bastionExtras = useBastionExtras(pushToast, activeTab === 'Bastion')

  const {
    profilesList,
    setProfilesList,
    profilesLoading,
    userModalOpen,
    setUserModalOpen,
    userModalMode,
    setEditingProfileId,
    userForm,
    setUserForm,
    userModalSaving,
    fetchProfiles,
    openAddUserModal,
    openEditUserModal,
    closeUserModal,
    handleSaveUser,
    handleDeleteUserClick,
    handleDeactivateUser,
    handleResetPassword,
  } = useUsers({ pushToast, touchSession, currentUser, reloadProfile, setDeleteConfirm, authSession })

  const {
    companies,
    setCompanies,
    companiesLoading,
    isContractorModalOpen,
    setIsContractorModalOpen,
    isContractorSaving,
    editingCompany,
    showCompanyDropdown,
    setShowCompanyDropdown,
    highlightedIndex,
    setHighlightedIndex,
    contractorSearchTerm,
    setContractorSearchTerm,
    contractorFormData,
    fetchCompanies,
    handleContractorFormChange,
    openAddContractorModal,
    handleEditCompany,
    handleSaveContractor,
    handleDeleteContractor,
  } = useCompanies({ pushToast, touchSession, setDeleteConfirm, currentUser })

  const {
    alertsBadgeCount,
    setAlertsBadgeCount,
    orders,
    setOrders,
    internalDoorItems,
    linkedOrders,
    loading,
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
    isSaving,
    formData,
    staFormData,
    stFormData,
    bastionFormData,
    techniczneFormData,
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
    releaseClearTarget,
    setReleaseClearTarget,
    releaseDateUpdating,
    rushUpdatingOrderId,
    setRushUpdatingOrderId,
    historyModal,
    setHistoryModal,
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
    fetchAlertsBadgeCount,
    submitOnEnterInInput,
    applyReleaseDateUpdate,
    stageReleaseShortage,
    confirmStageReleaseForce,
    cancelStageRelease,
    toggleOscReceived,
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
    handleRequestCloseOrderModal,
    handleOpenReviewOrder,
    handleMarkVerified,
    handleCancelReviewOrder,
    openOrderFromWarehouseMovement,
    handleShowOrderHistory,
    handleGlassReceived,
    confirmProductionStageRevert,
    confirmReleaseClear,
  } = useOrders({
    pushToast,
    touchSession,
    activeTab,
    isManager,
    onOpenAluOrder: (o) => setAluDetailsOrderId(o.id ?? null),
    currentUser,
    companies,
    allConfigDefaults,
    bastionFrameOptions,
    dimensionMap,
    glassAllowances,
    extensionProfileWidths,
    reserveStockForOrderWithToasts,
    syncWarehouseStockAfterOrderEdit,
    fetchOrdersNeedingReview,
    setOrdersNeedingReview,
    fetchWarehouseStock,
    fetchSmartRop,
    setShowCompanyDropdown,
    setHighlightedIndex,
    highlightedIndex,
    setDeleteConfirm,
    setActiveTab,
    setActiveSubTab,
  })

  // Update refs so useWarehouse can call fetchOrders and setOrders from useOrders
  fetchOrdersRef.current = fetchOrders
  setOrdersRef.current = setOrders
  // Najświeższa lista zleceń dla odświeżenia pozycji drzwi wewnętrznych po zdarzeniu realtime
  const ordersLatestRef = useRef(orders)
  ordersLatestRef.current = orders
  setAlertsBadgeCountRef.current = setAlertsBadgeCount

  // Pracownik produkcji (nowa rola) oznacza TYLKO przypisane mu etapy — także w tabelach.
  // Legacy 'worker' bez zmian (okres przejściowy).
  const myAssignedStageKeys = useMemo(
    () => new Set(workerStagesForCurrent.map((w) => w.stage_key)),
    [workerStagesForCurrent],
  )
  const isProductionWorker = currentUser?.role === 'pracownik_produkcji'
  // Tabele: pracownik hali dostaje listę przypisań (obce komórki nieklikalne,
  // etapy zaraz za FIRMĄ); kierownik — null = bez ograniczeń
  const tableAssignedStageKeys = isProductionWorker ? myAssignedStageKeys : null
  // Partie / Reszta: baza (bastion_batch_can_mark) wymaga przypisania w kategorii
  // Bastion — UI mówił „możesz" każdemu pracownikowi produkcji i leciał czerwony toast
  const bastionCanMark = isManager || workerStagesForCurrent.some((w) => w.category === 'Bastion')
  // Brak internetu na desktopie — baner zamiast zgadywania „czy klikać jeszcze raz"
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const on = () => setIsOnline(true)
    const off = () => setIsOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  // Klik w tabeli u pracownika hali: gdy do etapu przypisanych jest >1 osób
  // (wspólny komputer), ten sam kafelkowy dialog „Kto zrobił?" co na stanowisku
  const [tableStageConfirm, setTableStageConfirm] = useState<{
    order: Order
    stageKey: string
    workers: ReturnType<typeof workersForStage>
  } | null>(null)
  const [tableStageConfirmSaving, setTableStageConfirmSaving] = useState(false)
  const guardedMarkProductionStage = useCallback(
    async (orderId: number, stageKey: string): Promise<boolean> => {
      if (isProductionWorker && !myAssignedStageKeys.has(stageKey)) {
        pushToast('To nie Twój etap. Jeśli powinien być — poproś kierownika o przypisanie.', 'error')
        return false
      }
      if (isProductionWorker) {
        const order = orders.find((o) => o.id === orderId)
        if (order) {
          const workers = workersForStage(order.category, [stageKey], allWorkerStages, stationProfiles)
          if (workers.length > 1) {
            setTableStageConfirm({ order, stageKey, workers })
            return true
          }
        }
      }
      await markProductionStageWithProfileInitials(orderId, stageKey)
      return true
    },
    [isProductionWorker, myAssignedStageKeys, orders, allWorkerStages, stationProfiles, markProductionStageWithProfileInitials, pushToast],
  )
  const guardedSetStageRevertTarget = useCallback(
    (target: Parameters<typeof setStageRevertTarget>[0]) => {
      if (isProductionWorker && target) {
        const t = target as { orderId: number; stageKey: string }
        if (!myAssignedStageKeys.has(t.stageKey)) {
          pushToast('To nie Twój etap — cofnąć może kierownik.', 'error')
          return
        }
        // Decyzja Tymka (zwiad #7): pracownik cofa tylko SWOJE inicjały
        const order = orders.find((o) => o.id === t.orderId)
        const cur = order ? String(parseProductionStages(order.production_stages, order.category)[t.stageKey] ?? '').trim() : ''
        const mine = (currentUser?.initials ?? '').trim().toUpperCase()
        if (cur && mine && cur.toUpperCase() !== mine) {
          pushToast(`To wpis innej osoby (${cur}). Cofnąć może ${cur} albo kierownik.`, 'error')
          return
        }
      }
      setStageRevertTarget(target)
    },
    [isProductionWorker, myAssignedStageKeys, orders, currentUser?.initials, setStageRevertTarget, pushToast],
  )

  // Stany specjalne etapu (nie dotyczy / wstrzymane) — menu kierownika na komórce (zgłoszenie #73)
  const [stageSpecialMenu, setStageSpecialMenu] = useState<{
    order: Order
    stageKey: string
    anchor: { x: number; y: number }
  } | null>(null)
  const openStageSpecialMenu = useMemo(
    () =>
      isManager
        ? (order: Order, stageKey: string, anchor: { x: number; y: number }) => setStageSpecialMenu({ order, stageKey, anchor })
        : undefined,
    [isManager],
  )

  // „Ponów wysyłkę do Optimy" (RO) — edge erp-retry → webhook Make z Ustawienia → Integracje → Make / Optima
  const { retryErp, retryingId: erpRetryingId } = useErpRetry({ pushToast, enabled: isManager })
  // #175 (Tymek 16.12): błąd ERP rozwiązany poza systemem — kierownik zamyka z powodem (ślad, bez zmian w zleceniu)
  const [closingErpId, setClosingErpId] = useState<number | null>(null)
  const handleCloseErp = async (r: { id: number; order_number: string }) => {
    const powod = await appPrompt(`Zlecenie ${r.order_number}. Powód zamknięcia błędu:`, {
      title: 'Rozwiązane poza systemem',
      confirmLabel: 'Zamknij błąd',
    })
    if (powod == null) return
    if (!powod.trim()) {
      pushToast('Bez powodu błąd zostaje na liście', 'error')
      return
    }
    setClosingErpId(r.id)
    const { data, error } = await supabase.rpc('zamknij_blad_erp', { p_order_id: r.id, p_powod: powod.trim() })
    setClosingErpId(null)
    if (error) {
      pushToast(`Nie udało się zamknąć błędu: ${error.message}`, 'error')
      return
    }
    const st = (data as { status?: string } | null)?.status
    pushToast(st === 'brak_bledu' ? `Zlecenie ${r.order_number} nie ma już błędu ERP` : `Błąd ERP zlecenia ${r.order_number} zamknięty`, 'success')
    await fetchOrdersNeedingReview()
  }
  // Synchronizacja wydań z Excela (#116): wyniki ostatnich przebiegów do sekcji „Do wyjaśnienia"
  // D11: kierownik działu widzi w Weryfikacji tylko swoje kategorie (lista, błędy Optimy, Excel, duplikaty)
  const reviewScope = isCategoryScoped(currentUser?.role) ? (currentUser?.categories ?? []) : null
  const excelSync = useExcelSync(isManager, reviewScope)
  const ordersNeedingReview = useMemo(
    () => scopeByCategory(ordersNeedingReviewAll, currentUser?.role, currentUser?.categories),
    [ordersNeedingReviewAll, currentUser?.role, currentUser?.categories],
  )
  const erpErrors = useMemo(
    () => scopeByCategory(erpErrorsAll, currentUser?.role, currentUser?.categories),
    [erpErrorsAll, currentUser?.role, currentUser?.categories],
  )
  // #115: kafelek Pulpitu wskazuje sekcję Weryfikacji, do której przewinąć po wejściu
  const [reviewFocus, setReviewFocus] = useState<ReviewFocus | null>(null)

  const {
    activeStatsSubTab,
    setActiveStatsSubTab,
    statsSummary,
    statsComplaints,
    statsLoading,
    statsError,
    fetchStatsData,
    pobierzZleceniaFirm,
  } = useStats({ touchSession })

  const {
    orderCommentsCounts,
    commentsPanelState,
    fetchOrderCommentsCounts,
    handleOpenCommentsPanel,
    handleCloseCommentsPanel,
    handleCommentsCountChange,
  } = useOrderComments({ orders })

  const {
    complaints,
    setComplaints,
    showComplaintForm,
    setShowComplaintForm,
    archivedOrdersForComplaints,
    setArchivedOrdersForComplaints,
    cancelComplaintConfirm,
    setCancelComplaintConfirm,
    complaintFormData,
    setComplaintFormData,
    complaintFormLoading,
    linkedComplaints,
    setLinkedComplaints,
    fetchComplaints,
    searchOrdersForComplaint,
    selectArchivedOrderForComplaint,
    handleCreateComplaintFromArchive,
    handleSaveComplaint,
    handleRestoreComplaint,
    handleCancelComplaintClick,
    handleComplaintStageClick,
    handleComplaintRushToggle,
    handleCompleteComplaint,
  } = useComplaints({
    pushToast,
    touchSession,
    activeTab,
    orders,
    currentUser,
    setActiveTab,
    setActiveSubTab,
  })

  const {
    shippingOrders,
    shippingReleasedOrders,
    shippingOrdersLoading,
    shippingCompaniesMap,
    shippingDetailsModal,
    setShippingDetailsModal,
    fetchShippingOrders,
    handleToggleReadyToInvoice,
    handleShippingRushToggle,
    handleOpenShippingOrder,
    markOrdersShipped,
    pinOrderToRoute,
  } = useShipping({
    pushToast,
    touchSession,
    fetchInternalDoorItemsForVisibleOrders,
    setInternalDoorDetailsModal,
    handleRushToggle,
    isActive: activeTab === 'Wysyłka' && can(currentUser?.role, 'shipping.view'),
  })

  // Wysyłka respektuje zawężenie kategorii (kierownik działu widzi TYLKO
  // przypisane — brygadzista STA nie ogląda zaległych Bastionów)
  const scopeShippingOrders = useCallback(
    (list: Order[]) => {
      if (!isCategoryScoped(currentUser?.role)) return list
      const allowed = new Set(currentUser?.categories ?? [])
      return list.filter((o) => allowed.has(o.category ?? ''))
    },
    [currentUser?.role, currentUser?.categories],
  )
  const shippingOrdersScoped = useMemo(
    () => scopeShippingOrders(shippingOrders),
    [scopeShippingOrders, shippingOrders],
  )
  const shippingReleasedScoped = useMemo(
    () => scopeShippingOrders(shippingReleasedOrders),
    [scopeShippingOrders, shippingReleasedOrders],
  )

  const {
    filteredApiKeys,
    loading: apiKeysLoading,
    filter: apiKeysFilter,
    setFilter: setApiKeysFilter,
    generateModal,
    setGenerateModal,
    deactivatingId: apiKeyDeactivatingId,
    fetchApiKeys,
    handleGenerateKey,
    handleSetActive: handleApiKeySetActive,
    openGenerateModal,
    closeGenerateModal,
  } = useApiKeys({ pushToast, touchSession })

  // Update the logout reset function reference after all hooks are set up
  resetAppStateAfterLogoutRef.current = () => {
    setOrders([])
    setLinkedComplaints([])
    setCompanies([])
    setIsModalOpen(false)
    setIsContractorModalOpen(false)
    setIsConfigOptionModalOpen(false)
    setDeleteConfirm(null)
    setStageRevertTarget(null)
    setReleaseClearTarget(null)
    setEditingOrderId(null)
    setEditingOrderBaseline(null)
    setActiveTab('STA')
    setUserModalOpen(false)
    setEditingProfileId(null)
    setUserForm(INITIAL_USER_FORM)
    setProfilesList([])
    setRushUpdatingOrderId(null)
    // Wyczyść filtry/wyszukiwanie — współdzielone komputery w hali
    setSearchTerm('')
    setSelectedProductionDay('Wszystkie dni')
    setHideCompletedOrders(true)
    setShowCancelledOrders(false)
    setSourceFilter('all')
    setWykonawcaFilter([])
    setSystemFilter('')
    setModelFilter('')
    setActiveSubTab('Zamówienia')
    setGlobalSearchOpen(false)
  }

  const handleStaDistingSheetNavigate = useCallback((sheetValue: string, e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    const v = sheetValue.trim()
    if (!v) return
    setActiveTab('Disting')
    setSearchTerm(v)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleDistingStaSheetNavigate = useCallback((sheetValue: string, e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    const v = sheetValue.trim()
    if (!v) return
    setActiveTab('STA')
    setSearchTerm(v)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // STA → ST (Titan/Bastion): st_sheet na STA to order_number nogi ST
  const handleStaTitanStSheetNavigate = useCallback((sheetValue: string, e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    const v = sheetValue.trim()
    if (!v) return
    setActiveTab('ST')
    setSearchTerm(v)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleStTitanStaSheetNavigate = useCallback((sheetValue: string, e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    const v = sheetValue.trim()
    if (!v) return
    setActiveTab('STA')
    setSearchTerm(v)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!authSession) return
    void fetchProfiles()
  }, [authUserId,fetchProfiles])

  // Globalna wyszukiwarka — skrót Ctrl/Cmd + K
  useEffect(() => {
    if (!authSession) return
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        setGlobalSearchOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [authUserId])

  // Utwórz nowego kontrahenta z nazwy z zamówienia (np. BOT bez dopasowania)
  const handleCreateCompanyFromName = useCallback(async (name: string) => {
    const trimmed = name.trim()
    if (!trimmed) return
    const { error } = await supabase
      .from('companies')
      .insert([{ name: trimmed, city: '', route_day: '', production_day: '' }])
    if (error) {
      pushToast(`Błąd tworzenia kontrahenta: ${error.message}`, 'error')
      return
    }
    pushToast(`Utworzono kontrahenta: ${trimmed}`, 'success')
    await fetchCompanies()
  }, [pushToast, fetchCompanies])

  // Zapamiętaj ręczne dopasowanie nazwy kontrahenta (konfigurator → baza)
  const handleSaveCompanyAlias = useCallback(async (aliasName: string, companyName: string) => {
    const alias = aliasName.trim().toLowerCase()
    if (!alias || !companyName.trim()) return
    const { error } = await supabase
      .from('company_aliases')
      .upsert(
        { alias_name: alias, company_name: companyName, created_by: currentUser?.id ?? null },
        { onConflict: 'alias_name' },
      )
    if (error) {
      // tabela może nie istnieć jeszcze — nie blokuj zapisu zamówienia
      console.warn('[company_aliases]', error.message)
    }
  }, [currentUser?.id])

  const [archiveSearchSeed, setArchiveSearchSeed] = useState('')
  /** Zakładka, na której wynik lupki sam wyłączył „Ukryj wydane” — przy wyjściu z niej filtr wraca. */
  const autoPokazWydaneTabRef = useRef<string | null>(null)
  useEffect(() => {
    if (autoPokazWydaneTabRef.current && autoPokazWydaneTabRef.current !== activeTab) {
      autoPokazWydaneTabRef.current = null
      setHideCompletedOrders(true)
    }
  }, [activeTab, setHideCompletedOrders])
  // Karta zlecenia (audyt UX etap 2a): klik w wiersz listy → panel z prawej, lista zostaje obok.
  // (stan przeniesiony wyżej 11.12 — szukajka i dzwonek otwierają kartę na miejscu)
  const [kartaZlecenia, setKartaZlecenia] = useState<Order | null>(null)
  // 11.12 (U36/U102): zakładka startowa karty (z magazynu → „Magazyn”); null = Przegląd
  const [kartaStart, setKartaStart] = useState<ZakladkaKarty | null>(null)
  // 11.12 (U22/U89): licznik — akcja na karcie (Przyjąłem / Załatwione) odświeża ekran Hala
  const [halaOdswiez, setHalaOdswiez] = useState(0)
  // Zlecenie aluminium otwarte spoza zakładki Aluminium (szukanie, powiadomienie) — nie ma go w `orders`
  const [aluSzczegolyZapas, setAluSzczegolyZapas] = useState<Order | null>(null)
  // Archiwalne zlecenie otwarte z szukania — okno szczegółów na miejscu (rola nie musi mieć zakładki Archiwum)
  const [archiwalneNaMiejscu, setArchiwalneNaMiejscu] = useState<ArchivedOrder | null>(null)
  /**
   * 11.12 (U4/U39/U75/U106): zlecenie otwiera się NA MIEJSCU, bez zmiany zakładki i filtrów:
   * kategorie z kartą → karta zlecenia, drzwi wewnętrzne → okno szczegółów DW, aluminium → okno szczegółów Alu.
   * Zwraca false, gdy kategoria nie ma okna (wtedy wołający idzie starą drogą — „Pokaż na liście”).
   */
  const otworzZlecenieNaMiejscu = useCallback(
    (order: Order): boolean => {
      const cat = String(order.category ?? '')
      if (order.id == null) return false
      if (KATEGORIE_Z_KARTA.includes(cat)) {
        setKartaStart(null)
        setKartaZlecenia(order)
        return true
      }
      if (cat === 'DrzwiWewnetrzne') {
        openInternalDoorDetails(order)
        void ensureInternalDoorItems(order.id)
        return true
      }
      if (cat === 'Aluminium') {
        setAluSzczegolyZapas(order)
        setAluDetailsOrderId(order.id)
        void fetchAluData([order.id])
        return true
      }
      return false
    },
    [openInternalDoorDetails, ensureInternalDoorItems, fetchAluData],
  )
  // 11.12 (etap 4): Hala otwiera kartę zlecenia NA MIEJSCU (bez przeskoku do zakładki kategorii)
  const otworzKarteNaMiejscu = useCallback(
    async (id: number) => {
      const { data, error } = await supabase.from('orders').select('*').eq('id', id).maybeSingle()
      if (error || !data) {
        pushToast(error ? `Nie udało się otworzyć zlecenia: ${error.message}` : 'Nie znaleziono zlecenia', 'error')
        return
      }
      if (otworzZlecenieNaMiejscu(data as Order)) return
      setKartaStart(null)
      setKartaZlecenia(data as Order)
    },
    [pushToast, otworzZlecenieNaMiejscu],
  )
  // TOP 2 (archiwum): wynik z orders_archive → okno szczegółów archiwalnego zlecenia na miejscu
  const otworzArchiwalneNaMiejscu = useCallback(
    async (id: number) => {
      const { data, error } = await supabase.from('orders_archive').select('*').eq('id', id).maybeSingle()
      if (error || !data) {
        pushToast(error ? `Nie udało się otworzyć zlecenia z archiwum: ${error.message}` : 'Nie znaleziono zlecenia w archiwum', 'error')
        return
      }
      setArchiwalneNaMiejscu(data as ArchivedOrder)
    },
    [pushToast],
  )
  // Wynik szukania (Ctrl+K / pole „Szukaj zlecenia”, CRM) otwiera też kartę zlecenia, gdy lista się wczyta
  const [kartaCzeka, setKartaCzeka] = useState<number | null>(null)
  // „Pokaż na liście”: przejście do zakładki kategorii z numerem w szukaniu (stara droga wyniku szukania)
  const pokazNaLiscie = useCallback((order: SearchResult) => {
    if (order.archived) {
      // Wynik z orders_archive — prowadzi do zakładki Archiwum z prefiltrem
      setActiveTab('Archiwum')
      setArchiveSearchSeed(String(order.order_number ?? ''))
      return
    }
    const cat = order.category
    if ((TABS as readonly string[]).includes(cat)) {
      setActiveTab(cat as (typeof TABS)[number])
      setActiveSubTab('Zamówienia')
      if (Number.isFinite(order.id) && KATEGORIE_Z_KARTA.includes(cat)) setKartaCzeka(order.id)
      setSearchTerm(order.order_number)
      setShowCancelledOrders(true)
      // 27.11 (testy): „Ukryj wydane” wyłączamy tylko dla wydanego zlecenia (inaczej go nie widać) i tylko
      // do zmiany zakładki — wcześniej zostawało wyłączone do wylogowania = ładowanie całych kategorii
      if (!isReleaseDateEmpty(order.release_date)) {
        setHideCompletedOrders(false)
        autoPokazWydaneTabRef.current = cat
      } else {
        setHideCompletedOrders(true)
      }
      // Zresetuj też pozostałe filtry — zapamiętany dzień produkcji/źródło/
      // wykonawca potrafiły schować kliknięty wynik ("Brak zamówień")
      setSelectedProductionDay('Wszystkie dni')
      setSourceFilter('all')
      setWykonawcaFilter([])
      // 11.12 (U15/U20/U49/U72/U81/T7): szybkie filtry, data zamówienia i „Tylko TITAN” też chowały wynik
      setSzybkie([])
      setDateFilter(DATE_FILTER_ALL)
      setBastionTitanOnly(false)
      setSystemFilter('')
      setModelFilter('')
    }
  }, [setActiveTab, setActiveSubTab, setSearchTerm, setShowCancelledOrders, setHideCompletedOrders, setSelectedProductionDay, setSourceFilter, setWykonawcaFilter, setDateFilter])
  // 11.12 (U93/U29): wynik szukania dla kategorii z kartą otwiera kartę NA MIEJSCU — bez zmiany zakładki
  // i filtrów (pracownik na stanowisku nie traci ekranu ani „Cofnij”). W karcie „Pokaż na liście” = stara droga.
  // 11.12 (U4/U39/U75/U106, TOP 2): drzwi wewnętrzne, aluminium i archiwum też na miejscu (okna szczegółów).
  const handleGlobalSearchNavigate = useCallback((order: SearchResult) => {
    if (!Number.isFinite(order.id)) {
      pokazNaLiscie(order)
      return
    }
    if (order.archived) {
      void otworzArchiwalneNaMiejscu(order.id)
      return
    }
    if (KATEGORIE_Z_KARTA.includes(order.category) || order.category === 'DrzwiWewnetrzne' || order.category === 'Aluminium') {
      void otworzKarteNaMiejscu(order.id)
      return
    }
    pokazNaLiscie(order)
  }, [otworzKarteNaMiejscu, otworzArchiwalneNaMiejscu, pokazNaLiscie])

  // Powiadomienie → sprawa (audyt UX 2c): Weryfikacja podświetla i przewija do zlecenia; inne (wzmianka w
  // komentarzu) otwierają kartę zlecenia w jego kategorii. Bez zlecenia — sama zakładka jak dotąd.
  const [reviewFocusOrderId, setReviewFocusOrderId] = useState<number | null>(null)
  // 11.12 (Paczka 3, T3/U18…): powiadomienie / Pulpit / Hala przy reklamacji → podzakładka Reklamacje kategorii
  // z podświetlonym wierszem. Ustawiane niżej (po visibleTabs); false = brak dostępu do zakładki kategorii.
  const [reklamacjaFokus, setReklamacjaFokus] = useState<number | null>(null)
  const otworzReklamacjeRef = useRef<(kategoria: string, complaintId: number) => boolean>(() => false)
  const handleNotificationNavigate = useCallback((tab: string, orderId?: number | null, complaintId?: number | null) => {
    if (complaintId != null && otworzReklamacjeRef.current(tab, complaintId)) return
    if (orderId != null && tab === 'Weryfikacja') {
      setReviewFocusOrderId(orderId)
      setActiveTab('Weryfikacja')
      return
    }
    if (orderId != null) {
      void (async () => {
        const { data, error } = await supabase
          .from('orders')
          .select('*')
          .eq('id', orderId)
          .maybeSingle()
        if (error || !data) {
          if (tab) setActiveTab(tab as (typeof TABS)[number])
          pushToast(error ? `Nie udało się otworzyć zlecenia: ${error.message}` : 'Tego zlecenia nie ma już na liście (archiwum albo usunięte) — znajdziesz je przez Ctrl+K.', 'info')
          return
        }
        // 11.12 (U93): kategoria z kartą (oraz DW i Alu — okno szczegółów) → na miejscu, bez zmiany zakładki i filtrów
        if (otworzZlecenieNaMiejscu(data as Order)) return
        pokazNaLiscie(data as SearchResult)
      })()
      return
    }
    if (tab) setActiveTab(tab as (typeof TABS)[number])
  }, [setActiveTab, pokazNaLiscie, pushToast, otworzZlecenieNaMiejscu])
  useEffect(() => {
    if (activeTab !== 'Weryfikacja') setReviewFocusOrderId(null)
  }, [activeTab])

  // CRM → Zamówienia (25.11): „otwórz zlecenie” prowadzi do zakładki kategorii jak wynik szukania globalnego
  const openOrderFromCrm = useCallback((o: Order) => {
    pokazNaLiscie({ id: Number(o.id), order_number: o.order_number, category: o.category ?? '', company: o.company, model: o.model ?? null, system: o.system ?? null, client_order_number: o.client_order_number ?? null, release_date: o.release_date ?? null, extra_fields: o.extra_fields })
  }, [pokazNaLiscie])

  // Bramka minimalnej wersji: migracje bazy wyprzedzają klientów — klient
  // starszy niż app_config.min_app_version dostaje blokadę zamiast pracować
  // na nieaktualnym formacie danych. Brak wiersza w configu = brak bramki.
  const [minVersionRequired, setMinVersionRequired] = useState<string | null>(null)
  // 20.11: sprawdzane nie tylko przy starcie — stanowiska chodzą dniami bez restartu, więc bramka
  // ustawiona w trakcie dnia nie działała. Teraz: start, co 15 min i po powrocie do okna (max raz na minutę).
  useEffect(() => {
    if (!authSession) return
    let ostatnio = 0
    let aktywne = true
    const sprawdz = async () => {
      if (Date.now() - ostatnio < 60_000) return
      ostatnio = Date.now()
      const { data, error } = await supabase
        .from('app_config')
        .select('value')
        .eq('key', 'min_app_version')
        .maybeSingle()
      if (!aktywne || error) return
      const min = String((data as { value?: string } | null)?.value ?? '').trim()
      setMinVersionRequired(min && isAppVersionOlder(__APP_VERSION__, min) ? min : null)
    }
    void sprawdz()
    const t = window.setInterval(() => void sprawdz(), 15 * 60_000)
    const onFocus = () => void sprawdz()
    const onVis = () => { if (document.visibilityState === 'visible') void sprawdz() }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      aktywne = false
      window.clearInterval(t)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [authUserId])

  useEffect(() => {
    if (!authSession) return
    // reset podzakładki przy zmianie kategorii — chyba że wejście z menu „Szkło” (pendingSubTabRef)
    setActiveSubTab(pendingSubTabRef.current ?? 'Zamówienia')
    pendingSubTabRef.current = null
    setActiveConfigSubTab('Słowniki')
    if (activeTab === 'Kontrahenci') {
      setOrders([])
      setComplaints([])
      void fetchCompanies()
      return
    }
    if (activeTab === 'Konfiguracja') {
      setOrders([])
      setComplaints([])
      return
    }
    if (activeTab === 'Użytkownicy') {
      setOrders([])
      setComplaints([])
      void fetchProfiles()
      return
    }
    if (isWarehouseTabName(activeTab)) {
      setOrders([])
      setComplaints([])
      setActiveWarehouseSubTab(WAREHOUSE_TAB_SUBTABS[activeTab][0])
      return
    }
    if (activeTab === 'Statystyki') {
      setOrders([])
      setComplaints([])
      void fetchStatsData()
      return
    }
    if (activeTab === 'Audyt') {
      setOrders([])
      setComplaints([])
      return
    }
    if (activeTab === 'Archiwum') {
      setOrders([])
      setComplaints([])
      return
    }
    if (activeTab === 'Wysyłka') {
      setOrders([])
      setComplaints([])
      return
    }
    if (activeTab === 'Pulpit' || activeTab === 'Hala' || activeTab === 'Plan' || activeTab === 'ZKP' || activeTab === 'Integracje' || activeTab === 'CRM' || activeTab === 'Wysyłki') {
      setOrders([])
      setComplaints([])
      return
    }
    fetchOrders()
    void fetchComplaints()
    void fetchExclusions()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    authUserId,
    activeTab,
    fetchOrders,
    fetchComplaints,
    fetchCompanies,
    fetchProfiles,
    fetchExclusions,
    fetchStatsData,
  ])

  useEffect(() => {
    if (!authSession) return
    if (
      [
        'Kontrahenci',
        'Konfiguracja',
        'Użytkownicy',
        ...WAREHOUSE_TABS,
        'Statystyki',
        'Audyt',
        'Archiwum',
        'Wysyłka',
        'Wysyłki',
        'ZKP',
        'Hala',
        'Plan',
        'CRM',
      ].includes(activeTab)
    )
      return

    // "Moje stanowisko" nie jest kategorią — filtr category=eq.'Moje stanowisko'
    // nie łapał ŻADNYCH zdarzeń i zakładka żyła tylko z fetchu przy wejściu.
    // Dla niej subskrybujemy bez filtra i scalamy zmiany lokalnie (pełny
    // refetch tylko po zerwaniu kanału / nowym zleceniu łączonym).
    const isStationTab = activeTab === 'Moje stanowisko'
    const refetchForTab = () => {
      if (isStationTab) {
        void fetchMyStationOrders({ silent: true })
      } else {
        fetchOrders()
        void fetchComplaints()
      }
    }
    let stationDebounce: ReturnType<typeof setTimeout> | null = null
    const stationRefetchDebounced = () => {
      if (stationDebounce) clearTimeout(stationDebounce)
      stationDebounce = setTimeout(() => void fetchMyStationOrders({ silent: true }), 1500)
    }
    let complaintsDebounce: ReturnType<typeof setTimeout> | null = null
    const stationComplaintsDebounced = () => {
      if (complaintsDebounce) clearTimeout(complaintsDebounce)
      complaintsDebounce = setTimeout(() => void fetchStationComplaints(), 1000)
    }
    // Drzwi wewnętrzne: import z Optimy zmienia zlecenie i podmienia pozycje (kasuje
    // i wstawia na nowo). Pozycje nie mają kanału realtime — po zdarzeniu na orders
    // dociągamy je TYLKO dla zmienionych zleceń (26.11: wcześniej dla całej listy, 3,3 tys. wierszy
    // na każdym komputerze po każdym imporcie); zlecenie scala się niżej, jak w innych zakładkach
    let intDoorItemsDebounce: ReturnType<typeof setTimeout> | null = null
    const intDoorChangedIds = new Set<number>()
    const intDoorItemsDebounced = (orderId: number | undefined) => {
      if (orderId != null) intDoorChangedIds.add(orderId)
      if (intDoorItemsDebounce) clearTimeout(intDoorItemsDebounce)
      intDoorItemsDebounce = setTimeout(() => {
        const ids = [...intDoorChangedIds]
        intDoorChangedIds.clear()
        void refreshInternalDoorItems(ids)
      }, 1500)
    }

    // Subskrypcja na zmiany w orders
    const ordersChannel = supabase
      .channel(`orders:${activeTab}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          ...(isStationTab ? {} : { filter: `category=eq.${activeTab}` }),
        },
        (payload) => {
          if (isStationTab) {
            const needsFull = applyStationOrderEvent(
              payload.eventType,
              payload.new as Partial<Order> | null,
              payload.old as { id?: number } | null,
            )
            if (needsFull) stationRefetchDebounced()
            return
          }
          if (activeTab === 'DrzwiWewnetrzne' && payload.eventType !== 'DELETE') {
            const changed = payload.new as Order
            // RO zamknięte w Optimie nie ma pozycji na liście (dociągają się w szczegółach)
            if (!isOptimaClosed(changed)) intDoorItemsDebounced(changed.id)
          }
          if (payload.eventType === 'INSERT') {
            setOrders((prev) => {
              if (prev.some((o) => o.id === (payload.new as Order).id)) return prev
              return [payload.new as Order, ...prev]
            })
          }
          if (payload.eventType === 'UPDATE') {
            const incoming = payload.new as Order
            setOrders((prev) => {
              // 27.11 (testy): lista „Ukryj wydane” ma tylko niewydane — cofnięte wydanie na innym komputerze
              // przychodzi jako UPDATE zlecenia, którego tu nie ma; dopisujemy je, inaczej znika do F5
              if (!prev.some((o) => o.id === incoming.id)) {
                return isReleaseDateEmpty(incoming.release_date) ? [incoming, ...prev] : prev
              }
              return prev.map((o) => {
                if (o.id !== incoming.id) return o
                // Merge production_stages: lokalnie wypełniony etap wygrywa z pustą
                // wartością z realtime TYLKO przez chwilę po własnym kliknięciu
                // (okno race'a z optimistic update). Bezwarunkowa ochrona blokowała
                // propagację celowego COFNIĘCIA etapu na inne stanowiska.
                return {
                  ...incoming,
                  production_stages: mergeIncomingStages(incoming.id, o.production_stages, incoming.production_stages),
                }
              })
            })
          }
          if (payload.eventType === 'DELETE') {
            setOrders((prev) =>
              prev.filter((o) => o.id !== (payload.old as { id: number }).id),
            )
          }
        },
      )

    // Aluminium: etapy żyją na pozycjach — stanowisko scala zmiany pozycji lokalnie
    if (isStationTab) {
      ordersChannel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'order_alu_positions' },
        (payload) => {
          applyAluPositionEvent(
            payload.eventType,
            payload.new as Partial<AluPosition> | null,
            payload.old as { id?: number; order_id?: number } | null,
          )
        },
      )
    }

    // Subskrypcja na zmiany w complaints
    const complaintsChannel = supabase
      .channel(`complaints:${activeTab}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'complaints',
          ...(isStationTab ? {} : { filter: `category=eq.${activeTab}` }),
        },
        (payload) => {
          if (isStationTab) {
            stationComplaintsDebounced()
            return
          }
          if (payload.eventType === 'INSERT') {
            setComplaints((prev) => {
              if (prev.some((c) => c.id === (payload.new as Complaint).id)) return prev
              return [payload.new as Complaint, ...prev]
            })
          }
          if (payload.eventType === 'UPDATE') {
            setComplaints((prev) =>
              prev.map((c) =>
                c.id === (payload.new as Complaint).id
                  ? (payload.new as Complaint)
                  : c,
              ),
            )
          }
          if (payload.eventType === 'DELETE') {
            setComplaints((prev) =>
              prev.filter((c) => c.id !== (payload.old as { id: number }).id),
            )
          }
        },
      )

    // Odporność na pad sieci: po zerwaniu kanału (błąd/timeout) supabase-js
    // sam wznawia subskrypcję, ale zdarzenia z okresu przerwy PRZEPADAJĄ —
    // po ponownym SUBSCRIBED robimy pełny refetch, żeby stanowiska nie
    // pracowały na nieświeżych danych. CLOSED pomijamy (to zwykłe sprzątanie
    // przy zmianie zakładki).
    // Osobna flaga per kanał — wspólna sprawiała, że pierwszy kanał, który
    // wrócił (np. complaints), zerował flagę i refetch po powrocie orders
    // już nie leciał (zdarzenia orders z przerwy przepadały).
    const makeWatcher = (onStatus?: (zywy: boolean) => void) => {
      let dropped = false
      return (status: string) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          dropped = true
          onStatus?.(false)
        } else if (status === 'SUBSCRIBED') {
          onStatus?.(true)
          if (dropped) {
            dropped = false
            refetchForTab()
          }
        }
      }
    }
    ordersChannel.subscribe(makeWatcher(setNaZywo))
    complaintsChannel.subscribe(makeWatcher())

    // Powrót systemowego online (usypianie, WiFi) — też odśwież
    const onOnline = () => refetchForTab()
    window.addEventListener('online', onOnline)

    return () => {
      if (stationDebounce) clearTimeout(stationDebounce)
      if (complaintsDebounce) clearTimeout(complaintsDebounce)
      if (intDoorItemsDebounce) clearTimeout(intDoorItemsDebounce)
      window.removeEventListener('online', onOnline)
      void supabase.removeChannel(ordersChannel)
      void supabase.removeChannel(complaintsChannel)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUserId,activeTab])

  useEffect(() => {
    if (!authSession || activeTab !== 'Konfiguracja') return
    void fetchConfigOptionsList()
    void fetchExclusions()
    void fetchConfigOptionsForExclusions()
    void fetchLeadTimeRules()
  }, [authUserId,activeTab, fetchConfigOptionsList, fetchExclusions, fetchConfigOptionsForExclusions, fetchLeadTimeRules])

  useEffect(() => {
    if (!authSession) return
    void fetchSuppliers()
  }, [authUserId,fetchSuppliers])

  useEffect(() => {
    if (!authSession) return
    void fetchCompanySettings()
  }, [authUserId,fetchCompanySettings])

  useEffect(() => {
    // dostawcy mieszkają w Ustawienia → Kontrahenci → Dostawcy (porządki menu, beta.86)
    if (!authSession || activeTab !== 'Kontrahenci') return
    void fetchSuppliers()
  }, [authUserId, activeTab, fetchSuppliers])

  useEffect(() => {
    if (!authSession) return
    void fetchInternalDoorConfigOptions()
  }, [authUserId,fetchInternalDoorConfigOptions])

  useEffect(() => {
    setActiveExclusionCategory(exclusionForm.category)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exclusionForm.category])

  useEffect(() => {
    if (!authSession) return
    fetchCompanies()
  }, [authUserId,fetchCompanies])

  useEffect(() => {
    if (
      !authSession ||
      !isModalOpen ||
      (activeTab !== 'STA' &&
        activeTab !== 'Disting' &&
        activeTab !== 'ST' &&
        activeTab !== 'Techniczne' &&
        activeTab !== 'Bastion')
    ) {
      return
    }
    let cancelled = false
    void (async () => {
      const { data, error } = await supabase
        .from('config_options')
        .select('type, value, sort_order')
        .eq('category', activeTab)
        .order('sort_order', { ascending: true })
        .order('value', { ascending: true })
      if (cancelled) return
      if (error) {
        console.error(error)
        setOrderModalConfigRows([])
        return
      }
      setOrderModalConfigRows((data || []) as StaConfigRow[])
    })()
    return () => {
      cancelled = true
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUserId,isModalOpen, activeTab])

  const orderModalOptionsByType = useMemo(() => {
    const m: Record<string, string[]> = {}
    for (const row of orderModalConfigRows) {
      if (!m[row.type]) m[row.type] = []
      m[row.type].push(row.value)
    }
    return m
  }, [orderModalConfigRows])

  const recipeModalOptionsByType = useMemo(() => {
    const category = recipeFormData.category
    return configOptions[category] ?? {}
  }, [configOptions, recipeFormData.category])

  useEffect(() => {
    if (!authSession || !recipeEditorOpen) return
    void fetchConfigOptionsForExclusions()
  }, [authUserId,recipeEditorOpen, fetchConfigOptionsForExclusions])

  // Prefetch słownika konfiguracji po zalogowaniu — żeby receptury/wykluczenia
  // miały dane od razu (bez pustych dropdownów przy pierwszym otwarciu modala).
  useEffect(() => {
    if (!authSession) return
    void fetchConfigOptionsForExclusions()
  }, [authUserId,fetchConfigOptionsForExclusions])

  // Tabela kontrahentów
  const contractorsTableRows = useMemo(() => {
    const query = contractorSearchTerm.trim().toLowerCase()
    const rows = !query
      ? companies
      : companies.filter((company) => (company.name || '').toLowerCase().includes(query))
    return rows
  }, [companies, contractorSearchTerm])

  useEffect(() => {
    if (!topLightDimsFilled) {
      autoPatchStaForm({ top_light_glazing: '' })
    }
  }, [topLightDimsFilled, autoPatchStaForm])

  useEffect(() => {
    if (!sidePanelAFilled) {
      autoPatchStaForm({ side_panel_a_glazing: '' })
    }
  }, [sidePanelAFilled, autoPatchStaForm])

  useEffect(() => {
    if (!sidePanelBFilled) {
      autoPatchStaForm({ side_panel_b_glazing: '' })
    }
  }, [sidePanelBFilled, autoPatchStaForm])

  useEffect(() => {
    if (autoTopLightWidth && isModalOpen) {
      autoPatchStaForm({ top_light_w_mm: autoTopLightWidth })
    }
  }, [autoTopLightWidth, isModalOpen, autoPatchStaForm])

  useEffect(() => {
    if (autoSidePanelHeight && isModalOpen) {
      autoPatchStaForm({ side_panel_h_mm: autoSidePanelHeight })
    }
  }, [autoSidePanelHeight, isModalOpen, autoPatchStaForm])

  const categoryFilteredOrders = useMemo(() => {
    if (
      activeTab === 'Kontrahenci' ||
      activeTab === 'Konfiguracja' ||
      activeTab === 'Użytkownicy' ||
      isWarehouseTab ||
      activeTab === 'Statystyki' ||
      activeTab === 'Weryfikacja' ||
      activeTab === 'Audyt' ||
      activeTab === 'Archiwum' ||
      activeTab === 'Wysyłka' ||
      activeTab === 'Wysyłki' ||
      activeTab === 'Etykiety' ||
      activeTab === 'Pomoc' ||
      activeTab === 'Zgłoszenia' ||
      activeTab === 'ZKP' ||
      activeTab === 'Hala' ||
      activeTab === 'Plan' ||
      activeTab === 'CRM'
    ) {
      return []
    }
    const query = searchTerm.trim().toLowerCase()
    // #164 (Tymek 23.11): kilka słów = każde musi pasować do któregoś pola (np. „231/11 antracyt” = numer RO + kolor)
    const terms = query.split(/\s+/).filter(Boolean)
    // testy 27.11 (runda 3): filtr dnia działał po cichu w zakładkach, gdzie go nie widać (Aluminium) albo gdzie
    // zlecenia nie mają dnia (Drzwi wewnętrzne) — wszystko znikało z radą „wgraj listę produkcyjną”
    const filterByDay = selectedProductionDay !== 'Wszystkie dni' && pokazFiltrDnia(activeTab)
    const dateRange = resolveDateRange(dateFilter)
    const activeCategory = activeTab.toLowerCase()

    return orders.filter((order) => {
      const matchCategory = order.category.toLowerCase() === activeCategory
      // numer RO z Optimy (ZLEC/231/11/2026) — „231/11" trafia w zlecenie
      const haystack = [
        order.order_number, order.erp_ro_number, order.disting_sheet, order.sta_sheet, order.sta_ref,
        order.company, order.system, order.model, order.wing_color, order.client_order_number,
      ].map((v) => String(v ?? '').toLowerCase()).join(' | ')
      const matchQuery = terms.every((t) => haystack.includes(t))

      const matchDay = !filterByDay || order.production_day === selectedProductionDay
      // data zamówienia (order_date) w wybranym zakresie
      const matchDate = dateInRange(order.order_date, dateRange)
      const matchNotReleased =
        !hideCompletedOrders || isReleaseDateEmpty(order.release_date)
      const isCancelled = isOrderCancelled(order)
      const matchNotCancelled = showCancelledOrders || !isCancelled
      return matchCategory && matchQuery && matchDay && matchDate && matchNotReleased && matchNotCancelled
    })
  }, [activeTab, orders, searchTerm, selectedProductionDay, dateFilter, hideCompletedOrders, showCancelledOrders])

  // Titan w Bastionie: noga z titan_group albo model G- (Guard / Core)
  const isTitanOrderRow = (order: Order): boolean => {
    return titanGroupId(order) != null || /^G-/i.test(String(order.model ?? '').trim())
  }
  const bastionTitanCount = useMemo(
    () => (activeTab === 'Bastion' ? categoryFilteredOrders.filter(isTitanOrderRow).length : 0),
    [activeTab, categoryFilteredOrders],
  )

  const przedSzybkimi = useMemo(() => {
    // Filtr wykonawcy widać tylko w STA/Disting — w innych zakładkach nie może
    // działać po cichu (wybrany w STA chował wszystko np. w Technicznych: 0/589)
    const useWykonawca = wykonawcaFilter.length > 0 && (activeTab === 'STA' || activeTab === 'Disting')
    const titanOnly = bastionTitanOnly && activeTab === 'Bastion'
    const kolumny = pokazFiltrKolumn(activeTab)
    const intDoor = activeTab === 'DrzwiWewnetrzne'
    const summaryByOrder = new Map<number, ItemsSummary>()
    if (intDoor && (intDoorFilter.bezKomponentu || intDoorFilter.zawartosc !== 'all')) {
      const byOrder = new Map<number, typeof internalDoorItems>()
      for (const it of internalDoorItems) byOrder.set(it.order_id, [...(byOrder.get(it.order_id) ?? []), it])
      for (const [id, its] of byOrder) summaryByOrder.set(id, summarizeItems(its))
    }
    return categoryFilteredOrders.filter((order) => {
      if (titanOnly && !isTitanOrderRow(order)) return false
      if (intDoor) {
        // filtr źródła bot/ręczne nie jest tu pokazany — nie może działać po cichu
        return matchesIntDoorFilter(order, intDoorFilter, summaryByOrder.get(order.id ?? -1))
      }
      if (sourceFilter !== 'all' && pokazFiltrZrodla(activeTab)) {
        if (sourceFilter === 'manual' && order.source === 'bot') return false
        if (sourceFilter === 'bot' && order.source !== 'bot') return false
      }
      if (useWykonawca) {
        const wyk = (order.extra_fields as Record<string, unknown> | null)?.wykonawca as string | undefined
        if (!wyk || !wykonawcaFilter.includes(wyk)) return false
      }
      if (kolumny && !(pasujeDoKolumny(order, 'system', systemFilter) && pasujeDoKolumny(order, 'model', modelFilter))) return false
      return true
    })
  }, [categoryFilteredOrders, sourceFilter, wykonawcaFilter, systemFilter, modelFilter, activeTab, bastionTitanOnly, intDoorFilter, internalDoorItems])
  // #178: listy System / Model z bieżącej zakładki (po szukajce i dacie); model zawężony wybranym systemem
  const systemOpcje = useMemo(
    () => (pokazFiltrKolumn(activeTab) ? opcjeKolumny(categoryFilteredOrders, 'system', systemFilter) : []),
    [activeTab, categoryFilteredOrders, systemFilter],
  )
  const modelOpcje = useMemo(
    () =>
      pokazFiltrKolumn(activeTab)
        ? opcjeKolumny(categoryFilteredOrders.filter((o) => pasujeDoKolumny(o, 'system', systemFilter)), 'model', modelFilter)
        : [],
    [activeTab, categoryFilteredOrders, systemFilter, modelFilter],
  )
  // wartości są per kategoria — po zmianie zakładki filtr nie może chować listy po cichu
  useEffect(() => {
    setSystemFilter('')
    setModelFilter('')
  }, [activeTab])
  // audyt UX etap 5: liczniki pigułek z listy PRZED szybkimi filtrami (widać, ile by zostało)
  const szybkieLiczniki = useMemo(() => policzSzybkie(przedSzybkimi, leadTimeRules), [przedSzybkimi, leadTimeRules])
  const filteredOrders = useMemo(
    () => filtrujSzybkie(przedSzybkimi, szybkie, leadTimeRules),
    [przedSzybkimi, szybkie, leadTimeRules],
  )

  // Ile zleceń na liście ma pozycje bez komponentu (licznik przy filtrze „Tylko bez komponentu")
  const intDoorUnmappedOrders = useMemo(() => {
    if (activeTab !== 'DrzwiWewnetrzne') return 0
    const withUnmapped = new Set(internalDoorItems.filter((it) => it.component_id == null).map((it) => it.order_id))
    return categoryFilteredOrders.filter((o) => o.id !== undefined && withUnmapped.has(o.id)).length
  }, [activeTab, internalDoorItems, categoryFilteredOrders])

  // Przygotowanie do pakowania (order_item_picks) — dla zleceń z wczytanymi pozycjami
  const intDoorPickOrderIds = useMemo(() => [...new Set(internalDoorItems.map((it) => it.order_id))], [internalDoorItems])
  const { picks: intDoorPicks, toggle: toggleIntDoorPick } = useOrderPicks(intDoorPickOrderIds, activeTab === 'DrzwiWewnetrzne', pushToast)
  const userCanPick = canPick({ role: String(currentUser?.role ?? ''), department: currentUser?.department ?? null }, isManager)
  // D62: odhaczanie drzwi wewnętrznych — kierownik działu tylko z kategorią DrzwiWewnetrzne (jak baza po 20261128034000)
  const userCanPickIntDoor = canPickIntDoor(
    { role: String(currentUser?.role ?? ''), department: currentUser?.department ?? null, categories: currentUser?.categories ?? null },
    isManager,
  )

  // RO zrealizowane / zamknięte w Optimie na liście (licznik przy „Pokaż zrealizowane”)
  const intDoorClosedOrders = useMemo(
    () => (activeTab === 'DrzwiWewnetrzne' ? categoryFilteredOrders.filter(isOptimaClosed).length : 0),
    [activeTab, categoryFilteredOrders],
  )

  const sourceFilterCounts = useMemo(
    () => ({
      all: categoryFilteredOrders.length,
      manual: categoryFilteredOrders.filter((o) => o.source !== 'bot').length,
      bot: categoryFilteredOrders.filter((o) => o.source === 'bot').length,
    }),
    [categoryFilteredOrders],
  )

  const bastionBatchOrders = useMemo(() => {
    return filteredOrders.filter((order) => {
      const frameType = String((order as Record<string, unknown>).bastion_frame_type ?? '').trim()
      if (!frameType) return false
      // dopasowanie przez zawieranie — słownik ma nazwy ogólne, zlecenia pełne
      const frameOption = bastionFrameOptionForOrder(frameType, bastionFrameOptions)
      return !!frameOption?.add_to_batch
    })
  }, [filteredOrders, bastionFrameOptions])

  // Partie: wszystkie zlecenia Bastion po id (skład partii) i kandydaci do partii —
  // otwarte, nieanulowane, ościeżnica z flagą partii, jeszcze bez partii (niezależnie od filtrów tabeli)
  // 27.11 (testy): lista ma tylko niewydane, a partia może mieć zlecenia już wydane — dociągamy je po id
  const [bastionBatchExtra, setBastionBatchExtra] = useState<Order[]>([])
  // recenzent (runda 3): „Ukryj wydane” w Reklamacjach przeładowywało całą historię zleceń kategorii —
  // reklamacje mają własny przełącznik (domyślnie zrealizowane schowane), bez ładowania zleceń
  const [ukryjZrealizowaneRekl, setUkryjZrealizowaneRekl] = useState(true)
  // id już raz pobierane (także nieznalezione, np. w archiwum) — bez ponawiania przy każdej zmianie listy z realtime
  const bastionProbowaneRef = useRef<Set<number>>(new Set())
  useEffect(() => {
    if (activeTab !== 'Bastion') return
    const have = new Set(orders.map((o) => o.id))
    const extraHave = new Set(bastionBatchExtra.map((o) => o.id))
    const missing = [...new Set(bastionBatches.batches.flatMap((b) => b.order_ids))].filter((id) => !have.has(id) && !extraHave.has(id) && !bastionProbowaneRef.current.has(id))
    if (missing.length === 0) return
    for (const id of missing) bastionProbowaneRef.current.add(id)
    // recenzent (runda 3): wynik był wyrzucany, gdy efekt przebiegł ponownie (zmiana listy / realtime), a id były już
    // „próbowane” — wydane zlecenia partii nie wracały do końca sesji. Wynik zawsze trafia do stanu; przy błędzie
    // id zdejmujemy z „próbowanych”, żeby kolejny przebieg spróbował jeszcze raz.
    void (async () => {
      const found: Order[] = []
      for (let i = 0; i < missing.length; i += 150) {
        const czesc = missing.slice(i, i + 150)
        // D48: te same kolumny co lista zakładki (przy 42703 ponowienie z *)
        const pobierz = () => supabase.from('orders').select(orderSelect(ORDER_LIST_COLUMNS)).in('id', czesc)
        let res = await pobierz()
        if (res.error && brakKolumnyWLiscie(res.error)) res = await pobierz()
        if (res.error) { for (const id of czesc) bastionProbowaneRef.current.delete(id); continue }
        found.push(...((res.data ?? []) as unknown as Order[]))
      }
      if (found.length) setBastionBatchExtra((prev) => [...prev.filter((o) => !found.some((f) => f.id === o.id)), ...found])
    })()
  }, [activeTab, orders, bastionBatches.batches, bastionBatchExtra])
  // runda 6 (wydajność): liczone przy KAŻDYM renderze App (także przy pisaniu w formularzu), dwa przebiegi po liście —
  // 5–19 ms na render przy 2–10 tys. zleceń; teraz raz na zmianę listy / reguł, jeden przebieg
  // runda 7 (recenzent): wynik zależy od dzisiejszej daty — program otwarty przez noc pokazywał wczorajsze liczby
  const [dzisTerminy, setDzisTerminy] = useState(() => new Date().toDateString())
  useEffect(() => {
    const t = window.setInterval(() => setDzisTerminy(new Date().toDateString()), 5 * 60 * 1000)
    return () => window.clearInterval(t)
  }, [])
  const terminyLicznik = useMemo(() => {
    let overdueCount = 0
    let warningCount = 0
    if (isManager) {
      for (const o of orders) {
        const st = getOrderAgeStatus(o, leadTimeRules)
        if (st === 'overdue') overdueCount++
        else if (st === 'warning') warningCount++
      }
    }
    return { overdueCount, warningCount }
    // dzisTerminy: przeliczenie po zmianie dnia
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManager, orders, leadTimeRules, dzisTerminy])
  // #182 (17.12): zlecenia w otwartej partii bez kompletu etapów — OŚĆ SKR. w tabeli nieaktywne z podpowiedzią
  const bastionScrewingBlocked = useMemo(() => screwingBlockedByOrderId(bastionBatches.batches), [bastionBatches.batches])
  const bastionOrdersById = useMemo(
    () =>
      new Map(
        [...bastionBatchExtra, ...orders].filter((o) => o.category === 'Bastion' && o.id !== undefined).map((o) => [o.id as number, o]),
      ),
    [orders, bastionBatchExtra],
  )
  const bastionBatchCandidates = useMemo(() => {
    if (activeTab !== 'Bastion') return []
    const taken = bastionBatches.batchNoById
    return orders.filter((o) => {
      if (o.category !== 'Bastion' || o.id === undefined || taken.has(o.id)) return false
      if (!isReleaseDateEmpty(o.release_date)) return false
      if (isOrderCancelled(o)) return false
      const frameType = String((o as Record<string, unknown>).bastion_frame_type ?? '').trim()
      if (!frameType) return false
      return !!bastionFrameOptionForOrder(frameType, bastionFrameOptions)?.add_to_batch
    })
  }, [activeTab, orders, bastionBatches.batchNoById, bastionFrameOptions])

  const filteredComplaints = useMemo(() => {
    // testy 27.11 (2. seria): pole Szukaj i „Ukryj wydane” nad listą reklamacji nic nie robiły — reklamacja „wydana” =
    // zrealizowana (release_date), szukanie po numerze, zleceniu, firmie, powodzie, modelu
    const terms = searchTerm.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return complaints.filter((c) => {
      const isCancelled = isExtraCancelled(c.extra_fields)
      if (!showCancelledOrders && isCancelled) return false
      if (ukryjZrealizowaneRekl && !isReleaseDateEmpty((c as { release_date?: string | null }).release_date ?? null)) return false
      if (terms.length) {
        const hay = [c.complaint_number, c.order_number, c.company, c.reason, c.what_complained, c.model].map((v) => String(v ?? '').toLowerCase()).join(' | ')
        if (!terms.every((t) => hay.includes(t))) return false
      }
      return true
    })
  }, [complaints, showCancelledOrders, ukryjZrealizowaneRekl, searchTerm])

  const ordersForComplaintSelect = useMemo(() => {
    type Opt = {
      id: number | null
      order_number: string
      company: string
      category: string
      isArchived: boolean
      sortKey: string
    }

    const active: Opt[] = orders.map((o) => ({
      id: o.id ?? null,
      order_number: o.order_number ?? '',
      company: o.company ?? '',
      category: o.category ?? '',
      isArchived: false,
      sortKey: (o as { created_at?: string }).created_at ?? o.order_date ?? '',
    }))

    const archived: Opt[] = archivedOrdersForComplaints.map((a) => ({
      id: null,
      order_number: a.order_number ?? '',
      company: a.company ?? '',
      category: a.category ?? '',
      isArchived: true,
      sortKey: a.created_at ?? '',
    }))

    // Scal i sortuj po numerze zlecenia (numerycznie malejąco)
    const combined = [...active, ...archived]
    combined.sort((x, y) => {
      const xNum = parseInt(x.order_number, 10)
      const yNum = parseInt(y.order_number, 10)
      if (!isNaN(xNum) && !isNaN(yNum)) {
        return yNum - xNum
      }
      return y.order_number.localeCompare(x.order_number)
    })
    return combined
  }, [orders, archivedOrdersForComplaints])

  const newOrderFormNumber = useMemo(() => {
    if (activeTab === 'STA' || activeTab === 'Disting') return staFormData.order_number
    if (activeTab === 'ST') return stFormData.order_number
    if (activeTab === 'Techniczne') return techniczneFormData.order_number
    if (activeTab === 'Bastion') return bastionFormData.order_number
    return formData.order_number
  }, [
    activeTab,
    staFormData.order_number,
    stFormData.order_number,
    techniczneFormData.order_number,
    bastionFormData.order_number,
    formData.order_number,
  ])

  const stOrdersStageLayout = useMemo(() => {
    if (activeTab !== 'ST') return null
    const stRows = orders.filter((o) => o.category === 'ST')
    const tit = stRows.filter(isStTitanOrder)
    if (stRows.length === 0) return { mode: 'std' as const, defs: ST_STAGE_DEFS }
    if (tit.length === stRows.length) return { mode: 'titan' as const, defs: ST_TITAN_STAGE_DEFS }
    if (tit.length === 0) return { mode: 'std' as const, defs: ST_STAGE_DEFS }
    return { mode: 'mixed' as const, defs: ST_MIXED_STAGE_DEFS }
  }, [activeTab, orders])

  const orderStageColumnDefs = useMemo(() => {
    if (activeTab === 'ST') return stOrdersStageLayout?.defs ?? ST_STAGE_DEFS
    return getTableStageDefinitions(activeTab)
  }, [activeTab, stOrdersStageLayout])

  const isCompaniesTab = activeTab === 'Kontrahenci'
  const isConfigTab = activeTab === 'Konfiguracja'
  const isUsersTab = activeTab === 'Użytkownicy'
  const isApiKeysTab = activeTab === 'Integracje' // Klucze API + webhooki Make w jednym widoku
  const isStatsTab = activeTab === 'Statystyki'
  const isReviewTab = activeTab === 'Weryfikacja'
  const isAuditTab = activeTab === 'Audyt'
  const isArchiveTab = activeTab === 'Archiwum'
  const isShippingTab = activeTab === 'Wysyłka'
  // Wysyłka: „Biurko logistyki” (makieta 16–17.11, do fakturowania + wyjazd trasy) albo stara lista; wybór pamiętany na komputerze
  const [shippingMode, setShippingMode] = useState<'biurko' | 'lista'>(() => {
    try { return localStorage.getItem('kr-shipping-mode') === 'lista' ? 'lista' : 'biurko' } catch { return 'biurko' }
  })
  const setShippingModePersist = (m: 'biurko' | 'lista') => {
    setShippingMode(m)
    try { localStorage.setItem('kr-shipping-mode', m) } catch { /* ignore */ }
  }
  const isMyStationTab = activeTab === 'Moje stanowisko'
  const isLabelsTab = activeTab === 'Etykiety'
  const isHelpTab = activeTab === 'Pomoc'
  const isFeedbackTab = activeTab === 'Zgłoszenia'
  const isZkpTab = activeTab === 'ZKP'
  const isShipmentsTab = activeTab === 'Wysyłki'
  const isCrmTab = activeTab === 'CRM'
  const [printLabelOrder, setPrintLabelOrder] = useState<Order | null>(null)
  // #21 — masowy druk etykiet: zaznaczanie zamówień w tabelach
  const [labelSelection, setLabelSelection] = useState<Set<number>>(new Set())
  const [batchComboOpen, setBatchComboOpen] = useState(false)
  const [dopOrder, setDopOrder] = useState<Order | null>(null)
  // Druk kompletu (etykieta+DoP) dla JEDNEGO zamówienia prosto z wiersza
  // tabeli — bez otwierania modala edycji (Tura Druku; wcześniej druk
  // pojedynczego zlecenia był możliwy tylko dla kierownika przez edycję)
  const [printComboOrder, setPrintComboOrder] = useState<Order | null>(null)
  // Karta zlecenia (audyt UX etap 2a): klik w wiersz listy → panel z prawej, lista zostaje obok.
  // Dwuklik w wiersz → formularz zlecenia (kierownik edytuje, reszta podgląd) — 11.12 (U5): prawdziwy
  // onDoubleClick w DataTable (onRowDoubleClick → openEditOrderModal) zamiast licznika 450 ms, który nie działał,
  // bo DataTable pomija drugi klik dwukliku (e.detail > 1).
  const otworzKarteZlecenia = useCallback((order: Order) => {
    setKartaStart(null)
    setKartaZlecenia(order)
  }, [])
  const zamknijKarteZlecenia = useCallback(() => setKartaZlecenia(null), [])
  // świeże dane z listy (realtime, zapis w formularzu) — karta nie pokazuje starego stanu
  const kartaAktualna = useMemo(
    () => (kartaZlecenia ? (orders.find((o) => o.id === kartaZlecenia.id) ?? kartaZlecenia) : null),
    [kartaZlecenia, orders],
  )
  useEffect(() => {
    setKartaZlecenia(null)
  }, [activeTab])
  // 11.12 (etap 4): kierownik „Przyjąłem” / „Załatwione” na problemie z hali (karta zlecenia)
  const problemKierownika = useCallback(
    async (order: Order, co: 'ack' | 'clear') => {
      if (order.id == null) return
      let coZrobiono: string | undefined
      if (co === 'clear') {
        // 11.12 (Paczka 3, U26/U89/U112): „Co zrobiono” — trafia do historii problemu i do powiadomienia zgłaszającego
        const odp = await zapytajCoZrobiono(`zlecenie ${order.order_number ?? ''}`, getOrderProblem(order)?.reason ?? 'problem')
        if (odp === null) return
        coZrobiono = odp
      }
      const { extra, error } = co === 'ack' ? await ackStationProblem('order', order.id) : await clearStationProblem('order', order.id, coZrobiono)
      if (error) {
        pushToast(`Nie zapisano: ${error}`, 'error')
        return
      }
      const podmien = (o: Order) => (o.id === order.id ? { ...o, extra_fields: extra ?? o.extra_fields } : o)
      setOrders((prev) => prev.map(podmien))
      setKartaZlecenia((k) => (k ? podmien(k) : k))
      // 11.12 (U22/U89): ekran Hala pod kartą pokazuje stan po akcji, bez czekania na minutowe odświeżenie
      setHalaOdswiez((n) => n + 1)
      pushToast(
        co === 'ack'
          ? `Przyjęto problem ze zlecenia ${order.order_number ?? ''} — zgłaszający to zobaczy`
          : `Zdjęto problem ze zlecenia ${order.order_number ?? ''} — zgłaszający dostał powiadomienie`,
        'success',
      )
    },
    [pushToast, setOrders],
  )
  // 11.12 (U22/U89): akcja na ekranie Hala (odhacz za…, wstrzymaj, problem) → karta tego zlecenia pobiera świeży wiersz
  const kartaIdRef = useRef<number | null>(null)
  kartaIdRef.current = kartaZlecenia?.id ?? null
  const odswiezKarteZHali = useCallback(
    async (orderId: number) => {
      if (kartaIdRef.current !== orderId) return
      const { data, error } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle()
      if (error || !data) return
      const swiezy = data as Order
      setKartaZlecenia((k) => (k && k.id === orderId ? swiezy : k))
      setOrders((prev) => (prev.some((o) => o.id === orderId) ? prev.map((o) => (o.id === orderId ? swiezy : o)) : prev))
    },
    [setOrders],
  )
  // 11.12 (U36/U102): numer zlecenia w magazynie (historia komponentu, rezerwacje, ruchy) → karta na miejscu,
  // od zakładki Magazyn. Drzwi wewnętrzne i aluminium po staremu (zakładka kategorii + okno szczegółów).
  const otworzZlecenieZMagazynu = useCallback(
    async (orderId: number) => {
      const { data, error } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle()
      if (error || !data) {
        pushToast(error ? `Nie udało się otworzyć zlecenia: ${error.message}` : 'Nie znaleziono zlecenia (archiwum albo usunięte)', 'error')
        return
      }
      const o = data as Order
      if (KATEGORIE_Z_KARTA.includes(String(o.category ?? ''))) {
        closeComponentHistory()
        setKartaZlecenia(o)
        setKartaStart('magazyn')
        return
      }
      void openOrderFromWarehouseMovement({ order_id: orderId } as WarehouseMovementRow)
    },
    [pushToast, closeComponentHistory, openOrderFromWarehouseMovement],
  )
  useEffect(() => {
    if (kartaCzeka == null) return
    const o = orders.find((x) => x.id === kartaCzeka)
    if (o) {
      setKartaStart(null)
      setKartaZlecenia(o)
      setKartaCzeka(null)
      return
    }
    // nie ma na liście (np. odfiltrowane) — nie otwieraj „z zaskoczenia” po kilku minutach
    const t = window.setTimeout(() => setKartaCzeka(null), 15000)
    return () => window.clearTimeout(t)
  }, [kartaCzeka, orders])
  const toggleLabelSelect = useCallback((order: Order) => {
    const id = order.id
    if (id === undefined) return
    setLabelSelection((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])
  const clearLabelSelection = useCallback(() => setLabelSelection(new Set()), [])
  // 11.12 (U109): akcje na zaznaczonych biorą tylko zaznaczone I widoczne na liście (filtr / szybkie filtry
  // mogły schować zaznaczone wcześniej — „Pilne” i etapy zmieniały zlecenia, których nie widać)
  const zaznaczoneWidoczne = useMemo(
    () => (labelSelection.size === 0 ? [] : filteredOrders.filter((o) => o.id !== undefined && labelSelection.has(o.id))),
    [filteredOrders, labelSelection],
  )
  const zaznaczoneUkryte = labelSelection.size - zaznaczoneWidoczne.length
  const odznaczUkryte = useCallback(() => {
    setLabelSelection(new Set(zaznaczoneWidoczne.map((o) => o.id as number)))
  }, [zaznaczoneWidoczne])
  // audyt UX etap 5: akcje na wielu zaznaczonych zleceniach (kierownik)
  const [masoweEtapy, setMasoweEtapy] = useState<TrybMasowy | null>(null)
  const [zmienDzienOtwarte, setZmienDzienOtwarte] = useState(false)
  // makieta „Wszystkie zlecenia”: „Dane z HH:MM · na żywo” nad listą — kiedy lista ostatnio się zmieniła
  // i czy kanał zmian na żywo działa (po zerwaniu: przycisk Odśwież)
  const [daneZ, setDaneZ] = useState<Date | null>(null)
  const [naZywo, setNaZywo] = useState<boolean | null>(null)
  const ukladKolumn = useUkladKolumn()
  useEffect(() => {
    // każda zmiana listy (pełne wczytanie albo zdarzenie na żywo) = świeże dane
    if (!loading) setDaneZ(new Date())
  }, [orders, loading])
  const [masowoPilne, setMasowoPilne] = useState(false)
  const ustawPilneMasowo = async (zazn: Order[], pilne: boolean) => {
    const doZmiany = zazn.filter((o) => isRushOrderSequence(o.sequence) !== pilne)
    if (doZmiany.length === 0) return
    setMasowoPilne(true)
    try {
      // 11.12 (Paczka 4, U110/T5): liczymy tylko zapisane w bazie; niezapisane zostają zaznaczone
      const nieudane: Order[] = []
      for (const o of doZmiany) {
        if (!(await handleRushToggle(o, pilne, { cicho: true }))) nieudane.push(o)
      }
      const { tekst, wariant } = podsumowaniePilnych(pilne, doZmiany.length - nieudane.length, doZmiany.length, nieudane.map((o) => String(o.order_number ?? o.id)))
      pushToast(tekst, wariant)
      // 11.12 (U109): po udanej akcji zaznaczenie znika (kolejna akcja nie trafi w te same zlecenia przez pomyłkę)
      setLabelSelection(new Set(nieudane.map((o) => o.id as number)))
    } finally {
      setMasowoPilne(false)
    }
  }
  // Zmiana zakładki czyści zaznaczenie do druku — pasek "Zaznaczono N" nie może
  // wisieć nad zakładkami bez checkboxów (zgłoszenie z firmy)
  useEffect(() => {
    setLabelSelection(new Set())
    setBatchComboOpen(false)
  }, [activeTab])
  // Zaznaczenie nie może przeżyć zniknięcia zlecenia z listy (anulowanie/
  // usunięcie) — inaczej "Zaznaczono N" liczy widmo i dolicza je do kolejnych
  // zaznaczeń (zgłoszenie z firmy).
  useEffect(() => {
    setLabelSelection((prev) => {
      if (prev.size === 0) return prev
      const alive = new Set<number>()
      for (const o of orders) {
        if (o.id === undefined) continue
        const cancelled = isOrderCancelled(o)
        if (!cancelled) alive.add(o.id)
      }
      const next = new Set([...prev].filter((id) => alive.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [orders])
  const isPulpitTab = activeTab === 'Pulpit'

  // Wyszukiwarka tabel: input ma własny stan i reaguje natychmiast, a filtr
  // (searchTerm) rusza dopiero po pauzie w pisaniu — filtrowanie co literkę
  // zamulało wpisywanie (searchTerm był i wartością inputa, i filtrem w transition).
  // Enter = szukaj od razu.
  const SEARCH_DEBOUNCE_MS = 600
  const [searchInput, setSearchInput] = useState(searchTerm)
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    // programowe zmiany searchTerm (zmiana zakładki, globalna lupka) → zsynchronizuj
    // input; nie nadpisuj trwającego wpisywania (pending debounce)
    if (searchDebounceRef.current == null) setSearchInput(searchTerm)
  }, [searchTerm])
  const commitSearch = useCallback(
    (v: string) => {
      if (searchDebounceRef.current != null) {
        clearTimeout(searchDebounceRef.current)
        searchDebounceRef.current = null
      }
      startFilterTransition(() => setSearchTerm(v))
    },
    [setSearchTerm],
  )
  // audyt UX etap 5: zapisane widoki listy zleceń (na tym komputerze, osobno dla każdej osoby)
  const [widoki, setWidoki] = useState<ZapisanyWidok[]>([])
  useEffect(() => {
    setWidoki(czytajWidoki(currentUser?.id))
  }, [currentUser?.id])
  const stanFiltrow: StanFiltrow = useMemo(
    () => ({
      szukaj: searchTerm.trim(),
      dzien: selectedProductionDay,
      data: dateFilter,
      ukryjWydane: hideCompletedOrders,
      pokazAnulowane: showCancelledOrders,
      wykonawca: wykonawcaFilter,
      szybkie,
      system: systemFilter,
      model: modelFilter,
    }),
    [searchTerm, selectedProductionDay, dateFilter, hideCompletedOrders, showCancelledOrders, wykonawcaFilter, szybkie, systemFilter, modelFilter],
  )
  const saFiltry =
    stanFiltrow.szukaj !== '' ||
    selectedProductionDay !== 'Wszystkie dni' ||
    isDateFilterActive(dateFilter) ||
    !hideCompletedOrders ||
    showCancelledOrders ||
    wykonawcaFilter.length > 0 ||
    systemFilter !== '' ||
    modelFilter !== '' ||
    szybkie.length > 0
  const aktywnyWidokId = widoki.find((w) => takieSameFiltry(w.filtry, stanFiltrow))?.id ?? null
  const zastosujWidok = (w: ZapisanyWidok) => {
    const f = normalizujFiltry(w.filtry)
    startFilterTransition(() => {
      setSearchInput(f.szukaj)
      setSearchTerm(f.szukaj)
      setSelectedProductionDay(f.dzien)
      setDateFilter(f.data)
      setHideCompletedOrders(f.ukryjWydane)
      setShowCancelledOrders(f.pokazAnulowane)
      setWykonawcaFilter(f.wykonawca)
      setSystemFilter(f.system ?? '')
      setModelFilter(f.model ?? '')
      setSzybkie(f.szybkie)
    })
  }
  const zapiszBiezacyWidok = async () => {
    const nazwa = await appPrompt('Nazwa widoku — np. „Środa do pakowania” albo „Pilne po terminie”:', {
      title: 'Zapisz widok listy zleceń',
      confirmLabel: 'Zapisz widok',
    })
    if (!nazwa || !nazwa.trim()) return
    const nowe = dodajWidok(widoki, nazwa, stanFiltrow, `w${Date.now()}`)
    setWidoki(nowe)
    zapiszWidoki(currentUser?.id, nowe)
    pushToast(`Zapisano widok „${nazwa.trim()}” — jest nad listą w każdej kategorii`, 'success')
  }
  const usunWidok = (w: ZapisanyWidok) => {
    const nowe = widoki.filter((x) => x.id !== w.id)
    setWidoki(nowe)
    zapiszWidoki(currentUser?.id, nowe)
    pushToast(`Usunięto widok „${w.nazwa}”`, 'success')
  }
  const wyczyscWszystkieFiltry = () =>
    startFilterTransition(() => {
      setSearchInput('')
      setSearchTerm('')
      setSelectedProductionDay('Wszystkie dni')
      setDateFilter(DATE_FILTER_ALL)
      setSourceFilter('all')
      setWykonawcaFilter([])
      setSystemFilter('')
      setModelFilter('')
      setBastionTitanOnly(false)
      setSzybkie([])
      setShowCancelledOrders(false)
      setHideCompletedOrders(true)
    })
  const handleSearchInputChange = useCallback(
    (v: string) => {
      setSearchInput(v)
      if (searchDebounceRef.current != null) clearTimeout(searchDebounceRef.current)
      searchDebounceRef.current = setTimeout(() => {
        searchDebounceRef.current = null
        commitSearch(v)
      }, SEARCH_DEBOUNCE_MS)
    },
    [commitSearch],
  )

  // Podejrzane duble bot/excel — orders w App trzyma tylko aktywną kategorię,
  // więc Weryfikacja dociąga WSZYSTKIE zlecenia okrojonym zapytaniem
  // (stronicowanie .range() — limit 1000 wierszy PostgREST!)
  const [duplicateCandidates, setDuplicateCandidates] = useState<DuplicateCandidate[]>([])
  useEffect(() => {
    if (!isReviewTab) return
    let alive = true
    void (async () => {
      const all: DuplicateCandidate[] = []
      let from = 0
      const PAGE = 1000
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { data, error } = await supabase
          .from('orders')
          .select(
            'id, order_number, category, company, client_order_number, source, system, model, wing_color, frame_color, width, height, quantity, created_at, extra_fields, production_stages, top_light, side_panel, side_panel_a, side_panel_b',
          )
          .order('id', { ascending: false })
          .range(from, from + PAGE - 1)
        if (error || !data || data.length === 0) break
        all.push(...(data as DuplicateCandidate[]))
        if (data.length < PAGE) break
        from += PAGE
      }
      if (alive) setDuplicateCandidates(all)
    })()
    return () => {
      alive = false
    }
  }, [isReviewTab])
  const suspectedDuplicates = useMemo(
    () => scopeByCategory(findSuspectedDuplicates(duplicateCandidates), currentUser?.role, currentUser?.categories),
    [duplicateCandidates, currentUser?.role, currentUser?.categories],
  )

  const handleDeleteWarehouseComponent = useCallback(
    async (id: number) => {
      touchSession()
      // Komponent z kartotek Optimy: kod = klucz powiązania z RO — nie usuwamy, tylko is_active = false
      const target = warehouseComponents.find((c) => c.id === id)
      if (isOptimaImportedComponent(target)) {
        const { error: deactErr } = await supabase.from('warehouse_components').update({ is_active: false }).eq('id', id)
        if (deactErr) {
          pushToast(`Nie dezaktywowano komponentu: ${deactErr.message}`, 'error')
          return
        }
        pushToast('Komponent z kartotek Optimy dezaktywowany (nie usunięty)', 'success')
        await fetchWarehouseComponents()
        return
      }
      // Komponent z aktywnymi rezerwacjami nie znika — usunięcie półek
      // gubiło licznik reserved_quantity (rezerwacje w stock_reservations
      // dalej istnieją i "Dostępne" kłamało)
      // runda 6 (tester błędów): przy nieudanym odczycie kontrole przepuszczały usunięcie
      const { data: activeRes, error: blRes } = await supabase
        .from('stock_reservations')
        .select('id')
        .eq('component_id', id)
        .in('status', ['reserved', 'partially_released'])
        .limit(1)
      if (blRes) { pushToast(`Nie usunięto: nie udało się sprawdzić rezerwacji (${blRes.message}) — spróbuj ponownie`, 'error'); return }
      if (activeRes && activeRes.length > 0) {
        pushToast(
          'Komponent ma aktywne rezerwacje magazynowe — zwolnij je (lub wydaj zamówienia) zanim go usuniesz.',
          'error',
        )
        return
      }
      // Komponent w aktywnej recepturze też nie znika — nowe zlecenia dostawałyby
      // „komponent usunięty z kartoteki" (partial_recipe) zamiast rezerwacji (zwiad #6)
      const { data: recipeRows, error: blRec } = await supabase
        .from('warehouse_recipe_components')
        .select('recipe_id')
        .eq('component_id', id)
      if (blRec) { pushToast(`Nie usunięto: nie udało się sprawdzić receptur (${blRec.message}) — spróbuj ponownie`, 'error'); return }
      const recipeIds = Array.from(new Set((recipeRows ?? []).map((r) => r.recipe_id as number)))
      if (recipeIds.length > 0) {
        const { data: activeRecipes, error: blAkt } = await supabase
          .from('warehouse_recipes')
          .select('name')
          .in('id', recipeIds)
          .eq('is_active', true)
          .limit(6)
        if (blAkt) { pushToast(`Nie usunięto: nie udało się sprawdzić receptur (${blAkt.message}) — spróbuj ponownie`, 'error'); return }
        if (activeRecipes && activeRecipes.length > 0) {
          const names = activeRecipes.map((r) => r.name as string)
          pushToast(
            `Komponent jest w aktywnych recepturach (${names.join(', ')}${activeRecipes.length >= 6 ? ', …' : ''}) — usuń go z receptur albo je dezaktywuj, potem usuń komponent.`,
            'error',
          )
          return
        }
      }
      // Fizyczny stan na półce ≠ 0 też blokuje — delete kasował towar bez
      // ruchu i bez korekty (towar znikał ze stanu bez śladu)
      const { data: nonZero, error: blStan } = await supabase
        .from('warehouse_stock')
        .select('id')
        .eq('component_id', id)
        .neq('quantity', 0)
        .limit(1)
      if (blStan) { pushToast(`Nie usunięto: nie udało się sprawdzić stanu (${blStan.message}) — spróbuj ponownie`, 'error'); return }
      if (nonZero && nonZero.length > 0) {
        pushToast(
          'Komponent ma niezerowy stan na półkach — wyzeruj go najpierw (inwentaryzacja/korekta), potem usuń.',
          'error',
        )
        return
      }
      const { error } = await supabase
        .from('warehouse_components')
        .update({ is_active: false })
        .eq('id', id)
      if (error) {
        pushToast(`Błąd: ${error.message}`, 'error')
        return
      }

      // Usuń stany magazynowe dla tego komponentu — tylko ZEROWE półki
      // (ruchy zostają — audyt historii)
      const { error: stockError } = await supabase
        .from('warehouse_stock')
        .delete()
        .eq('component_id', id)
        .eq('quantity', 0)
        .eq('reserved_quantity', 0)

      if (stockError) {
        pushToast(`Komponent usunięty, ale nie udało się wyczyścić stanów: ${stockError.message}`, 'error')
      } else {
        pushToast('Komponent usunięty', 'success')
      }

      await fetchWarehouseComponents()
      // Odśwież też widok stanów jeśli jest otwarty
      if (isWarehouseDataTab) {
        await fetchWarehouseStock()
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pushToast, fetchWarehouseComponents, fetchWarehouseStock, isWarehouseDataTab, warehouseComponents],
  )

  const usesStructuredOrderForm =
    activeTab === 'STA' ||
    activeTab === 'Disting' ||
    activeTab === 'ST' ||
    activeTab === 'Techniczne' ||
    activeTab === 'Bastion'

  const ordersTableWrapperRef = useRef<HTMLDivElement>(null)
  const glassTableWrapperRef = useRef<HTMLDivElement>(null)

  const syncOrdersStickyCol1Width = useCallback(() => {
    const root = ordersTableWrapperRef.current
    if (!root) return
    const th = root.querySelector<HTMLElement>('thead th.col-order-number')
    if (!th) return
    const w = th.offsetWidth
    if (w > 0) {
      root.style.setProperty('--orders-sticky-col1-width', `${w}px`)
    }
  }, [])

  const syncGlassStickyCol1Width = useCallback(() => {
    const root = glassTableWrapperRef.current
    if (!root) return
    const th = root.querySelector<HTMLElement>('thead th.col-order-number')
    if (!th) return
    const w = th.offsetWidth
    if (w > 0) {
      root.style.setProperty('--orders-sticky-col1-width', `${w}px`)
    }
  }, [])

  useLayoutEffect(() => {
    if (
      isCompaniesTab ||
      isConfigTab ||
      isUsersTab ||
      isApiKeysTab ||
      isWarehouseTab ||
      isStatsTab ||
      isReviewTab ||
      isAuditTab ||
      isArchiveTab ||
      isMyStationTab ||
      isShippingTab ||
      isPulpitTab ||
      loading
    )
      return
    syncOrdersStickyCol1Width()
    if (activeSubTab === 'Naświetla') {
      syncGlassStickyCol1Width()
    }
  }, [
    isCompaniesTab,
    isConfigTab,
    isUsersTab,
    isApiKeysTab,
    isWarehouseTab,
    isStatsTab,
    isReviewTab,
    isAuditTab,
    isArchiveTab,
    isMyStationTab,
    isShippingTab,
    loading,
    syncOrdersStickyCol1Width,
    filteredOrders,
    activeTab,
    activeSubTab,
    syncGlassStickyCol1Width,
  ])

  useEffect(() => {
    if (
      isCompaniesTab ||
      isConfigTab ||
      isUsersTab ||
      isApiKeysTab ||
      isWarehouseTab ||
      isStatsTab ||
      isReviewTab ||
      isAuditTab ||
      isArchiveTab ||
      isMyStationTab ||
      isShippingTab ||
      isPulpitTab ||
      loading
    )
      return
    const root = ordersTableWrapperRef.current
    const th = root?.querySelector('thead th.col-order-number') ?? null
    const ro = th
      ? new ResizeObserver(() => {
          syncOrdersStickyCol1Width()
        })
      : null
    if (ro && th) {
      ro.observe(th)
      window.addEventListener('resize', syncOrdersStickyCol1Width)
    }

    const glassRoot = glassTableWrapperRef.current
    const glassTh =
      activeSubTab === 'Naświetla'
        ? (glassRoot?.querySelector('thead th.col-order-number') ?? null)
        : null
    const glassRo = glassTh
      ? new ResizeObserver(() => {
          syncGlassStickyCol1Width()
        })
      : null
    if (glassRo && glassTh) {
      glassRo.observe(glassTh)
      window.addEventListener('resize', syncGlassStickyCol1Width)
    }

    return () => {
      if (ro) {
        ro.disconnect()
        window.removeEventListener('resize', syncOrdersStickyCol1Width)
      }
      if (glassRo) {
        glassRo.disconnect()
        window.removeEventListener('resize', syncGlassStickyCol1Width)
      }
    }
  }, [
    isCompaniesTab,
    isConfigTab,
    isUsersTab,
    isWarehouseTab,
    isStatsTab,
    isReviewTab,
    isAuditTab,
    isArchiveTab,
    isMyStationTab,
    isShippingTab,
    isApiKeysTab,
    loading,
    syncOrdersStickyCol1Width,
    syncGlassStickyCol1Width,
    activeTab,
    filteredOrders,
    activeSubTab,
  ])

  // Pozycje i PDF-y zleceń aluminium — dla zleceń aktualnie wczytanych w zakładce
  useEffect(() => {
    if (activeTab !== 'Aluminium') return
    void fetchAluData(orders.map((o) => o.id).filter((id): id is number => id != null))
  }, [activeTab, orders, fetchAluData])

  const handleAluImport = useCallback(
    (parsed: AluLpParseResult, opts: AluImportOpts) => importAluOrder(parsed, opts),
    [importAluOrder],
  )
  const handleAluUploadDocument = useCallback(
    async (orderId: number, kind: OrderDocumentKind, number: string | null, file: File) => {
      setAluUploading(true)
      try {
        return (await uploadOrderDocument(orderId, kind, number, file, file.name)) != null
      } finally {
        setAluUploading(false)
      }
    },
    [uploadOrderDocument],
  )
  const handleAluFindOrder = useCallback(
    async (orderNumber: string) =>
      (await findAluOrderByNumber(orderNumber)).map((r) => ({ id: r.id, order_number: r.order_number, company: r.company })),
    [findAluOrderByNumber],
  )

  const visibleTabs = useMemo(() => {
    if (!currentUser) return [] as (typeof TABS)[number][]
    return tabsForUserDepartment(currentUser.department, isManager, currentUser.role, currentUser.categories, currentUser.zkp_roles, hasCrm)
  }, [currentUser, isManager, hasCrm])
  // 09.12 (sesje ról, magazyn): „Szkło” w menu (Produkcja) — skrót do podzakładki Naświetla w STA / Disting
  const sidebarTabs = useMemo<string[]>(
    () => (visibleTabs.includes('STA') || visibleTabs.includes('Disting') ? [...visibleTabs, 'Szkło'] : visibleTabs),
    [visibleTabs],
  )
  otworzReklamacjeRef.current = (kategoria: string, complaintId: number): boolean => {
    if (!['STA', 'Disting', 'ST', 'Bastion', 'Techniczne'].includes(kategoria)) return false
    if (!visibleTabs.includes(kategoria as (typeof TABS)[number])) return false
    setReklamacjaFokus(complaintId)
    setKartaZlecenia(null)
    if (kategoria === activeTab) {
      setActiveSubTab('Reklamacje')
    } else {
      pendingSubTabRef.current = 'Reklamacje'
      setActiveTab(kategoria as (typeof TABS)[number])
    }
    return true
  }
  const openGlassList = () => {
    const cel: (typeof TABS)[number] = activeTab === 'Disting' || !visibleTabs.includes('STA') ? 'Disting' : 'STA'
    if (cel === activeTab) {
      setActiveSubTab('Naświetla')
    } else {
      pendingSubTabRef.current = 'Naświetla'
      setActiveTab(cel)
    }
  }

  useEffect(() => {
    if (!currentUser) return
    if (visibleTabs.length > 0 && !visibleTabs.includes(activeTab)) {
      setActiveTab(visibleTabs[0])
    }
  }, [activeTab, currentUser, visibleTabs])

  useEffect(() => {
    if (!currentUser) return
    if (!visibleTabs.includes(activeTab)) {
      setActiveTab(visibleTabs[0]!)
    }
  }, [currentUser, visibleTabs, activeTab])

  // 11.12 (T1): „Edytuj” / „Pełne dane zlecenia” z karty otwartej poza zakładką kategorii (Hala, Pulpit,
  // dzwonek, szukajka). Formularz i zapis wybierają rodzaj formularza po activeTab — z Hali otwierał się
  // pusty formularz ogólny, a zapis wysyłał jego puste pola jako „zmiany” (czyszczenie danych zlecenia).
  // Teraz najpierw przełączamy zakładkę na kategorię zlecenia, a formularz otwieramy po przełączeniu.
  const [edycjaCzeka, setEdycjaCzeka] = useState<Order | null>(null)
  const edytujZKarty = useCallback(
    (o: Order) => {
      const kat = String(o.category ?? '')
      if (kat === activeTab) {
        openEditOrderModal(o)
        return
      }
      if (!(EDITABLE_CATEGORIES as readonly string[]).includes(kat)) {
        pushToast(`Zlecenia z kategorii „${kat || 'brak'}” nie da się otworzyć w formularzu z tego miejsca.`, 'info')
        return
      }
      if (!visibleTabs.includes(kat as (typeof TABS)[number])) {
        pushToast(`Formularz zlecenia otwiera się w zakładce ${kat}, a nie masz do niej dostępu.`, 'info')
        return
      }
      setEdycjaCzeka(o)
      setActiveSubTab('Zamówienia')
      setActiveTab(kat as (typeof TABS)[number])
    },
    [activeTab, openEditOrderModal, pushToast, visibleTabs, setActiveTab, setActiveSubTab],
  )
  useEffect(() => {
    if (!edycjaCzeka) return
    if (String(edycjaCzeka.category ?? '') !== activeTab) return
    const o = edycjaCzeka
    setEdycjaCzeka(null)
    openEditOrderModal(o)
  }, [edycjaCzeka, activeTab, openEditOrderModal])

  // Audyt UX, etap 3 (11.12): ekran startowy według roli + własny wybór (pinezka na dole menu)
  const [startRoli, setStartRoli] = useState<string | null>(null)
  const [zapisanyStart, setZapisanyStart] = useState<string | null>(null)
  useEffect(() => {
    if (!currentUser) {
      didSetDefaultTabRef.current = false
      return
    }
    if (didSetDefaultTabRef.current) return
    // 11.12 (Paczka 4, U11): widoczność CRM przychodzi osobnym zapytaniem — bez czekania start w CRM
    // (handlowiec) albo zapisany CRM przepadał, bo zakładki jeszcze nie było na liście
    if (!crmWczytane) return
    const zapisany = czytajZapisanyStart(currentUser.id)
    setZapisanyStart(zapisany)
    const widoczne = visibleTabs as readonly string[]
    const ustaw = (domyslny: string | null) => {
      setStartRoli(domyslny)
      const cel = wybierzStart(zapisany, domyslny, widoczne)
      if (cel) setActiveTab(cel as (typeof TABS)[number])
      didSetDefaultTabRef.current = true
    }
    if (!startZalezyOdStanowiska(currentUser.role)) {
      ustaw(domyslnyStart(currentUser.role, false))
      return
    }
    didSetDefaultTabRef.current = true
    void (async () => {
      const { data, error } = await supabase
        .from('worker_stages')
        .select('id')
        .eq('worker_id', currentUser.id)
        .limit(1)
      if (error) console.error('Failed to check worker_stages:', error)
      ustaw(domyslnyStart(currentUser.role, !error && (data?.length ?? 0) > 0))
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tylko przy zalogowaniu (i po odpowiedzi o CRM); visibleTabs z tego samego renderu
  }, [currentUser, crmWczytane])

  const startTab = useMemo(
    () => wybierzStart(zapisanyStart, startRoli, visibleTabs as readonly string[]),
    [zapisanyStart, startRoli, visibleTabs],
  )
  const ustawEkranStartowy = useCallback(
    (tab: string | null) => {
      if (!currentUser) return
      zapiszStart(currentUser.id, tab)
      setZapisanyStart(tab)
      pushToast(tab ? 'Gotowe — po zalogowaniu program otworzy się na tym ekranie' : 'Przywrócono ekran startowy dla Twojej roli', 'success')
    },
    [currentUser, pushToast],
  )

  useEffect(() => {
    if (activeTab === 'Moje stanowisko') {
      void fetchMyWorkerStages()
      void fetchMyStationOrders()
    }
  }, [activeTab, fetchMyWorkerStages, fetchMyStationOrders])

  // Pracownik produkcji potrzebuje swoich przypisanych etapów wszędzie (gating w tabelach),
  // nie tylko na „Moje stanowisko".
  useEffect(() => {
    if (currentUser?.role === 'pracownik_produkcji') void fetchMyWorkerStages()
  }, [currentUser?.id, currentUser?.role, fetchMyWorkerStages])

  useEffect(() => {
    const ids = orders.map((o) => o.id).filter((x): x is number => x !== undefined)
    void fetchOrderCommentsCounts(ids)
  }, [orders, fetchOrderCommentsCounts])

  useEffect(() => {
    if (activeTab === 'Audyt' && isManager) {
      void fetchAuditLog(auditFilters)
    }
  }, [activeTab, isManager, fetchAuditLog, auditFilters])

  useEffect(() => {
    if (activeTab === 'Archiwum' && isManager) {
      void fetchArchivedOrders()
    }
  }, [activeTab, isManager, fetchArchivedOrders])

  useEffect(() => {
    if (!authSession || !isManager) {
      setOrdersNeedingReview([])
      return
    }
    void fetchOrdersNeedingReview()
    const interval = setInterval(() => {
      void fetchOrdersNeedingReview()
    }, 60_000)
    return () => clearInterval(interval)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUserId,isManager, fetchOrdersNeedingReview])

  useEffect(() => {
    if (activeTab === 'Wysyłka' && can(currentUser?.role, 'shipping.view')) {
      void fetchShippingOrders()
    }
  }, [activeTab, currentUser?.role, fetchShippingOrders])

  useEffect(() => {
    if (!showComplaintForm) return

    void (async () => {
      touchSession()
      const { data } = await supabase
        .from('orders_archive')
        .select('id, order_number, company, category, created_at, archived_at')
        .eq('category', activeTab)
        .order('created_at', { ascending: false })
        .limit(500)

      setArchivedOrdersForComplaints((data ?? []) as ArchivedOrder[])
    })()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showComplaintForm, activeTab, touchSession])

  useEffect(() => {
    if (!isWarehouseDataTab) return
    void fetchWarehouseComponents()
  }, [isWarehouseDataTab, fetchWarehouseComponents])

  // Drzwi wewnętrzne: komponenty do formularza i do „Powiąż z komponentem" (kody z Optimy) —
  // bez tego lista była pusta, dopóki ktoś nie zajrzał do Magazynu
  useEffect(() => {
    if (activeTab === 'DrzwiWewnetrzne') void fetchWarehouseComponents()
  }, [activeTab, fetchWarehouseComponents])

  useEffect(() => {
    if (isWarehouseDataTab) {
      void fetchWarehouses()
    }
  }, [isWarehouseDataTab, fetchWarehouses])

  useEffect(() => {
    if (isWarehouseDataTab) {
      void fetchWarehouseStock()
    }
  }, [isWarehouseDataTab, fetchWarehouseStock])

  useEffect(() => {
    if (isWarehouseDataTab) {
      void fetchSmartRop()
      // „w drodze" wchodzi do pozycji zapasu w Zamawianiu (po wygenerowaniu ZD SKU nie jest już PILNE)
      void fetchIncomingStock()
    }
  }, [isWarehouseDataTab, fetchSmartRop, fetchIncomingStock])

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

  // "W drodze" zasila kolumny W DRODZE/PROGNOZA w Stanach i widok per komponent w Zamówieniach
  useEffect(() => {
    if (isWarehouseTab && (activeWarehouseSubTab === 'Stany' || activeWarehouseSubTab === 'Zamówienia')) {
      void fetchIncomingStock()
    }
  }, [isWarehouseTab, activeWarehouseSubTab, fetchIncomingStock])

  useEffect(() => {
    if (isWarehouseTab && activeWarehouseSubTab === 'Rezerwacje') {
      void fetchStockReservations()
    }
  }, [isWarehouseTab, activeWarehouseSubTab, fetchStockReservations])

  useEffect(() => {
    if (isWarehouseTab && activeWarehouseSubTab === 'Przesunięcia') {
      void fetchMmGroups()
    }
  }, [isWarehouseTab, activeWarehouseSubTab, fetchMmGroups])

  useEffect(() => {
    // „Zużycie magazynu" to raport — mieszka w Statystykach (Analizy), nie w Magazynie
    if (isStatsTab && activeStatsSubTab === 'Zużycie magazynu') {
      void fetchMonthlyConsumption(monthlyConsumptionRange)
    }
  }, [isStatsTab, activeStatsSubTab, monthlyConsumptionRange, fetchMonthlyConsumption])

  useEffect(() => {
    if (isWarehouseTab && activeWarehouseSubTab === 'Prognozy') {
      void fetchWarehouseComponents()
    }
  }, [isWarehouseTab, activeWarehouseSubTab, fetchWarehouseComponents])

  useEffect(() => {
    if (!canSeeReorderTab && activeWarehouseSubTab === 'Zamawianie') {
      setActiveWarehouseSubTab('Stany')
    }
  }, [canSeeReorderTab, activeWarehouseSubTab])

  useEffect(() => {
    if (!canSeePurchaseOrdersTab && activeWarehouseSubTab === 'Zamówienia') {
      setActiveWarehouseSubTab('Stany')
    }
  }, [canSeePurchaseOrdersTab, activeWarehouseSubTab])

  useEffect(() => {
    if (!isManager) {
      setAlertsBadgeCount(0)
      return
    }
    void fetchAlertsBadgeCount()
    const interval = setInterval(() => void fetchAlertsBadgeCount(), 5 * 60 * 1000)
    return () => clearInterval(interval)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManager, fetchAlertsBadgeCount])

  useEffect(() => {
    if (isManager && isWarehouseTab) {
      void fetchAlertsBadgeCount()
    }
  }, [isManager, isWarehouseTab, fetchAlertsBadgeCount])

  const configDictionariesForCategory = useMemo(
    () => CONFIG_DICTIONARIES.filter((d) => d.category === selectedConfigCategory),
    [selectedConfigCategory],
  )

  const availableCodes = (
    configOptions[dimensionMapForm.category]?.['rozmiar'] ?? []
  ).filter(
    (code) =>
      !dimensionMap.some(
        (d) => d.category === dimensionMapForm.category && d.dimension_code === code,
      ),
  )

  const getOptionsForField = (category: string, field: string): string[] => {
    const optionType = EXCLUSION_FIELD_TO_OPTION_TYPE[field]
    if (!optionType) return []
    return configOptions[category]?.[optionType] ?? []
  }

  const availableSourceValues = exclusionForm.source_field
    ? getOptionsForField(exclusionForm.category, exclusionForm.source_field)
    : []
  const filteredExclusions = useMemo(
    () => exclusions.filter((ex) => ex.category === activeExclusionCategory),
    [exclusions, activeExclusionCategory],
  )
  const searchedExclusions = exclusionSearch.trim()
    ? filteredExclusions.filter((ex) => {
        const q = exclusionSearch.toLowerCase()
        return (
          ex.source_value.toLowerCase().includes(q) ||
          ex.target_value.toLowerCase().includes(q) ||
          (EXCLUSION_FIELD_LABELS[ex.source_field] ?? ex.source_field).toLowerCase().includes(q) ||
          (EXCLUSION_FIELD_LABELS[ex.target_field] ?? ex.target_field).toLowerCase().includes(q)
        )
      })
    : filteredExclusions
  const groupedFilteredExclusions = useMemo(
    () =>
      Object.entries(
        Object.fromEntries(
          Object.entries(
            searchedExclusions.reduce(
              (acc, ex) => {
                const key = `${ex.source_field}:${ex.source_value}`
                if (!acc[key]) acc[key] = []
                acc[key].push(ex)
                return acc
              },
              {} as Record<string, ConfigExclusion[]>,
            ),
          ).map(([key, items]) => [
            key,
            [...items].sort((a, b) => {
              const fieldCmp = a.target_field.localeCompare(b.target_field)
              if (fieldCmp !== 0) return fieldCmp
              return a.target_value.localeCompare(b.target_value)
            }),
          ]),
        ),
      ),
    [searchedExclusions],
  )

  const staExclusionFormData = useMemo(
    () => ({ ...staFormData, electric_strike: staFormData.zaczep }),
    [staFormData],
  )
  const availableProfiles = useMemo(
    () =>
      extensionProfileWidths
        .filter((p) => p.category === activeTab)
        .map((p) => p.profile_width_mm)
        .sort((a, b) => a - b),
    [extensionProfileWidths, activeTab],
  )
  const stExclusionFormData = useMemo(() => ({ ...stFormData }), [stFormData])
  const techniczneExclusionFormData = useMemo(() => ({ ...techniczneFormData }), [techniczneFormData])
  const bastionExclusionFormData = useMemo(
    () => ({
      ...bastionFormData,
      decorative_panel: bastionFormData.frame_type,
    }),
    [bastionFormData],
  )
  const legacyExclusionFormData = useMemo(() => ({ ...formData }), [formData])

  const openAddConfigOption = () => {
    const maxOrder = configOptionsList.reduce((m, r) => Math.max(m, r.sort_order), -1)
    setEditingConfigOption(null)
    setConfigOptionForm({ value: '', sort_order: maxOrder + 1 })
    setConfigAddStep('value')
    setPendingRozmiarValue('')
    setDimensionModalForm({ width_mm: 0, height_mm: 0 })
    setIsConfigOptionModalOpen(true)
  }

  const openEditConfigOption = (row: ConfigOptionRecord) => {
    setEditingConfigOption(row)
    setConfigOptionForm({ value: row.value, sort_order: row.sort_order })
    setConfigAddStep('value')
    setPendingRozmiarValue('')
    setDimensionModalForm({ width_mm: 0, height_mm: 0 })
    setIsConfigOptionModalOpen(true)
  }

  if (!authReady) {
    return (
      <>
        <UpdateBlocker />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
        <div className="auth-boot-screen" role="status">
          <Spinner center label="Ładowanie…" />
        </div>
      </>
    )
  }

  if (!authSession) {
    return (
      <>
        <UpdateBlocker />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
        <LoginScreen
          username={loginUsername}
          password={loginPassword}
          submitting={loginSubmitting}
          error={loginError}
          onUsernameChange={(v) => {
            clearLoginError()
            setLoginUsername(v)
          }}
          onPasswordChange={(v) => {
            clearLoginError()
            setLoginPassword(v)
          }}
          onSubmit={handleLoginSubmit}
        />
      </>
    )
  }

  // Profil się nie wczytał — bez roli NIE wpuszczamy (pusta rola odsłaniała
  // całe menu i ceny). Ponów albo wyloguj.
  if (currentUser === null && profileError) {
    return (
      <>
        <UpdateBlocker />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
        <div className="app-crash">
          <div className="app-crash-box" role="alert">
            <div className="app-crash-title">Nie wczytano profilu</div>
            <div className="app-crash-msg">
              {profileError} Bez profilu program nie wie, jakie masz uprawnienia, więc nic nie pokazuje.
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              <button type="button" className="btn btn-primary" onClick={() => void reloadProfile(authSession.user)}>
                Spróbuj ponownie
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => void handleSignOut()}>
                Wyloguj
              </button>
            </div>
          </div>
        </div>
      </>
    )
  }

  if (currentUser === null) {
    return (
      <>
        <UpdateBlocker />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
        <div className="auth-boot-screen" role="status">
          <Spinner center label="Ładowanie profilu…" />
        </div>
      </>
    )
  }

  // Admin przechodzi (z paskiem ostrzeżenia w pracy) — inaczej literówka w
  // min_app_version (wersja, której nie ma) zamykałaby program WSZYSTKIM, także
  // temu, kto może to poprawić w Konfiguracji
  if (minVersionRequired && !isAdminRole(currentUser.role)) {
    return (
      <>
        <UpdateBlocker required />
        <UpdateBanner />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
        <div className="app-crash">
          <div className="app-crash-box">
            <div className="app-crash-title">Wymagana aktualizacja</div>
            <div className="app-crash-msg">
              Masz wersję v{__APP_VERSION__}, a minimalna wymagana to v{minVersionRequired}.
              Starsza wersja mogłaby zapisywać dane w nieaktualnym formacie — pobierz
              aktualizację i uruchom aplikację ponownie.
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                void (
                  window as Window & {
                    ipcRenderer?: { invoke: (ch: string) => Promise<unknown> }
                  }
                ).ipcRenderer?.invoke('updater:check')
              }
            >
              Sprawdź aktualizację
            </button>
          </div>
        </div>
      </>
    )
  }

  const { overdueCount, warningCount } = terminyLicznik

  return (
    <>
      <UpdateBlocker />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      <AppDialogHost />
      {globalLoading && <GlobalSpinner />}
      {deleteConfirm && (
        <DeleteConfirmDialog
          message={deleteConfirm.message}
          title={deleteConfirm.title}
          confirmLabel={deleteConfirm.confirmLabel}
          cancelLabel={deleteConfirm.cancelLabel}
          altLabel={deleteConfirm.altLabel}
          onAlt={deleteConfirm.runAlt ? () => {
            const alt = deleteConfirm.runAlt
            setDeleteConfirm(null)
            alt?.()
          } : undefined}
          onCancel={() => setDeleteConfirm(null)}
          onConfirm={() => {
            const run = deleteConfirm.runDelete
            setDeleteConfirm(null)
            void run()
          }}
        />
      )}
      {cancelComplaintConfirm && (
        <DeleteConfirmDialog
          message={cancelComplaintConfirm.message}
          title={cancelComplaintConfirm.title}
          confirmLabel={cancelComplaintConfirm.confirmLabel}
          cancelLabel={cancelComplaintConfirm.cancelLabel}
          onCancel={() => setCancelComplaintConfirm(null)}
          onConfirm={() => {
            const run = cancelComplaintConfirm.runDelete
            setCancelComplaintConfirm(null)
            void run()
          }}
        />
      )}
      {stageRevertTarget && (() => {
        const o = orders.find((x) => x.id === stageRevertTarget.orderId)
        const def = o ? getOrderStageDefinitions(o.category).find((d) => d.key === stageRevertTarget.stageKey) : undefined
        const cur = o ? String(parseProductionStages(o.production_stages, o.category)[stageRevertTarget.stageKey] ?? '').trim() : ''
        return (
          <StageRevertPopup
            orderNumber={o ? String(o.order_number ?? '') : undefined}
            stageLabel={def ? `${def.header} — ${def.title}` : stageRevertTarget.stageKey}
            currentValue={cur || undefined}
            showStockNote={isManager}
            onCancel={() => setStageRevertTarget(null)}
            onConfirm={() => void confirmProductionStageRevert()}
          />
        )
      })()}
      {stageSpecialMenu && (() => {
        const { stageKey, anchor } = stageSpecialMenu
        const o = orders.find((x) => x.id === stageSpecialMenu.order.id) ?? stageSpecialMenu.order
        const oid = o.id
        if (oid === undefined) return null
        const def = getOrderStageDefinitions(o.category).find((d) => d.key === stageKey)
        const cur = String(parseProductionStages(o.production_stages, o.category)[stageKey] ?? '').trim()
        const close = () => setStageSpecialMenu(null)
        return (
          <StageSpecialMenu
            anchor={anchor}
            orderNumber={String(o.order_number ?? oid)}
            stageLabel={def ? `${def.header} — ${def.title}` : stageKey}
            currentValue={cur}
            onPickNA={() => {
              close()
              void setProductionStageSpecial(oid, stageKey, STAGE_NA)
            }}
            onPickHold={() => {
              close()
              void (async () => {
                const reason = await appPrompt('Powód wstrzymania — zobaczy go hala przy zleceniu (można zostawić puste):', {
                  title: `Wstrzymaj etap ${def?.header ?? stageKey} w zleceniu ${o.order_number ?? oid}`,
                  confirmLabel: 'Wstrzymaj',
                })
                if (reason === null) return
                await setProductionStageSpecial(oid, stageKey, holdValue(reason))
              })()
            }}
            onClear={() => {
              close()
              void setProductionStageSpecial(oid, stageKey, '')
            }}
            onClose={close}
          />
        )
      })()}
      {tableStageConfirm && (() => {
        const o = tableStageConfirm.order
        const def = getOrderStageDefinitions(o.category).find((d) => d.key === tableStageConfirm.stageKey)
        let lastWorkerId: string | null = null
        try {
          lastWorkerId = localStorage.getItem('stationLastWorkerId')
        } catch {
          lastWorkerId = null
        }
        return (
          <StageWorkerConfirmDialog
            title="Oznaczyć etap jako zrobiony?"
            message={`Zlecenie nr ${o.order_number}, etap: ${def?.header ?? tableStageConfirm.stageKey} — ${def?.title ?? ''}`}
            details={[o.company, o.model, [o.width, o.height].filter(Boolean).join('×'), o.quantity ? `${o.quantity} szt.` : '']
              .filter((x) => String(x ?? '').trim())
              .join(' · ')}
            facts={[
              [
                { label: 'Zlecenie nr', value: String(o.order_number ?? '') },
                { label: 'Etap', value: `${def?.header ?? tableStageConfirm.stageKey} — ${def?.title ?? ''}`.trim() },
              ],
              [
                { label: 'Klient', value: String(o.company ?? '') },
                {
                  label: 'Produkt',
                  value: [o.model, [o.width, o.height].filter(Boolean).join('×'), o.quantity ? `${o.quantity} szt.` : '']
                    .filter((x) => String(x ?? '').trim())
                    .join(' · '),
                },
              ],
            ]}
            workers={tableStageConfirm.workers}
            lastWorkerId={lastWorkerId}
            saving={tableStageConfirmSaving}
            onConfirm={(worker) => {
              const run = async () => {
                if (!tableStageConfirm || o.id === undefined) return
                setTableStageConfirmSaving(true)
                try {
                  if (worker) {
                    try {
                      localStorage.setItem('stationLastWorkerId', worker.id)
                    } catch {
                      /* ignore */
                    }
                  }
                  await markProductionStageWithProfileInitials(o.id, tableStageConfirm.stageKey, { initials: worker?.initials })
                  setTableStageConfirm(null)
                } finally {
                  setTableStageConfirmSaving(false)
                }
              }
              void run()
            }}
            onCancel={() => setTableStageConfirm(null)}
          />
        )
      })()}
      {releaseClearTarget && (
        <ReleaseClearPopup
          onCancel={() => setReleaseClearTarget(null)}
          onConfirm={() => void confirmReleaseClear()}
        />
      )}
      {stageReleaseShortage && (() => {
        const def = getOrderStageDefinitions(stageReleaseShortage.category).find(
          (d) => d.key === stageReleaseShortage.stageKey,
        )
        return (
          <StockShortageDialog
            stageHeader={
              stageReleaseShortage.kind === 'final'
                ? 'WYDANIE'
                : (def?.header ?? stageReleaseShortage.stageKey)
            }
            stageTitle={
              stageReleaseShortage.kind === 'final'
                ? 'wydanie końcowe zamówienia'
                : (def?.title ?? '')
            }
            orderNumber={stageReleaseShortage.orderNumber}
            shortages={stageReleaseShortage.shortages}
            isManager={isManager}
            onForce={() => void confirmStageReleaseForce()}
            onCancel={cancelStageRelease}
          />
        )
      })()}
      <SessionWarningModal
        open={sessionWarningOpen}
        onExtend={handleExtendSession}
        onLogout={() => void handleAutoLogout()}
      />
      <GlobalSearch
        open={globalSearchOpen}
        onClose={() => setGlobalSearchOpen(false)}
        onNavigate={handleGlobalSearchNavigate}
      />
      {kartaAktualna && (
        <KartaZlecenia
          order={kartaAktualna}
          leadTimeRules={leadTimeRules}
          canEdit={isManager}
          canSeePrices={canSeePrices}
          canSeeAudit={can(currentUser?.role, 'audit.view')}
          commentsCount={kartaAktualna.id != null ? orderCommentsCounts.get(kartaAktualna.id)?.total ?? 0 : 0}
          onClose={zamknijKarteZlecenia}
          onOpenForm={edytujZKarty}
          onShowOnList={
            String(kartaAktualna.category ?? '') !== activeTab
              ? (o) => pokazNaLiscie({ id: Number(o.id), order_number: o.order_number, category: o.category ?? '', company: o.company, model: o.model ?? null, system: o.system ?? null, client_order_number: o.client_order_number ?? null, release_date: o.release_date ?? null, extra_fields: o.extra_fields })
              : undefined
          }
          onComments={handleOpenCommentsPanel}
          onHistory={handleShowOrderHistory}
          onPrint={can(currentUser?.role, 'labels.print') ? setPrintComboOrder : undefined}
          onProblemAck={isManager ? (o) => problemKierownika(o, 'ack') : undefined}
          onProblemClear={isManager ? (o) => problemKierownika(o, 'clear') : undefined}
          zakladkaStartowa={kartaStart ?? undefined}
          moznaKontrahentow={visibleTabs.includes('Kontrahenci')}
          duza={isProductionWorker}
        />
      )}
      <OrderHistoryModal
        open={historyModal.open}
        orderId={historyModal.orderId}
        orderNumber={historyModal.orderNumber}
        onClose={() => setHistoryModal({ open: false, orderId: null, orderNumber: null })}
      />
      <ShippingDetailsModal
        open={shippingDetailsModal.open}
        order={shippingDetailsModal.order}
        companyInfo={
          shippingDetailsModal.order
            ? findCompanyInfo(shippingCompaniesMap, shippingDetailsModal.order.company)
            : null
        }
        glassAllowances={glassAllowances}
        currentUserId={currentUser?.id ?? ''}
        currentUserInitials={currentUser?.initials ?? ''}
        pushToast={pushToast}
        onClose={() => setShippingDetailsModal({ open: false, order: null })}
      />
      <WorkerStagesModal
        open={workerStagesModal.open}
        worker={workerStagesModal.worker}
        onClose={() => setWorkerStagesModal({ open: false, worker: null })}
        onSaved={() => {
          pushToast('Etapy zaktualizowane', 'success')
        }}
        onError={(msg) => pushToast(msg, 'error')}
      />
      <AluImportModal
        open={aluImportOpen}
        companies={companies.map((c) => c.name)}
        reimportOrderNumber={aluReimportNumber}
        onClose={() => setAluImportOpen(false)}
        onImport={handleAluImport}
        onPreviewOverwrite={previewAluOverwrite}
        onUploadDocument={handleAluUploadDocument}
        onFindOrder={handleAluFindOrder}
        onFindCancelledOrder={findCancelledAluOrder}
        onRestoreOrder={restoreAluOrder}
        onDone={() => { fetchOrders() }}
        pushToast={pushToast}
      />
      {aluDetailsOrderId != null && (() => {
        // poza zakładką Aluminium (szukanie, powiadomienie) zlecenia nie ma w `orders` — zapas z otwarcia
        const o = orders.find((x) => x.id === aluDetailsOrderId) ?? (aluSzczegolyZapas?.id === aluDetailsOrderId ? aluSzczegolyZapas : undefined)
        if (!o) return null
        return (
          <AluOrderDetailsModal
            order={o}
            positions={aluPositionsByOrder[o.id!] ?? []}
            documents={aluDocumentsByOrder[o.id!] ?? []}
            constructions={aluConstructionsByOrder[o.id!] ?? []}
            production={aluProductionByOrder[o.id!] ?? null}
            onStartProduction={() => startAluProduction(o.id!)}
            canDecideZkp={(currentUser?.zkp_roles ?? []).some((r) => ['pelnomocnik', 'zastepca', 'kierownik_produkcji'].includes(r))}
            canDisableZkp={zkpCanDisableOrderZkp(currentUser?.zkp_roles)}
            onWithdrawDocument={withdrawOrderDocument}
            fetchDossier={fetchAluDossier}
            onSetZkp={setAluOrderZkp}
            onSetNa={setDossierNa}
            onRevokeNa={revokeDossierNa}
            onImportMaterialList={(file, parsed) => importMaterialList(o.id!, file, parsed)}
            fetchMaterialList={fetchMaterialList}
            isManager={isManager}
            uploading={aluUploading}
            onClose={() => setAluDetailsOrderId(null)}
            onOpenDocument={(doc) => void openOrderDocument(doc)}
            onUploadDocument={async (kind, file) => { await handleAluUploadDocument(o.id!, kind, null, file) }}
            onReimport={() => { setAluReimportNumber(o.order_number); setAluDetailsOrderId(null); setAluImportOpen(true) }}
            onCancel={() => { setAluDetailsOrderId(null); handleCancelOrderClick(o) }}
            onRestore={() => {
              setAluDetailsOrderId(null)
              void restoreAluOrder(o.id!).then((ok) => { if (ok) fetchOrders() })
            }}
            canPrintLabels={can(currentUser?.role, 'labels.print')}
            pushToast={pushToast}
          />
        )
      })()}
      {/* TOP 2 (archiwum): wynik szukania z archiwum — szczegóły na miejscu, bez zakładki Archiwum */}
      <ArchivedOrderDetailsModal
        open={archiwalneNaMiejscu !== null}
        order={archiwalneNaMiejscu}
        onClose={() => setArchiwalneNaMiejscu(null)}
        onCreateComplaint={
          canCreateComplaintRole(currentUser?.role)
            ? (a) => {
                setArchiwalneNaMiejscu(null)
                handleCreateComplaintFromArchive(a)
              }
            : undefined
        }
      />
      {/* key = zlecenie: szkic/edycja komentarza nie przechodzą na następne zlecenie */}
      <OrderCommentsPanel
        key={commentsPanelState.orderId ?? 'none'}
        open={commentsPanelState.open}
        orderId={commentsPanelState.orderId}
        orderNumber={commentsPanelState.orderNumber}
        orderCategory={commentsPanelState.orderCategory}
        currentUserId={currentUser?.id ?? ''}
        currentUserRole={currentUser?.role ?? ''}
        profiles={profilesList.map((p) => ({ id: p.id, full_name: p.full_name ?? '' }))}
        onClose={handleCloseCommentsPanel}
        onCountChange={handleCommentsCountChange}
      />
      <InternalDoorOrderModal
        open={internalDoorOrderModal.open}
        mode={internalDoorOrderModal.mode}
        initialOrder={internalDoorOrderModal.order}
        initialItems={
          internalDoorOrderModal.order
            ? internalDoorItems.filter((it) => it.order_id === internalDoorOrderModal.order?.id)
            : []
        }
        components={warehouseComponents}
        companies={companies.map((c) => c.name).filter((name) => Boolean(name))}
        currentUserId={currentUser?.id ?? ''}
        pushToast={pushToast}
        onClose={() => setInternalDoorOrderModal((prev) => ({ ...prev, open: false }))}
        onSaved={async () => {
          await fetchOrders()
          await fetchWarehouseStock()
          await fetchWarehouseMovements()
          pushToast('Zamówienie zapisane', 'success')
        }}
      />
      {internalDoorDetailsModal.open && internalDoorDetailsModal.order && (
        <InternalDoorOrderDetailsModal
          open={internalDoorDetailsModal.open}
          order={internalDoorDetailsModal.order}
          items={internalDoorItems.filter((it) => it.order_id === internalDoorDetailsModal.order!.id)}
          currentUser={{
            role: isManagerRole(currentUser?.role)
              ? 'manager'
              : currentUser?.role === 'sprzedawca' || currentUser?.role === 'obsluga_klienta'
                ? 'sprzedawca'
                : 'worker',
            // magazynier (nowa rola) ma działać jak dawny worker z działu magazyn
            department: currentUser?.role === 'magazynier' ? 'magazyn' : (currentUser?.department ?? 'all'),
            id: currentUser?.id ?? '',
            initials: currentUser?.initials ?? '',
          }}
          components={warehouseComponents}
          canMapCodes={canMapOptimaCodes(currentUser?.role)}
          picks={intDoorPicks.get(internalDoorDetailsModal.order.id ?? -1)}
          onTogglePick={
            userCanPickIntDoor && internalDoorDetailsModal.order.id != null
              ? (keys, picked, sigs) => void toggleIntDoorPick(internalDoorDetailsModal.order!.id!, keys, picked, currentUser?.initials ?? '', sigs)
              : undefined
          }
          onClose={closeInternalDoorDetails}
          onEdit={(order) => {
            closeInternalDoorDetails()
            openEditInternalDoorOrder(order)
          }}
          onAfterAction={async () => {
            await fetchOrders()
            await fetchWarehouseStock()
            await fetchWarehouseMovements()
            await fetchShippingOrders()
          }}
          pushToast={pushToast}
        />
      )}
    <div className={`app-layout${isProductionWorker ? ' app--large' : ''}`}>
      <Sidebar
        visibleTabs={sidebarTabs}
        activeTab={activeSubTab === 'Naświetla' && (activeTab === 'STA' || activeTab === 'Disting') ? 'Szkło' : activeTab}
        onChange={(tab) => {
          if (tab === 'Szkło') {
            openGlassList()
            return
          }
          // Po „Szkło” (STA/Disting › Naświetla) klik w tę samą kategorię nie zmienia activeTab,
          // więc efekt resetu podzakładki się nie odpali — wracamy do zamówień ręcznie.
          if (tab === activeTab && activeSubTab === 'Naświetla') setActiveSubTab('Zamówienia')
          setActiveTab(tab as (typeof TABS)[number])
        }}
        reviewCount={ordersNeedingReview.length + erpErrors.length + excelSync.openCount}
        warehouseAlertsCount={alertsBadgeCount}
        overdueCount={overdueCount + warningCount}
        role={currentUser?.role}
        maCrm={hasCrm}
        startTab={startTab}
        startWlasny={zapisanyStart != null && zapisanyStart === startTab}
        onSetStart={currentUser ? ustawEkranStartowy : undefined}
      />
      <div className="app-content">
        <AppHeader
          activeTab={activeTab}
          isCompaniesTab={isCompaniesTab}
          isConfigTab={isConfigTab}
          isUsersTab={isUsersTab}
          usersStagesOnly={!canManageUsers(currentUser?.role)}
          isWarehouseTab={isWarehouseTab}
          isStatsTab={isStatsTab}
          isReviewTab={isReviewTab}
          isAuditTab={isAuditTab}
          isArchiveTab={isArchiveTab}
          isMyStationTab={isMyStationTab}
          isShippingTab={isShippingTab}
          isApiKeysTab={isApiKeysTab}
          currentUserFullName={currentUser?.full_name ?? ''}
          currentUserId={currentUser?.id ?? ''}
          onNavigateTab={handleNotificationNavigate}
          onAddContractor={openAddContractorModal}
          onAddUser={openAddUserModal}
          onOpenSearch={authSession ? () => setGlobalSearchOpen(true) : undefined}
          onNewOrder={
            activeTab === 'Aluminium'
              ? () => { setAluReimportNumber(null); setAluImportOpen(true) }
              : activeTab === 'DrzwiWewnetrzne'
                ? openCreateInternalDoorOrder
                : openNewOrderModal
          }
          newOrderLabel={activeTab === 'Aluminium' ? '⬆ Wgraj listę produkcyjną' : undefined}
          // D40: drzwi wewnętrzne tylko z Optimy — bez przycisku „+ Nowe zamówienie”
          canCreateOrder={isManager && activeTab !== 'DrzwiWewnetrzne'}
          onSignOut={() => void handleSignOut()}
          pushToast={pushToast}
          showZkpPin={
            ZKP_PIN_WLACZONY && (isAdminRole(currentUser?.role) ||
            currentUser?.role === 'manager' ||
            (currentUser?.zkp_roles ?? []).length > 0 ||
            (currentUser?.categories ?? []).includes('Aluminium'))
          }
          currentUserIsAdmin={isAdminRole(currentUser?.role) || currentUser?.role === 'manager'}
        />
        <UpdateBanner />
        {minVersionRequired && (
          <div className="min-version-admin-banner" role="alert">
            Minimalna wymagana wersja to v{minVersionRequired}, a masz v{__APP_VERSION__} — pozostali użytkownicy są
            zablokowani. Jeśli to pomyłka, popraw <code>min_app_version</code> (app_config); jako admin pracujesz dalej.
          </div>
        )}
        {!isOnline && (
          <div className="offline-banner" role="alert">
            <strong>Brak internetu.</strong> Poczekaj — program sam się połączy. Nie klikaj etapów jeszcze raz.
          </div>
        )}
        <OverdueBanner
          overdueCount={overdueCount}
          warningCount={warningCount}
          onNavigateToShipping={() => setActiveTab('Wysyłka')}
        />
        <main className="app-main">

        {!isCompaniesTab &&
          !isConfigTab &&
          !isUsersTab &&
          !isWarehouseTab &&
          !isStatsTab &&
          !isReviewTab &&
          !isAuditTab &&
          !isArchiveTab &&
          !isMyStationTab &&
          !isShippingTab &&
          !isLabelsTab &&
          !isHelpTab &&
          !isFeedbackTab &&
          !isPulpitTab &&
          isModalOpen && (
          <OrderFormModal
            {...{
              activeTab,
              usesStructuredOrderForm,
              isManager,
              pushToast,
              onRequestClose: handleRequestCloseOrderModal,
              // 11.12 (Paczka 4, 3.5): druk z bieżącego wiersza listy (realtime), nie z kopii z chwili otwarcia okna
              onPrintLabel: (o: Order) => setPrintLabelOrder(orders.find((x) => x.id === o.id) ?? o),
              onPrintDop: (o: Order) => setDopOrder(orders.find((x) => x.id === o.id) ?? o),
              onErpRetry: isManager
                ? (o: Order) => {
                    if (o.id !== undefined) void retryErp({ id: o.id, order_number: o.order_number, category: o.category })
                  }
                : undefined,
              erpRetryingId,
              editingOrderId,
              editingOrderBaseline,
              newOrderFormNumber,
              submitOnEnterInInput,
              handleSaveOrder,
              staFormData,
              orderFormErrors,
              setHighlightedIndex,
              setOrderFormErrors,
              handleStaFormChange,
              showCompanyDropdown,
              setShowCompanyDropdown,
              filteredStaCompanies,
              handleCompanyAutocompleteKeyDown,
              handleStaCompanySelect,
              highlightedIndex,
              orderModalOptionsByType,
              isFieldValueExcluded,
              exclusions,
              staExclusionFormData,
              topLightDimsFilled,
              availableProfiles,
              calcExtensionDims,
              dimensionMap,
              isExtSideActive,
              getExtQty,
              setExtQty,
              stFormData,
              isStTitanSystemLabel,
              filteredStCompanies,
              handleStCompanySelect,
              handleStFormChange,
              stExclusionFormData,
              techniczneFormData,
              filteredTechniczneCompanies,
              handleTechniczneCompanySelect,
              handleTechniczneFormChange,
              techniczneExclusionFormData,
              bastionFormData,
              bastionFrameOptions,
              filteredBastionCompanies,
              handleBastionCompanySelect,
              handleBastionFormChange,
              autoPatchBastionForm,
              bastionExclusionFormData,
              filteredCompanies,
              handleCompanySelect,
              formData,
              handleFormChange,
              legacyExclusionFormData,
              isSaving,
              allCompanies: companies,
              onSaveCompanyAlias: handleSaveCompanyAlias,
              onCreateCompany: handleCreateCompanyFromName,
              onDuplicate: editingOrderBaseline
                ? () => void handleDuplicateOrder(editingOrderBaseline)
                : undefined,
            }}
          />
        )}

        {printLabelOrder && (
          <PrintLabelModal
            order={printLabelOrder}
            onClose={() => setPrintLabelOrder(null)}
            pushToast={pushToast}
          />
        )}

        {labelSelection.size > 0 && (
          <div className="label-batch-bar">
            <span className="label-batch-bar-count">
              Zaznaczono {labelSelection.size}
              {zaznaczoneUkryte > 0 && ` (${zaznaczoneUkryte} ukrytych)`}
            </span>
            {zaznaczoneUkryte > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                title="Akcje działają tylko na zaznaczonych zleceniach widocznych na liście — ukryte filtrem nie są zmieniane"
                onClick={odznaczUkryte}
              >
                Odznacz ukryte
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={zaznaczoneWidoczne.length === 0}
              onClick={() => setBatchComboOpen(true)}
            >
              Drukuj komplet ({zaznaczoneWidoczne.length})
            </button>
            {isManager && (() => {
              // audyt UX etap 5: akcje na zaznaczonych zleceniach (kierownik)
              // 11.12 (U109): tylko zaznaczone I widoczne — filtr nie może chować zleceń, które akcja zmieni
              const zazn = zaznaczoneWidoczne
              const wszystkiePilne = zazn.length > 0 && zazn.every((o) => isRushOrderSequence(o.sequence))
              const maEtapy = zazn.some((o) => etapyZlecenia(o).length > 0)
              return (
                <>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={masowoPilne || zazn.length === 0}
                    title={wszystkiePilne ? 'Zdejmij oznaczenie PILNE z zaznaczonych' : 'Oznacz zaznaczone jako PILNE (X)'}
                    onClick={() => void ustawPilneMasowo(zazn, !wszystkiePilne)}
                  >
                    {masowoPilne ? 'Zapisuję…' : wszystkiePilne ? 'Zdejmij PILNE' : 'Pilne'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={zazn.length === 0}
                    title="Zmień dzień produkcji zaznaczonych zleceń (wydane i anulowane zostają bez zmian)"
                    onClick={() => setZmienDzienOtwarte(true)}
                  >
                    Zmień dzień…
                  </button>
                  {maEtapy && (
                    <>
                      <button type="button" className="btn btn-sm btn-secondary" onClick={() => setMasoweEtapy('odhacz')}>
                        Etap zrobiony…
                      </button>
                      <button type="button" className="btn btn-sm btn-secondary" onClick={() => setMasoweEtapy('wstrzymaj')}>
                        Wstrzymaj etap…
                      </button>
                    </>
                  )}
                </>
              )
            })()}
            <button type="button" className="btn btn-sm btn-ghost" onClick={clearLabelSelection}>
              Wyczyść
            </button>
          </div>
        )}

        {zmienDzienOtwarte && (
          <ZmienDzienDialog
            zlecenia={zaznaczoneWidoczne}
            onClose={() => setZmienDzienOtwarte(false)}
            onDone={(bezBledow) => {
              if (bezBledow) clearLabelSelection()
              void fetchOrders()
            }}
            pushToast={pushToast}
          />
        )}

        {masoweEtapy && (
          <MasoweEtapyDialog
            tryb={masoweEtapy}
            zlecenia={zaznaczoneWidoczne}
            mojeInicjaly={String(currentUser?.initials ?? '').trim()}
            onStageComplete={handleStageComplete}
            onClose={() => setMasoweEtapy(null)}
            onDone={(bezBledow) => {
              if (bezBledow) clearLabelSelection()
              void fetchOrders()
            }}
            pushToast={pushToast}
          />
        )}

        {(batchComboOpen || dopOrder || printComboOrder) && (
          <BatchPrintComboModal
            orders={
              printComboOrder
                ? [printComboOrder]
                : dopOrder
                  ? [dopOrder]
                  : // kolejność jak na liście; 11.12 (U109): tylko zaznaczone widoczne (ukryte filtrem — nie)
                    zaznaczoneWidoczne
            }
            initialMode={dopOrder ? 'docs' : 'all'}
            onClose={() => { setBatchComboOpen(false); setDopOrder(null); setPrintComboOrder(null) }}
            onDone={() => {
              // zaznaczenie czyścimy tylko po druku ZBIORCZYM — druk
              // pojedynczego zlecenia nie może kasować zaznaczenia (audyt)
              if (!dopOrder && !printComboOrder) clearLabelSelection()
              setDopOrder(null)
              setPrintComboOrder(null)
            }}
            pushToast={pushToast}
          />
        )}

        {!isFeedbackTab && (
          <FeedbackFab currentUser={currentUser} page={activeTab} pushToast={pushToast} />
        )}

        {recipeEditorOpen && (
          <RecipeEditorModal
            open={recipeEditorOpen}
            mode={recipeEditorMode}
            formData={recipeFormData}
            warehouseComponents={warehouseComponents}
            orderModalOptionsByType={recipeModalOptionsByType}
            onChange={handleRecipeFormChange}
            onComponentChange={handleRecipeComponentChange}
            onAddComponent={handleAddRecipeComponent}
            onRemoveComponent={handleRemoveRecipeComponent}
            onSave={handleSaveRecipe}
            onClose={() => setRecipeEditorOpen(false)}
            saving={recipeSaving}
          />
        )}

        <SupplierFormModal
          open={supplierModal.open}
          mode={supplierModal.mode}
          initialSupplier={supplierModal.supplier}
          onClose={closeSupplierModal}
          onSaved={() => {
            void fetchSuppliers()
          }}
          pushToast={pushToast}
        />

        <ShoppingListModal
          open={shoppingListModalOpen}
          shoppingList={shoppingList}
          suppliers={suppliers}
          components={warehouseComponents}
          stock={warehouseStock}
          onClose={() => setShoppingListModalOpen(false)}
          onRemove={handleRemoveFromShoppingList}
          onUpdateQuantity={handleUpdateShoppingListQuantity}
          onAddToShoppingList={handleAddToShoppingList}
          onClear={handleClearShoppingList}
          onGenerated={() => {
            void fetchPurchaseOrders()
          }}
          pushToast={pushToast}
        />

        <PurchaseOrderDetailsModal
          open={poDetailsModal.open}
          // runda 10 (tester równoczesnej pracy): status z bieżącej listy (odświeżanej na żywo), nie kopia z chwili
          // otwarcia — inaczej „szkic” dawał się edytować po wysłaniu ZD przez kogoś innego
          purchaseOrder={purchaseOrders.find((p) => p.id === poDetailsModal.po?.id) ?? poDetailsModal.po}
          items={purchaseOrderItems.filter((it) => it.purchase_order_id === poDetailsModal.po?.id)}
          suppliers={suppliers}
          components={warehouseComponents}
          companySettings={companySettings}
          warehouses={warehouses}
          isManager={isManager}
          currentUser={currentUser}
          profiles={profilesList}
          onClose={closePoDetails}
          onAfterAction={() => {
            void onPoAfterAction()
          }}
          onOpenReceive={openPoReceive}
          pushToast={pushToast}
        />

        <DeliveryStartModal
          open={deliveryStart.open}
          loading={purchaseOrdersLoading}
          warehouseId={deliveryStart.warehouseId}
          purchaseOrders={purchaseOrders}
          purchaseOrderItems={purchaseOrderItems}
          suppliers={suppliers}
          warehouses={warehouses}
          components={warehouseComponents}
          onReceiveZd={(po) => {
            setDeliveryStart({ open: false })
            openPoReceive(po)
          }}
          onWithoutZd={(whId) => {
            setDeliveryStart({ open: false })
            handleOpenPzForm(whId)
          }}
          onClose={() => setDeliveryStart({ open: false })}
        />

        <PurchaseOrderReceiveModal
          open={poReceiveModal.open}
          purchaseOrder={poReceiveModal.po}
          items={purchaseOrderItems.filter(
            (it) =>
              it.purchase_order_id === poReceiveModal.po?.id &&
              (it.status_per_item === 'pending' || it.status_per_item === 'partial'),
          )}
          components={warehouseComponents}
          warehouses={warehouses}
          onClose={closePoReceive}
          onSaved={() => {
            void onPoAfterAction()
          }}
          pushToast={pushToast}
        />

        <FinishedDoorComponentFormModal
          open={doorComponentModal.open}
          mode={doorComponentModal.mode}
          initialComponent={doorComponentModal.component}
          onClose={() => setDoorComponentModal((prev) => ({ ...prev, open: false }))}
          onSaved={() => {
            void fetchWarehouseComponents()
            pushToast('Pozycja zapisana', 'success')
          }}
          configOptions={internalDoorConfigOptions}
          suppliers={suppliers}
          canSetStocked={userCanPick}
        />

        {componentHistoryModal.open && componentHistoryModal.component && (
          <ComponentHistoryModal
            open={componentHistoryModal.open}
            component={componentHistoryModal.component}
            stockRows={warehouseStock.filter((s) => s.component_id === componentHistoryModal.component!.id)}
            movements={warehouseMovements.filter((m) => m.component_id === componentHistoryModal.component!.id)}
            onClose={closeComponentHistory}
            onOpenOrder={(m) => {
              if (m.order_id != null) void otworzZlecenieZMagazynu(m.order_id)
            }}
          />
        )}

        {pzFormOpen && (
          <PzFormModal
            open={pzFormOpen}
            mode="create"
            formData={pzFormData}
            warehouses={warehouses}
            components={warehouseComponents}
            suppliers={suppliers}
            incoming={incomingStock}
            onChange={handlePzFormChange}
            onItemChange={handlePzItemChange}
            onAddItem={handleAddPzItem}
            onRemoveItem={handleRemovePzItem}
            onSave={handleSavePz}
            onClose={() => setPzFormOpen(false)}
            saving={pzSaving}
          />
        )}

        {mmFormOpen && (
          <MmFormModal
            open={mmFormOpen}
            mode="create"
            formData={mmFormData}
            warehouses={warehouses}
            components={warehouseComponents}
            onChange={handleMmFormChange}
            onItemChange={handleMmItemChange}
            onAddItem={handleAddMmItem}
            onRemoveItem={handleRemoveMmItem}
            onSave={handleSaveMm}
            onClose={() => setMmFormOpen(false)}
            saving={mmSaving}
          />
        )}

        {docDetailsModal.open && (
          <DocumentDetailsModal
            open={docDetailsModal.open}
            referenceDoc={docDetailsModal.referenceDoc}
            movementType={docDetailsModal.movementType}
            onClose={handleCloseDocDetails}
            canCorrect={isManager}
            pushToast={pushToast}
            onCorrected={() => {
              void fetchWarehouseStock()
              void fetchWarehouseMovements()
              void fetchPzGroups()
              void fetchMmGroups()
              void fetchPurchaseOrders()
              // 3.24: korekta zmienia stan i „w drodze” — Zamawianie (SmartRop) i dostawy w drodze też od nowa
              void fetchSmartRop()
              void fetchIncomingStock()
            }}
          />
        )}

        {isCompaniesTab && (
          <ContractorModal
            open={isContractorModalOpen}
            editingCompany={editingCompany}
            contractorFormData={contractorFormData}
            isContractorSaving={isContractorSaving}
            onClose={() => setIsContractorModalOpen(false)}
            onChange={handleContractorFormChange}
            onSave={() => void handleSaveContractor()}
            submitOnEnterInInput={submitOnEnterInInput}
          />
        )}

        <ConfigOptionModal
          open={isConfigOptionModalOpen}
          editingConfigOption={editingConfigOption}
          configOptionForm={configOptionForm}
          configAddStep={configAddStep}
          selectedConfigDictType={selectedConfigDictType}
          pendingRozmiarValue={pendingRozmiarValue}
          dimensionModalForm={dimensionModalForm}
          isConfigOptionSaving={isConfigOptionSaving}
          onClose={() => {
            setIsConfigOptionModalOpen(false)
            setConfigAddStep('value')
            setPendingRozmiarValue('')
            setDimensionModalForm({ width_mm: 0, height_mm: 0 })
          }}
          onFormChange={(patch) => setConfigOptionForm((p) => ({ ...p, ...patch }))}
          onDimensionModalFormChange={(patch) => setDimensionModalForm((p) => ({ ...p, ...patch }))}
          onSave={() => void handleSaveConfigOption()}
          onSaveRozmiar={() => void handleSaveRozmiarWithDimensions()}
          onBackToValue={() => {
            setConfigAddStep('value')
            setPendingRozmiarValue('')
            setDimensionModalForm({ width_mm: 0, height_mm: 0 })
          }}
          submitOnEnterInInput={submitOnEnterInInput}
        />

        {isUsersTab && (
          <UserModal
            open={userModalOpen}
            userModalMode={userModalMode}
            userForm={userForm}
            userModalSaving={userModalSaving}
            onClose={closeUserModal}
            onFormChange={(patch) => setUserForm((p) => ({ ...p, ...patch }))}
            onSave={() => void handleSaveUser()}
            submitOnEnterInInput={submitOnEnterInInput}
            canEditZkpRoles={isAdminRole(currentUser?.role)}
            scopedCategories={usersScopeFor(currentUser?.role, currentUser?.categories)}
            canAssignSuperadmin={isSuperadminRole(currentUser?.role)}
          />
        )}

        <ComplaintFormModal
          open={showComplaintForm}
          category={(TABS as readonly string[]).includes(activeTab) ? activeTab : undefined}
          complaintFormData={complaintFormData}
          complaintFormLoading={complaintFormLoading}
          orders={orders}
          archivedOrdersForComplaints={archivedOrdersForComplaints}
          ordersForComplaintSelect={ordersForComplaintSelect}
          onClose={() => {
            setShowComplaintForm(false)
            setComplaintFormData(INITIAL_COMPLAINT_FORM_DATA)
          }}
          onFormChange={(patch) => setComplaintFormData((p) => ({ ...p, ...patch }))}
          onSelectOrder={searchOrdersForComplaint}
          onSelectArchived={(archived) => void selectArchivedOrderForComplaint(archived)}
          onSave={() => void handleSaveComplaint()}
          submitOnEnterInInput={submitOnEnterInInput}
        />

        {isPulpitTab ? (
          <DashboardView
            currentUserFullName={currentUser?.full_name ?? ''}
            reviewCount={ordersNeedingReview.length}
            erpErrorCount={erpErrors.length}
            excelSync={{ openCount: excelSync.openCount, lastSyncAt: excelSync.lastSyncAt, stale: excelSync.stale }}
            alertsBadgeCount={alertsBadgeCount}
            leadTimeRules={leadTimeRules}
            onOpenOrder={(id) => void handleNotificationNavigate('', id)}
            onOpenComplaint={(kategoria, id, orderId) => handleNotificationNavigate(kategoria, orderId, id)}
            onPoTerminie={(tab) => {
              // 11.12 (Paczka 3, U48): kafel „Po terminie” → lista kategorii z włączonym szybkim filtrem
              setSzybkie(['po_terminie'])
              setActiveTab(tab as (typeof TABS)[number])
            }}
            onNavigate={(tab, focus) => {
              setReviewFocus(focus ?? null)
              setActiveTab(tab as (typeof TABS)[number])
            }}
          />
        ) : isCompaniesTab ? (
          <ContractorsView
            searchTerm={contractorSearchTerm}
            onSearchTermChange={setContractorSearchTerm}
            companies={{
              companiesLoading,
              companies: contractorsTableRows,
              isManager,
              onEditCompany: handleEditCompany,
              onDeleteCompany: handleDeleteContractor,
            }}
            suppliers={{
              suppliers,
              loading: suppliersLoading,
              isManager,
              onCreate: openCreateSupplier,
              onEdit: openEditSupplier,
              onToggleActive: toggleSupplierActive,
            }}
          />
        ) : isConfigTab && isManager ? (
          <ConfigView
            activeConfigSubTab={activeConfigSubTab}
            setActiveConfigSubTab={setActiveConfigSubTab}
            isManager={isManager}
            canEditTemplates={canEditPrintTemplates(currentUser?.role)}
            canEditPrzerwy={['admin', 'manager', 'superadmin'].includes(String(currentUser?.role ?? ''))}
            selectedConfigCategory={selectedConfigCategory}
            setSelectedConfigCategory={setSelectedConfigCategory}
            selectedConfigDictKey={selectedConfigDictKey}
            setSelectedConfigDictKey={setSelectedConfigDictKey}
            configDictionariesForCategory={configDictionariesForCategory}
            selectedConfigDict={selectedConfigDict}
            openAddConfigOption={openAddConfigOption}
            configOptionsLoading={configOptionsLoading}
            configOptionsList={configOptionsList}
            draggedItemId={draggedItemId}
            setDraggedItemId={setDraggedItemId}
            dragOverItemId={dragOverItemId}
            setDragOverItemId={setDragOverItemId}
            handleReorderConfigOptions={handleReorderConfigOptions}
            openEditConfigOption={openEditConfigOption}
            handleDeleteConfigOption={handleDeleteConfigOption}
            onToggleDefault={handleToggleConfigOptionDefault}
            onUpdateLabelMultiplier={handleUpdateLabelMultiplier}
            onUpdateAddToBatch={handleUpdateAddToBatch}
            exclusionForm={exclusionForm}
            setExclusionForm={setExclusionForm}
            exclusionSourceFilter={exclusionSourceFilter}
            setExclusionSourceFilter={setExclusionSourceFilter}
            availableSourceValues={availableSourceValues}
            getOptionsForField={getOptionsForField}
            handleSaveExclusion={handleSaveExclusion}
            activeExclusionCategory={activeExclusionCategory}
            setActiveExclusionCategory={setActiveExclusionCategory}
            exclusions={exclusions}
            exclusionSearch={exclusionSearch}
            setExclusionSearch={setExclusionSearch}
            searchedExclusions={searchedExclusions}
            groupedFilteredExclusions={groupedFilteredExclusions}
            handleDeleteExclusionGroup={handleDeleteExclusionGroup}
            handleDeleteExclusion={handleDeleteExclusion}
            dimensionMapForm={dimensionMapForm}
            setDimensionMapForm={setDimensionMapForm}
            availableCodes={availableCodes}
            handleSaveDimensionMap={handleSaveDimensionMap}
            dimensionMap={dimensionMap}
            handleDeleteDimensionMap={handleDeleteDimensionMap}
            extensionProfileForm={extensionProfileForm}
            setExtensionProfileForm={setExtensionProfileForm}
            handleSaveExtensionProfile={handleSaveExtensionProfile}
            extensionProfileWidths={extensionProfileWidths}
            handleUpdateExtensionProfileWidth={handleUpdateExtensionProfileWidth}
            handleDeleteExtensionProfile={handleDeleteExtensionProfile}
            glassAllowances={glassAllowances}
            handleUpdateGlassAllowance={handleUpdateGlassAllowance}
            companySettings={companySettings}
            companySettingsLoading={companySettingsLoading}
            onCompanySettingsSaved={() => {
              void fetchCompanySettings()
            }}
            leadTimeRules={leadTimeRules}
            fetchLeadTimeRules={fetchLeadTimeRules}
            onSaveLeadTimeRule={handleSaveLeadTimeRule}
            onDeleteLeadTimeRule={handleDeleteLeadTimeRule}
            onToggleLeadTimeRuleActive={handleToggleLeadTimeRuleActive}
            pushToast={pushToast}
          />
        ) : isUsersTab && (canManageUsers(currentUser?.role) || can(currentUser?.role, 'users.assignStages')) ? (
          <UsersView
            profilesLoading={profilesLoading}
            profiles={profilesList}
            currentUserId={currentUser?.id}
            onEditUser={openEditUserModal}
            onDeleteUser={handleDeleteUserClick}
            onDeactivateUser={handleDeactivateUser}
            onResetPassword={handleResetPassword}
            onManageWorkerStages={(profile) => setWorkerStagesModal({ open: true, worker: profile })}
            getRoleLabel={profileRoleLabel}
            getDepartmentLabel={profileDepartmentLabel}
            canDelete={isAdminRole(currentUser?.role) || currentUser?.role === 'manager'}
            scopedCategories={usersScopeFor(currentUser?.role, currentUser?.categories)}
            stagesOnly={!canManageUsers(currentUser?.role)}
            isSuperadmin={isSuperadminRole(currentUser?.role)}
            pushToast={pushToast}
            onCrmAccessChanged={() => void refreshCrmAccess()}
          />
        ) : isApiKeysTab && (isAdminRole(currentUser?.role) || currentUser?.role === 'manager') ? (
          <IntegrationsView
            pushToast={pushToast}
            canSyncOptima={isManager}
            apiKeys={filteredApiKeys}
            filteredApiKeys={filteredApiKeys}
            loading={apiKeysLoading}
            filter={apiKeysFilter}
            setFilter={setApiKeysFilter}
            generateModal={generateModal}
            setGenerateModal={setGenerateModal}
            deactivatingId={apiKeyDeactivatingId}
            onRefresh={() => void fetchApiKeys()}
            onGenerateKey={() => void handleGenerateKey()}
            onSetActive={handleApiKeySetActive}
            openGenerateModal={openGenerateModal}
            closeGenerateModal={closeGenerateModal}
          />
        ) : isStatsTab && isManager ? (
          <StatsView
            summary={statsSummary}
            pobierzZleceniaFirm={pobierzZleceniaFirm}
            complaints={statsComplaints}
            loading={statsLoading}
            error={statsError}
            onRetry={() => void fetchStatsData()}
            activeSubTab={activeStatsSubTab}
            onSubTabChange={setActiveStatsSubTab}
            isManager={isManager}
            currentUserId={currentUser?.id ?? null}
            monthlyConsumption={{
              data: monthlyConsumption,
              months: monthlyConsumptionMonths,
              loading: monthlyConsumptionLoading,
              onRefresh: () => void fetchMonthlyConsumption(monthlyConsumptionRange),
              onRangeChange: setMonthlyConsumptionRange,
              currentMonths: monthlyConsumptionRange,
            }}
          />
        ) : isReviewTab && isManager ? (
          <OrdersNeedingReviewView
            orders={ordersNeedingReview}
            loading={reviewLoading}
            onEdit={handleOpenReviewOrder}
            onMarkVerified={handleMarkVerified}
            onCancel={handleCancelReviewOrder}
            duplicates={suspectedDuplicates}
            erpErrors={erpErrors}
            onOpenErpOrder={handleOpenReviewOrder}
            onRetryErp={(r) => void retryErp(r)}
            retryingErpId={erpRetryingId}
            onCloseErp={(r) => void handleCloseErp(r)}
            closingErpId={closingErpId}
            excelSync={excelSync}
            onCancelOrderById={handleCancelReviewOrder}
            focusSection={reviewFocus}
            focusOrderId={reviewFocusOrderId}
            onFocusConsumed={() => setReviewFocus(null)}
          />
        ) : isAuditTab && isManager ? (
          <AuditLogView
            rows={auditLog}
            loading={auditLoading}
            onRefresh={() => void fetchAuditLog(auditFilters)}
            onFilterChange={setAuditFilters}
            onOpenOrder={(id) => void otworzKarteNaMiejscu(id)}
            initialFilters={auditFilters}
          />
        ) : isArchiveTab && isManager ? (
          <ArchiveView
            orders={archivedOrders}
            loading={archivedOrdersLoading}
            runLogs={archiveRunLogs}
            onRefresh={() => void fetchArchivedOrders()}
            onCreateComplaint={handleCreateComplaintFromArchive}
            searchSeed={archiveSearchSeed}
          />
        ) : isMyStationTab ? (
          <MyStationView
            currentUserId={currentUser?.id ?? ''}
            orders={myStationOrders}
            complaints={myStationComplaints}
            workerStages={workerStagesForCurrent}
            allWorkerStages={allWorkerStages}
            stationProfiles={stationProfiles}
            onStageComplete={handleStageComplete}
            onComplaintStageComplete={handleComplaintStageComplete}
            onStageUndo={handleStageUndo}
            aluPositionsByOrder={stationAluPositions}
            onAluStageClick={handleAluStageClick}
            onProblemToggle={handleStationProblem}
            onPrintOrder={can(currentUser?.role, 'labels.print') ? setPrintComboOrder : undefined}
            loading={myStationLoading}
            pushToast={pushToast}
            isManager={isManager}
            currentUserLabel={`${currentUser?.full_name ?? ''}${currentUser?.initials ? ` (${currentUser.initials})` : ''}`.trim()}
            onSwitchUser={() => void handleSignOut()}
            leadTimeRules={leadTimeRules}
          />
        ) : isShippingTab && can(currentUser?.role, 'shipping.view') ? (
          <div className="shipping-view">
            <div className="subtab-bar" role="tablist" aria-label="Wysyłka — widok">
              {(['biurko', 'lista'] as const).map((m) => (
                <button key={m} type="button" role="tab" aria-selected={shippingMode === m} className={`btn btn-sm ${shippingMode === m ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setShippingModePersist(m)}>
                  {m === 'biurko' ? 'Biurko logistyki' : 'Lista zleceń'}
                </button>
              ))}
            </div>
            {shippingMode === 'biurko' ? (
              <LogisticsDeskView
                orders={shippingOrdersScoped}
                releasedOrders={shippingReleasedScoped}
                allOrders={shippingOrders}
                companiesMap={shippingCompaniesMap}
                loading={shippingOrdersLoading}
                canInvoice={can(currentUser?.role, 'shipping.invoice')}
                canShip={isManager}
                canPlanRoutes={can(currentUser?.role, 'shipping.routes')}
                userLabel={currentUser?.full_name || currentUser?.initials || ''}
                onRefresh={() => void fetchShippingOrders()}
                onShowDetails={handleOpenShippingOrder}
                onToggleReadyToInvoice={handleToggleReadyToInvoice}
                onPin={pinOrderToRoute}
                onMarkShipped={markOrdersShipped}
              />
            ) : (
              <ShippingView
                orders={shippingOrdersScoped}
                releasedOrders={shippingReleasedScoped}
                fullOrders={shippingOrders}
                companiesMap={shippingCompaniesMap}
                loading={shippingOrdersLoading}
                onRefresh={() => void fetchShippingOrders()}
                onShowDetails={handleOpenShippingOrder}
                onToggleReadyToInvoice={handleToggleReadyToInvoice}
                onRushToggle={handleShippingRushToggle}
                rushUpdatingOrderId={rushUpdatingOrderId}
                isManager={isManager}
                canInvoice={can(currentUser?.role, 'shipping.invoice')}
                glassAllowances={glassAllowances}
                leadTimeRules={leadTimeRules}
              />
            )}
          </div>
        ) : isLabelsTab ? (
          <LabelsView
            isManager={isManager}
            currentUser={currentUser}
            pushToast={pushToast}
          />
        ) : isHelpTab ? (
          <HelpView isManager={isManager} />
        ) : isFeedbackTab ? (
          <FeedbackView isManager={isManager} currentUser={currentUser} pushToast={pushToast} />
        ) : isShipmentsTab ? (
          <ShipmentsView
            canEdit={isManager || ['magazynier', 'obsluga_klienta'].includes(String(currentUser?.role ?? ''))}
            pushToast={pushToast}
          />
        ) : activeTab === 'Plan' && can(currentUser?.role, 'production.planView') ? (
          <PlanProdukcjiView
            canEdit={can(currentUser?.role, 'production.plan')}
            kategorieEdycji={isCategoryScoped(currentUser?.role) ? ((currentUser?.categories as string[] | null | undefined) ?? []) : null}
            leadTimeRules={leadTimeRules}
            onOpenOrder={otworzKarteNaMiejscu}
            pushToast={pushToast}
          />
        ) : activeTab === 'Hala' && can(currentUser?.role, 'stages.markAny') ? (
          <HalaView
            currentUser={currentUser ? { id: currentUser.id, initials: currentUser.initials } : null}
            kategorie={visibleTabs as readonly string[] as string[]}
            canAssign={canManageUsers(currentUser?.role) || can(currentUser?.role, 'users.assignStages') || can(currentUser?.role, 'users.manageProduction')}
            onStageComplete={handleStageComplete}
            onOpenOrder={otworzKarteNaMiejscu}
            onOpenComplaint={(kategoria, id, orderId) => handleNotificationNavigate(kategoria, orderId, id)}
            odswiez={halaOdswiez}
            onPoZmianie={(id) => void odswiezKarteZHali(id)}
            pushToast={pushToast}
          />
        ) : isZkpTab ? (
          <ZkpView currentUser={currentUser} isManager={isManager} pushToast={pushToast} />
        ) : isCrmTab && hasCrm ? (
          <CrmView currentUser={currentUser} pushToast={pushToast} mode={isSuperadminRole(currentUser?.role) ? 'pelny' : 'handlowiec'} onOpenOrder={openOrderFromCrm} />
        ) : isWarehouseTab ? (
          <WarehouseView
            isManager={isManager}
            onOpenOrder={(id) => void otworzZlecenieZMagazynu(id)}
            onComponentsChanged={() => fetchWarehouseComponents()}
            activeSubTab={activeWarehouseSubTab}
            onSubTabChange={setActiveWarehouseSubTab}
            subTabs={WAREHOUSE_TAB_SUBTABS[activeTab as WarehouseTab]}
            warehouses={warehouses}
            stock={warehouseStock}
            stockLoading={warehouseStockLoading}
            incomingStock={incomingStock}
            incomingStockLoading={incomingStockLoading}
            onRefreshIncoming={fetchIncomingStock}
            stockReservations={stockReservations}
            stockReservationsLoading={stockReservationsLoading}
            onRefreshReservations={fetchStockReservations}
            onReleaseReservation={releaseReservationById}
            onReleaseOrderReservations={async (orderId: number) => {
              // noc 28.11: zielony „Zwolniono” pokazywał się także po błędzie (obok czerwonego ostrzeżenia)
              const ok = await cancelOrderReservations(orderId)
              await fetchStockReservations()
              void fetchWarehouseStock()
              if (ok) pushToast('Zwolniono rezerwacje zlecenia', 'success')
            }}
            onRefreshStock={fetchWarehouseStock}
            stockLevels={stockLevels}
            reorderProposals={reorderProposals}
            onSetStockMinimums={setStockMinimums}
            components={warehouseComponents}
            componentsLoading={warehouseComponentsLoading}
            onCreateComponent={handleCreateWarehouseComponent}
            onUpdateComponent={handleUpdateWarehouseComponent}
            onSetComponentWarehouses={handleSetComponentWarehouses}
            onCleanupStock={handleCleanupOrphanStock}
            onDeleteComponent={handleDeleteWarehouseComponent}
            onAddDoorComponent={openAddDoorComponent}
            onEditDoorComponent={openEditDoorComponent}
            onShowHistory={openComponentHistory}
            editRequestComponent={warehouseEditRequestComponent}
            onEditRequestHandled={() => setWarehouseEditRequestComponent(null)}
            recipes={warehouseRecipes}
            recipesLoading={warehouseRecipesLoading}
            onCreateRecipe={handleOpenRecipeEditor}
            onEditRecipe={handleEditRecipe}
            onDeleteRecipe={handleDeleteRecipe}
            onToggleRecipeActive={handleToggleRecipeActive}
            showDeleted={showDeletedRecipes}
            onToggleShowDeleted={setShowDeletedRecipes}
            onRestore={handleRestoreRecipe}
            movements={warehouseMovements}
            movementsLoading={warehouseMovementsLoading}
            movementsTruncated={warehouseMovementsTruncated}
            onLoadMoreMovements={loadMoreWarehouseMovements}
            onRefreshMovements={fetchWarehouseMovements}
            pzGroups={pzGroups}
            pzGroupsLoading={pzGroupsLoading}
            onPzCreate={() => handleStartDelivery()}
            onPzPreview={handlePzPreview}
            onAddPzFromStock={handleStartDelivery}
            mmGroups={mmGroups}
            mmGroupsLoading={mmGroupsLoading}
            onMmCreate={handleOpenMmForm}
            onMmPreview={handleMmPreview}
            alertsBadgeCount={alertsBadgeCount}
            suppliers={suppliers}
            canSeeReorderTab={canSeeReorderTab}
            canSeePurchaseOrdersTab={canSeePurchaseOrdersTab}
            shoppingList={shoppingList}
            smartRopData={smartRopData}
            smartRopLoading={smartRopLoading}
            onAddToShoppingList={handleAddToShoppingList}
            onOpenShoppingList={() => setShoppingListModalOpen(true)}
            onEditComponent={openComponentEditFromDashboard}
            purchaseOrders={purchaseOrders}
            purchaseOrderItems={purchaseOrderItems}
            purchaseOrdersLoading={purchaseOrdersLoading}
            companySettings={companySettings}
            currentUser={currentUser}
            onShowPurchaseOrderDetails={openPoDetails}
            onReceivePurchaseOrder={openPoReceive}
            pushToast={pushToast}
          />
        ) : (
          <>
            <OrdersFilters
              searchTerm={searchInput}
              selectedProductionDay={selectedProductionDay}
              hideCompletedOrders={activeSubTab === 'Reklamacje' ? ukryjZrealizowaneRekl : hideCompletedOrders}
              showCancelledOrders={showCancelledOrders}
              sourceFilter={sourceFilter}
              sourceFilterCounts={sourceFilterCounts}
              dateFilter={dateFilter}
              onDateFilterChange={(v) => startFilterTransition(() => setDateFilter(v))}
              showSourceFilter={pokazFiltrZrodla(activeTab)}
              wykonawcaFilter={wykonawcaFilter}
              showWykonawcaFilter={activeTab === 'STA' || activeTab === 'Disting'}
              showDayFilter={pokazFiltrDnia(activeTab)}
              onSearchChange={handleSearchInputChange}
              onSearchCommit={commitSearch}
              onDayChange={(v) => startFilterTransition(() => setSelectedProductionDay(v))}
              onHideCompletedChange={(v) => startFilterTransition(() => (activeSubTab === 'Reklamacje' ? setUkryjZrealizowaneRekl(v) : setHideCompletedOrders(v)))}
              onShowCancelledChange={(v) => startFilterTransition(() => setShowCancelledOrders(v))}
              onSourceFilterChange={(v) => startFilterTransition(() => setSourceFilter(v))}
              onWykonawcaFilterChange={(v) => startFilterTransition(() => setWykonawcaFilter(v))}
              systemFilter={systemFilter}
              modelFilter={modelFilter}
              systemOptions={systemOpcje}
              modelOptions={modelOpcje}
              onSystemFilterChange={(v) => startFilterTransition(() => { setSystemFilter(v); setModelFilter('') })}
              onModelFilterChange={(v) => startFilterTransition(() => setModelFilter(v))}
            />
            {activeSubTab !== 'Reklamacje' && (
              <SzybkieFiltryPasek
                liczniki={szybkieLiczniki}
                wybrane={szybkie}
                onToggle={(f) => startFilterTransition(() => setSzybkie((prev) => (prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f])))}
                maTerminy={leadTimeRules.length > 0}
                widoki={widoki}
                aktywnyWidokId={aktywnyWidokId}
                onZastosuj={zastosujWidok}
                onUsun={usunWidok}
                onZapisz={() => void zapiszBiezacyWidok()}
                saFiltry={saFiltry}
                onWyczysc={wyczyscWszystkieFiltry}
              />
            )}
            {!loading && orders.length > 0 && (
              <div className="orders-count-bar">
                {['STA', 'Disting', 'ST', 'Bastion', 'Techniczne'].includes(activeTab) && (
                  <span className="uklad-kolumn" role="group" aria-label="Układ kolumn">
                    <span className="uklad-kolumn__etykieta">Kolumny:</span>
                    {UKLADY_KOLUMN.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        title={u.title}
                        aria-pressed={ukladKolumn === u.id}
                        className={ukladKolumn === u.id ? 'on' : ''}
                        onClick={() => ustawUkladKolumn(u.id)}
                      >
                        {u.label}
                      </button>
                    ))}
                  </span>
                )}
                {daneZ && (
                  <span
                    className={`orders-swiezosc ${naZywo === false ? 'orders-swiezosc--przerwa' : ''}`}
                    title={
                      naZywo === false
                        ? 'Połączenie na żywo zerwane — zmiany z innych komputerów mogą nie dochodzić. Wróci samo; możesz też odświeżyć.'
                        : 'Lista odświeża się sama, gdy ktoś zmieni zlecenie (na żywo)'
                    }
                  >
                    Dane z {String(daneZ.getHours()).padStart(2, '0')}:{String(daneZ.getMinutes()).padStart(2, '0')}
                    {naZywo === true && <> · <span className="orders-swiezosc__kropka" aria-hidden="true" />na żywo</>}
                    {naZywo === false && (
                      <>
                        {' · bez połączenia na żywo '}
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => void fetchOrders()}>
                          Odśwież
                        </button>
                      </>
                    )}
                  </span>
                )}
                {isFilterPending ? (
                  <span className="orders-count-bar--filtering">Filtrowanie…</span>
                ) : (() => {
                  // 27.11 (testy): „niewydanych” = bez daty wydania i bez anulowanych (RO anulowane w Optimie to 279 z 611)
                  // recenzent (2. seria): anulowane odejmujemy tylko, gdy lista ich nie pokazuje (inaczej „600 z 330”)
                  const ile = hideCompletedOrders ? orders.filter((o) => isReleaseDateEmpty(o.release_date) && (showCancelledOrders || !isOrderCancelled(o))).length : orders.length
                  return filteredOrders.length === ile
                    ? <span>{hideCompletedOrders ? 'Niewydanych zleceń' : 'Zleceń'}: <strong>{ile}</strong></span>
                    : <span>Wyświetlane: <strong>{filteredOrders.length}</strong> z <strong>{ile}</strong>{hideCompletedOrders ? ' niewydanych' : ''}{(() => {
                        // testy 27.11 (runda 3): pusty wynik nie mówił, który filtr działa
                        const aktywne = [
                          searchTerm.trim() ? `szukaj „${searchTerm.trim()}”` : '',
                          pokazFiltrDnia(activeTab) && selectedProductionDay !== 'Wszystkie dni' ? `dzień ${selectedProductionDay}` : '',
                          isDateFilterActive(dateFilter) ? 'data zamówienia' : '',
                          pokazFiltrZrodla(activeTab) && sourceFilter !== 'all' ? `źródło ${sourceFilter === 'bot' ? 'bot' : 'ręczne'}` : '',
                          (activeTab === 'STA' || activeTab === 'Disting') && wykonawcaFilter.length ? 'wykonawca' : '',
                          pokazFiltrKolumn(activeTab) && systemFilter ? `system ${systemFilter}` : '',
                          pokazFiltrKolumn(activeTab) && modelFilter ? `model ${modelFilter}` : '',
                          activeTab === 'Bastion' && bastionTitanOnly ? 'tylko TITAN' : '',
                          ...szybkie.map((f) => SZYBKIE_FILTRY.find((x) => x.id === f)?.label.toLowerCase() ?? f),
                          // 11.12 (U9): te dwa też zmieniają listę — wcześniej „Wyczyść filtry” ich nie ruszał
                          showCancelledOrders ? 'z anulowanymi' : '',
                          !hideCompletedOrders ? 'z wydanymi' : '',
                        ].filter(Boolean)
                        if (!aktywne.length) return null
                        return (
                          <>
                            {' · filtry: '}{aktywne.join(', ')}{' '}
                            <button type="button" className="btn btn-sm btn-secondary" onClick={wyczyscWszystkieFiltry}>Wyczyść filtry</button>
                          </>
                        )
                      })()}</span>
                })()
                }
              </div>
            )}
            {loading ? (
              <Spinner center label="Ładowanie zleceń…" />
            ) : (
              <div style={{ position: 'relative' }}>
                {isFilterPending && (
                  <div className="filter-overlay">
                    <div className="filter-overlay-spinner" />
                  </div>
                )}

                {/* Aluminium: bez paska podzakładek (nie ma reklamacji — samotny przycisk nie ma sensu) */}
                {['STA', 'Disting', 'ST', 'Techniczne', 'Bastion', 'DrzwiWewnetrzne'].includes(activeTab) && (
                  <div className="subtab-bar">
                    <button
                      type="button"
                      className={`btn btn-sm ${activeSubTab === 'Zamówienia' ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setActiveSubTab('Zamówienia')}
                    >
                      Zlecenia
                    </button>
                    {activeTab !== 'DrzwiWewnetrzne' && activeTab !== 'Aluminium' && (
                      <button
                        type="button"
                        className={`btn btn-sm ${activeSubTab === 'Reklamacje' ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => setActiveSubTab('Reklamacje')}
                      >
                        Reklamacje
                      </button>
                    )}
                    {(activeTab === 'STA' || activeTab === 'Disting') && (
                      <button
                        type="button"
                        className={`btn btn-sm ${activeSubTab === 'Naświetla' ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => setActiveSubTab('Naświetla')}
                      >
                        Szkło (naświetla)
                      </button>
                    )}
                    {activeTab === 'Bastion' && (
                      <button
                        type="button"
                        className={`btn btn-sm ${activeSubTab === 'Ościeżnice regulowane' ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => setActiveSubTab('Ościeżnice regulowane')}
                      >
                        Ościeżnice regulowane
                      </button>
                    )}
                    {activeTab === 'Bastion' && (
                      <button
                        type="button"
                        className={`btn btn-sm ${activeSubTab === 'Partie' ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => setActiveSubTab('Partie')}
                        title="Partie ościeżnic regulowanych / opaskowych"
                      >
                        Partie{bastionBatches.batches.some((b) => b.status === 'open') ? ` (${bastionBatches.batches.filter((b) => b.status === 'open').length})` : ''}
                      </button>
                    )}
                    {activeTab === 'Bastion' && (
                      <button
                        type="button"
                        className={`btn btn-sm ${activeSubTab === 'Reszta' ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => setActiveSubTab('Reszta')}
                        title="Zamówienia na same progi, opaski, zabudowy (arkusz Reszta)"
                      >
                        Reszta{(() => {
                          const n = bastionExtras.extras.filter((e) => !e.released_at && !e.is_cancelled).length
                          return n > 0 ? ` (${n})` : ''
                        })()}
                      </button>
                    )}
                    {activeTab === 'Bastion' && activeSubTab === 'Zamówienia' && (
                      <button
                        type="button"
                        className={`btn btn-sm ${bastionTitanOnly ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => setBastionTitanOnly((v) => !v)}
                        aria-pressed={bastionTitanOnly}
                        title="Pokaż tylko Bastion TITAN (modele G-, Guard / Core): skrzydło przychodzi z STA, ościeżnica z ST, tu okuwanie, montaż i pakowanie"
                      >
                        Tylko TITAN{bastionTitanCount > 0 ? ` (${bastionTitanCount})` : ''}
                      </button>
                    )}
                  </div>
                )}
                {activeSubTab === 'Zamówienia' && (
                  <>
                    {usesStructuredOrderForm && <OrdersRowLegend />}
                {(activeTab === 'STA' || activeTab === 'Disting') && (
                  <StaDistingOrdersTableView
                    onPrintOrder={can(currentUser?.role, 'labels.print') ? setPrintComboOrder : undefined}
                    activeTab={activeTab}
                    filteredOrders={filteredOrders}
                    tableWrapperRef={ordersTableWrapperRef}
                    orderStageColumnDefs={orderStageColumnDefs}
                    isManager={isManager}
                    canSeePrices={canSeePrices}
                    selectedForLabel={labelSelection}
                    onToggleLabelSelect={toggleLabelSelect}
                    productionStageUpdating={productionStageUpdating}
                    releaseDateUpdating={releaseDateUpdating}
                    assignedStageKeys={tableAssignedStageKeys}
                    onStageSpecialMenu={openStageSpecialMenu}
                    rushUpdatingOrderId={rushUpdatingOrderId}
                    orders={orders}
                    linkedOrders={linkedOrders}
                    glassAllowances={glassAllowances}
                    orderCommentsCounts={orderCommentsCounts}
                    onOpenCommentsPanel={handleOpenCommentsPanel}
                    onOpenEditOrderModal={otworzKarteZlecenia}
                    onOpenOrderForm={openEditOrderModal}
                    onHandleRushToggle={handleRushToggle}
                    onHandleProblemToggle={handleProblemToggle}
                    onMarkProductionStageWithProfileInitials={guardedMarkProductionStage}
                    onSetStageRevertTarget={guardedSetStageRevertTarget}
                    onApplyReleaseDateUpdate={applyReleaseDateUpdate}
                    onToggleOscReceived={toggleOscReceived}
                    onSetReleaseClearTarget={setReleaseClearTarget}
                    handleDistingStaSheetNavigate={handleDistingStaSheetNavigate}
                    handleStaDistingSheetNavigate={handleStaDistingSheetNavigate}
                    handleStaTitanStSheetNavigate={handleStaTitanStSheetNavigate}
                    onHandleCancelOrderClick={handleCancelOrderClick}
                    onHandleRestoreOrder={handleRestoreOrder}
                    onShowHistory={handleShowOrderHistory}
                    pushToast={pushToast}
                  />
                )}
                {activeTab === 'Bastion' && (
                  <BastionOrdersTableView
                    onPrintOrder={can(currentUser?.role, 'labels.print') ? setPrintComboOrder : undefined}
                    selectedForLabel={labelSelection}
                    onToggleLabelSelect={toggleLabelSelect}
                    filteredOrders={filteredOrders}
                    linkedOrders={linkedOrders}
                    isManager={isManager}
                    canSeePrices={canSeePrices}
                    productionStageUpdating={productionStageUpdating}
                    releaseDateUpdating={releaseDateUpdating}
                    assignedStageKeys={tableAssignedStageKeys}
                    onStageSpecialMenu={openStageSpecialMenu}
                    rushUpdatingOrderId={rushUpdatingOrderId}
                    glassAllowances={glassAllowances}
                    orderCommentsCounts={orderCommentsCounts}
                    onOpenCommentsPanel={handleOpenCommentsPanel}
                    tableWrapperRef={ordersTableWrapperRef}
                    onOpenEditOrderModal={otworzKarteZlecenia}
                    onOpenOrderForm={openEditOrderModal}
                    onHandleRushToggle={handleRushToggle}
                    onHandleProblemToggle={handleProblemToggle}
                    onMarkProductionStageWithProfileInitials={guardedMarkProductionStage}
                    onSetStageRevertTarget={guardedSetStageRevertTarget}
                    onApplyReleaseDateUpdate={applyReleaseDateUpdate}
                    onSetReleaseClearTarget={setReleaseClearTarget}
                    onHandleCancelOrderClick={handleCancelOrderClick}
                    onHandleRestoreOrder={handleRestoreOrder}
                    onShowHistory={handleShowOrderHistory}
                    pushToast={pushToast}
                    bastionFrameOptions={bastionFrameOptions}
                    canEditSalesChanges={canEditBastionSalesChanges(currentUser)}
                    onUpdateSalesChanges={handleBastionSalesChangesUpdate}
                    onUpdateProductionPriority={handleBastionProductionPriorityUpdate}
                    onLabelToggle={handleBastionLabelToggle}
                    batchNoByOrderId={bastionBatches.batchNoById}
                    screwingBlocked={bastionScrewingBlocked}
                  />
                )}
                {activeTab === 'ST' && stOrdersStageLayout && (
                  <StOrdersTableView
                    onPrintOrder={can(currentUser?.role, 'labels.print') ? setPrintComboOrder : undefined}
                    filteredOrders={filteredOrders}
                    stOrdersStageLayout={stOrdersStageLayout}
                    tableWrapperRef={ordersTableWrapperRef}
                    isManager={isManager}
                    canSeePrices={canSeePrices}
                    selectedForLabel={labelSelection}
                    onToggleLabelSelect={toggleLabelSelect}
                    releaseDateUpdating={releaseDateUpdating}
                    assignedStageKeys={tableAssignedStageKeys}
                    onStageSpecialMenu={openStageSpecialMenu}
                    rushUpdatingOrderId={rushUpdatingOrderId}
                    productionStageUpdating={productionStageUpdating}
                    glassAllowances={glassAllowances}
                    orderCommentsCounts={orderCommentsCounts}
                    onOpenCommentsPanel={handleOpenCommentsPanel}
                    onOpenEditOrderModal={otworzKarteZlecenia}
                    onOpenOrderForm={openEditOrderModal}
                    onHandleRushToggle={handleRushToggle}
                    onHandleProblemToggle={handleProblemToggle}
                    onMarkProductionStageWithProfileInitials={guardedMarkProductionStage}
                    onSetStageRevertTarget={guardedSetStageRevertTarget}
                    onApplyReleaseDateUpdate={applyReleaseDateUpdate}
                    onSetReleaseClearTarget={setReleaseClearTarget}
                    onHandleStTitanStaSheetNavigate={handleStTitanStaSheetNavigate}
                    onHandleCancelOrderClick={handleCancelOrderClick}
                    onHandleRestoreOrder={handleRestoreOrder}
                    onShowHistory={handleShowOrderHistory}
                    pushToast={pushToast}
                  />
                )}
                {activeTab === 'Techniczne' && (
                  <TechniczneOrdersTableView
                    onPrintOrder={can(currentUser?.role, 'labels.print') ? setPrintComboOrder : undefined}
                    filteredOrders={filteredOrders}
                    tableWrapperRef={ordersTableWrapperRef}
                    isManager={isManager}
                    canSeePrices={canSeePrices}
                    selectedForLabel={labelSelection}
                    onToggleLabelSelect={toggleLabelSelect}
                    releaseDateUpdating={releaseDateUpdating}
                    assignedStageKeys={tableAssignedStageKeys}
                    rushUpdatingOrderId={rushUpdatingOrderId}
                    glassAllowances={glassAllowances}
                    orderCommentsCounts={orderCommentsCounts}
                    onOpenCommentsPanel={handleOpenCommentsPanel}
                    onOpenEditOrderModal={otworzKarteZlecenia}
                    onOpenOrderForm={openEditOrderModal}
                    onHandleRushToggle={handleRushToggle}
                    onHandleProblemToggle={handleProblemToggle}
                    onApplyReleaseDateUpdate={applyReleaseDateUpdate}
                    onSetReleaseClearTarget={setReleaseClearTarget}
                    onHandleCancelOrderClick={handleCancelOrderClick}
                    onHandleRestoreOrder={handleRestoreOrder}
                    onShowHistory={handleShowOrderHistory}
                    pushToast={pushToast}
                  />
                )}
                {activeTab === 'DrzwiWewnetrzne' && (
                  <>
                    <InternalDoorFiltersBar
                      filter={intDoorFilter}
                      onChange={(f) => startFilterTransition(() => setIntDoorFilter(f))}
                      unmappedOrders={intDoorUnmappedOrders}
                      closedOrders={intDoorClosedOrders}
                      canSync={isManager}
                      onImported={() => void fetchOrders()}
                      pushToast={pushToast}
                    />
                    <InternalDoorOrdersTable
                      orders={filteredOrders}
                      items={internalDoorItems}
                      picks={intDoorPicks}
                      onShowDetails={openInternalDoorDetails}
                      tableWrapperRef={ordersTableWrapperRef}
                    />
                  </>
                )}
                {activeTab === 'Aluminium' && (
                  <AluOrdersTable
                    orders={filteredOrders}
                    positionsByOrder={aluPositionsByOrder}
                    documentsByOrder={aluDocumentsByOrder}
                    loading={aluLoading}
                    onShowDetails={(o) => setAluDetailsOrderId(o.id ?? null)}
                    tableWrapperRef={ordersTableWrapperRef}
                    canMark={isManager || workerStagesForCurrent.some((w) => w.category === 'Aluminium')}
                    assignedStageKeys={tableAssignedStageKeys}
                    busyOrderId={aluStageBusyOrderId}
                    onMarkPiece={(positionId, stageKey) => markAluPiece(positionId, stageKey, currentUser?.initials ?? '')}
                    onUndoPiece={undoAluPiece}
                  />
                )}
                {filteredOrders.length === 0 &&
                  activeTab !== 'ST' &&
                  activeTab !== 'DrzwiWewnetrzne' &&
                  activeTab !== 'Aluminium' &&
                  activeTab !== 'Techniczne' && (
                  <p className="no-results">Brak zleceń dla wybranych filtrów — zobacz pasek nad tabelą („Wyczyść filtry”).</p>
                )}
                  </>
                )}
                {activeSubTab === 'Reklamacje' && (
                  <ComplaintsView
                    activeTab={activeTab}
                    isManager={isManager}
                    canAddComplaint={canCreateComplaintRole(currentUser?.role)}
                    filteredComplaints={filteredComplaints}
                    orderStageColumnDefs={orderStageColumnDefs}
                    linkedComplaints={linkedComplaints}
                    stOrdersStageLayout={stOrdersStageLayout}
                    tableWrapperRef={ordersTableWrapperRef}
                    onAddComplaint={() => setShowComplaintForm(true)}
                    onComplaintRushToggle={handleComplaintRushToggle}
                    onComplaintStageClick={handleComplaintStageClick}
                    onCancelComplaint={handleCancelComplaintClick}
                    onRestoreComplaint={handleRestoreComplaint}
                    onCompleteComplaint={handleCompleteComplaint}
                    fokusId={reklamacjaFokus}
                    onFokusKoniec={() => setReklamacjaFokus(null)}
                    onProblemZmiana={(id, extra) =>
                      setComplaints((prev) => prev.map((c) => (c.id === id ? { ...c, extra_fields: (extra ?? c.extra_fields) as Complaint['extra_fields'] } : c)))
                    }
                    pushToast={pushToast}
                  />
                )}
                {activeSubTab === 'Naświetla' &&
                  (activeTab === 'STA' || activeTab === 'Disting') && (
                    <GlassView
                      orders={filteredOrders}
                      activeTab={activeTab}
                      glassAllowances={glassAllowances}
                      onSendGlassOrder={(order) => sendGlassOrderWebhook(order)}
                      onStampGlassOrdered={stampGlassOrdered}
                      onGlassReceived={(orderId) => void handleGlassReceived(orderId)}
                      tableWrapperRef={glassTableWrapperRef}
                      kategorieSzkla={visibleTabs.filter((t) => t === 'STA' || t === 'Disting')}
                      mozeZamawiac={isManager}
                      onZmienKategorie={(k) => {
                        if (k === activeTab) return
                        pendingSubTabRef.current = 'Naświetla'
                        setActiveTab(k)
                      }}
                    />
                  )}
                {activeSubTab === 'Reszta' && activeTab === 'Bastion' && (
                  <BastionExtrasPanel
                    extras={bastionExtras.extras}
                    loading={bastionExtras.loading}
                    busy={bastionExtras.busy}
                    companies={companies}
                    systems={configOptions['Bastion']?.['system'] ?? []}
                    colors={configOptions['Bastion']?.['kolor_oscieznicy'] ?? []}
                    presets={configOptions['Bastion']?.['reszta'] ?? []}
                    isManager={isManager}
                    canMark={bastionCanMark}
                    canManage={bastionCanMark}
                    assignedStageKeys={tableAssignedStageKeys}
                    currentInitials={currentUser?.initials ?? ''}
                    onCreate={bastionExtras.create}
                    onUpdate={bastionExtras.update}
                    onSetStage={bastionExtras.setStage}
                    onSetLabel={bastionExtras.setLabel}
                    onSetReleased={bastionExtras.setReleased}
                    onSetCancelled={bastionExtras.setCancelled}
                  />
                )}
                {activeSubTab === 'Partie' && activeTab === 'Bastion' && (
                  <BastionBatchesPanel
                    batches={bastionBatches.batches}
                    loading={bastionBatches.loading}
                    busy={bastionBatches.busy}
                    ordersById={bastionOrdersById}
                    candidates={bastionBatchCandidates}
                    isManager={isManager}
                    canMark={bastionCanMark}
                    canManage={bastionCanMark}
                    canScrew={isManager || myAssignedStageKeys.has('oscieznica_skrecanie')}
                    assignedStageKeys={tableAssignedStageKeys}
                    currentInitials={currentUser?.initials ?? ''}
                    onCreateBatch={bastionBatches.createBatch}
                    onAddOrders={bastionBatches.addOrders}
                    onRemoveOrder={bastionBatches.removeOrder}
                    onDeleteBatch={bastionBatches.deleteBatch}
                    onSetStage={bastionBatches.setStage}
                    onSetNotes={bastionBatches.setNotes}
                    onOpenOrder={openEditOrderModal}
                    onMarkScrewed={(orderId) => guardedMarkProductionStage(orderId, 'oscieznica_skrecanie')}
                  />
                )}
                {activeSubTab === 'Ościeżnice regulowane' && activeTab === 'Bastion' && (
                  <>
                    <BastionOrdersTableView
                      batchNoByOrderId={bastionBatches.batchNoById}
                    onPrintOrder={can(currentUser?.role, 'labels.print') ? setPrintComboOrder : undefined}
                    selectedForLabel={labelSelection}
                    onToggleLabelSelect={toggleLabelSelect}
                      filteredOrders={bastionBatchOrders}
                      linkedOrders={linkedOrders}
                      isManager={isManager}
                      canSeePrices={canSeePrices}
                      productionStageUpdating={productionStageUpdating}
                      releaseDateUpdating={releaseDateUpdating}
                      assignedStageKeys={tableAssignedStageKeys}
                      onStageSpecialMenu={openStageSpecialMenu}
                      rushUpdatingOrderId={rushUpdatingOrderId}
                      glassAllowances={glassAllowances}
                      orderCommentsCounts={orderCommentsCounts}
                      onOpenCommentsPanel={handleOpenCommentsPanel}
                      tableWrapperRef={ordersTableWrapperRef}
                      onOpenEditOrderModal={otworzKarteZlecenia}
                      onOpenOrderForm={openEditOrderModal}
                      onHandleRushToggle={handleRushToggle}
                    onHandleProblemToggle={handleProblemToggle}
                      onMarkProductionStageWithProfileInitials={guardedMarkProductionStage}
                      onSetStageRevertTarget={guardedSetStageRevertTarget}
                      onApplyReleaseDateUpdate={applyReleaseDateUpdate}
                      onSetReleaseClearTarget={setReleaseClearTarget}
                      onHandleCancelOrderClick={handleCancelOrderClick}
                      onHandleRestoreOrder={handleRestoreOrder}
                      onShowHistory={handleShowOrderHistory}
                      pushToast={pushToast}
                      bastionFrameOptions={bastionFrameOptions}
                      canEditSalesChanges={canEditBastionSalesChanges(currentUser)}
                      onUpdateSalesChanges={handleBastionSalesChangesUpdate}
                      onUpdateProductionPriority={handleBastionProductionPriorityUpdate}
                      onLabelToggle={handleBastionLabelToggle}
                    />
                    {bastionBatchOrders.length === 0 && (
                      <p className="no-results">Brak zleceń dla wybranych filtrów — zobacz pasek nad tabelą („Wyczyść filtry”).</p>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}
        </main>
      </div>
    </div>
    {/* vibe-coded easter egg — .app-easter-egg-credit */}
    <p className="app-easter-egg-credit" aria-hidden="true">
      Vibe coded high af by TW &amp; Claude 🤖
    </p>
    </>
  )
}

export default App
