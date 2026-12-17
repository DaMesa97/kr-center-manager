export type Order = {
  id?: number
  order_number: string
  company: string
  order_date: string
  production_day: string
  quantity: number
  sequence: string
  system: string
  model: string
  wing_color: string
  frame_color: string
  threshold_color: string
  width: string
  direction: string
  opening: string
  height: string
  glazing: string
  decorative_panel: string
  hardware: string
  handle: string
  electric_strike: string
  peephole: string
  top_light: string
  top_light_glazing: string
  side_panel: string
  side_panel_glazing: string
  side_panel_a?: string
  side_panel_b?: string
  side_panel_a_glazing?: string
  side_panel_b_glazing?: string
  extension: string
  extension_qtys?: Record<string, Record<string, number>>
  extension_a_qty?: number
  extension_b_qty?: number
  extension_top_qty?: number
  extension_a_qty_3cm?: number
  extension_a_qty_5cm?: number
  extension_b_qty_3cm?: number
  extension_b_qty_5cm?: number
  extension_top_qty_3cm?: number
  extension_top_qty_5cm?: number
  extension_a_dim?: string
  extension_b_dim?: string
  extension_top_dim?: string
  extension_profile_width?: string
  glass_order_date?: string | null
  glass_received?: boolean
  glass_received_date?: string | null
  release_date?: string | null
  /** wyjechało na trasę (bus z Bukowej) — biurko logistyki, osobne od release_date */
  shipped_at?: string | null
  shipped_route?: string | null
  disting_sheet: string
  notes: string
  client_order_number: string
  defects: string
  entered_by: string
  configurator_value: string
  info: string
  airtable_id: string
  label: string
  category: string
  // Realne wartości w bazie: manual, bot (konfigurator), excel (arkusz),
  // migracja (import historyczny), alu_lp (lista produkcyjna aluminium),
  // optima_ro (drzwi wewnętrzne z rezerwacji odbiorcy w Optimie, lib/optimaRo.ts).
  // 'api' zostaje dla ewentualnych integracji.
  source?: 'manual' | 'bot' | 'excel' | 'migracja' | 'alu_lp' | 'optima_ro' | 'api' | null
  source_metadata?:
    | {
        received_at?: string
        ip_address?: string
        user_agent?: string
      }
    | Record<string, unknown>
    | null
  production_stages?: unknown
  linked_order_id?: number | null
  sta_sheet?: string
  oslonki?: string
  samozamykacz?: string
  okapnik?: string
  zaczep?: string
  // Rodzaj intarsji — tylko systemy Titan (JEDNOSTRONNA/DWUSTRONNA), reszta pusta
  intarsja?: string
  podwalina_1?: string
  podwalina_1_qty?: number | null
  podwalina_2?: string
  podwalina_2_qty?: number | null
  extra_fields?: unknown
  sta_ref?: string | null
  st_sheet?: string | null
  // RO w Optimie (zapisuje wyłącznie Make przez edge erp-status → set_erp_status;
  // frontend tylko czyta). null = jeszcze nie przetworzone / zlecenie spoza tej ścieżki.
  erp_ro_number?: string | null
  erp_status?: 'POMYŚLNY' | 'NIEPOMYŚLNY' | string | null
  erp_error?: string | null
  erp_updated_at?: string | null
  stock_status?: 'ok' | 'insufficient' | 'no_recipe' | 'partial_recipe' | null
  stock_issues?: Array<{
    type?: 'shortage' | 'missing_recipe' | 'missing_warehouse' | 'inactive_component' | 'glass_not_received'
    component_code?: string
    component_name?: string
    shortage?: number
    warehouse?: string
    part: string
    message?: string
    glazing?: string
    raw_dim?: string
  }> | null
}

export type Complaint = {
  id?: number
  complaint_number: string
  complaint_date: string
  category: string
  order_id: number | null
  order_number: string
  company: string
  what_complained: string
  reason: string
  created_by: string
  created_at?: string
  production_stages?: unknown
  order_date: string
  production_day: string
  quantity: number
  sequence: string
  system: string
  model: string
  wing_color: string
  frame_color: string
  threshold_color: string
  width: string
  direction: string
  opening: string
  height: string
  glazing: string
  decorative_panel: string
  hardware: string
  handle: string
  electric_strike: string
  peephole: string
  top_light: string
  top_light_glazing: string
  side_panel: string
  side_panel_glazing: string
  extension: string
  release_date?: string | null
  disting_sheet: string
  sta_sheet: string
  notes: string
  client_order_number: string
  defects: string
  configurator_value: string
  info: string
  airtable_id: string
  label: string
  is_rush: boolean
  linked_complaint_id?: number | null
  extra_fields?: unknown
}

export type OrderNeedingReview = {
  id: number
  order_number: string
  category: string
  client_order_number: string | null
  company: string | null
  model: string | null
  bot_received_at: string | null
  warnings: string[]
  api_key_id: number | null
  raw_payload: Record<string, unknown> | null
  /** bot / excel — skąd przyszło zamówienie do weryfikacji */
  source: string | null
}

/** Zlecenie z błędem zakładania RO w Optimie (sekcja „Błędy ERP" w Weryfikacji; tylko odczyt). */
export type ErpErrorRow = {
  id: number
  order_number: string
  category: string
  company: string | null
  client_order_number: string | null
  erp_ro_number: string | null
  erp_status: string | null
  erp_error: string | null
  erp_updated_at: string | null
}

