import { describe, expect, it } from 'vitest'
import { MENU_SHORTCUTS, STOPKA, TAB_GROUPS, grupyDlaRoli } from '../components/Sidebar'
import { TABS, WAREHOUSE_SUB_TABS, WAREHOUSE_TABS, WAREHOUSE_TAB_SUBTABS } from '../constants'
import { tabsForUserDepartment } from '../utils'

// Porządki menu (beta.86): każda rzecz w dokładnie jednym miejscu.

function menuTabs(): string[] {
  const out: string[] = []
  for (const g of TAB_GROUPS) {
    if (g.type === 'standalone') out.push(g.tab)
    else out.push(...g.tabs)
  }
  out.push(...STOPKA.map((s) => s.tab))
  return out
}

describe('menu boczne — układ', () => {
  it('każda zakładka z TABS ma dokładnie jedno miejsce w Sidebarze', () => {
    const inMenu = menuTabs()
    for (const t of TABS) {
      expect(inMenu.filter((x) => x === t), `zakładka ${t}`).toHaveLength(1)
    }
  })

  it('Sidebar nie zna zakładek spoza TABS (np. starego „Magazyn" / „Klucze API")', () => {
    for (const t of menuTabs()) {
      if (MENU_SHORTCUTS.includes(t)) continue // skrót (np. Szkło → STA › Naświetla), nie zakładka
      expect(TABS as readonly string[], `pozycja menu ${t}`).toContain(t)
    }
  })

  it('grupy trzymają się zasady „jedno pytanie użytkownika"', () => {
    const byId = Object.fromEntries(
      TAB_GROUPS.filter((g) => g.type === 'group').map((g) => [g.type === 'group' ? g.id : '', g.type === 'group' ? [...g.tabs] : []]),
    )
    expect(byId.orders).toEqual(['STA', 'Disting', 'ST', 'Techniczne', 'Bastion', 'DrzwiWewnetrzne', 'Aluminium', 'Weryfikacja', 'Archiwum'])
    // 11.12 (audyt UX, etap 3): Wysyłka i kurier w Logistyce, Szkło w Magazynie
    expect(byId.production).toEqual(['Plan', 'Hala', 'Etykiety', 'ZKP'])
    expect(byId.logistics).toEqual(['Wysyłka', 'Wysyłki'])
    expect(byId.warehouse).toEqual(['Stany', 'Szkło', ...WAREHOUSE_TABS.filter((t) => t !== 'Stany')])
    expect(byId.analytics).toEqual(['Statystyki', 'Audyt'])
    expect(byId.settings).toEqual(['Konfiguracja', 'Kontrahenci', 'Użytkownicy', 'Integracje'])
  })
})

describe('menu boczne — kolejność według roli', () => {
  const klucze = (role: string) => grupyDlaRoli(role).map((g) => (g.type === 'group' ? g.id : g.tab))

  it('magazyn zaczyna od Magazynu i Logistyki', () => {
    for (const r of ['magazynier', 'kierownik_magazynu']) {
      expect(klucze(r).slice(0, 4)).toEqual(['Pulpit', 'Moje stanowisko', 'warehouse', 'logistics'])
    }
  })

  it('pozostałe role mają układ podstawowy, bez gubienia grup', () => {
    expect(grupyDlaRoli('admin')).toBe(TAB_GROUPS)
    expect(klucze('obsluga_klienta')).toEqual(klucze('admin'))
    expect([...klucze('magazynier')].sort()).toEqual([...klucze('admin')].sort())
  })

  const grupa = (role: string, id: string, maCrm = false) => {
    const g = grupyDlaRoli(role, { maCrm }).find((x) => x.type === 'group' && x.id === id)
    return g && g.type === 'group' ? [...g.tabs] : []
  }

  it('Szkło w Magazynie tylko dla ról z ruchami magazynowymi, u reszty w Produkcji (P4, U12)', () => {
    for (const r of ['magazynier', 'kierownik_magazynu', 'kierownik_produkcji', 'admin']) {
      expect(grupa(r, 'warehouse'), r).toContain('Szkło')
      expect(grupa(r, 'production'), r).not.toContain('Szkło')
    }
    for (const r of ['obsluga_klienta', 'pracownik_produkcji']) {
      expect(grupa(r, 'warehouse'), r).not.toContain('Szkło')
      expect(grupa(r, 'production'), r).toContain('Szkło')
    }
  })

  it('obsługa klienta z CRM ma CRM przed Zleceniami; bez CRM i inne role — bez zmian (P4, U12)', () => {
    const zCrm = grupyDlaRoli('obsluga_klienta', { maCrm: true }).map((g) => (g.type === 'group' ? g.id : g.tab))
    expect(zCrm.indexOf('CRM')).toBe(zCrm.indexOf('orders') - 1)
    expect(klucze('obsluga_klienta').at(-1)).toBe('CRM')
    expect(grupyDlaRoli('admin', { maCrm: true })).toBe(TAB_GROUPS)
    expect([...zCrm].sort()).toEqual([...klucze('admin')].sort())
  })
})

