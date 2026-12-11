import { describe, expect, it } from 'vitest'
import { oknoOkresu, parsujOkresKategorii, widokKategorii } from '../lib/statsZlecenia'

describe('12.12: statystyki kategorii za okres', () => {
  it('oś dni: każdy dzień okresu, etykieta DD.MM', () => {
    const o = oknoOkresu('2026-11-29', '2026-12-02', 'dzien')
    expect(o.map((x) => x.klucz)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'])
    expect(o.map((x) => x.etykieta)).toEqual(['29.11', '30.11', '01.12', '02.12'])
  })

  it('oś miesięcy przez przełom roku; jeden dzień = jeden punkt', () => {
    expect(oknoOkresu('2026-11-15', '2027-02-03', 'miesiac').map((x) => x.klucz)).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
    expect(oknoOkresu('2026-12-11', '2026-12-11', 'dzien')).toHaveLength(1)
    expect(oknoOkresu('zle', '2026-12-11', 'dzien')).toEqual([])
  })

  it('wynik RPC → podsumowanie kategorii + liczby okresu; null/śmieci → null', () => {
    const d = parsujOkresKategorii({
      od: '2026-12-01',
      do: '2026-12-11',
      krok: 'dzien',
      przyjete: 46,
      przyjete_szt: '48',
      wydane: 61,
      wydane_szt: 67,
      status: { zrealizowane: 32, w_produkcji: 32, anulowane: 4 },
      produkcja: [{ m: '2026-12-01', szt: 9 }],
      realizacja: [{ m: '2026-12-01', suma: 80, n: 11, min: 0, max: 14 }],
      dni: [0, 5, 6, 7, 8, 9, 1],
    })
    expect(d).not.toBeNull()
    expect(d!.przyjete_szt).toBe(48)
    expect(d!.krok).toBe('dzien')
    expect(d!.podsumowanie.status.anulowane).toBe(4)
    expect(parsujOkresKategorii(null)).toBeNull()

    const w = widokKategorii(d!.podsumowanie, 12, new Date(2026, 11, 11), undefined, oknoOkresu(d!.od, d!.do, d!.krok))
    expect(w.productionData).toHaveLength(11)
    expect(w.productionData[0]).toEqual({ month: '01.12', qty: 9 })
    expect(w.productionData[1]).toEqual({ month: '02.12', qty: 0 })
    expect(w.avgRealizationByMonth[0]).toEqual({ month: '01.12', avg: 7 })
    expect(w.realizacja).toEqual({ avg: 7, min: 0, max: 14, count: 11 })
  })

  it('bez okna — jak dotąd ostatnie N miesięcy', () => {
    const w = widokKategorii(undefined, 3, new Date(2026, 11, 11))
    expect(w.productionData.map((x) => x.month)).toEqual(['2026-10', '2026-11', '2026-12'])
  })
})