export type ComplaintFormData = {
  order_id: number | null
  order_number: string
  company: string
  what_complained: string
  reason: string
  order_date: string
  production_day: string
  quantity: number
  sequence: string
  system: string
  model: string
  wing_color: string
  frame_color: string
  threshold_color: string
  width: string
  direction: string
  opening: string
  height: string
  glazing: string
  decorative_panel: string
  hardware: string
  handle: string
  electric_strike: string
  peephole: string
  top_light: string
  top_light_glazing: string
  side_panel: string
  side_panel_glazing: string
  extension: string
  release_date: string | null
  disting_sheet: string
  sta_sheet: string
  notes: string
  client_order_number: string
  defects: string
  configurator_value: string
  info: string
  airtable_id: string
  label: string
  is_rush: boolean
  linked_complaint_id: number | null
}

export type SubTab = 'Zamówienia' | 'Reklamacje' | 'Naświetla' | 'Ościeżnice regulowane' | 'Partie' | 'Reszta'

export type OrderCategory =
  | 'STA'
  | 'Disting'
  | 'ST'
  | 'Techniczne'
  | 'Bastion'
  | 'DrzwiWewnetrzne'
  | 'Aluminium'

export type InternalDoorItem = {
  id: number
  order_id: number
  /** NULL = pozycja z Optimy, której kodu jeszcze nie powiązano z komponentem (optima_component_map) */
  component_id: number | null
  quantity: number
  shorten_enabled: boolean
  shorten_target_height: number | null
  /** przy pozycjach z Optimy: opis pozycji z dokumentu RO; przy części kompletu: „Część kompletu <kod>” (lib/optimaRo isKitPart) */
  notes: string | null
  created_at: string
  // Pozycje z importu Optimy (source = 'optima_ro'); przy ręcznych NULL.
  // Import kasuje i wstawia pozycje na nowo — id się zmieniają.
  optima_code?: string | null
  optima_name?: string | null
  optima_group?: string | null
  /** id linii RO w Optimie; części kompletu (optima_kit_parts) mają ten sam co ich pozycja z RO */
  optima_element_id?: number | null
  unit?: string | null
  /** typ pozycji z Optimy: door_wing / door_frame / door_handle / door_hinge_cover / door_accessory (przy ręcznych NULL) */
  item_type?: string | null
  component_name?: string | null
  component_category?: string | null
  /** warehouse_components.is_stocked komponentu pozycji (false = na zamówienie, bez stanu) */
  component_is_stocked?: boolean | null
}

export type ProfileDepartment = 'all' | 'bastion' | 'stalowe' | 'magazyn'

export type DbProfileRow = {
  id: string
  first_name?: string
  last_name?: string
  email?: string
  user_email?: string
  full_name: string
  initials: string
  role: string
  department: string
  categories?: string[]
  /** role w Zakładowej Kontroli Produkcji (ZKP 5.3.2) — niezależne od `role` */
  zkp_roles?: string[]
  /** stanowisko wg zał. 6.1 (skład zakładu) — matryca kompetencji 6.27 */
  zkp_position?: string | null
}

export type Profile = DbProfileRow

export type WorkerStage = {
  id: number
  worker_id: string
  category: string
  stage_key: string
  created_at: string
  created_by: string | null
}

export type OrderComment = {
  id: number
  order_id: number
  /** null po usunięciu konta autora (FK SET NULL) — UI pokazuje „Nieznany" */
  author_id: string | null
  author_name?: string
  author_role?: string
  content: string
  created_at: string
  updated_at: string
  edited: boolean
}

export type UserFormState = {
  username: string
  full_name: string
  initials: string
  password: string
  role: string
  department: 'all' | 'bastion' | 'stalowe' | 'magazyn'
  categories: string[]
  zkp_roles: string[]
  /** '' = bez stanowiska ZKP */
  zkp_position: string
}

export type CurrentUser = {
  id: string
  email: string
  initials: string
  full_name: string
  role: string
  department: ProfileDepartment
  categories?: string[]
  /** role ZKP (ZKP 5.3.2) — np. „nie dotyczy" w teczce tylko PJ/Zastępca/KP */
  zkp_roles?: string[]
}

export type ConfigFormCategory = 'STA' | 'Disting' | 'ST' | 'Techniczne' | 'Bastion' | 'Wewnetrzne'

export type ConfigDictionaryDef = {
  key: string
  label: string
  category: ConfigFormCategory
  type: string
}

export type ConfigSubTab =
  | 'Słowniki'
  | 'Wykluczenia'
  | 'Słownik wymiarów'
  | 'Naddatki szyb (naświetla)'
  | 'Dane firmy'
  | 'Terminy realizacji'
  | 'Reguły Bastion'
  | 'Szablony etykiet'

export type LeadTimeRule = {
  id: number
  name: string
  match_category: string | null
  match_has_glass_extra: boolean | null
  match_bastion_frame_type: string | null
  warning_days: number
  overdue_days: number
  priority: number
  is_active: boolean
}

export type OrderAgeStatus = 'ok' | 'warning' | 'overdue'

