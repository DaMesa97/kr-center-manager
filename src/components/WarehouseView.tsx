import { useMemo } from 'react'
import { WAREHOUSE_SUB_TABS } from '../constants'
import { can } from '../lib/permissions'
import type {
  CompanySettings,
  CurrentUser,
  IncomingStockRow,
  MmGroupRow,
  ReorderProposal, StockLevelRow, StockMinimumInput, StockReservationRow,
  PurchaseOrder,
  PurchaseOrderItem,
  PzGroupRow,
  ShoppingListItem,
  SmartRopRow,
  Supplier,
  ToastVariant,
  Warehouse,
  WarehouseComponent,
  WarehouseComponentCreateInput,
  WarehouseComponentUpdateInput,
  WarehouseMovementRow,
  WarehouseRecipe,
  WarehouseStockRow,
  WarehouseSubTab,
} from '../types'
import AlertsView from './warehouse/AlertsView'
import ComponentsView from './warehouse/ComponentsView'
import MovementsView from './warehouse/MovementsView'
import MmView from './warehouse/MmView'
import ForecastView from './warehouse/ForecastView'
import PzView from './warehouse/PzView'
import RecipesView from './warehouse/RecipesView'
import StockView from './warehouse/StockView'
import ReservationsView from './warehouse/ReservationsView'
import ReorderDashboardView from './warehouse/ReorderDashboardView'
import PurchaseOrdersView from './warehouse/PurchaseOrdersView'
import InventoryView from './warehouse/InventoryView'
import OptimaCodesView from './warehouse/OptimaCodesView'
import InternalStockView from './warehouse/InternalStockView'
import WzReklamacyjneView from './warehouse/WzReklamacyjneView'
import { canMapOptimaCodes } from '../lib/optimaRo'
import { canSetStocked } from '../lib/warehouseStocked'
import { isInternalWarehouseCode } from '../utils'

type WarehouseViewProps = {
  isManager: boolean
  activeSubTab: WarehouseSubTab
  onSubTabChange: (tab: WarehouseSubTab) => void
  hideSubTabs?: boolean
  /** podzakładki tej pozycji menu (WAREHOUSE_TAB_SUBTABS); bez listy = wszystkie */
  subTabs?: readonly WarehouseSubTab[]
  warehouses: Warehouse[]
  stock: WarehouseStockRow[]
  stockLoading: boolean
  incomingStock?: IncomingStockRow[]
  incomingStockLoading?: boolean
  onRefreshIncoming?: () => void
  stockReservations?: StockReservationRow[]
  stockReservationsLoading?: boolean
  onRefreshReservations?: () => void
  onReleaseReservation?: (reservationId: number) => Promise<void>
  onReleaseOrderReservations?: (orderId: number) => Promise<void>
  onRefreshStock?: () => void
  /** poziomy braków per półka (v_stock_levels) — widok Stany */
  stockLevels?: StockLevelRow[]
  /** D9: „ile zamówić” na komponent (get_reorder_proposals); null / brak = stara logika */
  reorderProposals?: ReorderProposal[] | null
  onSetStockMinimums?: (items: StockMinimumInput[]) => Promise<boolean>
  components: WarehouseComponent[]
  componentsLoading: boolean
  onCreateComponent: (data: WarehouseComponentCreateInput, warehouseIds?: number[]) => Promise<void>
  onUpdateComponent: (id: number, data: WarehouseComponentUpdateInput) => Promise<void>
  onSetComponentWarehouses: (componentId: number, warehouseIds: number[]) => Promise<void>
  onCleanupStock: () => Promise<void>
  onDeleteComponent: (id: number) => Promise<void>
  onAddDoorComponent: () => void
  onEditDoorComponent: (component: WarehouseComponent) => void
  onShowHistory: (component: WarehouseComponent) => void
  editRequestComponent?: WarehouseComponent | null
  onEditRequestHandled?: () => void
  recipes: WarehouseRecipe[]
  recipesLoading: boolean
  onCreateRecipe: () => void
  onEditRecipe: (recipe: WarehouseRecipe) => void
  onDeleteRecipe: (id: number) => Promise<void>
  onToggleRecipeActive: (id: number, active: boolean) => Promise<void>
  showDeleted: boolean
  onToggleShowDeleted: (show: boolean) => void
  onRestore: (id: number) => Promise<void>
  movements: WarehouseMovementRow[]
  movementsLoading: boolean
  /** Ruchy: lista ucięta do ostatnich N — pokaż „Wczytaj starsze" */
  movementsTruncated?: boolean
  onLoadMoreMovements?: () => void
  onRefreshMovements?: () => void
  pzGroups: PzGroupRow[]
  pzGroupsLoading: boolean
  onPzCreate: () => void
  onPzPreview: (reference_doc: string) => void
  onAddPzFromStock?: (warehouseId?: number) => void
  mmGroups: MmGroupRow[]
  mmGroupsLoading: boolean
  onMmCreate: () => void
  onMmPreview: (reference_doc: string) => void
  alertsBadgeCount?: number
  suppliers: Supplier[]
  canSeeReorderTab: boolean
  canSeePurchaseOrdersTab: boolean
  shoppingList: ShoppingListItem[]
  smartRopData: SmartRopRow[]
  smartRopLoading: boolean
  onAddToShoppingList: (item: ShoppingListItem) => void
  onOpenShoppingList: () => void
  onEditComponent: (component: WarehouseComponent) => void
  purchaseOrders: PurchaseOrder[]
  purchaseOrderItems: PurchaseOrderItem[]
  purchaseOrdersLoading: boolean
  companySettings: CompanySettings | null
  currentUser: CurrentUser | null
  /** po zmianie „na magazynie” (is_stocked) — odśwież komponenty */
  onComponentsChanged?: () => void | Promise<void>
  onShowPurchaseOrderDetails: (po: PurchaseOrder) => void
  /** 09.12: „Przyjmij” w wierszu ZD */
  onReceivePurchaseOrder?: (po: PurchaseOrder) => void
  pushToast: (msg: string, type: ToastVariant) => void
  /** 11.12 (U36/U102): numer zlecenia w Rezerwacjach / Ruchach → karta zlecenia na miejscu */
  onOpenOrder?: (orderId: number) => void
}

