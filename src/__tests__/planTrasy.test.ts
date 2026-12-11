import { describe, expect, it } from 'vitest'
import { czyDzienRoboczy, dzienTrasy, minusDniRobocze, planTrasy, swietaPL } from '../lib/planTrasy'

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day)
const s = (x: Date) => `${x.getDate()}.${x.getMonth() + 1}`

describe('Plan trasy na karcie zlecenia', () => {
  it('święta: Wielkanoc 2027 (28.03) z poniedziałkiem i Bożym Ciałem, Wigilia wolna', () => {
    const sw = swietaPL(2027)
    expect(sw.has('2027-03-29')).toBe(true)
    expect(sw.has('2027-05-27')).toBe(true)
    expect(czyDzienRoboczy(d(2026, 12, 24))).toBe(false)
    expect(czyDzienRoboczy(d(2026, 12, 23))).toBe(true)
  })

  it('dzień trasy: z firmy, a bez niej z dnia produkcji zlecenia', () => {
    expect(dzienTrasy('PIĄTEK', 'WTOREK')).toBe('PIĄTEK')
    expect(dzienTrasy('', 'WTOREK')).toBe('CZWARTEK')
    expect(dzienTrasy('#N/A', '')).toBeNull()
  })

  it('trasa w święto idzie tydzień NAPRZÓD: wt 22.12 bez święta zostaje', () => {
    const p = planTrasy(d(2026, 12, 23), 'WTOREK', d(2026, 12, 11))
    expect(s(p.trasa)).toBe('22.12')
    expect(p.swieto).toBeNull()
  })

  it('termin 30.12, trasa w piątek: 25.12 święto → 1.01 też święto → pt 8.01, gotowe wt 5.01 (6.01 wolne)', () => {
    const p = planTrasy(d(2026, 12, 30), 'PIĄTEK', d(2026, 12, 11))
    expect(s(p.trasa)).toBe('8.1')
    expect(s(p.gotoweDo)).toBe('5.1')
    expect(s(p.swieto!)).toBe('25.12')
    expect(p.poTerminie).toBe(false)
  })

  it('czwartek 24.12 (Wigilia) → czwartek 31.12', () => {
    const p = planTrasy(d(2026, 12, 28), 'CZWARTEK', d(2026, 12, 11))
    expect(s(p.trasa)).toBe('31.12')
    expect(s(p.gotoweDo)).toBe('29.12')
  })

  it('trasa w poniedziałek: gotowe w czwartek (2 dni robocze wstecz)', () => {
    const p = planTrasy(d(2027, 1, 20), 'PONIEDZIAŁEK', d(2027, 1, 4))
    expect(s(p.trasa)).toBe('18.1')
    expect(s(p.gotoweDo)).toBe('14.1')
  })

  it('już się nie da przed terminem → najbliższa możliwa trasa, oznaczona', () => {
    const p = planTrasy(d(2026, 12, 10), 'PIĄTEK', d(2026, 12, 11))
    expect(p.poTerminie).toBe(true)
    expect(s(p.trasa)).toBe('18.12')
    expect(minusDniRobocze(p.trasa, 2) >= d(2026, 12, 11)).toBe(true)
  })
})
