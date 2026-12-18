import type {
  BastionOrderFormData,
  ComplaintFormData,
  ConfigDictionaryDef,
  OrderCategory,
  ContractorFormData,
  NewOrderFormData,
  MmFormState,
  PzFormState,
  RecipeFormState,
  RecipePart,
  StageDef,
  StaOrderFormData,
  StOrderFormData,
  TechniczneOrderFormData,
  UserFormState,
  WarehouseSubTab,
} from './types'

export const INITIAL_COMPLAINT_FORM_DATA: ComplaintFormData = {
  order_id: null,
  order_number: '',
  company: '',
  what_complained: '',
  reason: '',
  order_date: '',
  production_day: '',
  quantity: 0,
  sequence: '',
  system: '',
  model: '',
  wing_color: '',
  frame_color: '',
  threshold_color: '',
  width: '',
  direction: '',
  opening: '',
  height: '',
  glazing: '',
  decorative_panel: '',
  hardware: '',
  handle: '',
  electric_strike: '',
  peephole: '',
  top_light: '',
  top_light_glazing: '',
  side_panel: '',
  side_panel_glazing: '',
  extension: '',
  release_date: null,
  disting_sheet: '',
  sta_sheet: '',
  notes: '',
  client_order_number: '',
  defects: '',
  configurator_value: '',
  info: '',
  airtable_id: '',
  label: '',
  is_rush: false,
  linked_complaint_id: null,
}

export const TABS = [
  'Pulpit',
  'Moje stanowisko',
  // 11.12: Plan produkcji (kierownik produkcji układa tydzień, hala i logistyka widzą)
  'Plan',
  // Audyt UX etap 4 (11.12): kolejki etapów i obsada dla kierownika
  'Hala',
  'STA',
  'Disting',
  'ST',
  'Techniczne',
  'Bastion',
  'DrzwiWewnetrzne',
  'Aluminium',
  'Statystyki',
  'Weryfikacja',
  'Audyt',
  'Archiwum',
  'Wysyłka',
  // Wysyłki kurierem (SUUS, 27.11): planowanie wysyłek Po Drzwi z paletami — dla magazyniera
  'Wysyłki',
  'Stany',
  'Komponenty',
  'Dokumenty',
  'Zamawianie',
  'Inwentaryzacja',
  'Etykiety',
  'Kontrahenci',
  'ZKP',
  'Konfiguracja',
  'Użytkownicy',
  'Integracje',
  // CRM Po Drzwi — tylko gdy rpc current_user_has_crm() = true (useCrmAccess)
  'CRM',
  'Zgłoszenia',
  'Pomoc',
] as const

/**
 * Magazyn w menu bocznym (porządki menu, beta.86): pięć pozycji zamiast jednej
 * z trzynastoma przyciskami. Każda pozycja otwiera WarehouseView z własnym,
 * krótkim zestawem podzakładek. „Miesięczne zużycie" przeszło do Statystyk.
 */
export const WAREHOUSE_TABS = ['Stany', 'Komponenty', 'Dokumenty', 'Zamawianie', 'Inwentaryzacja'] as const
export type WarehouseTab = (typeof WAREHOUSE_TABS)[number]

export const WAREHOUSE_TAB_SUBTABS: Record<WarehouseTab, readonly WarehouseSubTab[]> = {
  Stany: ['Stany', 'Wewnętrzne', 'Rezerwacje', 'Ruchy'],
  Komponenty: ['Komponenty', 'Receptury', 'Kody Optimy'],
  Dokumenty: ['Przyjęcia', 'Przesunięcia', 'WZ reklamacyjne'],
  Zamawianie: ['Zamawianie', 'Alerty', 'Prognozy', 'Zamówienia'],
  Inwentaryzacja: ['Inwentaryzacja'],
}

export function isWarehouseTabName(tab: string): tab is WarehouseTab {
  return (WAREHOUSE_TABS as readonly string[]).includes(tab)
}

export const EDITABLE_CATEGORIES = [
  'Bastion',
  'Disting',
  'STA',
  'ST',
  'Techniczne',
  'DrzwiWewnetrzne',
] as const

export type EditableCategory = typeof EDITABLE_CATEGORIES[number]

export const STATS_SUB_TABS = ['Cała firma', 'STA', 'Disting', 'ST', 'Techniczne', 'Bastion', 'Titan', 'DrzwiWewnetrzne', 'Reklamacje', 'Firmy', 'Produktywność', 'Czas realizacji', 'Konfigurator', 'Zużycie magazynu'] as const

export const CATEGORY_LABELS: Record<OrderCategory, string> = {
  STA: 'STA',
  Disting: 'Disting',
  ST: 'ST',
  Techniczne: 'Techniczne',
  Bastion: 'Bastion',
  DrzwiWewnetrzne: 'Drzwi wewnętrzne',
  Aluminium: 'Stolarka aluminiowa',
}

