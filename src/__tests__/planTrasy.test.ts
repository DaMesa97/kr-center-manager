import { describe, expect, it } from 'vitest'
import { czyDzienRoboczy, dzienTrasy, minusDniRobocze, parsePrzerwy, planTrasy, powodWolnego, swietaPL } from '../lib/planTrasy'

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day)
const s = (x: Date) => `${x.getDate()}.${x.getMonth() + 1}`
const PRZERWA = parsePrzerwy(JSON.stringify([{ od: '2026-12-21', do: '2027-01-11', nazwa: 'Przerwa świąteczna' }]))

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

  it('bez przerw: wt 22.12 bez święta zostaje', () => {
    const p = planTrasy(d(2026, 12, 23), 'WTOREK', d(2026, 12, 11))
    expect(s(p.trasa)).toBe('22.12')
    expect(p.przesuniecie).toBeNull()
  })

  it('bez przerw: trasa w święto idzie tydzień NAPRZÓD (25.12 → 1.01 też święto → pt 8.01, gotowe wt 5.01)', () => {
    const p = planTrasy(d(2026, 12, 30), 'PIĄTEK', d(2026, 12, 11))
    expect(s(p.trasa)).toBe('8.1')
    expect(s(p.gotoweDo)).toBe('5.1')
    expect(s(p.przesuniecie!.z)).toBe('25.12')
    expect(p.przesuniecie!.powod).toBe('święto')
    expect(p.poTerminie).toBe(false)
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

  it('przerwa firmy 21.12–11.01: piątek → pierwszy piątek po przerwie (15.01), gotowe śr 13.01', () => {
    const p = planTrasy(d(2026, 12, 30), 'PIĄTEK', d(2026, 12, 11), PRZERWA)
    expect(s(p.trasa)).toBe('15.1')
    expect(s(p.gotoweDo)).toBe('13.1')
    expect(s(p.przesuniecie!.z)).toBe('25.12')
    expect(p.przesuniecie!.powod).toBe('Przerwa świąteczna')
    expect(powodWolnego(d(2027, 1, 11), PRZERWA)).toBe('Przerwa świąteczna')
    expect(powodWolnego(d(2027, 1, 12), PRZERWA)).toBeNull()
  })

  it('przerwa: poniedziałek → pn 18.01, gotowe cz 14.01', () => {
    const p = planTrasy(d(2026, 12, 29), 'PONIEDZIAŁEK', d(2026, 12, 11), PRZERWA)
    expect(s(p.trasa)).toBe('18.1')
    expect(s(p.gotoweDo)).toBe('14.1')
  })

  it('przerwa: środa 13.01 tuż po przerwie — gotowe przed przerwą (pt 18.12)', () => {
    // termin cz 24.12 → ostatnia środa PRZED terminem = 23.12 (w przerwie) → 13.01
    const p = planTrasy(d(2026, 12, 24), 'ŚRODA', d(2026, 12, 11), PRZERWA)
    expect(s(p.trasa)).toBe('13.1')
    expect(s(p.gotoweDo)).toBe('18.12')
  })

  it('parsePrzerwy odrzuca śmieci', () => {
    expect(parsePrzerwy('nie json')).toEqual([])
    expect(parsePrzerwy(JSON.stringify([{ od: 'x', do: '2027-01-01' }]))).toEqual([])
    expect(parsePrzerwy(JSON.stringify([{ od: '2027-01-05', do: '2027-01-01' }]))[0].do).toBe('2027-01-05')
  })
})
