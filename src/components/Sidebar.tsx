import { useState, useMemo, useEffect } from 'react'
import {
  User,
  DoorOpen,
  Factory,
  Package,
  Settings,
  ChevronRight,
  ChevronLeft,
  LayoutDashboard,
  HelpCircle,
  MessageSquare,
  BarChart3,
  Contact,
  Truck,
  Pin,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { CATEGORY_LABELS } from '../constants'
import { moznaUstawicNaStart } from '../lib/ekranStartowy'
import { can } from '../lib/permissions'

type TabGroupDef =
  | { type: 'standalone'; tab: string; Icon: LucideIcon; label: string }
  | { type: 'group'; id: string; label: string; Icon: LucideIcon; tabs: readonly string[] }

/**
 * Menu boczne (porządki, beta.86). Zasady:
 *  - grupa = jedno pytanie użytkownika: „co mam zrobić" (Zlecenia, Produkcja, Logistyka, Magazyn),
 *    „co chcę wiedzieć" (Analizy), „jak to ustawić" (Ustawienia);
 *  - każda rzecz w dokładnie jednym miejscu;
 *  - plakietka tylko tam, gdzie ktoś ma zadziałać, i liczy wyłącznie to, co wymaga decyzji.
 * Widoczność pozycji per rola decyduje tabsForUserDepartment (utils.ts) — tu tylko układ.
 */
/** Pozycje menu, które nie są zakładkami TABS, tylko skrótami (App przekierowuje — np. Szkło → STA/Disting › Naświetla) */
export const MENU_SHORTCUTS: readonly string[] = ['Szkło']

export const TAB_GROUPS: TabGroupDef[] = [
  { type: 'standalone', tab: 'Pulpit', Icon: LayoutDashboard, label: 'Pulpit' },
  { type: 'standalone', tab: 'Moje stanowisko', Icon: User, label: 'Moje stanowisko' },
  {
    type: 'group',
    id: 'orders',
    // 11.12 (audyt UX, słownik): „Zlecenia”, nie „Zamówienia” — zamówienia to towar od dostawców (Zamawianie)
    label: 'Zlecenia',
    Icon: DoorOpen,
    tabs: ['STA', 'Disting', 'ST', 'Techniczne', 'Bastion', 'DrzwiWewnetrzne', 'Aluminium', 'Weryfikacja', 'Archiwum'],
  },
  {
    type: 'group',
    id: 'production',
    label: 'Produkcja',
    Icon: Factory,
    tabs: ['Plan', 'Hala', 'Etykiety', 'ZKP'],
  },
  {
    // 11.12 (audyt UX, etap 3): wysyłka i kurier to nie produkcja — osobna grupa jak w makiecie
    type: 'group',
    id: 'logistics',
    label: 'Logistyka',
    Icon: Truck,
    tabs: ['Wysyłka', 'Wysyłki'],
  },
  {
    type: 'group',
    id: 'warehouse',
    label: 'Magazyn',
    Icon: Package,
    // „Szkło” — skrót do listy szyb (STA/Disting → Naświetla); 11.12 z Produkcji do Magazynu (sesja magazynu)
    tabs: ['Stany', 'Szkło', 'Komponenty', 'Dokumenty', 'Zamawianie', 'Inwentaryzacja'],
  },
  {
    type: 'group',
    id: 'analytics',
    label: 'Analizy',
    Icon: BarChart3,
    tabs: ['Statystyki', 'Audyt'],
  },
  {
    type: 'group',
    id: 'settings',
    label: 'Ustawienia',
    Icon: Settings,
    tabs: ['Konfiguracja', 'Kontrahenci', 'Użytkownicy', 'Integracje'],
  },
  // CRM Po Drzwi: pozycja istnieje tylko dla osób z rpc current_user_has_crm() = true
  // (visibleTabs); dla reszty nie ma jej w ogóle — nie „szara”, nie „brak uprawnień”
  { type: 'standalone', tab: 'CRM', Icon: Contact, label: 'CRM Po Drzwi' },
]

/** Pozycje na dole menu (pomoc i uwagi o programie) — nie są pracą, więc nie mieszają się z grupami */
export const STOPKA: { tab: string; label: string; Icon: LucideIcon }[] = [
  { tab: 'Pomoc', label: 'Pomoc', Icon: HelpCircle },
  { tab: 'Zgłoszenia', label: 'Zgłoszenia', Icon: MessageSquare },
]

/** Kolejność grup zależy od roli: najpierw to, od czego dana osoba zaczyna pracę (audyt UX, etap 3). */
const KOLEJNOSC_MAGAZYN = ['Pulpit', 'Moje stanowisko', 'warehouse', 'logistics', 'orders', 'production', 'analytics', 'settings', 'CRM']

const kluczGrupy = (g: TabGroupDef) => (g.type === 'group' ? g.id : g.tab)

/**
 * Układ menu dla roli.
 * 11.12 (Paczka 4, U12/U78): „Szkło” w Magazynie tylko dla ról z ruchami magazynowymi — reszta ma je
 * w Produkcji (biuro i handlowiec nie mają innych pozycji Magazynu). Obsługa klienta z CRM ma CRM
 * na górze, przed Zleceniami (od niego zaczyna dzień).
 */
export function grupyDlaRoli(role: string | null | undefined, opts?: { maCrm?: boolean }): TabGroupDef[] {
  const r = String(role ?? '')
  let grupy = TAB_GROUPS
  if (!can(r, 'warehouse.movements')) {
    grupy = grupy.map((g) => {
      if (g.type !== 'group') return g
      if (g.id === 'warehouse') return { ...g, tabs: g.tabs.filter((t) => t !== 'Szkło') }
      if (g.id === 'production') return { ...g, tabs: [...g.tabs, 'Szkło'] }
      return g
    })
  }
  if (opts?.maCrm && r === 'obsluga_klienta') {
    const crm = grupy.filter((g) => kluczGrupy(g) === 'CRM')
    const reszta = grupy.filter((g) => kluczGrupy(g) !== 'CRM')
    const i = reszta.findIndex((g) => kluczGrupy(g) === 'orders')
    return i < 0 ? grupy : [...reszta.slice(0, i), ...crm, ...reszta.slice(i)]
  }
  if (r !== 'magazynier' && r !== 'kierownik_magazynu') return grupy
  const poz = (g: TabGroupDef) => {
    const i = KOLEJNOSC_MAGAZYN.indexOf(kluczGrupy(g))
    return i < 0 ? KOLEJNOSC_MAGAZYN.length : i
  }
  return [...grupy].sort((a, b) => poz(a) - poz(b))
}

/** Powyżej tylu pozycji menu działa jak akordeon: otwarta tylko grupa z bieżącym ekranem */
const PROG_AKORDEONU = 22

/** Etykiety pozycji, gdy nazwa zakładki (klucz) różni się od tego, co ma widzieć człowiek */
const TAB_LABELS: Record<string, string> = {
  ...CATEGORY_LABELS,
  // #108 (Łukasz): „Archiwum” kojarzy się z końcem gwarancji; to zamówienia zakończone.
  // Id zakładki zostaje 'Archiwum' (uprawnienia, nawigacja z lupki).
  Archiwum: 'Zakończone',
  Etykiety: 'Etykiety i druk',
  Plan: 'Plan produkcji',
  Hala: 'Hala — kolejki i obsada',
  ZKP: 'ZKP AS 75EI',
  Wysyłki: 'Wysyłki kurierem',
  Dokumenty: 'Dokumenty PZ / MM',
}

/** Pozycje zaczynające nową sekcję w grupie (cienka linia nad nimi) */
const SECTION_START = new Set(['Weryfikacja'])

type Props = {
  visibleTabs: string[]
  activeTab: string
  onChange: (tab: string) => void
  /** Weryfikacja: duble + brak numeru klienta + błędy ERP — rzeczy do decyzji */
  reviewCount?: number
  /** Zamawianie: alerty braków */
  warehouseAlertsCount?: number
  /** Wysyłka: zlecenia po terminie */
  overdueCount?: number
  /** rola — kolejność grup (magazyn zaczyna od Magazynu) */
  role?: string | null
  /** dostęp do CRM — obsługa klienta ma CRM na górze menu */
  maCrm?: boolean
  /** ekran, od którego program startuje (własny albo domyślny dla roli) */
  startTab?: string | null
  /** czy startTab to własny wybór (a nie domyślny dla roli) */
  startWlasny?: boolean
  /** ustaw bieżący ekran jako startowy; null = wróć do domyślnego */
  onSetStart?: (tab: string | null) => void
}

const SIDEBAR_COLLAPSED_KEY = 'sidebar-collapsed'

export default function Sidebar({
  visibleTabs, activeTab, onChange, reviewCount = 0, warehouseAlertsCount = 0, overdueCount = 0,
  role, maCrm = false, startTab, startWlasny = false, onSetStart,
}: Props) {
  const visible = useMemo(() => new Set(visibleTabs), [visibleTabs])
  const grupy = useMemo(() => grupyDlaRoli(role, { maCrm }), [role, maCrm])
  const akordeon = useMemo(
    () => grupy.reduce((n, g) => n + (g.type === 'group' ? g.tabs.filter((t) => visible.has(t)).length : 0), 0) > PROG_AKORDEONU,
    [grupy, visible],
  )

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1' } catch { return false }
  })
  useEffect(() => {
    try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0') } catch { /* ignore */ }
  }, [collapsed])

  const activeGroupId = useMemo(() => {
    for (const group of grupy) {
      if (group.type === 'group' && (group.tabs as readonly string[]).includes(activeTab)) {
        return group.id
      }
    }
    return null
  }, [activeTab, grupy])

  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => {
    const initial = new Set<string>()
    if (activeGroupId) initial.add(activeGroupId)
    return initial
  })

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => {
      if (akordeon) return prev.has(id) ? new Set<string>() : new Set([id])
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // Grupa z bieżącym ekranem rozwija się sama; przy długim menu (właściciel, admin) pozostałe się zwijają
  useEffect(() => {
    if (!activeGroupId) return
    setExpandedGroups((prev) => {
      if (akordeon) return prev.size === 1 && prev.has(activeGroupId) ? prev : new Set([activeGroupId])
      if (prev.has(activeGroupId)) return prev
      return new Set([...prev, activeGroupId])
    })
  }, [activeGroupId, akordeon])

  const badgeFor = (tab: string): { value: number; alert: boolean } | null => {
    if (tab === 'Weryfikacja' && reviewCount > 0) return { value: reviewCount, alert: false }
    if (tab === 'Wysyłka' && overdueCount > 0) return { value: overdueCount, alert: true }
    if (tab === 'Zamawianie' && warehouseAlertsCount > 0) return { value: warehouseAlertsCount, alert: true }
    return null
  }

  return (
    <aside className={`app-sidebar ${collapsed ? 'app-sidebar--collapsed' : ''}`}>
      {/* Logo + przycisk zwijania */}
      <div className="sidebar-logo">
        {!collapsed && (
          <div className="sidebar-logo-text">
            <span className="sidebar-logo-name">KR Center</span>
            <span className="sidebar-logo-sub">Manager Produkcji</span>
          </div>
        )}
        <button
          type="button"
          className="sidebar-collapse-btn"
          onClick={() => setCollapsed((v) => !v)}
          title={collapsed ? 'Rozwiń panel' : 'Zwiń panel'}
          aria-label={collapsed ? 'Rozwiń panel' : 'Zwiń panel'}
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
      </div>

      {/* Nav */}
      <nav className="sidebar-nav" style={{ flex: 1 }}>
        {grupy.map((entry) => {
          if (entry.type === 'standalone') {
            if (!visible.has(entry.tab)) return null
            const Icon = entry.Icon
            return (
              <button
                key={entry.tab}
                type="button"
                className={`sidebar-item ${activeTab === entry.tab ? 'sidebar-item--active' : ''}`}
                onClick={() => onChange(entry.tab)}
                title={collapsed ? entry.label : undefined}
              >
                <Icon size={15} className="sidebar-item-icon" />
                <span className="sidebar-item-text">{entry.label}</span>
              </button>
            )
          }

          const groupTabs = (entry.tabs as readonly string[]).filter((t) => visible.has(t))
          if (groupTabs.length === 0) return null

          const isGroupActive = groupTabs.includes(activeTab)
          const isExpanded = expandedGroups.has(entry.id)
          const GroupIcon = entry.Icon
          // zwinięta grupa: suma plakietek jej pozycji, żeby alert nie znikał z oczu
          // w zwiniętym menu dzieci nie widać, nawet gdy grupa „rozwinięta” — wtedy też kropka (zwiad 21.11)
          const groupBadge = isExpanded && !collapsed
            ? 0
            : groupTabs.reduce((sum, t) => sum + (badgeFor(t)?.value ?? 0), 0)

          return (
            <div key={entry.id} className="sidebar-group">
              <button
                type="button"
                className={`sidebar-group-header ${isGroupActive ? 'sidebar-group-header--active' : ''}`}
                onClick={() => {
                  if (collapsed) {
                    // w trybie zwiniętym: rozwiń panel i otwórz tę grupę
                    setCollapsed(false)
                    setExpandedGroups(new Set([entry.id]))
                  } else {
                    toggleGroup(entry.id)
                  }
                }}
                title={collapsed ? (groupBadge > 0 ? `${entry.label} — ${groupBadge}` : entry.label) : undefined}
              >
                <GroupIcon size={15} className="sidebar-item-icon" />
                <span className="sidebar-group-label">{entry.label}</span>
                {groupBadge > 0 && (
                  <span className="sidebar-badge sidebar-badge--alert">{groupBadge}</span>
                )}
                <ChevronRight
                  size={13}
                  className={`sidebar-group-arrow ${isExpanded ? 'sidebar-group-arrow--open' : ''}`}
                />
              </button>

              {!collapsed && isExpanded && (
                <div className="sidebar-group-items">
                  {groupTabs.map((t) => {
                    const badge = badgeFor(t)
                    return (
                      <button
                        key={t}
                        type="button"
                        className={`sidebar-item sidebar-item--child ${t === activeTab ? 'sidebar-item--active' : ''} ${SECTION_START.has(t) ? 'sidebar-item--section-start' : ''}`}
                        onClick={() => onChange(t)}
                      >
                        <span>{TAB_LABELS[t] ?? t}</span>
                        {badge && (
                          <span className={`sidebar-badge ${badge.alert ? 'sidebar-badge--alert' : ''}`}>{badge.value}</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </nav>

      {/* Stopka: pomoc, zgłoszenia, ekran startowy */}
      <div className="sidebar-stopka">
        {STOPKA.filter((s) => visible.has(s.tab)).map(({ tab, label, Icon }) => (
          <button
            key={tab}
            type="button"
            className={`sidebar-item sidebar-item--stopka ${activeTab === tab ? 'sidebar-item--active' : ''}`}
            onClick={() => onChange(tab)}
            title={collapsed ? label : undefined}
          >
            <Icon size={14} className="sidebar-item-icon" />
            <span className="sidebar-item-text">{label}</span>
          </button>
        ))}
        {onSetStart && !collapsed && (
          activeTab === startTab ? (
            <div className="sidebar-start" title="Ten ekran otwiera się po zalogowaniu">
              <Pin size={12} aria-hidden="true" />
              <span>Ekran startowy</span>
              {startWlasny && (
                <button type="button" className="sidebar-start-link" onClick={() => onSetStart(null)} title="Wróć do ekranu startowego ustawionego dla Twojej roli">
                  przywróć domyślny
                </button>
              )}
            </div>
          ) : moznaUstawicNaStart(activeTab) && visible.has(activeTab) ? (
            <button type="button" className="sidebar-start sidebar-start--ustaw" onClick={() => onSetStart(activeTab)} title="Po zalogowaniu program otworzy się na tym ekranie (na tym komputerze)">
              <Pin size={12} aria-hidden="true" />
              <span>Zaczynaj od tego ekranu</span>
            </button>
          ) : null
        )}
      </div>

      {/* Wersja */}
      <div className="sidebar-version">v{__APP_VERSION__}</div>
    </aside>
  )
}