export const DEPARTMENT_LABELS: Record<string, string> = {
  all: 'Wszystkie',
  bastion: 'Bastion',
  stalowe: 'Stalowe',
  magazyn: 'Magazyn',
}

export const WAREHOUSE_SUB_TABS: WarehouseSubTab[] = [
  'Komponenty',
  'Stany',
  'Rezerwacje',
  'Receptury',
  'Ruchy',
  'Przyjęcia',
  'Przesunięcia',
  'Prognozy',
  'Alerty',
  'Zamówienia',
  'Zamawianie',
  'Inwentaryzacja',
  'Kody Optimy',
  'Wewnętrzne',
  'WZ reklamacyjne',
]

export const PRODUCT_CATEGORY_LABELS: Record<string, string> = {
  raw: 'Surowiec',
  door_wing: 'Skrzydło wewnętrzne',
  door_frame: 'Ościeżnica wewnętrzna',
  door_handle: 'Klamka',
  door_hinge_cover: 'Osłonka na zawias',
  door_accessory: 'Akcesorium drzwi wewn.',
}

export const INITIAL_PZ_FORM: PzFormState = {
  warehouse_id: null,
  reference_doc: '',
  notes: '',
  items: [],
}

export const INITIAL_MM_FORM: MmFormState = {
  warehouse_from_id: null,
  warehouse_to_id: null,
  reference_doc: '',
  notes: '',
  items: [],
}

export const RECIPE_PARTS: { value: RecipePart; label: string }[] = [
  { value: 'wing', label: 'Skrzydło' },
  { value: 'frame', label: 'Ościeżnica' },
  { value: 'hardware', label: 'Okucia bazowe' },
  { value: 'fittings', label: 'Okucia wykończeniowe' },
  { value: 'handle', label: 'Pochwyt' },
  { value: 'peephole', label: 'Wizjer' },
  { value: 'electric_strike', label: 'Elektrozaczep' },
  { value: 'glazing', label: 'Szklenie' },
  { value: 'decorative_panel', label: 'Panel dekoracyjny' },
  // Materiały intarsji (Titan) — osobna część, żeby receptury intarsji
  // nie konkurowały ze skrzydłem (jedna wygrana receptura per część!).
  // ⚠️ Wymaga wiersza w warehouse_assignment (migrate/warehouse_assignment_intarsja.sql)
  { value: 'intarsja', label: 'Intarsja' },
  // Próg + wykończenie per kolor progu — osobna część, żeby receptury progów
  // nie konkurowały z profilami ościeżnic (jedna wygrana receptura per część!).
  // ⚠️ Wymaga wiersza w warehouse_assignment (migrate/recipes_part_prog.sql)
  { value: 'prog', label: 'Próg' },
  // Dostawka boczna i naświetle górne — osobne części, żeby ich receptury
  // SUMOWAŁY SIĘ z ościeżnicą/szkleniem zamiast z nimi konkurować.
  // Przypisania magazynów: migracja recipe_parts_dostawka_naswietle (w bazie).
  { value: 'dostawka', label: 'Dostawka boczna A' },
  // 18.12: dostawka B osobno (przedziały szerokości side_panel_b_w), magazyn MARKLOWICKA
  { value: 'dostawka_b', label: 'Dostawka boczna B' },
  // 18.12: próg pod dostawkę (szerokość dostawki + kolor progu), magazyn MARKLOWICKA
  { value: 'dostawka_prog', label: 'Próg dostawki A' },
  { value: 'dostawka_b_prog', label: 'Próg dostawki B' },
  { value: 'naswietle', label: 'Naświetle górne' },
  // 18.12: okucia na komplet naświetla/dostawki (warunek „Naświetle lub dostawka”), magazyn MARKLOWICKA
  { value: 'naswietle_okucia', label: 'Naświetle/dostawka — okucia' },
  { value: 'other', label: 'Inne' },
  // 1.12 (Dawid #170): w „Inne” dwie receptury z tym samym zestawem kryteriów konkurują (schodzi jedna) — osobne części
  // schodzą niezależnie. Magazyn jak „Inne” (migracja okapnik_receptury_inne_2_5).
  { value: 'other2', label: 'Inne 2' },
  { value: 'other3', label: 'Inne 3' },
  { value: 'other4', label: 'Inne 4' },
  { value: 'other5', label: 'Inne 5' },
]

