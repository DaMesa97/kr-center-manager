import { describe, expect, it } from 'vitest'
import { liczbaZPola, pozycjeDoKorekty, sprawdzKorekte } from '../lib/korektaDokumentu'

const poz = [
  { component_id: 1, quantity: 10, etykieta: 'Zawias', jednostka: 'szt' },
  { component_id: 2, quantity: 4, etykieta: 'Klamka', jednostka: 'szt' },
  { component_id: 1, quantity: 2, etykieta: 'Zawias', jednostka: 'szt' },
]

describe('korekta PZ / MM (audyt UX, etap 1)', () => {
  it('sumuje pozycje po komponencie i odejmuje wcześniejsze korekty', () => {
    const p = pozycjeDoKorekty(poz, [{ component_id: 1, quantity: 3 }, { component_id: 9, quantity: 5 }])
    expect(p).toEqual([
      { component_id: 1, etykieta: 'Zawias', jednostka: 'szt', przyjeto: 12, skorygowano: 3, teraz: 9 },
      { component_id: 2, etykieta: 'Klamka', jednostka: 'szt', przyjeto: 4, skorygowano: 0, teraz: 4 },
    ])
  })

  it('wysyła tylko zmienione pozycje, z przecinkiem dziesiętnym', () => {
    const p = pozycjeDoKorekty(poz, [])
    const w = sprawdzKorekte(p, { 1: '11,5', 2: '4' })
    expect(w.bledy).toEqual([])
    expect(w.pozycje).toEqual([{ component_id: 1, quantity_new: 11.5 }])
    expect(w.opis).toEqual(['Zawias: 12 → 11.5 szt'])
  })

  it('nie pozwala zwiększyć ani zejść poniżej zera', () => {
    const p = pozycjeDoKorekty(poz, [])
    const w = sprawdzKorekte(p, { 1: '13', 2: '-1' })
    expect(w.pozycje).toEqual([])
    expect(w.bledy).toHaveLength(2)
    expect(w.bledy[0]).toContain('tylko w dół')
  })

  it('puste pole = bez zmian; zero dozwolone', () => {
    const p = pozycjeDoKorekty(poz, [])
    expect(sprawdzKorekte(p, { 1: '', 2: '0' }).pozycje).toEqual([{ component_id: 2, quantity_new: 0 }])
    expect(liczbaZPola('abc')).toBeNull()
  })
})
