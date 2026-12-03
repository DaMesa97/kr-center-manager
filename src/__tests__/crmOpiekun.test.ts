import { describe, expect, it } from 'vitest'
import { imieOpiekuna, pasujeOpiekun } from '../lib/crmOpiekun'

describe('crmOpiekun (03.12)', () => {
  const ja = 'u-ja'
  it('Moje = moje + bez opiekuna', () => {
    expect(pasujeOpiekun(ja, 'moje', ja)).toBe(true)
    expect(pasujeOpiekun(null, 'moje', ja)).toBe(true)
    expect(pasujeOpiekun('u-inny', 'moje', ja)).toBe(false)
  })
  it('Wszyscy, bez opiekuna, konkretna osoba', () => {
    expect(pasujeOpiekun('u-inny', 'wszyscy', ja)).toBe(true)
    expect(pasujeOpiekun(null, 'bez', ja)).toBe(true)
    expect(pasujeOpiekun(ja, 'bez', ja)).toBe(false)
    expect(pasujeOpiekun('u-inny', 'u-inny', ja)).toBe(true)
    expect(pasujeOpiekun(ja, 'u-inny', ja)).toBe(false)
  })
  it('bez zalogowanego użytkownika „Moje” pokazuje wszystko', () => {
    expect(pasujeOpiekun('u-inny', 'moje', null)).toBe(true)
  })
  it('imię opiekuna', () => {
    const l = [{ id: 'a', nazwa: 'Magdalena Fojt' }, { id: 'b', nazwa: 'Tymek' }]
    expect(imieOpiekuna(l, 'a')).toBe('Magdalena')
    expect(imieOpiekuna(l, 'b')).toBe('Tymek')
    expect(imieOpiekuna(l, 'x')).toBeNull()
    expect(imieOpiekuna(l, null)).toBeNull()
  })
})