// Katalog pól, po których receptura może dopasowywać (dynamiczne kryteria).
// dict = typ słownika z Konfiguracji (config_options.type); options = wartości stałe.
export const RECIPE_CRITERIA_FIELD_DEFS: Array<{
  key: string
  label: string
  dict?: string
  options?: string[]
}> = [
  { key: 'system', label: 'System', dict: 'system' },
  { key: 'model', label: 'Model', dict: 'model' },
  { key: 'wing_color', label: 'Kolor skrzydła', dict: 'kolor' },
  { key: 'frame_color', label: 'Kolor ościeżnicy', dict: 'kolor_oscieznicy' },
  { key: 'threshold_color', label: 'Kolor progu', dict: 'kolor_progu' },
  { key: 'width', label: 'Rozmiar (szerokość)', dict: 'rozmiar' },
  { key: 'height', label: 'Wysokość', dict: 'wysokosc' },
  { key: 'direction', label: 'Kierunek', options: ['PRAWE', 'LEWE'] },
  // ODW, nie ONW — formularze zamówień używają ONZ/ODW; ONW w recepturze
  // nigdy nie pasowało do zlecenia (zgłoszenie Dawida 31.07)
  { key: 'opening', label: 'Otwieranie', options: ['ONZ', 'ODW'] },
  { key: 'glazing', label: 'Szklenie', dict: 'szklenie' },
  { key: 'top_light_glazing', label: 'Szklenie naświetla', dict: 'szklenie_dostawki' },
  { key: 'side_panel_a_glazing', label: 'Szklenie dostawki A', dict: 'szklenie_dostawki' },
  { key: 'side_panel_b_glazing', label: 'Szklenie dostawki B', dict: 'szklenie_dostawki' },
  // #58: kryteria po WYMIARACH dostawek/naświetla — pola liczbowe (mm),
  // wartość może być ZAKRESEM "od-do", np. "200-400" ("1-9999" = dowolny wymiar)
  { key: 'side_panel_a_w', label: 'Dostawka A — szerokość (mm, np. 200-400)' },
  { key: 'side_panel_a_h', label: 'Dostawka A — wysokość (mm, np. 2000-2100)' },
  { key: 'side_panel_b_w', label: 'Dostawka B — szerokość (mm, zakres od-do)' },
  { key: 'side_panel_b_h', label: 'Dostawka B — wysokość (mm, zakres od-do)' },
  { key: 'top_light_w', label: 'Naświetle — szerokość (mm, zakres od-do)' },
  { key: 'top_light_h', label: 'Naświetle — wysokość (mm, zakres od-do)' },
  // 18.12: liczone z wymiarów zlecenia (recipes_matching → _naswietle_pola)
  { key: 'ma_naswietle', label: 'Ma naświetle', options: ['TAK', 'NIE'] },
  { key: 'liczba_dostawek', label: 'Liczba dostawek', options: ['0', '1', '2'] },
  { key: 'naswietle_lub_dostawka', label: 'Naświetle lub dostawka', options: ['TAK', 'NIE'] },
  { key: 'decorative_panel', label: 'Panel dekoracyjny', dict: 'panel' },
  { key: 'hardware', label: 'Okucia', dict: 'okucia' },
  { key: 'handle', label: 'Pochwyt', dict: 'pochwyt' },
  { key: 'peephole', label: 'Wizjer', dict: 'wizjer' },
  // #57: jedno kryterium (duplikat 'zaczep' usunięty — wszystkie receptury
  // i tak używały electric_strike); etykieta spójna ze słownikiem "Zaczepy"
  { key: 'electric_strike', label: 'Zaczep', dict: 'zaczep' },
  { key: 'intarsja', label: 'Intarsja (Titan)', options: ['JEDNOSTRONNA', 'DWUSTRONNA'] },
  { key: 'oslonki', label: 'Osłonki', dict: 'oslonki' },
  { key: 'samozamykacz', label: 'Samozamykacz', dict: 'samozamykacz' },
  { key: 'okapnik', label: 'Okapnik', dict: 'okapnik' },
  { key: 'prog', label: 'Próg (rodzaj)', dict: 'prog' },
  { key: 'bastion_frame_type', label: 'Ościeżnica (Bastion)', dict: 'oscieznica' },
]

export const INITIAL_RECIPE_FORM: RecipeFormState = {
  name: '',
  category: 'STA',
  part: 'wing',
  criteria: [],
  system: '',
  model: '',
  wing_color: '',
  frame_color: '',
  width: '',
  glazing: '',
  direction: '',
  decorative_panel: '',
  hardware: '',
  handle: '',
  peephole: '',
  electric_strike: '',
  is_active: true,
  notes: '',
  components: [],
}

export const INITIAL_USER_FORM: UserFormState = {
  username: '',
  full_name: '',
  initials: '',
  password: '',
  role: 'pracownik_produkcji',
  department: 'all',
  categories: [],
  zkp_roles: [],
  zkp_position: '',
}