export type CompanySettings = {
  id: number
  company_name: string
  address_line1: string | null
  address_line2: string | null
  city: string | null
  postal_code: string | null
  country: string | null
  nip: string | null
  regon: string | null
  phone: string | null
  email: string | null
  bank_account: string | null
  logo_url: string | null
  notes: string | null
  updated_at: string
}

export type StageDef = { key: string; header: string; title?: string }

export type WhatComplained = 'Skrzydło' | 'Ościeżnica' | 'Komplet'

export type StStageLayoutMode = 'std' | 'titan' | 'mixed'

export type StStageCellKind =
  | { kind: 'click'; stageKey: string }
  | { kind: 'e2_sta'; stageKey: 'sta_e5' }
  | { kind: 'skr_badge' }
  | { kind: 'none' }

export type OrderExtraFields = {
  disting_cancelled?: boolean
  sta_cancelled?: boolean
  cancelled?: boolean
  cancelled_at?: string
  cancelled_by?: string
  wykonawca?: string
  ready_to_invoice?: boolean
  [key: string]: unknown
}

export type NewOrderFormData = {
  order_number: string
  category: string
  company: string
  order_date: string
  production_day: string
  quantity: number
  sequence: string
  system: string
  model: string
  wing_color: string
  frame_color: string
  threshold_color: string
  width: string
  direction: string
  opening: string
  height: string
  glazing: string
  hardware: string
  notes: string
  entered_by: string
}

export type Company = {
  id: number
  name: string
  city: string
  route_day: string
  production_day: string
}

