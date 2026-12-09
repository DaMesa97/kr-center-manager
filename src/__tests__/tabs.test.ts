import { describe, expect, it } from 'vitest'
import { tabsForUserDepartment } from '../utils'
import { can, canManageUsers } from '../lib/permissions'

// Widoczność zakładek per rola — zgodnie z Pomocą (sekcja Role) i permissions.ts.

describe('tabsForUserDepartment — zakładka ZKP', () => {
  it('admin zawsze, inni tylko z rolą ZKP na koncie (przed Zgłoszeniami)', () => {
    expect(tabsForUserDepartment('all', true, 'admin', [])).toContain('ZKP')
    expect(tabsForUserDepartment('all', true, 'kierownik_dzialu', ['STA'])).not.toContain('ZKP')
    const mag = tabsForUserDepartment('all', false, 'magazynier', [], ['magazyn'])
    expect(mag.indexOf('ZKP')).toBe(mag.indexOf('Zgłoszenia') - 1)
    // konto hali z rolą ZKP „operator” (etapy w karcie wyrobu) też widzi zakładkę
    expect(tabsForUserDepartment('all', false, 'pracownik_produkcji', ['ST'], ['operator'])).toContain('ZKP')
  })
})

describe('tabsForUserDepartment — nowe role', () => {
  it('admin widzi panel administracyjny i wszystko inne', () => {
    const tabs = tabsForUserDepartment('all', true, 'admin', [])
    for (const t of ['Pulpit', 'STA', 'Bastion', 'Wysyłka', 'Stany', 'Zamawianie', 'Kontrahenci', 'Konfiguracja', 'Użytkownicy', 'Integracje', 'Etykiety', 'Zgłoszenia', 'Pomoc']) {
      expect(tabs).toContain(t)
    }
  })

  it('kierownik produkcji — pełna firma, ale BEZ panelu admina', () => {
    const tabs = tabsForUserDepartment('all', true, 'kierownik_produkcji', [])
    for (const t of ['Pulpit', 'STA', 'Wysyłka', 'Statystyki', 'Archiwum', 'Stany', 'Zamawianie']) {
      expect(tabs).toContain(t)
    }
    for (const t of ['Konfiguracja', 'Integracje', 'Kontrahenci']) {
      expect(tabs).not.toContain(t)
    }
    // 09.12 (decyzja Tymka): Użytkownicy tylko do przypisywania etapów pracownikom (bez kont i haseł)
    expect(tabs).toContain('Użytkownicy')
    expect(canManageUsers('kierownik_produkcji')).toBe(false)
    expect(can('kierownik_produkcji', 'users.assignStages')).toBe(true)
  })

  it('kierownik działu — tylko przypisane kategorie zleceń', () => {
    const tabs = tabsForUserDepartment('all', true, 'kierownik_dzialu', ['STA', 'Disting'])
    expect(tabs).toContain('STA')
    expect(tabs).toContain('Disting')
    expect(tabs).not.toContain('ST')
    expect(tabs).not.toContain('Bastion')
    expect(tabs).toContain('Wysyłka')
  })

  it('pracownik produkcji — przypisane kategorie + Moje stanowisko, bez magazynu/wysyłki', () => {
    const tabs = tabsForUserDepartment('all', false, 'pracownik_produkcji', ['ST'])
    expect(tabs).toContain('Moje stanowisko')
    expect(tabs).toContain('ST')
    expect(tabs).toContain('Etykiety')
    expect(tabs).not.toContain('STA')
    expect(tabs).not.toContain('Wysyłka')
    expect(tabs).not.toContain('Stany')
    expect(tabs).not.toContain('Użytkownicy')
  })

  it('magazynier — wszystkie kategorie (podgląd) + Wysyłka + Magazyn, bez Zamawiania', () => {
    const tabs = tabsForUserDepartment('all', false, 'magazynier', [])
    expect(tabs).toContain('Moje stanowisko')
    expect(tabs).toContain('STA')
    expect(tabs).toContain('Wysyłka')
    expect(tabs).toContain('Stany')
    expect(tabs).not.toContain('Zamawianie')
    expect(tabs).not.toContain('Statystyki')
    expect(tabs).not.toContain('Użytkownicy')
  })

  it('obsługa klienta — wszystkie kategorie, bez produkcyjnych narzędzi', () => {
    const tabs = tabsForUserDepartment('all', false, 'obsluga_klienta', [])
    expect(tabs).toContain('STA')
    expect(tabs).toContain('DrzwiWewnetrzne')
    expect(tabs).not.toContain('Moje stanowisko')
    expect(tabs).not.toContain('Wysyłka')
    expect(tabs).not.toContain('Stany')
  })
})

describe('tabsForUserDepartment — legacy (okres przejściowy, zero zmian)', () => {
  it('legacy worker w dziale bastion widzi tylko Bastion + narzędzia', () => {
    const tabs = tabsForUserDepartment('bastion', false, 'worker')
    expect(tabs).toContain('Bastion')
    expect(tabs).not.toContain('STA')
    expect(tabs).toContain('Moje stanowisko')
    expect(tabs).toContain('Stany')
    expect(tabs).not.toContain('Wysyłka')
    expect(tabs).not.toContain('Użytkownicy')
  })

  it('legacy manager widzi wszystko (w tym panel admina)', () => {
    const tabs = tabsForUserDepartment('all', true, 'manager')
    for (const t of ['Pulpit', 'STA', 'Bastion', 'Wysyłka', 'Statystyki', 'Archiwum', 'Użytkownicy', 'Konfiguracja', 'Integracje', 'Kontrahenci']) {
      expect(tabs).toContain(t)
    }
  })
})