// Role w Zakładowej Kontroli Produkcji AS 75EI (ZKP 5.3.2, pkt 10.2 briefu).
// Klucze = CHECK profiles_zkp_roles_check (migrate/zkp_00_fundament.sql).
export const ZKP_ROLE_LABELS: Record<string, string> = {
  pelnomocnik: 'Pełnomocnik ZKP',
  zastepca: 'Zastępca Pełnomocnika',
  kierownik_produkcji: 'Kierownik Produkcji',
  kontroler: 'Kontroler (kontrola odbiorcza)',
  magazyn: 'Magazyn (przyjęcia komponentów)',
  operator: 'Operator produkcji (etapy, okucia, wypełnienia w karcie wyrobu)',
}

export const CONFIG_FORM_CATEGORIES = ['STA', 'Disting', 'ST', 'Techniczne', 'Bastion', 'Wewnetrzne'] as const
// Kategorie z podzakładką Reklamacje (zlecenia naprawcze z etapami); reklamacja w innej
// kategorii nie byłaby nigdzie widoczna (przegląd 17.11)
export const COMPLAINT_CATEGORIES = ['STA', 'Disting', 'ST', 'Techniczne', 'Bastion'] as const
export const hasComplaints = (category: string | null | undefined): boolean =>
  (COMPLAINT_CATEGORIES as readonly string[]).includes(String(category ?? ''))