export type Supplier = {
  id: number
  name: string
  email: string | null
  phone: string | null
  contact_person: string | null
  lead_time_days: number
  requires_full_tir: boolean
  notes: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export type ContractorFormData = {
  name: string
  city: string
  route_day: string
  production_day: string
}

export type StaOrderFormData = {
  order_number: string
  category: string
  company: string
  production_day: string
  system: string
  model: string
  wing_color: string
  frame_color: string
  threshold_color: string
  width: string
  direction: string
  height: string
  opening: string
  glazing: string
  decorative_panel: string
  top_light_w_mm: string
  top_light_h_mm: string
  top_light_glazing: string
  side_panel_a_w_mm: string
  side_panel_b_w_mm: string
  side_panel_h_mm: string
  side_panel_a_glazing: string
  side_panel_b_glazing: string
  extension: string
  extension_qtys: Record<string, Record<string, number>>
  peephole: string
  hardware: string
  handle: string
  oslonki: string
  samozamykacz: string
  okapnik: string
  zaczep: string
  intarsja: string
  stage1: string
  stage2_1: string
  stage2_2: string
  stage3: string
  stage4: string
  stage5: string
  quantity: number
  notes: string
  client_order_number: string
  wykonawca: string
  /** podwalina (extra_fields.podwalina) — z konfiguratora albo wpisana ręcznie */
  podwalina: string
}

export type StaConfigRow = {
  type: string
  value: string
  sort_order: number
}

export type ConfigOptionRecord = {
  id: number | string
  category: string
  type: string
  value: string
  sort_order: number
  is_default?: boolean
  label_multiplier?: number | null
  add_to_batch?: boolean
}

export type ConfigExclusion = {
  id?: number
  category: string
  source_field: string
  source_value: string
  target_field: string
  target_value: string
  created_at?: string
}

export type DimensionMap = {
  id: number
  category: string
  dimension_code: string
  width_mm: number
  height_mm: number
}

export type GlassAllowance = {
  id: number
  category: string
  element: string
  allowance_w_mm: number
  allowance_h_mm: number
}

export type ExtensionProfileWidth = {
  category: string
  profile_width_mm: number
}

export type StOrderFormData = {
  order_number: string
  category: string
  company: string
  production_day: string
  system: string
  model: string
  wing_color: string
  threshold_color: string
  width: string
  direction: string
  height: string
  opening: string
  glazing: string
  peephole: string
  hardware: string
  extension: string
  handle: string
  quantity: number
  notes: string
  client_order_number: string
  sta_ref: string
}

export type TechniczneOrderFormData = {
  order_number: string
  category: string
  company: string
  production_day: string
  system: string
  model: string
  wing_color: string
  threshold_color: string
  width: string
  direction: string
  height: string
  opening: string
  glazing: string
  peephole: string
  hardware: string
  handle: string
  wentylacja: string
  quantity: number
  notes: string
  client_order_number: string
}

export type BastionOrderFormData = {
  order_number: string
  category: string
  company: string
  production_day: string
  system: string
  model: string
  wing_color: string
  frame_color: string
  threshold_color: string
  width: string
  direction: string
  height: string
  opening: string
  glazing: string
  peephole: string
  hardware: string
  quantity: number
  notes: string
  notes_2: string
  client_order_number: string
  collection: string
  frame_type: string
  frame_range: string
  intarsja: string
  side_panel_k_w: string
  side_panel_p_w: string
  side_panel_h: string
  top_panel_w: string
  top_panel_h: string
  sales_changes: string
  rush_date: string
  day_of_week: string
  is_promo: boolean
  is_production_rush: boolean
  production_priority: string
  label_qty: number
}

export type ToastVariant = 'success' | 'error' | 'info'

export type ToastRecord = {
  id: string
  message: string
  variant: ToastVariant
}

export type ApiKey = {
  id: number
  name: string
  key_prefix: string | null
  is_active: boolean
  rate_limit_per_minute: number
  total_requests: number
  total_orders_created: number
  last_used_at: string | null
  created_at: string
}

export type DeleteConfirmState = {
  message: string
  runDelete: () => Promise<void>
  title?: string
  confirmLabel?: string
  cancelLabel?: string
  /** D28: opcjonalny trzeci przycisk (np. „Tylko Bastion”) */
  altLabel?: string
  runAlt?: () => void
}

export type Warehouse = {
  id: number
  code: string
  name: string
  is_active: boolean
}

export type WarehouseStockRow = {
  id: number
  warehouse_id: number
  component_id: number
  quantity: number
  /** zarezerwowane pod zamówienia (jeszcze niewydane fizycznie) */
  reserved_quantity?: number
  /** quantity - reserved_quantity (może być ujemne — sygnał planistyczny) */
  available_quantity?: number
  /** minimum półki ustawione w Magazyn → Stany (null = nie pilnujemy) */
  min_quantity?: number | null
  updated_at: string
  warehouse_code?: string
  component_code?: string
  component_name?: string
  component_unit?: string
  component_category?: string | null
  component_min_stock_level?: number | null
}

/** "W drodze" — suma niedostarczonych pozycji z otwartych ZD (get_incoming_stock_per_component) */
export type IncomingStockRow = {
  component_id: number
  incoming_qty: number
  earliest_eta: string | null
  latest_eta: string | null
  open_pos: number
  /** ilość w szkicach ZD (status draft) — informacyjnie, nie liczy się do pozycji */
  draft_qty: number
}

export type StockReservationRow = {
  id: number
  order_id: number
  warehouse_id: number
  component_id: number
  stage_key: string | null
  quantity_reserved: number
  quantity_released: number
  status: 'reserved' | 'partially_released' | 'released' | 'cancelled'
  created_at: string
  updated_at: string
  order_number?: string
  order_category?: string
  order_company?: string
  component_code?: string
  component_name?: string
  component_unit?: string
  warehouse_code?: string
}

export type WarehouseMovementRow = {
  id: number
  movement_type: 'WZ' | 'PZ' | 'MM' | 'ZWR' | 'INW' | 'ZN' | 'KOR'
  warehouse_from_id?: number | null
  warehouse_to_id?: number | null
  component_id: number
  quantity: number
  order_id?: number | null
  reference_doc?: string | null
  notes?: string | null
  created_by?: string | null
  created_at: string
  warehouse_from_code?: string | null
  warehouse_to_code?: string | null
  component_code?: string | null
  component_name?: string | null
  component_unit?: string | null
  order_number?: string | null
}

export type PzItem = {
  component_id: number
  quantity: number
  notes?: string
}

export type PzFormState = {
  warehouse_id: number | null
  reference_doc: string
  notes: string
  items: PzItem[]
}

export type PzGroupRow = {
  reference_doc: string
  warehouse_id: number
  warehouse_code: string
  created_at: string
  created_by: string | null
  items_count: number
  total_quantity: number
}

export type MmItem = {
  component_id: number
  quantity: number
  notes?: string
}

export type MmFormState = {
  warehouse_from_id: number | null
  warehouse_to_id: number | null
  reference_doc: string
  notes: string
  items: MmItem[]
}

export type MmGroupRow = {
  reference_doc: string
  warehouse_from_id: number
  warehouse_from_code: string
  warehouse_to_id: number
  warehouse_to_code: string
  created_at: string
  created_by: string | null
  items_count: number
  total_quantity: number
}

export type StatsSubTab =
  | 'Cała firma'
  | 'STA'
  | 'Disting'
  | 'ST'
  | 'Techniczne'
  | 'Bastion'
  /** 12.12: zestaw Titan (STA+ST+Bastion) jako osobna kategoria Statystyk */
  | 'Titan'
  | 'DrzwiWewnetrzne'
  | 'Reklamacje'
  | 'Firmy'
  | 'Produktywność'
  | 'Czas realizacji'
  | 'Konfigurator'
  | 'Zużycie magazynu'

export type OrderPhoto = {
  id: number
  order_id: number
  storage_path: string
  public_url: string
  uploaded_by: string | null
  uploaded_by_initials: string | null
  created_at: string
}

export type AppNotification = {
  id: number
  user_id: string
  type: string
  title: string
  body: string | null
  link_tab: string | null
  link_order_id: number | null
  /** 11.12 (Paczka 3): problem z hali przy reklamacji — klik otwiera podzakładkę Reklamacje (migracja 20261211190000) */
  link_complaint_id?: number | null
  is_read: boolean
  created_at: string
}

export type AuditLogRow = {
  id: number
  table_name: string
  record_id: string | null
  operation: 'INSERT' | 'UPDATE' | 'DELETE'
  user_id: string | null
  user_email: string | null
  old_data: Record<string, unknown> | null
  new_data: Record<string, unknown> | null
  changed_fields: string[] | null
  created_at: string
}

export type AuditFilters = {
  table?: string
  operation?: string
  userId?: string
  searchQuery?: string
  dateFrom?: string
  dateTo?: string
}

export type ArchivedOrder = Order & {
  created_at?: string
  archived_at: string
  archived_by: string | null
  archive_reason: string
}

export type ArchiveRunLog = {
  id: number
  run_at: string
  archived_count: number
  oldest_archived: string | null
  newest_archived: string | null
  duration_ms: number | null
  status: 'success' | 'error'
  error_message: string | null
}

export type StockAlert = {
  component_id: number
  component_name: string
  component_code: string | null
  product_category?: string | null
  warehouse_id: number
  warehouse_code: string
  warehouse_name: string
  current_stock: number
  baseline_monthly: number
  seasonal_factor: number
  daily_consumption: number
  days_until_empty: number | null
  alert_level: 'critical' | 'warning' | 'observation' | 'ok' | 'no_data'
  suggested_order_qty: number
  /** zarezerwowane pod zamówienia (Tura 6) */
  reserved_quantity: number
  /** fizyczne − zarezerwowane; punkt startu symulacji dni do wyczerpania */
  available: number
  /** w drodze z otwartych ZD */
  incoming_qty: number
  earliest_eta: string | null
  /** D7 (b): prognoza orientacyjna (< 3 pełnych miesięcy historii); brak kolumny w bazie = false */
  forecast_indicative?: boolean
  /** D65: ilość w niewysłanych szkicach ZD na tym magazynie (nie liczy się do „w drodze”); brak kolumny = 0 */
  draft_qty?: number
}

export type SmartRopRow = {
  component_id: number
  component_name: string
  smart_status: 'smart' | 'manual'
  recommended_min_stock: number | null
  recommended_target_stock: number | null
  manual_min_stock: number | null
  manual_target_stock: number | null
  effective_min_stock: number | null
  effective_target_stock: number | null
  daily_avg: number | null
  seasonal_factor: number | null
  weeks_of_history: number | null
  distinct_wz_days: number | null
}

export type AlertThresholds = {
  critical_days: number
  warning_days: number
  observation_days: number
}

export type WarehouseSubTab =
  | 'Komponenty'
  | 'Stany'
  | 'Rezerwacje'
  | 'Receptury'
  | 'Ruchy'
  | 'Przyjęcia'
  | 'Przesunięcia'
  | 'Prognozy'
  | 'Alerty'
  | 'Zamówienia'
  | 'Zamawianie'
  | 'Inwentaryzacja'
  | 'Kody Optimy'
  | 'Wewnętrzne'
  | 'WZ reklamacyjne'

export type InventorySession = {
  id: number
  status: 'open' | 'closed'
  counted_date: string
  notes: string | null
  created_by: string | null
  created_at: string
  closed_by: string | null
  closed_at: string | null
  /** D14: PZ / MM na tym magazynie wstrzymane do zamknięcia spisu (kolumna od migracji 20261128030200; brak = undefined) */
  blokada_ruchow?: boolean
}

export type InventoryLine = {
  /** warehouse_components.is_stocked (false = kartoteka w tle — poza spisem) */
  component_is_stocked?: boolean
  id: number
  session_id: number
  component_id: number
  system_qty: number
  counted_qty: number | null
  notes: string | null
  // joined from warehouse_components
  component_name?: string
  component_unit?: string
  component_code?: string | null
  // drzwi wewnętrzne (magazyn wewnętrzne, tysiące pozycji z kartotek Optimy) — filtry spisu
  component_category?: string | null
  component_door_model?: string | null
  component_door_color?: string | null
  component_door_size?: string | null
  component_door_direction?: string | null
}

/** D9/D65: wiersz get_reorder_proposals — jedna reguła „ile zamówić” na komponent (suma magazynów) */
export type ReorderProposal = {
  component_id: number
  stock: number
  reserved: number
  /** stan − zarezerwowane */
  available: number
  /** w drodze: wysłane / częściowe ZD */
  incoming: number
  earliest_eta: string | null
  open_pos: number
  /** w niewysłanych szkicach ZD (D65) — nie wchodzi do pozycji */
  draft_qty: number
  /** stan − zarezerwowane + w drodze */
  position: number
  min: number | null
  min_source: 'shelf' | 'smart' | 'component' | null
  target: number | null
  target_source: 'smart' | 'component' | 'consumption' | 'min_x4' | null
  monthly_consumption: number
  smart: boolean
  /** poziom jak w Stanach (stock_level na sumach) */
  level: StockLevel
  status: 'critical' | 'observe' | 'ok' | 'no_threshold'
  /** do celu, zaokrąglone do partii; przy ok / no_threshold = „z wyprzedzeniem” */
  proposal: number
  order_lot: number | null
}

export type ShoppingListItem = {
  component_id: number
  component_name: string
  component_code: string
  supplier_id: number | null
  supplier_name: string | null
  quantity: number
  units_per_pallet: number | null
  pallets_per_full_tir: number | null
  /** minimum logistyczne (wielokrotność zamówienia, #168); krok ilości na liście */
  order_multiple?: number | null
  current_stock: number
  min_stock_level: number | null
  target_stock_level: number | null
}

export type PurchaseOrder = {
  id: number
  zd_number: string
  supplier_id: number
  status: 'draft' | 'sent' | 'partial' | 'completed' | 'cancelled'
  expected_delivery_date: string | null
  sent_at: string | null
  sent_by: string | null
  received_at: string | null
  notes: string | null
  created_at: string
  created_by: string | null
  /** Magazyn docelowy dostawy — od niego liczy się "w drodze" per magazyn */
  warehouse_id: number | null
}

export type PurchaseOrderItem = {
  id: number
  purchase_order_id: number
  component_id: number
  quantity_ordered: number
  quantity_received: number
  status_per_item: 'pending' | 'partial' | 'completed' | 'cancelled'
  notes: string | null
  created_at: string
}

export type ForecastRun = {
  id: number
  component_id: number
  run_at: string
  forecast_json: Array<{
    year: number
    month: number
    forecast_qty: number
    baseline: number
    seasonal_factor: number
    insufficient_data: boolean
  }>
  baseline_qty: number
  historical_months_used: number
  current_stock_total: number
}

export type ConsumptionHistoryPoint = {
  year: number
  month: number
  consumed: number
  returned: number
  received: number
  net_consumption: number
  outlier_removed: boolean
  insufficient_data: boolean
}

export type MonthlyConsumptionRow = {
  r_component_id: number
  r_component_code: string
  r_component_name: string
  r_component_unit: string
  r_component_category: string | null
  r_month: string
  r_net_consumption: number
}

export type MonthlyConsumptionPivot = {
  component_id: number
  component_code: string
  component_name: string
  component_unit: string
  component_category: string | null
  byMonth: Record<string, number>
  total: number
  average: number
}

export type WarehouseComponent = {
  id: number
  code: string | null
  name: string
  unit: string
  category?: string | null
  supplier_id?: number | null
  units_per_pallet?: number | null
  pallets_per_full_tir?: number | null
  /** minimum logistyczne: wielokrotność, w jakiej dostawca sprzedaje (np. 8 / 12); puste = jak paleta (#168) */
  order_multiple?: number | null
  min_stock_level?: number | null
  target_stock_level?: number | null
  notes?: string | null
  is_active: boolean
  /** door_accessory = pozostałe drzwi wewnętrzne z kartotek Optimy (zamki, wkładki, skrócenia…) */
  product_category: 'raw' | 'door_wing' | 'door_frame' | 'door_handle' | 'door_hinge_cover' | 'door_accessory'
  door_model?: string | null
  door_size?: string | null
  door_direction?: 'L' | 'P' | null
  door_color?: string | null
  door_frame_type?: 'simple' | 'adjustable' | null
  door_frame_code?: string | null
  door_handle_shield?: string | null
  /** true = trzymamy na magazynie (inwentaryzacja, wydania zdejmują stan); false = kartoteka w tle / na zamówienie */
  is_stocked?: boolean
  /** magazyn pobrania z receptury (rezerwacja / WZ); null = wg przypisania części (#176) */
  pull_warehouse_id?: number | null
}

export type WarehouseComponentCreateInput = {
  code: string
  name: string
  unit: string
  category?: string | null
  supplier_id?: number | null
  units_per_pallet?: number | null
  pallets_per_full_tir?: number | null
  /** minimum logistyczne: wielokrotność, w jakiej dostawca sprzedaje (np. 8 / 12); puste = jak paleta (#168) */
  order_multiple?: number | null
  min_stock_level?: number | null
  target_stock_level?: number | null
  notes?: string | null
  /** magazyn pobrania z receptury; null = wg przypisania części (#176) */
  pull_warehouse_id?: number | null
  is_active: boolean
}

export type WarehouseComponentUpdateInput = {
  code: string
  name: string
  unit: string
  category?: string | null
  supplier_id?: number | null
  units_per_pallet?: number | null
  pallets_per_full_tir?: number | null
  /** minimum logistyczne: wielokrotność, w jakiej dostawca sprzedaje (np. 8 / 12); puste = jak paleta (#168) */
  order_multiple?: number | null
  min_stock_level?: number | null
  target_stock_level?: number | null
  notes?: string | null
  /** magazyn pobrania z receptury; null = wg przypisania części (#176) */
  pull_warehouse_id?: number | null
}

export type RecipePart =
  | 'wing'
  | 'frame'
  | 'hardware'
  | 'fittings'
  | 'handle'
  | 'peephole'
  | 'electric_strike'
  | 'glazing'
  | 'decorative_panel'
  | 'intarsja'
  | 'prog'
  | 'dostawka'
  | 'naswietle'
  | 'other'
  | 'other2'
  | 'other3'
  | 'other4'
  | 'other5'

export type WarehouseRecipeComponent = {
  id?: number
  recipe_id?: number
  component_id: number
  quantity: number
  notes?: string | null
  /** etap produkcji, na którym komponent jest fizycznie wydawany (null = pierwszy ukończony etap) */
  stage_key?: string | null
}

// Dynamiczne kryterium dopasowania receptury: pole zlecenia + dozwolone wartości
export type RecipeCriterion = {
  field: string
  values: string[]
}

export type RecipeFormState = {
  id?: number
  name: string
  category: string
  part: RecipePart
  criteria: RecipeCriterion[]
  system: string
  model: string
  wing_color: string
  frame_color: string
  width: string
  glazing: string
  direction: string
  decorative_panel: string
  hardware: string
  handle: string
  peephole: string
  electric_strike: string
  is_active: boolean
  notes: string
  components: WarehouseRecipeComponent[]
}

export type WarehouseRecipe = {
  id: number
  name: string | null
  category: string
  part: RecipePart
  system: string | null
  model: string | null
  wing_color: string | null
  frame_color: string | null
  width: string | null
  glazing: string | null
  direction: string | null
  decorative_panel: string | null
  hardware: string | null
  handle: string | null
  peephole: string | null
  electric_strike: string | null
  is_active: boolean
  notes: string | null
  created_at: string
  updated_at: string
  components_count?: number
}

// =====================================================================
// ALUMINIUM — zlecenie = lista produkcyjna (LP) z AluronCAD, pozycje = konstrukcje.
// Numer zlecenia = numer OF z LP. Etapy per POZYCJA (order_alu_positions),
// PDF-y (LP + lista cięcia LC) w storage `order-documents` (order_documents).
// =====================================================================

export type AluConstructionType = 'drzwi' | 'okno' | 'scianka' | 'inne'
export type AluRealizacja = 'wysylka' | 'montaz'

export type AluGlassLine = {
  /** np. "4/16/4 Ug=1,1" */
  spec: string
  width_mm: number
  height_mm: number
  qty: number
}

/** Uwagi produkcyjne pozycji (sekcja „Uwagi produkcyjne” w LP) */
export type AluProductionNotes = {
  okucia?: string
  klamka?: string
  dodatki?: string
  prog?: string
  inne?: string
}

/** Pozycja LP po sparsowaniu (to samo, co trafia do order_alu_positions) */
export type AluLpPosition = {
  pos_no: number
  /** np. "AS 75 + AS 75P - drzwi otwierane do wewnątrz" */
  description: string
  construction_type: AluConstructionType
  system: string
  profile_color: string
  hardware_color: string
  fillings: string
  width_mm: number | null
  height_mm: number | null
  quantity: number
  weight_kg: number | null
  u_value: number | null
  notes: AluProductionNotes
  glass: AluGlassLine[]
  /** wątpliwości parsera do pokazania w podglądzie importu */
  warnings: string[]
}

export type AluLpHeader = {
  /** "LP 0003/10/2026" */
  lp_number: string
  /** "OF341/2026" — numer zlecenia w programie */
  order_number: string
  /** ISO (data utworzenia LP w AluronCAD) */
  created_at: string | null
  client: string
  positions_count: number | null
  area_m2: number | null
  weight_kg: number | null
  deadline_text: string
}

export type AluLpParseResult = { kind: 'LP'; header: AluLpHeader; positions: AluLpPosition[]; warnings: string[] }
export type AluLcParseResult = { kind: 'LC'; lc_number: string; order_number: string; client: string }
/** Zamówienie szyb z LiczOkna/AluronCAD („ZAMÓWIENIE NR: ZM_GLASS 0003/09/2026/Vitroszlif”) —
 *  numery zleceń z kolumny „Położenie szkła” (OF270/2026:1:4 → OF270/2026); jedno ZM może objąć kilka OF */
export type AluZmParseResult = {
  kind: 'ZM'
  zm_number: string
  supplier: string
  order_numbers: string[]
  panes: number | null
}
export type AluParsedDocument = AluLpParseResult | AluLcParseResult | AluZmParseResult

/** Tekst z PDF z położeniem (pdfjs) — wejście parsera, zapisywane też jako fixture testów */
export type PdfTextItem = { str: string; x: number; y: number; w: number; h: number }
export type PdfTextPage = { pageNumber: number; width: number; height: number; items: PdfTextItem[] }

/**
 * Etapy pozycji: SZTUKA = KLIK. Pozycja z ilością 3 ma na każdym etapie 3 kliknięcia;
 * etap zrobiony, gdy done >= quantity. marks = inicjały per kliknięcie (ostatni na końcu),
 * cofnięcie zdejmuje ostatni wpis.
 */
export type AluStageProgress = { done: number; marks: string[] }
export type AluPositionStages = Partial<Record<string, AluStageProgress>>

/** Wiersz order_alu_positions */
export type AluPosition = Omit<AluLpPosition, 'warnings'> & {
  id: number
  order_id: number
  production_stages: AluPositionStages
  created_at: string
}

/** Wiersz alu_production_orders — zlecenie uruchomione do produkcji (ZKP 5.9) */
export type AluProductionOrder = {
  id: number
  order_id: number
  year: number
  /** kolejny numer zlecenia aluminium w roku */
  zz: number
  started_at: string
  started_by: string | null
  started_by_name: string
}

/** Wiersz alu_constructions — jedna sztuka z numerem RRRR/ZZ/PP (ZKP 5.9) */
export type AluConstruction = {
  id: number
  order_id: number
  /** null = pozycja usunięta (konstrukcja zostaje jako anulowana) */
  position_id: number | null
  pos_no: number
  piece_index: number
  year: number
  zz: number
  pp: number
  construction_no: string
  status: 'aktywna' | 'anulowana'
  status_reason: string | null
  created_at: string
}

/** Pola zlecenia Aluminium trzymane w orders.extra_fields.alu */
export type AluOrderExtra = {
  lp_number: string
  lp_created_at: string | null
  /** YYYY-MM-DD — termin wybrany przy imporcie (domyślnie +4 tyg.) */
  deadline: string
  realizacja: AluRealizacja
  positions_count: number
  area_m2: number | null
  weight_kg: number | null
}

/**
 * LP = lista produkcyjna, LC = lista cięcia (AluronCAD), ZM = zamówienie szyb ZM GLASS (LiczOkno);
 * teczka ZKP (5.9): ZK = zamówienie klienta, ZMAT = zamówienie materiałów, MONT = protokół montażu, INNE,
 * LM = lista materiałowa Aluron (.xls) — zestawienie materiałowe z pozycjami w zkp_material_list_items
 */
export type OrderDocumentKind = 'LP' | 'LC' | 'ZM' | 'ZK' | 'ZMAT' | 'MONT' | 'INNE' | 'LM'

/** Wiersz zkp_material_lists — lista materiałowa przypięta do wersji dokumentu LM (ZKP 5.9) */
export type AluMaterialList = {
  id: number
  order_id: number
  document_id: number
  source_order_number: string
  list_created_on: string | null
  total_value: number | null
  total_need_value: number | null
  item_count: number
  imported_at: string
  imported_by_name: string
}

/** Wiersz zkp_material_list_items */
export type AluMaterialListItemRow = {
  id: number
  list_id: number
  line_no: number
  group_name: string
  code: string
  gm_code: string
  description: string
  quantity: number
  unit: string
  unit_price: number | null
  value: number | null
  need: number | null
  need_value: number | null
  need_net: number | null
}
export type OrderDocument = {
  id: number
  order_id: number
  kind: OrderDocumentKind
  /** numer dokumentu, np. "LP 0003/10/2026" / "LC 0004/10/2026" */
  number: string | null
  storage_path: string
  file_name: string
  uploaded_by: string | null
  uploaded_at: string
  /** ZKP 5.1.6: kolejna wersja zamiast nadpisania; bieżąca = najwyższa niewycofana */
  version: number
  uploaded_by_name?: string
  /** wycofanie zamiast usunięcia (zał. 6.34) */
  withdrawn_at?: string | null
  withdraw_reason?: string | null
}

/** Wiersz alu_dossier_status — pozycja teczki zlecenia (ZKP 5.9) */
export type AluDossierItem = {
  r_sort: number
  r_item_key: string
  r_label: string
  r_status: 'jest' | 'brak' | 'nie_dotyczy'
  r_detail: string
  r_document_id: number | null
  r_na_id: number | null
  r_at: string | null
  r_by: string | null
  r_na_allowed: boolean
}

// =====================================================================
// MAGAZYN — poziomy braków (widok v_stock_levels, reguły w bazie: stock_level()).
// Półka = komponent × magazyn. Próg efektywny: minimum półki → Smart ROP → minimum
// komponentu → brak. Poziom i „do zamówienia” liczy baza — UI tylko pokazuje.
// =====================================================================

export type StockLevel = 'critical' | 'covered' | 'low' | 'ok' | 'inactive'
export type StockMinSource = 'shelf' | 'smart' | 'component' | null

/** Wiersz widoku v_stock_levels (jedna półka) */
export type StockLevelRow = {
  stock_id: number
  warehouse_id: number
  warehouse_code: string
  component_id: number
  component_code: string
  component_name: string
  component_unit: string | null
  component_category: string | null
  supplier_id: number | null
  is_active: boolean
  quantity: number
  reserved_quantity: number
  available_quantity: number
  /** w drodze DO TEGO magazynu (otwarte ZD) */
  incoming_qty: number
  earliest_eta: string | null
  open_pos: number
  /** minimum półki (null = nie pilnujemy tej półki) */
  min_quantity: number | null
  min_source: StockMinSource
  /** próg użyty do poziomu (wg hierarchii) */
  min_effective: number | null
  level: StockLevel
  /** ile dokupić, żeby wyjść na minimum (albo na zero) z uwzględnieniem w drodze */
  shortage: number
  updated_at: string | null
}

export type StockMinimumInput = { warehouse_id: number; component_id: number; min_quantity: number | null }

// ── Wysyłki kurierem (SUUS, 27.11) — order_shipments / order_shipment_orders ──
export type OrderShipmentStatus = 'zaplanowana' | 'gotowa' | 'nadana' | 'anulowana'

export type OrderShipment = {
  id: number
  bl_order_id: number | null
  carrier: string
  ship_date: string | null
  status: OrderShipmentStatus
  pallets_vertical: number
  pallets_horizontal: number
  /** podpowiedź suggest_pallets z chwili zaplanowania: { vertical, horizontal } */
  pallets_suggested: { vertical?: number; horizontal?: number } | null
  bl_package_id: string | null
  /** nr przesyłki SUUS — zapisuje crm-bl-sync po założeniu przesyłki w BaseLinkerze */
  bl_package_number: string | null
  /** 27.11: planowane doręczenie (wysyłka + 2 dni robocze), idzie do SUUS jako „data dostawy” */
  delivery_date?: string | null
  /** stan przesyłki w BaseLinkerze: oczekuje (zlecona) | utworzona | blad */
  bl_status?: 'oczekuje' | 'utworzona' | 'blad' | 'usunieta_w_bl' | null
  bl_error?: string | null
  bl_created_at?: string | null
  /** 27.11 (testy): kiedy zlecono przesyłkę — „oczekuje” starsze niż 3 min = BaseLinker nie odpowiedział */
  bl_requested_at?: string | null
  notes: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}