function WarehouseView({
  isManager,
  activeSubTab,
  onSubTabChange,
  hideSubTabs,
  subTabs,
  warehouses,
  stock,
  stockLoading,
  incomingStock = [],
  incomingStockLoading = false,
  onRefreshIncoming = () => {},
  stockReservations = [],
  stockLevels = [],
  reorderProposals = null,
  onSetStockMinimums,
  stockReservationsLoading = false,
  onRefreshReservations = () => {},
  onReleaseReservation = async () => {},
  onReleaseOrderReservations,
  onRefreshStock = () => {},
  components,
  componentsLoading,
  onCreateComponent,
  onUpdateComponent,
  onSetComponentWarehouses,
  onCleanupStock,
  onDeleteComponent,
  onAddDoorComponent,
  onEditDoorComponent,
  onShowHistory,
  editRequestComponent,
  onEditRequestHandled,
  recipes,
  recipesLoading,
  onCreateRecipe,
  onEditRecipe,
  onDeleteRecipe,
  onToggleRecipeActive,
  showDeleted,
  onToggleShowDeleted,
  onRestore,
  movements,
  movementsLoading,
  movementsTruncated,
  onLoadMoreMovements,
  onRefreshMovements = () => {},
  pzGroups,
  pzGroupsLoading,
  onPzCreate,
  onPzPreview,
  onAddPzFromStock,
  mmGroups,
  mmGroupsLoading,
  onMmCreate,
  onMmPreview,
  alertsBadgeCount,
  suppliers,
  canSeeReorderTab,
  canSeePurchaseOrdersTab,
  shoppingList,
  smartRopData,
  smartRopLoading,
  onAddToShoppingList,
  onOpenShoppingList,
  onEditComponent,
  purchaseOrders,
  purchaseOrderItems,
  purchaseOrdersLoading,
  companySettings,
  currentUser,
  onComponentsChanged,
  onShowPurchaseOrderDetails,
  onReceivePurchaseOrder,
  pushToast,
  onOpenOrder,
}: WarehouseViewProps) {
  // PZ / MM wg permissions.ts (warehouse.movements) — magazynier też, nie tylko kierownik
  const canMovements = isManager || can(currentUser?.role, 'warehouse.movements')
  // Stany → Stany: tylko magazyny surowców; drzwi wewnętrzne (WEW1/WEW2) są w Stany → Wewnętrzne
  const rawWarehouses = useMemo(() => warehouses.filter((w) => !isInternalWarehouseCode(w.code)), [warehouses])
  const rawStockLevels = useMemo(() => {
    const ids = new Set(rawWarehouses.map((w) => w.id))
    return stockLevels.filter((r) => ids.has(Number(r.warehouse_id)))
  }, [stockLevels, rawWarehouses])
  const warehouseTabs = useMemo(
    () =>
      (subTabs ?? WAREHOUSE_SUB_TABS).filter(
        (t) =>
          (t !== 'Alerty' || isManager) &&
          (t !== 'Zamawianie' || canSeeReorderTab) &&
          (t !== 'Zamówienia' || canSeePurchaseOrdersTab),
      ),
    [subTabs, isManager, canSeeReorderTab, canSeePurchaseOrdersTab],
  )

  return (
    <div
      className={`warehouse-view${isManager ? ' warehouse-view--manager' : ' warehouse-view--readonly'}`}
    >
      {!hideSubTabs && warehouseTabs.length > 1 && (
      <div className="subtab-bar" role="tablist" aria-label="Magazyn — sekcje">
        {warehouseTabs.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeSubTab === tab}
            className={`btn btn-sm ${activeSubTab === tab ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => onSubTabChange(tab)}
          >
            {/* 11.12 (słownik): „Zamówienia” w magazynie to zamówienia do dostawców — nie mylić ze zleceniami */}
            {tab === 'Zamówienia' ? 'Do dostawców' : tab}
            {tab === 'Alerty' && (alertsBadgeCount ?? 0) > 0 && (
              <span className="subtab-badge subtab-badge--alert">{alertsBadgeCount}</span>
            )}
          </button>
        ))}
      </div>
      )}
      {activeSubTab === 'Komponenty' ? (
        <ComponentsView
          isManager={isManager}
          components={components}
          warehouses={warehouses}
          stock={stock}
          loading={componentsLoading}
          onCreate={onCreateComponent}
          onUpdate={onUpdateComponent}
          onSetComponentWarehouses={onSetComponentWarehouses}
          onCleanupStock={onCleanupStock}
          onDelete={onDeleteComponent}
          onAddDoorComponent={onAddDoorComponent}
          onEditDoorComponent={onEditDoorComponent}
          onShowHistory={onShowHistory}
          suppliers={suppliers}
          smartRopData={smartRopData}
          editRequestComponent={editRequestComponent}
          onEditRequestHandled={onEditRequestHandled}
          canSetStocked={canSetStocked({ role: String(currentUser?.role ?? ''), department: currentUser?.department ?? null }, isManager)}
          onComponentsChanged={onComponentsChanged}
          pushToast={pushToast}
        />
      ) : activeSubTab === 'Stany' ? (
        <StockView
          warehouses={rawWarehouses}
          components={components}
          suppliers={suppliers}
          smartRopData={smartRopData}
          levels={rawStockLevels}
          reorderProposals={reorderProposals}
          loading={stockLoading}
          isManager={isManager}
          canEditMin={isManager || can(currentUser?.role, 'warehouse.manage')}
          onSetMinimums={onSetStockMinimums}
          onAddToShoppingList={canSeeReorderTab ? onAddToShoppingList : undefined}
          canAddPz={canMovements}
          onAddPz={onAddPzFromStock}
          onShowHistory={onShowHistory}
          pushToast={pushToast}
          onStockChanged={onRefreshStock}
        />
      ) : activeSubTab === 'Wewnętrzne' ? (
        <InternalStockView components={components} onShowHistory={onShowHistory} pushToast={pushToast} />
      ) : activeSubTab === 'Rezerwacje' ? (
        <ReservationsView
          reservations={stockReservations}
          loading={stockReservationsLoading}
          isManager={isManager}
          onRelease={onReleaseReservation}
          onReleaseOrder={onReleaseOrderReservations}
          onRefresh={onRefreshReservations}
          onOpenOrder={onOpenOrder}
        />
      ) : activeSubTab === 'Receptury' ? (
        <RecipesView
          isManager={isManager}
          recipes={recipes}
          loading={recipesLoading}
          onCreate={onCreateRecipe}
          onEdit={onEditRecipe}
          onDelete={onDeleteRecipe}
          onToggleActive={onToggleRecipeActive}
          showDeleted={showDeleted}
          onToggleShowDeleted={onToggleShowDeleted}
          onRestore={onRestore}
        />
      ) : activeSubTab === 'Ruchy' ? (
        <MovementsView
          movements={movements}
          loading={movementsLoading}
          truncated={movementsTruncated}
          onLoadMore={onLoadMoreMovements}
          warehouses={warehouses}
          components={components}
          isManager={isManager}
          pushToast={pushToast}
          onOpenOrder={onOpenOrder}
          onChanged={() => {
            onRefreshMovements()
            onRefreshStock()
          }}
        />
      ) : activeSubTab === 'Przyjęcia' ? (
        <PzView
          pzGroups={pzGroups}
          loading={pzGroupsLoading}
          isManager={canMovements}
          warehouses={warehouses}
          onCreate={onPzCreate}
          onPreview={onPzPreview}
        />
      ) : activeSubTab === 'Przesunięcia' ? (
        <MmView
          mmGroups={mmGroups}
          loading={mmGroupsLoading}
          isManager={canMovements}
          warehouses={warehouses}
          onCreate={onMmCreate}
          onPreview={onMmPreview}
        />
      ) : activeSubTab === 'WZ reklamacyjne' ? (
        <WzReklamacyjneView
          warehouses={warehouses}
          components={components}
          canEdit={canMovements}
          pushToast={pushToast}
          onStockChanged={onRefreshStock}
        />
      ) : activeSubTab === 'Prognozy' ? (
        <ForecastView components={components} suppliers={suppliers} isManager={isManager} />
      ) : activeSubTab === 'Alerty' ? (
        <AlertsView isManager={isManager} />
      ) : activeSubTab === 'Zamawianie' ? (
        <ReorderDashboardView
          components={components}
          suppliers={suppliers}
          stock={stock}
          incoming={incomingStock}
          reorderProposals={reorderProposals}
          componentsLoading={componentsLoading}
          stockLoading={stockLoading}
          isManager={isManager}
          smartRopData={smartRopData}
          smartRopLoading={smartRopLoading}
          shoppingList={shoppingList}
          onAddToShoppingList={onAddToShoppingList}
          onOpenShoppingList={onOpenShoppingList}
          onEditComponent={onEditComponent}
        />
      ) : activeSubTab === 'Zamówienia' ? (
        <PurchaseOrdersView
          purchaseOrders={purchaseOrders}
          purchaseOrderItems={purchaseOrderItems}
          loading={purchaseOrdersLoading}
          suppliers={suppliers}
          components={components}
          companySettings={companySettings}
          warehouses={warehouses}
          isManager={isManager}
          currentUser={currentUser}
          onShowDetails={onShowPurchaseOrderDetails}
          onReceive={canMovements ? onReceivePurchaseOrder : undefined}
          pushToast={pushToast}
          incoming={incomingStock}
          incomingLoading={incomingStockLoading}
          onRefreshIncoming={onRefreshIncoming}
        />
      ) : activeSubTab === 'Kody Optimy' ? (
        <OptimaCodesView components={components} canEdit={canMapOptimaCodes(currentUser?.role)} pushToast={pushToast} />
      ) : activeSubTab === 'Inwentaryzacja' ? (
        <InventoryView pushToast={pushToast} currentUser={currentUser} components={components} />
      ) : (
        <p className="no-results">Widok w przygotowaniu</p>
      )}
    </div>
  )
}

export default WarehouseView