export const CONFIG_DICTIONARIES: ConfigDictionaryDef[] = [
  { key: 'sta-system', label: 'Systemy', category: 'STA', type: 'system' },
  { key: 'sta-model', label: 'Modele', category: 'STA', type: 'model' },
  { key: 'sta-kolor', label: 'Kolory', category: 'STA', type: 'kolor' },
  { key: 'sta-kolor-progu', label: 'Kolory progu', category: 'STA', type: 'kolor_progu' },
  { key: 'sta-rozmiar', label: 'Rozmiary', category: 'STA', type: 'rozmiar' },
  { key: 'sta-wysokosc', label: 'Wysokości', category: 'STA', type: 'wysokosc' },
  { key: 'sta-szklenie', label: 'Szklenie', category: 'STA', type: 'szklenie' },
  {
    key: 'sta-szklenie-dostawki',
    label: 'Szklenie dostawek/naświetli',
    category: 'STA',
    type: 'szklenie_dostawki',
  },
  { key: 'sta-panel', label: 'Panele dekoracyjne', category: 'STA', type: 'panel' },
  { key: 'sta-wizjer', label: 'Wizjery', category: 'STA', type: 'wizjer' },
  { key: 'sta-okucia', label: 'Okucia', category: 'STA', type: 'okucia' },
  { key: 'sta-pochwyt', label: 'Pochwyty', category: 'STA', type: 'pochwyt' },
  { key: 'sta-oslonki', label: 'Osłonki', category: 'STA', type: 'oslonki' },
  { key: 'sta-samozamykacz', label: 'Samozamykacz', category: 'STA', type: 'samozamykacz' },
  { key: 'sta-okapnik', label: 'Okapnik', category: 'STA', type: 'okapnik' },
  { key: 'sta-zaczep', label: 'Zaczepy', category: 'STA', type: 'zaczep' },

  { key: 'disting-system', label: 'Systemy', category: 'Disting', type: 'system' },
  { key: 'disting-model', label: 'Modele', category: 'Disting', type: 'model' },
  { key: 'disting-kolor', label: 'Kolory', category: 'Disting', type: 'kolor' },
  { key: 'disting-kolor-progu', label: 'Kolory progu', category: 'Disting', type: 'kolor_progu' },
  { key: 'disting-rozmiar', label: 'Rozmiary', category: 'Disting', type: 'rozmiar' },
  { key: 'disting-wysokosc', label: 'Wysokości', category: 'Disting', type: 'wysokosc' },
  { key: 'disting-szklenie', label: 'Szklenie', category: 'Disting', type: 'szklenie' },
  {
    key: 'disting-szklenie-dostawki',
    label: 'Szklenie dostawek/naświetli',
    category: 'Disting',
    type: 'szklenie_dostawki',
  },
  { key: 'disting-panel', label: 'Panele dekoracyjne', category: 'Disting', type: 'panel' },
  { key: 'disting-wizjer', label: 'Wizjery', category: 'Disting', type: 'wizjer' },
  { key: 'disting-okucia', label: 'Okucia', category: 'Disting', type: 'okucia' },
  { key: 'disting-pochwyt', label: 'Pochwyty', category: 'Disting', type: 'pochwyt' },
  { key: 'disting-oslonki', label: 'Osłonki', category: 'Disting', type: 'oslonki' },
  { key: 'disting-samozamykacz', label: 'Samozamykacz', category: 'Disting', type: 'samozamykacz' },
  { key: 'disting-okapnik', label: 'Okapnik', category: 'Disting', type: 'okapnik' },
  { key: 'disting-zaczep', label: 'Zaczepy', category: 'Disting', type: 'zaczep' },

  { key: 'st-system', label: 'Systemy', category: 'ST', type: 'system' },
  { key: 'st-model', label: 'Modele', category: 'ST', type: 'model' },
  { key: 'st-kolor', label: 'Kolory', category: 'ST', type: 'kolor' },
  { key: 'st-kolor-progu', label: 'Kolory progu', category: 'ST', type: 'kolor_progu' },
  { key: 'st-rozmiar', label: 'Rozmiary', category: 'ST', type: 'rozmiar' },
  { key: 'st-wysokosc', label: 'Wysokości', category: 'ST', type: 'wysokosc' },
  { key: 'st-szklenie', label: 'Szklenie', category: 'ST', type: 'szklenie' },
  { key: 'st-wizjer', label: 'Wizjery', category: 'ST', type: 'wizjer' },
  { key: 'st-okucia', label: 'Okucia', category: 'ST', type: 'okucia' },
  { key: 'st-pochwyt', label: 'Pochwyty', category: 'ST', type: 'pochwyt' },
  { key: 'st-prog', label: 'Progi', category: 'ST', type: 'prog' },
  // 1.12 (Dawid #169 / #171): panel dekoracyjny i zaczep jak w STA/Disting (kryteria receptur już są), okapnik
  { key: 'st-panel', label: 'Panele dekoracyjne', category: 'ST', type: 'panel' },
  { key: 'st-zaczep', label: 'Zaczepy', category: 'ST', type: 'zaczep' },
  { key: 'st-okapnik', label: 'Okapnik', category: 'ST', type: 'okapnik' },

  { key: 'tech-system', label: 'Systemy', category: 'Techniczne', type: 'system' },
  { key: 'tech-model', label: 'Modele', category: 'Techniczne', type: 'model' },
  { key: 'tech-kolor', label: 'Kolory', category: 'Techniczne', type: 'kolor' },
  { key: 'tech-kolor-progu', label: 'Kolory progu', category: 'Techniczne', type: 'kolor_progu' },
  { key: 'tech-rozmiar', label: 'Rozmiary', category: 'Techniczne', type: 'rozmiar' },
  { key: 'tech-wysokosc', label: 'Wysokości', category: 'Techniczne', type: 'wysokosc' },
  { key: 'tech-szklenie', label: 'Szklenie', category: 'Techniczne', type: 'szklenie' },
  { key: 'tech-wizjer', label: 'Wizjery', category: 'Techniczne', type: 'wizjer' },
  { key: 'tech-okucia', label: 'Okucia', category: 'Techniczne', type: 'okucia' },
  { key: 'tech-pochwyt', label: 'Pochwyty', category: 'Techniczne', type: 'pochwyt' },
  { key: 'tech-wentylacja', label: 'Wentylacja', category: 'Techniczne', type: 'wentylacja' },

  { key: 'bastion-system', label: 'Systemy', category: 'Bastion', type: 'system' },
  { key: 'bastion-model', label: 'Modele', category: 'Bastion', type: 'model' },
  { key: 'bastion-kolor', label: 'Kolory skrzydła', category: 'Bastion', type: 'kolor' },
  {
    key: 'bastion-kolor-oscieznicy',
    label: 'Kolory ościeżnicy',
    category: 'Bastion',
    type: 'kolor_oscieznicy',
  },
  { key: 'bastion-kolor_progu', label: 'Kolory progu', category: 'Bastion', type: 'kolor_progu' },
  { key: 'bastion-rozmiar', label: 'Rozmiary', category: 'Bastion', type: 'rozmiar' },
  { key: 'bastion-wysokosc', label: 'Wysokości', category: 'Bastion', type: 'wysokosc' },
  { key: 'bastion-szklenie', label: 'Lacobel/Szklenie', category: 'Bastion', type: 'szklenie' },
  { key: 'bastion-wizjer', label: 'Wizjery', category: 'Bastion', type: 'wizjer' },
  { key: 'bastion-okucia', label: 'Okucia', category: 'Bastion', type: 'okucia' },
  { key: 'bastion-oscieznica', label: 'Ościeżnice/Zabudowy', category: 'Bastion', type: 'oscieznica' },
  { key: 'bastion-zakres', label: 'Zakresy ościeżnicy', category: 'Bastion', type: 'zakres' },
  { key: 'bastion-kolekcja', label: 'Kolekcje', category: 'Bastion', type: 'kolekcja' },
  { key: 'bastion-reszta', label: 'Reszta — pozycje', category: 'Bastion', type: 'reszta' },
  { key: 'wewnetrzne-model', label: 'Modele skrzydeł', category: 'Wewnetrzne', type: 'model' },
  { key: 'wewnetrzne-kolor', label: 'Kolory', category: 'Wewnetrzne', type: 'kolor' },
  { key: 'wewnetrzne-rozmiar', label: 'Rozmiary', category: 'Wewnetrzne', type: 'rozmiar' },
  { key: 'wewnetrzne-szyld', label: 'Szyldy klamek', category: 'Wewnetrzne', type: 'szyld' },
  { key: 'wewnetrzne-model-klamki', label: 'Modele klamek', category: 'Wewnetrzne', type: 'model_klamki' },
  { key: 'wewnetrzne-wentylacja', label: 'Wentylacja', category: 'Wewnetrzne', type: 'wentylacja' },
  { key: 'wewnetrzne-kolor-klamki', label: 'Kolory klamek', category: 'Wewnetrzne', type: 'kolor_klamki' },
  { key: 'wewnetrzne-kolor-oslonki', label: 'Kolory osłonek', category: 'Wewnetrzne', type: 'kolor_oslonki' },
  {
    key: 'wewnetrzne-frame-code',
    label: 'Typy ościeżnic regulowanych',
    category: 'Wewnetrzne',
    type: 'frame_code',
  },
]

