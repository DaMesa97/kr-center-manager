import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LeadTimeRule, Order } from '../types'
import { addWorkingDays, getOrderAgeStatus, getOrderDeadline, workingDaysBetween } from '../utils'
import { parsePrzerwy, ustawPrzerwyKalendarza, wersjaKalendarza } from '../lib/kalendarzRoboczy'
import { planTrasy } from '../lib/planTrasy'

// 11.12 (audyt UX it. 3, U44 + T8): Termin liczy dni robocze jak Plan — bez świąt i przerw firmy
const d = (y: number, m: number, day: number) => new Date(y, m - 1, day)
const s = (x: Date) => `${x.getDate()}.${x.getMonth() + 1}.${x.getFullYear()}`
const PRZERWA = parsePrzerwy(JSON.stringify([{ od: '2026-12-21', do: '2027-01-11', nazwa: 'Przerwa świąteczna' }]))
const reguly: LeadTimeRule[] = [
  { id: 4, name: 'Domyślne (2 tygodnie)', match_category: null, match_has_glass_extra: null, match_bastion_frame_type: null, warning_days: 7, overdue_days: 14, priority: 0, is_active: true },
]
const zl = (p: Record<string, unknown>) => ({ id: 1, category: 'STA', order_date: '2026-12-10', ...p }) as unknown as Order

afterEach(() => {
  ustawPrzerwyKalendarza([])
  vi.useRealTimers()
})

describe('Kalendarz dni roboczych (Termin = Plan)', () => {
  it('bez przerw firmy: 10.12.2026 + 14 dni rob. = 4.01.2027 (24, 25.12 i 1.01 to święta)', () => {
    expect(s(addWorkingDays(d(2026, 12, 10), 14))).toBe('4.1.2027')
    expect(workingDaysBetween(d(2026, 12, 10), d(2027, 1, 4))).toBe(14)
  })

  it('zamówienie 10.12.2026, 14 dni rob., przerwa 21.12–11.01 → termin 21.01.2027', () => {
    ustawPrzerwyKalendarza(PRZERWA)
    expect(s(addWorkingDays(d(2026, 12, 10), 14))).toBe('21.1.2027')
    expect(workingDaysBetween(d(2026, 12, 10), d(2027, 1, 21))).toBe(14)
    expect(workingDaysBetween(d(2026, 12, 10), d(2027, 1, 20))).toBe(13)
    const t = getOrderDeadline(zl({}), reguly)
    expect(t.overdueFrom && s(t.overdueFrom)).toBe('21.1.2027')
  })

  it('wiek i termin liczone tak samo: „po terminie” dokładnie od dnia terminu', () => {
    ustawPrzerwyKalendarza(PRZERWA)
    vi.useFakeTimers()
    vi.setSystemTime(d(2027, 1, 20))
    expect(getOrderAgeStatus(zl({}), reguly)).toBe('warning')
    vi.setSystemTime(d(2027, 1, 21))
    expect(getOrderAgeStatus(zl({}), reguly)).toBe('overdue')
    // przerwa świąteczna nie „starzeje” zlecenia: 8.01 to dalej 6 dni rob. (11, 14–18.12)
    vi.setSystemTime(d(2027, 1, 8))
    expect(getOrderAgeStatus(zl({}), reguly)).toBe('ok')
  })

  it('wersja kalendarza rośnie przy zmianie przerw (listy przeliczają terminy), nie przy tej samej liście', () => {
    const v0 = wersjaKalendarza()
    ustawPrzerwyKalendarza(PRZERWA)
    const v1 = wersjaKalendarza()
    expect(v1).toBeGreaterThan(v0)
    ustawPrzerwyKalendarza(parsePrzerwy(JSON.stringify([{ od: '2026-12-21', do: '2027-01-11', nazwa: 'Przerwa świąteczna' }])))
    expect(wersjaKalendarza()).toBe(v1)
  })

  it('przedział przez kilka lat i daty wstecz', () => {
    expect(workingDaysBetween(d(2027, 1, 4), d(2026, 12, 10))).toBe(0)
    // 2 lata: tylko sprawdzenie, że liczy się bez wyjątku i sensownie (≈ 500 dni rob.)
    const n = workingDaysBetween(d(2025, 1, 1), d(2026, 12, 31))
    expect(n).toBeGreaterThan(490)
    expect(n).toBeLessThan(510)
  })
})

describe('T8: Plan szuka trasy PRZED terminem', () => {
  it('termin w piątek, trasa w piątek → poprzedni piątek (w dniu terminu zlecenie jest już po terminie)', () => {
    const p = planTrasy(d(2027, 2, 19), 'PIĄTEK', d(2027, 2, 1))
    expect(s(p.trasa)).toBe('12.2.2027')
    expect(p.poTerminie).toBe(false)
  })
  it('termin w sobotę → trasa w piątek dzień wcześniej', () => {
    const p = planTrasy(d(2027, 2, 20), 'PIĄTEK', d(2027, 2, 1))
    expect(s(p.trasa)).toBe('19.2.2027')
  })
})
