// Audyt UX etap 6 (12.12, makieta Statystyki → Audyt): wpis audytu opisany po ludzku — „Zmiana · Zlecenie 4405
// (PO DRZWI): data wydania, etapy” zamiast tabeli technicznej; okresy, plakietki aktywnych filtrów i link do zlecenia.
import type { AuditLogRow } from '../types'
import type { AuditQueryFilters } from '../hooks/useAudit'

// Polskie nazwy tabel i operacji (w bazie i w zapytaniu zostają nazwy techniczne)
export const NAZWY_TABEL: Record<string, string> = {
  orders: 'Zlecenia',
  config_options: 'Opcje konfiguracji',
  config_exclusions: 'Wykluczenia konfiguracji',
  profiles: 'Użytkownicy',
  stock_reservations: 'Rezerwacje',
  warehouse_components: 'Komponenty',
  warehouse_movements: 'Ruchy magazynowe',
  warehouse_recipes: 'Receptury',
  warehouse_recipe_components: 'Składniki receptur',
  warehouse_recipe_criteria: 'Warunki receptur',
  warehouse_stock: 'Stany magazynowe',
  warehouse_assignment: 'Przypisania magazynów',
  worker_stages: 'Etapy pracowników',
  purchase_orders: 'Zamówienia u dostawców (ZD)',
  order_lead_time_rules: 'Reguły terminów',
  label_templates: 'Szablony etykiet',
  bastion_rules: 'Reguły Bastion',
  dimension_map: 'Mapa wymiarów',
  complaints: 'Reklamacje',
  inventory_sessions: 'Inwentaryzacje',
  damage_reports: 'Zgłoszenia uszkodzeń',
}
export const nazwaTabeli = (t: string | null | undefined): string => (t ? NAZWY_TABEL[t] ?? t : '—')

export const NAZWY_OPERACJI: Record<string, string> = { INSERT: 'Dodanie', UPDATE: 'Zmiana', DELETE: 'Usunięcie' }
export const nazwaOperacji = (op: string): string => NAZWY_OPERACJI[op] ?? op

// Najczęstsze pola (zlecenia, reklamacje, magazyn) — reszta zostaje nazwą techniczną
export const NAZWY_POL: Record<string, string> = {
  order_number: 'numer zlecenia',
  company: 'firma',
  model: 'model',
  system: 'system',
  quantity: 'ilość',
  order_date: 'data zamówienia',
  release_date: 'data wydania',
  production_day: 'dzień produkcji',
  production_stages: 'etapy',
  extra_fields: 'dane dodatkowe',
  stock_status: 'braki materiału',
  stock_issues: 'lista braków',
  notes: 'uwagi',
  info: 'informacje',
  wing_color: 'kolor skrzydła',
  frame_color: 'kolor ościeżnicy',
  threshold_color: 'kolor progu',
  width: 'szerokość',
  height: 'wysokość',
  direction: 'kierunek',
  opening: 'otwieranie',
  glazing: 'szklenie',
  handle: 'pochwyt',
  hardware: 'okucia',
  peephole: 'wizjer',
  electric_strike: 'elektrozaczep',
  decorative_panel: 'panel dekoracyjny',
  top_light: 'naświetle',
  side_panel: 'dostawka',
  client_order_number: 'nr zamówienia klienta',
  is_rush: 'pilne',
  category: 'kategoria',
  complaint_number: 'numer reklamacji',
  complaint_date: 'data reklamacji',
  reason: 'powód',
  status: 'status',
  name: 'nazwa',
  code: 'kod',
  min_stock_level: 'minimum magazynowe',
  reserved_quantity: 'zarezerwowane',
  available_quantity: 'dostępne',
  movement_type: 'rodzaj ruchu',
  role: 'rola',
  full_name: 'imię i nazwisko',
  initials: 'inicjały',
  is_active: 'aktywny',
  expected_delivery_date: 'planowana dostawa',
}
export const nazwaPola = (p: string): string => NAZWY_POL[p] ?? p

/** Pola techniczne pomijane w opisie zmiany (są w szczegółach) */
const POLA_TECHNICZNE = new Set(['updated_at', 'created_at', 'id'])

const tekst = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim())

/** Czego dotyczy wpis — „Zlecenie 4405 (PO DRZWI)”, „Reklamacja R/12”, „Komponent Szyba 12 LUSTRO”… */
export function obiektWpisu(r: Pick<AuditLogRow, 'table_name' | 'record_id' | 'new_data' | 'old_data'>): string {
  const d = { ...(r.old_data ?? {}), ...(r.new_data ?? {}) } as Record<string, unknown>
  const id = r.record_id ? ` #${r.record_id}` : ''
  switch (r.table_name) {
    case 'orders': {
      const nr = tekst(d.order_number)
      const firma = tekst(d.company)
      return `Zlecenie ${nr || r.record_id || '?'}${firma ? ` (${firma})` : ''}`
    }
    case 'complaints':
      return `Reklamacja ${tekst(d.complaint_number) || r.record_id || '?'}${tekst(d.company) ? ` (${tekst(d.company)})` : ''}`
    case 'stock_reservations':
      return d.order_id != null ? `Rezerwacje zlecenia #${tekst(d.order_id)}` : `Rezerwacja${id}`
    case 'warehouse_movements':
      return `Ruch magazynowy${tekst(d.order_number) ? ` · zlecenie ${tekst(d.order_number)}` : id}`
    case 'warehouse_components':
      return `Komponent ${tekst(d.name) || tekst(d.code) || r.record_id || '?'}`
    case 'warehouse_recipes':
      return `Receptura ${tekst(d.name) || tekst(d.model) || r.record_id || '?'}`
    case 'purchase_orders':
      return `ZD ${tekst(d.zd_number) || r.record_id || '?'}`
    case 'profiles':
      return `Użytkownik ${tekst(d.full_name) || tekst(d.initials) || '?'}`
    case 'config_options':
      return `Opcja ${tekst(d.type)}: ${tekst(d.value) || '?'}`
    default:
      return `${nazwaTabeli(r.table_name)}${id}`
  }
}