export const EXCLUSION_FIELD_TO_OPTION_TYPE: Record<string, string> = {
  system: 'system',
  model: 'model',
  wing_color: 'kolor',
  frame_color: 'kolor',
  threshold_color: 'kolor_progu',
  width: 'rozmiar',
  height: 'wysokosc',
  glazing: 'szklenie',
  decorative_panel: 'panel',
  peephole: 'wizjer',
  hardware: 'okucia',
  handle: 'pochwyt',
  electric_strike: 'zaczep',
}

export const EXCLUSION_FIELD_LABELS: Record<string, string> = {
  system: 'System',
  model: 'Model',
  wing_color: 'Kolor skrzydła',
  frame_color: 'Kolor ościeżnicy',
  threshold_color: 'Kolor progu',
  width: 'Szerokość',
  height: 'Wysokość',
  glazing: 'Szklenie',
  decorative_panel: 'Panel dekoracyjny',
  peephole: 'Wizjer',
  hardware: 'Okucia',
  handle: 'Pochwyt',
  electric_strike: 'Zaczep',
}

export const PRODUCTION_DAYS = ['PONIEDZIAŁEK', 'WTOREK', 'ŚRODA', 'CZWARTEK', 'PIĄTEK'] as const

export const STA_DISTING_STAGE_DEFS: StageDef[] = [
  { key: 'e1', header: 'E1', title: 'ETAP 1 - cięcie i frezowanie ościeżnicy' },
  { key: 'e2_1', header: 'E2.1', title: 'ETAP 2.1 - składanie i okuwanie ościeżnicy' },
  { key: 'e2_2', header: 'E2.2', title: 'ETAP 2.2 - składanie i szklenie dostawki/naświetla' },
  { key: 'e3', header: 'E3', title: 'ETAP 3 - frezowanie otworów w skrzydle' },
  { key: 'e4', header: 'E4', title: 'ETAP 4 - okuwanie i szklenie skrzydła' },
  { key: 'e5', header: 'E5', title: 'ETAP 5 - pakowanie' },
]

export const WHAT_COMPLAINED_OPTIONS = [
  'Skrzydło',
  'Ościeżnica',
  'Komplet',
] as const

export const ST_STAGE_DEFS: StageDef[] = [
  { key: 'cnc', header: 'CNC', title: 'CNC' },
  { key: 'osc', header: 'OŚC', title: 'Ościeżnica' },
  { key: 'skr', header: 'SKR', title: 'Skrzydło' },
  { key: 'mon', header: 'MON', title: 'Montaż' },
  { key: 'mag', header: 'MAG', title: 'Magazyn' },
]

export const ST_TITAN_STAGE_DEFS: StageDef[] = [
  { key: 'e1', header: 'E1', title: 'E1 — ościeżnica (jedyny etap ST dla Titana)' },
  { key: 'e2', header: 'E2', title: 'E2 — skrzydło (robione w STA) — nieaktywne w ST' },
  { key: 'e3', header: 'E3', title: 'E3 — okuwanie (Bastion) — nieaktywne w ST' },
  { key: 'e4', header: 'E4', title: 'E4 — montaż/pakowanie (Bastion) — nieaktywne w ST' },
]

