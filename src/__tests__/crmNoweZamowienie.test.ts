import { describe, expect, it } from 'vitest'
import { zdarzenieLabel } from '../types/crm'

// brief pkt 32 (29.11): zdarzenie „nowe_zamowienie” w Historii klienta
describe('etykieta zdarzenia „nowe_zamowienie”', () => {
  it('z liczbą dotychczasowych zamówień i notatką', () => {
    expect(zdarzenieLabel('nowe_zamowienie', { zamowien_dotad: 1, notatka: 'drzwi do drugiej wspólnoty' })).toBe('Nowe zamówienie (dotąd zamówień: 1) — drzwi do drugiej wspólnoty')
  })
  it('bez danych — sama etykieta', () => {
    expect(zdarzenieLabel('nowe_zamowienie', null)).toBe('Nowe zamówienie')
  })
})