/** Zmienione pola po polsku, bez technicznych; „i 3 więcej” przy długiej liście */
export function zmienionePola(fields: string[] | null | undefined, max = 4): string {
  const f = (fields ?? []).filter((p) => !POLA_TECHNICZNE.has(p)).map(nazwaPola)
  if (!f.length) return ''
  return f.length <= max ? f.join(', ') : `${f.slice(0, max).join(', ')} i ${f.length - max} więcej`
}

/** Jedna linia listy: „Zlecenie 4405 (PO DRZWI): data wydania, etapy” */
export function opisWpisu(r: AuditLogRow): string {
  const obiekt = obiektWpisu(r)
  if (r.operation !== 'UPDATE') return obiekt
  const pola = zmienionePola(r.changed_fields)
  return pola ? `${obiekt}: ${pola}` : obiekt
}

/** Id zlecenia, które można otworzyć z wpisu (zlecenie, reklamacja / rezerwacja / ruch ze wskazaniem zlecenia) */
export function zlecenieWpisu(r: Pick<AuditLogRow, 'table_name' | 'record_id' | 'new_data' | 'old_data' | 'operation'>): number | null {
  const d = { ...(r.old_data ?? {}), ...(r.new_data ?? {}) } as Record<string, unknown>
  const liczba = (v: unknown) => {
    const n = Number(v)
    return Number.isInteger(n) && n > 0 ? n : null
  }
  if (r.table_name === 'orders') return r.operation === 'DELETE' ? null : liczba(r.record_id)
  return liczba(d.order_id)
}

// ── okres ──
export const OKRESY_AUDYTU = [
  { id: 'dzis', label: 'Dziś' },
  { id: '7', label: '7 dni' },
  { id: '30', label: '30 dni' },
  { id: 'wszystko', label: 'Wszystko' },
  { id: 'zakres', label: 'Zakres…' },
] as const
export type OkresAudytu = (typeof OKRESY_AUDYTU)[number]['id']

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Daty filtra dla okresu (oba dni włącznie); „Wszystko” = bez dat, „Zakres” = bez zmian (ustawia użytkownik) */
export function datyOkresu(okres: OkresAudytu, dzis = new Date()): Pick<AuditQueryFilters, 'dateFrom' | 'dateTo'> | null {
  const d = new Date(dzis.getFullYear(), dzis.getMonth(), dzis.getDate())
  const minus = (n: number) => {
    const x = new Date(d)
    x.setDate(x.getDate() - n)
    return iso(x)
  }
  if (okres === 'dzis') return { dateFrom: iso(d), dateTo: iso(d) }
  if (okres === '7') return { dateFrom: minus(6), dateTo: iso(d) }
  if (okres === '30') return { dateFrom: minus(29), dateTo: iso(d) }
  if (okres === 'wszystko') return { dateFrom: undefined, dateTo: undefined }
  return null
}

/** Który okres pasuje do dat filtra (po wczytaniu filtrów) */
export function okresZDat(f: Pick<AuditQueryFilters, 'dateFrom' | 'dateTo'>, dzis = new Date()): OkresAudytu {
  if (!f.dateFrom && !f.dateTo) return 'wszystko'
  for (const o of ['dzis', '7', '30'] as const) {
    const z = datyOkresu(o, dzis)
    if (z && z.dateFrom === f.dateFrom && z.dateTo === f.dateTo) return o
  }
  return 'zakres'
}

// ── plakietki aktywnych filtrów ──
export type PlakietkaFiltra = { klucz: 'table' | 'operation' | 'userId' | 'searchQuery' | 'daty' | 'showSystem'; tekst: string }

const fmtData = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  return m ? `${m[3]}.${m[2]}` : s
}

export function plakietkiFiltrow(f: AuditQueryFilters, nazwaUzytkownika: (id: string) => string, dzis = new Date()): PlakietkaFiltra[] {
  const out: PlakietkaFiltra[] = []
  if (f.table) out.push({ klucz: 'table', tekst: `Dotyczy: ${nazwaTabeli(f.table)}` })
  if (f.operation) out.push({ klucz: 'operation', tekst: `Co: ${nazwaOperacji(f.operation)}` })
  if (f.userId) out.push({ klucz: 'userId', tekst: `Kto: ${nazwaUzytkownika(f.userId)}` })
  if (f.searchQuery) out.push({ klucz: 'searchQuery', tekst: `Szukaj: „${f.searchQuery}”` })
  const okres = okresZDat(f, dzis)
  if (okres !== 'wszystko') {
    const nazwa = OKRESY_AUDYTU.find((o) => o.id === okres)?.label
    const tekstOkresu =
      okres === 'zakres'
        ? `${f.dateFrom ? fmtData(f.dateFrom) : '…'} – ${f.dateTo ? fmtData(f.dateTo) : '…'}`
        : nazwa ?? ''
    out.push({ klucz: 'daty', tekst: `Okres: ${tekstOkresu}` })
  }
  if (f.showSystem) out.push({ klucz: 'showSystem', tekst: 'Z wpisami systemowymi' })
  return out
}