export const ST_MIXED_STAGE_DEFS: StageDef[] = [
  { key: 'st_mix_0', header: 'CNC', title: 'CNC (ST) — dla Titana nieaktywne' },
  { key: 'st_mix_1', header: 'OŚC', title: 'OŚC (ST) lub ościeżnica E1 (Titan)' },
  { key: 'st_mix_2', header: 'SKR', title: 'SKR (ST) — dla Titana nieaktywne (skrzydło robi STA)' },
  { key: 'st_mix_3', header: 'MON', title: 'MON (ST) — dla Titana nieaktywne (montaż na Bastionie)' },
  { key: 'st_mix_4', header: 'MAG', title: 'Magazyn (ST) — dla Titana nieaktywne' },
]

export const BASTION_STAGE_DEFS: StageDef[] = [
  { key: 'cnc', header: 'CNC', title: 'CNC' },
  { key: 'okleinowanie_skrzydla', header: 'OKL. SKR.', title: 'OKLEINOWANIE SKRZYDŁA' },
  { key: 'okuwanie_skrzydla', header: 'OKU. SKR.', title: 'OKUWANIE SKRZYDŁA' },
  { key: 'oscieznica_cnc', header: 'OŚĆ CNC', title: 'OŚCIEŻNICA CNC (FREZOWANIE)' },
  {
    key: 'oscieznica_skrecanie',
    header: 'OŚĆ SKR.',
    title: 'OŚCIEŻNICA (SKRĘCANIE I OKUWANIE)',
  },
  { key: 'magazyn_kontrola', header: 'MAG. KTR.', title: 'MAGAZYN, KONTROLA ODBIORCZA' },
  { key: 'stolarnia', header: 'STOL.', title: 'STOLARNIA (ZABUDOWY, PROGI, OPASKI ITP.)' },
  { key: 'magazyn_regulowana', header: 'MAG. REG.', title: 'MAGAZYN REGULOWANE' },
  {
    key: 'regulowana_do_zlozenia',
    header: 'REG. DO ZŁ.',
    title: 'REGULOWANA DO ZŁOŻENIA',
  },
]

// Titan w Bastionie: skrzydło (ze STA) okuwane, montowane z ościeżnicą (z ST), pakowane.
export const BASTION_TITAN_STAGE_DEFS: StageDef[] = [
  { key: 'tit_oku', header: 'OKU', title: 'Okuwanie skrzydła (Titan)' },
  { key: 'tit_mon', header: 'MONT', title: 'Montaż drzwi (skrzydło + ościeżnica)' },
  { key: 'tit_pak', header: 'PAK', title: 'Pakowanie' },
]

export const STA_DISTING_PLUS_MIRROR_KEYS = ['dist_e1', 'dist_e2_1', 'dist_e2_2', 'dist_e5'] as const
export const DISTING_PLUS_MIRROR_KEYS = ['sta_e3', 'sta_e4'] as const

export const INITIAL_FORM_DATA: NewOrderFormData = {
  order_number: '',
  category: 'STA',
  company: '',
  order_date: '',
  production_day: 'PONIEDZIAŁEK',
  quantity: 1,
  sequence: '',
  system: 'NORMAL',
  model: '',
  wing_color: '',
  frame_color: '',
  threshold_color: '',
  width: '',
  direction: '',
  opening: '',
  height: '',
  glazing: '',
  hardware: '',
  notes: '',
  entered_by: '',
}

export const INITIAL_CONTRACTOR_FORM: ContractorFormData = {
  name: '',
  city: '',
  route_day: 'PONIEDZIAŁEK',
  production_day: 'PONIEDZIAŁEK',
}

export const INITIAL_STA_ORDER_FORM: StaOrderFormData = {
  order_number: '',
  category: 'STA',
  company: '',
  production_day: 'PONIEDZIAŁEK',
  system: '',
  model: '',
  wing_color: '',
  frame_color: '',
  threshold_color: '',
  width: '',
  direction: '',
  height: '',
  opening: '',
  glazing: '',
  decorative_panel: '',
  top_light_w_mm: '',
  top_light_h_mm: '',
  top_light_glazing: '',
  side_panel_a_w_mm: '',
  side_panel_b_w_mm: '',
  side_panel_h_mm: '',
  side_panel_a_glazing: '',
  side_panel_b_glazing: '',
  extension: '',
  extension_qtys: { a: {}, b: {}, top: {} },
  peephole: '',
  hardware: '',
  handle: '',
  oslonki: '',
  samozamykacz: '',
  okapnik: '',
  zaczep: '',
  intarsja: '',
  stage1: '',
  stage2_1: '',
  stage2_2: '',
  stage3: '',
  stage4: '',
  stage5: '',
  quantity: 1,
  notes: '',
  client_order_number: '',
  wykonawca: '',
  podwalina: '',
}

export const INITIAL_ST_ORDER_FORM: StOrderFormData = {
  order_number: '',
  category: 'ST',
  company: '',
  production_day: 'PONIEDZIAŁEK',
  system: '',
  model: '',
  wing_color: '',
  threshold_color: '',
  width: '',
  direction: '',
  height: '',
  opening: '',
  glazing: '',
  peephole: '',
  hardware: '',
  extension: '',
  handle: '',
  quantity: 1,
  notes: '',
  client_order_number: '',
  sta_ref: '',
}

