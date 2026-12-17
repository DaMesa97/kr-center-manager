import { beforeEach, describe, expect, it } from 'vitest'
import type { Order } from '../types'
import {
  czytajWidoki,
  dodajWidok,
  filtrujSzybkie,
  licznikiSzybkich,
  maWstrzymanyEtap,
  normalizujFiltry,
  opcjeKolumny,
  pasujeDoKolumny,
  takieSameFiltry,
  zapiszWidoki,
} from '../lib/szybkieFiltry'
import { etapyZlecenia } from '../components/MasoweEtapyDialog'

const zl = (id: number, p: Partial<Order> & Record<string, unknown> = {}): Order =>
  ({
    id,
    order_number: `${id}/12`,
    category: 'STA',
    production_stages: {},
    order_date: '2026-12-08',
    sequence: '',
    extra_fields: {},
    linked_order_id: null,
    release_date: null,
    ...p,
  }) as unknown as Order

describe('Szybkie filtry listy zleceń (audyt UX etap 5)', () => {
  const lista = [
    zl(1, { sequence: 'X' }),
    zl(2, { extra_fields: { problem: { reason: 'Brak szyby', at: '', by: 'JK' } } }),
    zl(3, { production_stages: { e3: '#WS:klient' } }),
    zl(4),
  ]

  it('wstrzymany etap rozpoznany po #WS', () => {
    expect(maWstrzymanyEtap(lista[2])).toBe(true)
    expect(maWstrzymanyEtap(lista[3])).toBe(false)
    expect(maWstrzymanyEtap(zl(5, { production_stages: { e3: '#ND' } }))).toBe(false)
  })

  it('liczniki i filtrowanie LUB', () => {
    const n = licznikiSzybkich(lista, [])
    expect(n).toMatchObject({ pilne: 1, problem: 1, wstrzymane: 1, po_terminie: 0, zbliza: 0 })
    expect(filtrujSzybkie(lista, [], []).length).toBe(4)
    expect(filtrujSzybkie(lista, ['pilne'], []).map((o) => o.id)).toEqual([1])
    expect(filtrujSzybkie(lista, ['pilne', 'problem'], []).map((o) => o.id)).toEqual([1, 2])
  })
})

describe('Szybki filtr „Braki materiału” (U38/U105)', () => {
  it('liczy i filtruje tylko stock_status = insufficient', () => {
    const lista = [
      zl(1, { stock_status: 'insufficient' }),
      zl(2, { stock_status: 'ok' }),
      zl(3, { stock_status: 'no_recipe' }),
      zl(4, { stock_status: null }),
      zl(5, { stock_status: 'insufficient', sequence: 'X' }),
    ]
    expect(licznikiSzybkich(lista, []).braki).toBe(2)
    expect(filtrujSzybkie(lista, ['braki'], []).map((o) => o.id)).toEqual([1, 5])
    expect(filtrujSzybkie(lista, ['braki', 'pilne'], []).map((o) => o.id)).toEqual([1, 5])
    expect(normalizujFiltry({ szybkie: ['braki'] }).szybkie).toEqual(['braki'])
  })
})

describe('Zapisane widoki', () => {
  beforeEach(() => {
    const mem = new Map<string, string>()
    ;(globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    }
  })

  it('ta sama nazwa nadpisuje, nowy na początku, zapis i odczyt per osoba', () => {
    const f1 = normalizujFiltry({ szybkie: ['pilne'] })
    const f2 = normalizujFiltry({ dzien: 'ŚRODA' })
    let w = dodajWidok([], 'Pilne', f1, 'a')
    w = dodajWidok(w, 'Środa', f2, 'b')
    w = dodajWidok(w, '  pilne ', f2, 'c')
    expect(w.map((x) => [x.id, x.nazwa])).toEqual([
      ['c', 'pilne'],
      ['b', 'Środa'],
    ])
    zapiszWidoki('u1', w)
    expect(czytajWidoki('u1').length).toBe(2)
    expect(czytajWidoki('u2')).toEqual([])
    expect(dodajWidok(w, '   ', f1, 'd')).toBe(w)
  })

  it('normalizacja i porównanie filtrów', () => {
    const d = normalizujFiltry(null)
    expect(d).toMatchObject({ dzien: 'Wszystkie dni', ukryjWydane: true, pokazAnulowane: false, szybkie: [] })
    expect(normalizujFiltry({ szybkie: ['pilne', 'zle' as never] }).szybkie).toEqual(['pilne'])
    expect(takieSameFiltry(normalizujFiltry({ szybkie: ['pilne'] }), normalizujFiltry({ szybkie: ['pilne'] }))).toBe(true)
    expect(takieSameFiltry(normalizujFiltry({ szybkie: ['pilne'] }), d)).toBe(false)
  })
})

describe('Filtr System / Model (#178)', () => {
  const lista = [
    zl(1, { category: 'Disting', system: 'DISTING' }),
    zl(2, { category: 'Disting', system: 'DISTING PLUS' }),
    zl(3, { category: 'Disting', system: ' disting ' }),
    zl(4, { category: 'Disting', system: '' }),
  ]

  it('DISTING nie łapie DISTING PLUS (szukajka łapała)', () => {
    expect(lista.filter((o) => pasujeDoKolumny(o, 'system', 'DISTING')).map((o) => o.id)).toEqual([1, 3])
    expect(lista.filter((o) => pasujeDoKolumny(o, 'system', 'DISTING PLUS')).map((o) => o.id)).toEqual([2])
    expect(lista.filter((o) => pasujeDoKolumny(o, 'system', '')).length).toBe(4)
  })

  it('opcje bez pustych i powtórzeń, wybrana zostaje na liście', () => {
    expect(opcjeKolumny(lista, 'system')).toEqual(['DISTING', 'DISTING PLUS'])
    expect(opcjeKolumny(lista, 'system', 'NORMAL')).toEqual(['DISTING', 'DISTING PLUS', 'NORMAL'])
  })

  it('widok zapisany przed #178 = bez filtra kolumn', () => {
    expect(normalizujFiltry({ szybkie: ['pilne'] })).toMatchObject({ system: '', model: '' })
    expect(takieSameFiltry(normalizujFiltry({ system: 'DISTING' }), normalizujFiltry(null))).toBe(false)
  })
})

describe('Akcje na wielu zleceniach — etapy zlecenia', () => {
  it('STA ma E1–E5, Techniczne nie ma etapów', () => {
    expect(etapyZlecenia(zl(1)).map((d) => d.key)).toEqual(['e1', 'e2_1', 'e2_2', 'e3', 'e4', 'e5'])
    expect(etapyZlecenia(zl(2, { category: 'Techniczne' }))).toEqual([])
  })
})
