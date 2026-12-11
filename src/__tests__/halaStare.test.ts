import { describe, expect, it } from 'vitest'
import type { Order } from '../types'
import { odfiltrujStare, staraBezRuchu } from '../lib/halaStare'

const dzis = new Date(2026, 11, 12)
const zl = (id: number, category: string, order_date: string, extra: Record<string, unknown> = {}): Order =>
  ({ id, order_number: String(id), category, company: 'X', order_date, production_stages: {}, release_date: null, extra_fields: {}, ...extra }) as unknown as Order

describe('Hala — stare zlecenia bez ruchu (12.12)', () => {
  it('ponad 60 dni i żaden etap — stare (każda kategoria)', () => {
    for (const k of ['STA', 'Disting', 'ST', 'Bastion']) expect(staraBezRuchu(zl(1, k, '2026-09-01'), dzis)).toBe(true)
  })
  it('świeże (do 60 dni) — zostają', () => {
    expect(staraBezRuchu(zl(1, 'ST', '2026-10-13'), dzis)).toBe(false)
    expect(staraBezRuchu(zl(1, 'ST', '2026-10-12'), dzis)).toBe(true)
  })
  it('odhaczony etap, wstrzymanie albo problem — zostają', () => {
    expect(staraBezRuchu(zl(1, 'ST', '2026-09-01', { production_stages: { e1: 'AB' } }), dzis)).toBe(false)
    expect(staraBezRuchu(zl(1, 'ST', '2026-09-01', { production_stages: { e1: '#WS:brak szyby' } }), dzis)).toBe(false)
    expect(staraBezRuchu(zl(1, 'ST', '2026-09-01', { extra_fields: { problem: { reason: 'brak okuć', at: '2026-12-10T10:00:00Z' } } }), dzis)).toBe(false)
  })
  it('bez daty zamówienia — nie chowamy', () => {
    expect(staraBezRuchu(zl(1, 'ST', ''), dzis)).toBe(false)
  })
  it('odfiltrujStare liczy stare także przy „Pokaż”', () => {
    const lista = [zl(1, 'ST', '2026-09-01'), zl(2, 'ST', '2026-12-01')]
    expect(odfiltrujStare(lista, false, dzis)).toEqual({ widoczne: [lista[1]], stare: 1 })
    expect(odfiltrujStare(lista, true, dzis)).toEqual({ widoczne: lista, stare: 1 })
  })
})

describe('ruch w aplikacji vs kody z Excela', () => {
  it('jednoliterowe kody z Excela nie ratują starego zlecenia (Disting 3370: e1/e3 = S)', () => {
    expect(staraBezRuchu(zl(9642, 'Disting', '2026-06-18', { production_stages: { e1: 'S', e3: 'S', e4: '' } }), dzis)).toBe(true)
    expect(staraBezRuchu(zl(1, 'ST', '2026-09-01', { production_stages: { e1: '#ND' } }), dzis)).toBe(true)
  })
  it('inicjały z aplikacji (także „Ł”) — zostaje', () => {
    expect(staraBezRuchu(zl(1, 'ST', '2026-09-01', { production_stages: { e1: 'Ł' } }), dzis)).toBe(false)
    expect(staraBezRuchu(zl(1, 'ST', '2026-09-01', { production_stages: { e1: 'PP' } }), dzis)).toBe(false)
  })
})
