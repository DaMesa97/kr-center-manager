import { describe, expect, it } from 'vitest'
import { kiedyEtap, krokiSprawy, specyfikacja, zdarzeniaEtapow, zdarzeniaZFunkcji, zostaloZRezerwacji } from '../lib/kartaZlecenia'
import type { Order } from '../types'

describe('karta zlecenia — kto i kiedy odhaczył etap', () => {
  const wpisy = [
    { created_at: '2026-12-09T10:00:00Z', user_email: 'b@x', stare: { e1: 'TW', e2: '' }, nowe: { e1: 'TW', e2: 'MK' } },
    { created_at: '2026-12-08T07:42:00Z', user_email: 'a@x', stare: { e1: '' }, nowe: { e1: 'TW' } },
    { created_at: '2026-12-09T11:00:00Z', user_email: 'c@x', stare: '{"e2":"MK"}', nowe: '{"e2":""}' },
    { created_at: '2026-12-09T12:00:00Z', user_email: 'c@x', stare: { e2: '' }, nowe: { e2: 'JK' } },
  ]

  it('wyciąga zmiany pojedynczych etapów od najstarszej (także z JSON jako tekst)', () => {
    const z = zdarzeniaEtapow(wpisy)
    expect(z.map((e) => `${e.klucz}:${e.bylo}>${e.jest}`)).toEqual(['e1:>TW', 'e2:>MK', 'e2:MK>', 'e2:>JK'])
    expect(z[0].kto).toBe('a@x')
  })

  it('kiedy = ostatnia zmiana etapu na jego obecną wartość', () => {
    const z = zdarzeniaEtapow(wpisy)
    expect(kiedyEtap(z, 'e1', 'TW')?.at).toBe('2026-12-08T07:42:00Z')
    expect(kiedyEtap(z, 'e2', 'JK')?.at).toBe('2026-12-09T12:00:00Z')
    // wartość w zleceniu inna niż ostatni wpis audytu (np. import) → nie zgadujemy daty
    expect(kiedyEtap(z, 'e2', 'XX')).toBeNull()
    expect(kiedyEtap(z, 'e3', 'AB')).toBeNull()
  })
})

describe('karta zlecenia — pasek sprawy', () => {
  it('w produkcji: Produkcja teraz, reszta potem', () => {
    const k = krokiSprawy({ release_date: null, shipped_at: null, shipped_route: null }, { completed: 2, total: 5 }, false)
    expect(k.map((x) => x.stan)).toEqual(['teraz', 'potem', 'potem'])
    expect(k[0].opis).toBe('2/5 etapów')
  })

  it('wszystkie etapy zrobione → czeka na wydanie; wydane i w trasie → wszystko zrobione', () => {
    expect(krokiSprawy({ release_date: '', shipped_at: null }, { completed: 5, total: 5 }, false).map((x) => x.stan)).toEqual([
      'zrobione',
      'teraz',
      'potem',
    ])
    const k = krokiSprawy({ release_date: '2026-12-10', shipped_at: '2026-12-11T06:00:00Z', shipped_route: 'Kraków' }, { completed: 0, total: 0 }, false)
    expect(k.map((x) => x.stan)).toEqual(['zrobione', 'zrobione', 'zrobione'])
    expect(k[1].opis).toBe('10.12.2026')
    expect(k[2].opis).toContain('Kraków')
  })

  it('anulowane — bez kroku „teraz”', () => {
    expect(krokiSprawy({ release_date: null, shipped_at: null }, { completed: 1, total: 5 }, true).some((x) => x.stan === 'teraz')).toBe(false)
  })
})

describe('karta zlecenia — specyfikacja', () => {
  it('pomija puste, „-” i „NIE”, zachowuje kolejność i polskie nazwy', () => {
    const o = { model: 'Classic 80', width: '90', handle: '-', peephole: 'NIE', system: 'STA', notes: ' ' } as unknown as Order
    expect(specyfikacja(o)).toEqual([
      { etykieta: 'System', wartosc: 'STA' },
      { etykieta: 'Model', wartosc: 'Classic 80' },
      { etykieta: 'Szerokość', wartosc: '90' },
    ])
  })
})

// 11.12 (U1/U69): historia etapów z funkcji bazy historia_etapow_zlecenia (dla ról bez audit_log)
describe('karta zlecenia — historia z funkcji bazy', () => {
  it('wiersze → zdarzenia od najstarszej, bez pustych zmian; „kiedy” działa jak z audit_log', () => {
    const z = zdarzeniaZFunkcji([
      { kiedy: '2026-12-10T12:00:00+00:00', kto: 'AB', etap: 'stage2_1', bylo: '', jest: 'AB 10.12' },
      { kiedy: '2026-12-10T08:00:00+00:00', kto: 'CD', etap: 'stage1', bylo: null, jest: 'CD' },
      { kiedy: '2026-12-10T09:00:00+00:00', kto: 'CD', etap: 'stage1', bylo: 'CD', jest: ' CD ' },
    ])
    expect(z.map((x) => x.klucz)).toEqual(['stage1', 'stage2_1'])
    expect(z[0]).toMatchObject({ kto: 'CD', bylo: '', jest: 'CD' })
    expect(kiedyEtap(z, 'stage2_1', 'AB 10.12')?.at).toBe('2026-12-10T12:00:00+00:00')
  })
})

describe('karta zlecenia — „Zostało” w rezerwacji (U40/U103)', () => {
  it('zarezerwowane − wydane, bez minusa, anulowana = brak', () => {
    expect(zostaloZRezerwacji({ quantity_reserved: 5, quantity_released: 2, status: 'partially_released' })).toBe(3)
    expect(zostaloZRezerwacji({ quantity_reserved: 4, quantity_released: 4, status: 'released' })).toBe(0)
    expect(zostaloZRezerwacji({ quantity_reserved: 1, quantity_released: 3, status: 'released' })).toBe(0)
    expect(zostaloZRezerwacji({ quantity_reserved: '2.5', quantity_released: '0.3', status: 'reserved' })).toBe(2.2)
    expect(zostaloZRezerwacji({ quantity_reserved: 3, quantity_released: 0, status: 'cancelled' })).toBeNull()
  })
})
