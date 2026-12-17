import { describe, expect, it } from 'vitest'
import { bezZamknietychBledow, bladZamkniety } from '../lib/erpZamkniete'

describe('Błędy ERP zamknięte poza systemem (#175)', () => {
  const rows = [
    { id: 1, erp_updated_at: '2026-12-14T09:58:54.582811+00:00' },
    { id: 2, erp_updated_at: '2026-12-14T06:14:10+00:00' },
    { id: 3, erp_updated_at: null },
  ]

  it('zamknięty błąd znika, reszta zostaje', () => {
    const z = [{ order_id: 1, erp_updated_at: '2026-12-14 09:58:54.582811+00' }]
    expect(bezZamknietychBledow(rows, z).map((r) => r.id)).toEqual([2, 3])
  })

  it('nowy błąd z Make po zamknięciu wraca na listę', () => {
    expect(bladZamkniety('2026-12-15T08:00:00+00:00', [{ order_id: 1, erp_updated_at: '2026-12-14T09:58:54+00:00' }])).toBe(false)
  })

  it('błąd bez daty zamyka każde zamknięcie tego zlecenia', () => {
    expect(bezZamknietychBledow(rows, [{ order_id: 3, erp_updated_at: null }]).map((r) => r.id)).toEqual([1, 2])
  })

  it('bez zamknięć lista bez zmian', () => {
    expect(bezZamknietychBledow(rows, [])).toBe(rows)
  })
})