export const INITIAL_TECHNICZNE_ORDER_FORM: TechniczneOrderFormData = {
  order_number: '',
  category: 'Techniczne',
  company: '',
  production_day: 'PONIEDZIAŁEK',
  system: '',
  model: '',
  wing_color: '',
  threshold_color: '',
  width: '',
  direction: '',
  height: '',
  opening: '',
  glazing: '',
  peephole: '',
  hardware: '',
  handle: '',
  wentylacja: '',
  quantity: 1,
  notes: '',
  client_order_number: '',
}

export const INITIAL_BASTION_ORDER_FORM: BastionOrderFormData = {
  order_number: '',
  category: 'Bastion',
  company: '',
  production_day: 'PONIEDZIAŁEK',
  system: '',
  model: '',
  wing_color: '',
  frame_color: '',
  threshold_color: '',
  width: '',
  direction: '',
  height: '',
  opening: '',
  glazing: '',
  peephole: '',
  hardware: '',
  quantity: 1,
  notes: '',
  notes_2: '',
  client_order_number: '',
  collection: '',
  frame_type: '',
  intarsja: '',
  frame_range: '',
  side_panel_k_w: '',
  side_panel_p_w: '',
  side_panel_h: '',
  top_panel_w: '',
  top_panel_h: '',
  sales_changes: '',
  rush_date: '',
  day_of_week: '',
  is_promo: false,
  is_production_rush: false,
  production_priority: '',
  label_qty: 0,
}

export const PURCHASE_ORDER_STATUS_LABELS: Record<string, string> = {
  draft: 'Szkic',
  sent: 'Wysłane',
  partial: 'Częściowe',
  completed: 'Zakończone',
  cancelled: 'Anulowane',
}

export const PURCHASE_ORDER_ITEM_STATUS_LABELS: Record<string, string> = {
  pending: 'Oczekuje',
  partial: 'Częściowa',
  completed: 'Zrealizowana',
  cancelled: 'Anulowana',
}

// ── ALUMINIUM ────────────────────────────────────────────────────────
// Etapy per POZYCJA (konstrukcja) LP — kolejność liniowa (każdy wymaga poprzedniego)
export const ALU_CATEGORY = 'Aluminium' as const
// Kolejność i nazwy ZGODNE Z ZKP AS 75EI (zał. 6.25 / instrukcje stanowiskowe,
// decyzja Tymka 4.11.2026): IS-01 cięcie → IS-03 łączenie/składanie → IS-04 okucia
// → IS-05 szklenie → pakowanie. Lustro w bazie: alu_stage_keys() / alu_stage_name()
// (migrate/alu_etapy_zkp.sql). Dla zlecenia ZKP sztukę może oznaczyć tylko osoba
// z aktywnym uprawnieniem do operacji w matrycy 6.27 (ALU_STAGE_ZKP_OPERATION).
export const ALU_STAGE_DEFS: StageDef[] = [
  { key: 'ciecie', header: 'CIĘCIE', title: 'IS-01 Cięcie i obróbka profili (CNC, piła)' },
  { key: 'skladanie', header: 'SKŁAD', title: 'IS-03 Łączenie profili, uszczelki, narożniki (składanie)' },
  { key: 'okuwanie', header: 'OKUCIA', title: 'IS-04 Okucia' },
  { key: 'szklenie', header: 'SZKL', title: 'IS-05 Szklenie / wypełnienia' },
  { key: 'pakowanie', header: 'PAK', title: 'Pakowanie (ZKP: po kontroli odbiorczej 6.17.5)' },
]
/** Operacja z matrycy kompetencji 6.27 dla etapu produkcji aluminium (null = poza matrycą). */
export const ALU_STAGE_ZKP_OPERATION: Record<string, 'IS-01' | 'IS-03' | 'IS-04' | 'IS-05' | null> = {
  ciecie: 'IS-01',
  skladanie: 'IS-03',
  okuwanie: 'IS-04',
  szklenie: 'IS-05',
  pakowanie: null,
}
export const ALU_REALIZACJA_LABELS: Record<string, string> = { wysylka: 'Wysyłka', montaz: 'Montaż' }

export const ALU_CONSTRUCTION_LABELS: Record<string, string> = {
  drzwi: 'Drzwi',
  okno: 'Okno',
  scianka: 'Ścianka',
  inne: 'Inne',
}
/** Storage bucket na PDF-y zleceń (LP, lista cięcia) — prywatny, URL podpisany */
export const ORDER_DOCUMENTS_BUCKET = 'order-documents'
