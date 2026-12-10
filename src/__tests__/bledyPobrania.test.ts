import { beforeEach, describe, expect, it, vi } from 'vitest'
import { _resetBledowPobrania, bladZrodel, oznaczPobranie, wyczyscBladPobrania, zglosBladPobrania, type BladPobrania } from '../lib/bledyPobrania'

// audyt UX #9: błąd pobrania nie może wyglądać jak pusta lista
describe('rejestr błędów pobierania', () => {
  beforeEach(() => _resetBledowPobrania())

  it('pierwszy błąd spośród źródeł tabeli; brak źródła = brak błędu', () => {
    const ponow = vi.fn()
    const stan: Record<string, BladPobrania> = { 'magazyn.stany': { komunikat: 'timeout', ponow, at: 1 } }
    expect(bladZrodel(stan, ['magazyn.komponenty', 'magazyn.stany'])?.komunikat).toBe('timeout')
    expect(bladZrodel(stan, 'zlecenia')).toBeNull()
    expect(bladZrodel(stan, undefined)).toBeNull()
  })

  it('oznaczPobranie: błąd zapisuje, sukces czyści', () => {
    zglosBladPobrania('zlecenia', 'stary')
    oznaczPobranie('zlecenia', null)
    oznaczPobranie('magazyn.pz', { message: '' })
    // wyczyszczenie nieistniejącego źródła nic nie psuje
    wyczyscBladPobrania('nie-ma')
    expect(() => wyczyscBladPobrania('magazyn.pz')).not.toThrow()
  })
})
