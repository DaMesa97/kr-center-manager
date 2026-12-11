import { describe, expect, it } from 'vitest'
import { ukrytaWUkladzie } from '../lib/ukladKolumn'

describe('Układ kolumn Biuro / Produkcja', () => {
  it('„Wszystkie” nie chowa niczego', () => {
    for (const k of ['width', 'client_order_number', 'stage-e1', 'nowa_kolumna']) expect(ukrytaWUkladzie('wszystko', k)).toBe(false)
  })

  it('Biuro chowa wymiary, okucia i etapy; zostają firma, numery, wydanie, uwagi', () => {
    for (const k of ['width', 'height', 'hardware', 'glazing', 'stage-e1', 'stage-montaz']) expect(ukrytaWUkladzie('biuro', k)).toBe(true)
    for (const k of ['order_number', 'company', 'production_day', 'release_date', 'notes', 'client_order_number', 'model', 'actions'])
      expect(ukrytaWUkladzie('biuro', k)).toBe(false)
  })

  it('Produkcja chowa numery klienta, arkusze i „wpisał”; zostają wymiary i etapy', () => {
    for (const k of ['client_order_number', 'airtable_id', 'entered_by', 'sta_sheet', 'st_sheet']) expect(ukrytaWUkladzie('produkcja', k)).toBe(true)
    for (const k of ['order_number', 'company', 'width', 'stage-e1', 'notes', 'release_date']) expect(ukrytaWUkladzie('produkcja', k)).toBe(false)
  })

  it('nieznana kolumna zawsze widoczna', () => {
    expect(ukrytaWUkladzie('biuro', 'nowa_kolumna')).toBe(false)
    expect(ukrytaWUkladzie('produkcja', 'nowa_kolumna')).toBe(false)
  })
})
