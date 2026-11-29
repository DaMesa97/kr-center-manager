import { describe, expect, it } from 'vitest'
import { domyslnyMagazyn, niepowiazane, pozycjeDoWzr, rodzajLabel, statystykiReklamacji, type WzrStatRow } from '../lib/wzrWew'
import type { InternalDoorItem } from '../types'

const it0 = (p: Partial<InternalDoorItem>): InternalDoorItem => ({ id: 1, order_id: 1, component_id: 10, quantity: 1, shorten_enabled: false, shorten_target_height: null, notes: null, created_at: '', ...p })

describe('WZ reklamacyjny drzwi wewnętrznych', () => {
  it('pozycje do WZ: tylko z kartoteką, zsumowane po kartotece; „na zamówienie” zaznaczone', () => {
    const p = pozycjeDoWzr([
      it0({ component_id: 10, quantity: 2, optima_name: 'Skrzydło VERONA 80 L', optima_code: 'SKR-1', item_type: 'door_wing' }),
      it0({ component_id: 10, quantity: 1, optima_name: 'Skrzydło VERONA 80 L' }),
      it0({ component_id: 20, quantity: 1, component_name: 'Ościeżnica', component_is_stocked: false }),
      it0({ component_id: null, quantity: 1, optima_name: 'bez kartoteki' }),
    ])
    expect(p).toHaveLength(2)
    expect(p[0]).toMatchObject({ component_id: 10, zamowione: 3, kod: 'SKR-1', naStanie: true, rodzaj: 'door_wing' })
    expect(p[1]).toMatchObject({ component_id: 20, naStanie: false, nazwa: 'Ościeżnica' })
    expect(niepowiazane([it0({ component_id: null }), it0({})])).toBe(1)
  })

  it('domyślny magazyn: MR → MR_WEW, inaczej Magazyn 1', () => {
    const m = [{ id: 3, code: 'WEW1' }, { id: 4, code: 'WEW2' }, { id: 8, code: 'MR_WEW' }]
    expect(domyslnyMagazyn(m, false)).toBe(3)
    expect(domyslnyMagazyn(m, true)).toBe(8)
    expect(rodzajLabel('door_frame')).toBe('Ościeżnice')
  })

  it('statystyki: anulowane pomijane, % zleceń, mediana dni, rankingi', () => {
    const r = (p: Partial<WzrStatRow>): WzrStatRow => ({ id: 1, numer: 'WZR/2026/001', created_at: '2026-11-20T10:00:00Z', anulowany_at: null, firma: 'Firma A', powod_kategoria: 'uszkodzenie_transport', order_id: 1, order_release_date: '2026-11-10', pozycje: [], ...p })
    const poz = (q: number, model = 'VERONA', kolor = 'BIAŁY', cat = 'door_wing') => ({ component_id: 1, quantity: q, nazwa: `Skrzydło ${model}`, door_model: model, door_color: kolor, product_category: cat })
    const s = statystykiReklamacji([
      r({ id: 1, order_id: 1, pozycje: [poz(2), poz(1, 'VERONA', 'BIAŁY', 'door_frame')] }),
      r({ id: 2, order_id: 2, firma: 'Firma B', powod_kategoria: 'wada_produkcyjna', created_at: '2026-10-05T10:00:00Z', order_release_date: '2026-10-01', pozycje: [poz(1, 'MODERNA', 'DĄB')] }),
      r({ id: 3, order_id: 3, anulowany_at: '2026-11-21T00:00:00Z', pozycje: [poz(5)] }),
    ], 40)
    expect(s.liczba).toBe(2)
    expect(s.anulowane).toBe(1)
    expect(s.sztuk).toBe(4)
    expect(s.procentZlecen).toBe(5)
    expect(s.dniMediana).toBe(7)
    expect(s.wgModelu[0]).toEqual({ klucz: 'VERONA', n: 1, szt: 3 })
    expect(s.wgRodzaju.map((x) => x.klucz)).toEqual(['Skrzydła', 'Ościeżnice'])
    expect(s.wgMiesiaca.map((x) => x.klucz)).toEqual(['2026-10', '2026-11'])
    expect(s.wgPowodu[0].klucz).toBe('uszkodzenie_transport')
  })
})
