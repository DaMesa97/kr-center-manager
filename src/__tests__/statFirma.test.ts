import { describe, expect, it } from 'vitest'
import { fmtCzas, parsujOkres, zakresOkresu, zlozTabele } from '../lib/statFirma'

const pt = new Date(2026, 11, 11) // piątek 11.12.2026

describe('Statystyki → Cała firma (audyt UX etap 6)', () => {
  it('zakresy okresów', () => {
    expect(zakresOkresu('dzis', pt)).toEqual({ od: '2026-12-11', do: '2026-12-11' })
    expect(zakresOkresu('wczoraj', pt)).toEqual({ od: '2026-12-10', do: '2026-12-10' })
    expect(zakresOkresu('tydz', pt)).toEqual({ od: '2026-12-07', do: '2026-12-11' })
    expect(zakresOkresu('tydz', new Date(2026, 11, 13))).toEqual({ od: '2026-12-07', do: '2026-12-13' }) // niedziela
    expect(zakresOkresu('mies', pt)).toEqual({ od: '2026-12-01', do: '2026-12-11' })
    expect(zakresOkresu('poprz', pt)).toEqual({ od: '2026-11-01', do: '2026-11-30' })
    expect(zakresOkresu('poprz', new Date(2027, 0, 5))).toEqual({ od: '2026-12-01', do: '2026-12-31' })
    expect(zakresOkresu('zakres', pt, { od: '2026-12-20', do: '2026-12-01' })).toEqual({ od: '2026-12-01', do: '2026-12-20' })
  })

  it('tabela: kolejność jak w menu, puste wiersze znikają, po terminie dochodzi z Pulpitu, suma', () => {
    const w = parsujOkres([
      { kategoria: 'Bastion', przyjete: 5, przyjete_szt: 6, wydane: 2, wydane_szt: 2, wydane_szac: 10, czas_suma: 20, czas_n: 2, reklamacje: 1 },
      { kategoria: 'STA', przyjete: 10, przyjete_szt: 12, wydane: 8, wydane_szt: 9, wydane_szac: 0, czas_suma: 72, czas_n: 8, reklamacje: 0 },
      { kategoria: 'Aluminium', przyjete: 0, przyjete_szt: 0, wydane: 0, wydane_szt: 0, wydane_szac: 0, czas_suma: 0, czas_n: 0, reklamacje: 0 },
      { zle: true },
    ])
    const t = zlozTabele(w, { Disting: 3, STA: 1 })
    expect(t.kategorie.map((k) => k.kategoria)).toEqual(['STA', 'Disting', 'Bastion'])
    expect(t.kategorie[1]).toMatchObject({ przyjete: 0, poTerminie: 3 })
    expect(t.suma).toMatchObject({ przyjete: 15, wydane: 10, wydane_szac: 10, reklamacje: 1, poTerminie: 4, czas_suma: 92, czas_n: 10 })
  })

  it('czas realizacji po polsku', () => {
    expect(fmtCzas(0, 0)).toBe('—')
    expect(fmtCzas(5, 5)).toBe('1 dzień')
    expect(fmtCzas(72, 8)).toBe('9 dni')
    expect(fmtCzas(94, 10)).toBe('9,4 dnia')
  })
})
