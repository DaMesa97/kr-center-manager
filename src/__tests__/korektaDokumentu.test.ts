import { describe, expect, it } from 'vitest'
import { dopiskiPoKorekcie, liczbaZPola, pozycjeDoKorekty, sprawdzKorekte, zdZUwag } from '../lib/korektaDokumentu'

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

describe('Korekta — komunikat po zapisie (Paczka 3, U41/U101/T9)', () => {
  it('numery ZD z uwag pozycji', () => {
    expect(zdZUwag(['Przyjęcie z ZD-2026/12/3', null, 'Przyjęcie z ZD-2026/12/3', 'inne', 'Przyjęcie z ZD-2026/11/9'])).toEqual(['ZD-2026/11/9', 'ZD-2026/12/3'])
  })
  it('status ZD po korekcie: częściowo albo wysłane; bez zmiany — bez dopisku', () => {
    expect(
      dopiskiPoKorekcie({
        zd_statusy: [
          { zd: 'ZD-1', status_przed: 'completed', status_po: 'partial' },
          { zd: 'ZD-2', status_przed: 'completed', status_po: 'sent' },
          { zd: 'ZD-3', status_przed: 'partial', status_po: 'partial' },
        ],
      }),
    ).toEqual([
      'ZD-1 wróciło do „częściowo przyjęte” — reszta znów w drodze',
      'ZD-2 wróciło do „wysłane” — nic nie jest przyjęte, cała ilość znów w drodze',
    ])
  })
  it('rezerwacje: liczba zleceń z bazy, odmiana', () => {
    expect(dopiskiPoKorekcie({ rezerwacje_przeniesione: 5, rezerwacje_zlecen: 1 })).toEqual(['rezerwacje 1 zlecenia (5 szt.) wróciły na magazyn źródłowy'])
    expect(dopiskiPoKorekcie({ rezerwacje_przeniesione: 5, rezerwacje_zlecen: 3 })).toEqual(['rezerwacje 3 zleceń (5 szt.) wróciły na magazyn źródłowy'])
    expect(dopiskiPoKorekcie({ rezerwacje_przeniesione: 0 })).toEqual([])
  })
  it('stara baza (bez zd_statusy) — ostrożny tekst', () => {
    expect(dopiskiPoKorekcie({ zd_otwarte: ['ZD-1'] })).toEqual(['ZD-1 nie jest już zakończone — brakująca ilość znów w drodze'])
  })
})