describe('menu boczne — Magazyn', () => {
  it('każda podzakładka magazynu należy do dokładnie jednej pozycji menu', () => {
    const all = Object.values(WAREHOUSE_TAB_SUBTABS).flat()
    for (const sub of WAREHOUSE_SUB_TABS) {
      expect(all.filter((x) => x === sub), `podzakładka ${sub}`).toHaveLength(1)
    }
    expect(all).toHaveLength(WAREHOUSE_SUB_TABS.length)
  })

  it('pierwsza podzakładka pozycji to ta, od której pozycja bierze nazwę', () => {
    expect(WAREHOUSE_TAB_SUBTABS.Stany[0]).toBe('Stany')
    expect(WAREHOUSE_TAB_SUBTABS.Komponenty[0]).toBe('Komponenty')
    expect(WAREHOUSE_TAB_SUBTABS.Zamawianie[0]).toBe('Zamawianie')
    expect(WAREHOUSE_TAB_SUBTABS.Inwentaryzacja).toEqual(['Inwentaryzacja'])
  })
})

describe('menu boczne — widoczność per rola po porządkach', () => {
  it('magazynier widzi Stany / Komponenty / Dokumenty, bez Zamawiania i Inwentaryzacji', () => {
    const tabs = tabsForUserDepartment('all', false, 'magazynier', [])
    expect(tabs).toEqual(expect.arrayContaining(['Stany', 'Komponenty', 'Dokumenty']))
    expect(tabs).not.toContain('Zamawianie')
    expect(tabs).not.toContain('Inwentaryzacja')
  })

  it('Wysyłki kurierem zaraz za Wysyłką — magazynier je widzi, produkcja bez Wysyłki nie', () => {
    const mag = tabsForUserDepartment('all', false, 'magazynier', []) as string[]
    expect(mag.indexOf('Wysyłki')).toBe(mag.indexOf('Wysyłka') + 1)
    expect(tabsForUserDepartment('all', false, 'pracownik_produkcji', ['ST'])).not.toContain('Wysyłki')
  })

  it('pracownik produkcji ma najwyżej 5 pozycji poza swoimi kategoriami', () => {
    const tabs = tabsForUserDepartment('all', false, 'pracownik_produkcji', ['ST'])
    const nonCategory = tabs.filter((t) => t !== 'ST')
    expect(nonCategory).toEqual(['Moje stanowisko', 'Etykiety', 'Zgłoszenia', 'Pomoc'])
  })

  it('admin ma Integracje zamiast Kluczy API i nie ma starego „Magazyn"', () => {
    const tabs = tabsForUserDepartment('all', true, 'admin', [])
    expect(tabs).toContain('Integracje')
    expect(tabs as string[]).not.toContain('Klucze API')
    expect(tabs as string[]).not.toContain('Magazyn')
  })
})
