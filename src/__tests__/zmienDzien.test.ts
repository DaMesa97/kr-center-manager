import { describe, expect, it } from 'vitest'
import type { Order } from '../types'
import { planZmianyDnia } from '../lib/zmienDzien'

const z = (p: Partial<Order>): Order => ({ id: 1, order_number: '100', production_day: 'PONIEDZIAŁEK', release_date: null, extra_fields: null, ...p }) as Order

describe('Zmień dzień hurtem — plan zmiany', () => {
  it('pomija wydane, anulowane i te z tym samym dniem', () => {
    const plan = planZmianyDnia(
      [
        z({ id: 1, order_number: '1' }),
        z({ id: 2, order_number: '2', release_date: '2026-12-10' }),
        z({ id: 3, order_number: '3', extra_fields: { cancelled: true } }),
        z({ id: 4, order_number: '4', production_day: 'ŚRODA' }),
      ],
      'ŚRODA',
    )
    expect(plan.doZmiany.map((o) => o.id)).toEqual([1])
    expect(plan.pominiete).toEqual([
      { nr: '2', powod: 'wydane' },
      { nr: '3', powod: 'anulowane' },
      { nr: '4', powod: 'już ma ten dzień' },
    ])
  })

  it('dociąga partnera Disting Plus (bez dubla, gdy oba zaznaczone) i grupy Titana', () => {
    const plan = planZmianyDnia(
      [
        z({ id: 1, linked_order_id: 2 }),
        z({ id: 2, linked_order_id: 1 }),
        z({ id: 5, linked_order_id: 6 }),
        z({ id: 7, extra_fields: { titan_group: '41000' } }),
        z({ id: 8, extra_fields: { titan_group: 41000 } }),
      ],
      'PIĄTEK',
    )
    expect(plan.partnerzy).toEqual([6])
    expect(plan.grupyTitana).toEqual([41000])
  })
  it('zaznaczony, ale pominięty (anulowany) partner nie wraca jako powiązany', () => {
    const plan = planZmianyDnia([z({ id: 1, linked_order_id: 2 }), z({ id: 2, linked_order_id: 1, extra_fields: { cancelled: true } })], 'PIĄTEK')
    expect(plan.doZmiany.map((o) => o.id)).toEqual([1])
    expect(plan.partnerzy).toEqual([])
  })
})
