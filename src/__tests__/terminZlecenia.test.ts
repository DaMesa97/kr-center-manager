import { describe, expect, it } from 'vitest'
import type { LeadTimeRule, Order } from '../types'
import { addWorkingDays, getOrderDeadline, matchLeadTimeRule } from '../utils'

const reguly: LeadTimeRule[] = [
  { id: 3, name: 'Zamówienia z naświetlem/dostawką', match_category: null, match_has_glass_extra: true, match_bastion_frame_type: null, warning_days: 21, overdue_days: 42, priority: 90, is_active: true },
  { id: 4, name: 'Domyślne (2 tygodnie)', match_category: null, match_has_glass_extra: null, match_bastion_frame_type: null, warning_days: 7, overdue_days: 14, priority: 0, is_active: true },
]
const zl = (p: Record<string, unknown>) => ({ id: 1, category: 'STA', order_date: '2026-12-07', ...p }) as unknown as Order

describe('Termin zlecenia na karcie (nie wiek)', () => {
  it('dni robocze pomijają weekend', () => {
    // pn 7.12 + 5 dni rob. = pn 14.12
    expect(addWorkingDays(new Date(2026, 11, 7), 5).getDate()).toBe(14)
  })
  it('termin z reguły domyślnej: 14 dni rob. od 7.12 = 29.12 (24 i 25.12 to święta)', () => {
    const d = getOrderDeadline(zl({}), reguly)
    expect(d.overdueDays).toBe(14)
    expect(d.ruleName).toBe('Domyślne (2 tygodnie)')
    expect(d.overdueFrom?.getDate()).toBe(29)
  })
  it('naświetle → reguła 42 dni', () => {
    expect(matchLeadTimeRule(zl({ top_light: '900x300' }), reguly)?.overdue_days).toBe(42)
  })
  it('brak reguł → 14 dni, brak daty → bez daty', () => {
    expect(getOrderDeadline(zl({ order_date: null }), []).overdueFrom).toBeNull()
    expect(getOrderDeadline(zl({}), []).overdueDays).toBe(14)
  })
})
