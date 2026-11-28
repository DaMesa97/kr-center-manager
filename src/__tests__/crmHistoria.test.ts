import { describe, expect, it } from 'vitest'
import { etykietaDnia, grupujPoDniach, najwazniejsze, zbudujHistorie } from '../lib/crmHistoria'
import type { CrmMail, CrmRozmowa, CrmZdarzenie } from '../types/crm'

const roz = (p: Partial<CrmRozmowa>): CrmRozmowa => ({ id: 'r', kierunek: 'przychodzaca', odebrana: true, czas_s: 414, podsumowanie: null, data_rozmowy: null, created_at: '2026-11-27T09:52:00', status_przetwarzania: 'przetworzona', blad: null, oferta_id: null, ...p }) as CrmRozmowa
const mail = (p: Partial<CrmMail>): CrmMail => ({ id: 'm', kierunek: 'wychodzacy', temat: 'Re: wizualizacja', podsumowanie: null, data: '2026-11-27T15:11:00', created_at: '2026-11-27T15:11:00', do_adresy: ['k@x.pl'], od_adres: null, od_nazwa: null, zalaczniki: null, message_id: null, ...p }) as CrmMail
let n = 0
const zd = (p: Partial<CrmZdarzenie>): CrmZdarzenie => ({ id: ++n, lead_id: 'L', oferta_id: null, typ: 'analiza', opis: null, dane: null, kto: null, created_at: '2026-11-27T10:00:00', ...p })
const names = new Map<string, string>()

describe('zbudujHistorie', () => {
  it('dokleja analizę, cenę i ofertę zleconą do rozmowy (jeden wiersz z plakietkami)', () => {
    const w = zbudujHistorie(
      [
        zd({ typ: 'analiza', opis: 'klient: …', dane: { rozmowa_id: 'r1' } }),
        zd({ typ: 'wartosc_wstepna', opis: 'Cena orientacyjna z rozmowy: 7860 zł', dane: { rozmowa_id: 'r1', kwota: 7860, zrodlo: 'rozmowa' } }),
        zd({ typ: 'oferta_zlecona', oferta_id: 'o1', opis: 'Ustalenia gotowe — oferta czeka na akceptację handlowca (automat ofert wyłączony).', dane: { rozmowa_id: 'r1' } }),
      ],
      [roz({ id: 'r1', podsumowanie: 'Klientka chce 2 drzwi' })],
      [],
      names,
    )
    expect(w).toHaveLength(1)
    expect(w[0].typ).toBe('Rozmowa od klienta')
    expect(w[0].meta).toBe('6:54')
    expect(w[0].plakietki.map((p) => p.tekst)).toEqual(['cena orientacyjna ~7 860 zł', 'oferta czeka na akceptację'])
    expect(w[0].ofertaId).toBe('o1')
    expect(w[0].doklejone).toHaveLength(3)
  })

  it('mail od nas: „wykryty w poczcie” i zamknięte zadanie doklejone, szum z podsumowania znika', () => {
    const w = zbudujHistorie(
      [
        zd({ typ: 'mail_wyslany', dane: { mail_id: 'm1', zrodlo: 'imap' } }),
        zd({ typ: 'zadanie_zrobione', dane: { mail_id: 'm1', zrodlo: 'imap', akcja: 'follow_up' } }),
      ],
      [],
      [mail({ id: 'm1', podsumowanie: 'Mail do klienta z bazy (k@x.pl), zadanie „follow_up” zamknięte.' })],
      names,
    )
    expect(w).toHaveLength(1)
    expect(w[0].opis).toBe('„Re: wizualizacja”')
    expect(w[0].plakietki[0].tekst).toBe('zamknięte zadanie: Zapytaj o decyzję')
    expect(w[0].doklejone).toHaveLength(2)
  })

  it('nieodebrana: drugi wpis doklejony; mail z „wyslano” staje się „Oferta wysłana”', () => {
    const w = zbudujHistorie(
      [zd({ typ: 'nieodebrana', dane: { rozmowa_id: 'r2' } }), zd({ typ: 'wyslano', oferta_id: 'o2', dane: { mail_id: 'm2' } })],
      [roz({ id: 'r2', odebrana: false, created_at: '2026-11-28T12:50:00' })],
      [mail({ id: 'm2', temat: 'Oferta drzwi' })],
      names,
    )
    expect(w.map((x) => x.typ)).toEqual(['Nieodebrana', 'Oferta wysłana'])
    expect(w[0].rodzaj).toBe('nieodebrana')
    expect(w[1].rodzaj).toBe('kamien')
    expect(w[1].ofertaId).toBe('o2')
  })

  it('wpisy bez rozmowy / maila: nowy klient = najważniejsze, analiza i błąd techniczne, notatka handlowca widoczna', () => {
    const w = zbudujHistorie(
      [
        zd({ typ: 'lead_utworzony', opis: 'Nowy lead z telefonu', created_at: '2026-11-25T16:56:00' }),
        zd({ typ: 'blad', opis: 'Nie udało się pobrać nagrania', created_at: '2026-11-25T17:09:00' }),
        zd({ typ: 'analiza', opis: 'x', created_at: '2026-11-25T17:15:00' }),
        zd({ typ: 'analiza', opis: 'notatka handlowca, zapytanie: Klient chce 3 drzwi', dane: { zrodlo: 'notatka' }, created_at: '2026-11-25T18:00:00' }),
      ],
      [],
      [],
      names,
    )
    const po = Object.fromEntries(w.map((x) => [x.typ, x]))
    expect(po['Nowy klient'].rodzaj).toBe('kamien')
    expect(po['Błąd'].techniczny).toBe(true)
    expect(po['Analiza rozmowy'].techniczny).toBe(true)
    expect(po['Notatka handlowca'].techniczny).toBe(false)
    expect(po['Notatka handlowca'].opis).toBe('Klient chce 3 drzwi')
  })

  it('załączniki: obrazki ze stopki nie liczą się do plakietki', () => {
    const w = zbudujHistorie([], [], [mail({ id: 'm3', kierunek: 'przychodzacy', zalaczniki: [{ nazwa: 'wizualizacja.png', rozmiar: 300000 }, { nazwa: 'image001.png', rozmiar: 4000 }] })], names)
    expect(w[0].plakietki.map((p) => p.tekst)).toEqual(['1 załącznik'])
  })
})

describe('przygotowanie jednej oferty', () => {
  it('kolejne zlecenia, odpowiedzi i przeliczenia tej samej oferty = jeden wiersz z liczbą poprawek', () => {
    const w = zbudujHistorie(
      [
        zd({ typ: 'oferta_zlecona', oferta_id: 'o1', kto: 'u1', opis: 'Handlowiec zaakceptował ustalenia — oferta liczy się.', created_at: '2026-11-27T23:56:00' }),
        zd({ typ: 'brak_kandydatow', oferta_id: 'o1', opis: 'brak', created_at: '2026-11-27T23:57:00' }),
        zd({ typ: 'oferta_zlecona', oferta_id: 'o1', kto: 'u1', opis: 'odpowiedzi 1', created_at: '2026-11-27T23:58:00' }),
        zd({ typ: 'oferta_zlecona', oferta_id: 'o1', kto: 'u1', opis: 'odpowiedzi 2', created_at: '2026-11-28T00:03:00' }),
        zd({ typ: 'przeliczono', oferta_id: 'o1', opis: 'policzona', created_at: '2026-11-28T19:54:00' }),
        zd({ typ: 'oferta_zlecona', oferta_id: 'o2', kto: 'u1', opis: 'inna oferta', created_at: '2026-11-26T10:00:00' }),
      ],
      [],
      [],
      new Map([['u1', 'Tymek']]),
    )
    expect(w).toHaveLength(2)
    expect(w[0].typ).toBe('Oferta przygotowywana')
    expect(w[0].opis).toBe('odpowiedzi 2')
    expect(w[0].meta).toBe('Tymek')
    expect(w[0].techniczny).toBe(false)
    expect(w[0].plakietki[0].tekst).toBe('3 poprawki')
    expect(w[0].doklejone).toHaveLength(5)
    expect(w[1].typ).toBe('Oferta zlecona do przeliczenia')
  })
})

describe('dni i pasek najważniejszych', () => {
  const teraz = new Date(2026, 10, 28, 22, 0)
  it('etykieta dnia', () => {
    expect(etykietaDnia('2026-11-28T12:50:00', teraz)).toBe('Dziś · sobota 28.11')
    expect(etykietaDnia('2026-11-27T12:50:00', teraz)).toBe('Wczoraj · piątek 27.11')
    expect(etykietaDnia('2026-11-26T12:50:00', teraz)).toBe('Czwartek 26.11')
    expect(etykietaDnia('2025-11-26T12:50:00', teraz)).toBe('Środa 26.11.2025')
  })

  it('grupuje po dniach i składa pasek: najważniejsze od najstarszego + ostatni kontakt', () => {
    const w = zbudujHistorie(
      [zd({ typ: 'lead_utworzony', created_at: '2026-11-25T16:56:00' }), zd({ typ: 'wyslano', dane: { mail_id: 'm2' } })],
      [roz({ id: 'r2', odebrana: false, created_at: '2026-11-28T12:50:00' })],
      [mail({ id: 'm2', data: '2026-11-26T09:51:00' })],
      names,
    )
    expect(grupujPoDniach(w, teraz).map((d) => d.dzien)).toEqual(['Dziś · sobota 28.11', 'Czwartek 26.11', 'Środa 25.11'])
    expect(najwazniejsze(w, teraz)).toEqual([
      { tekst: 'Nowy klient', kiedy: 'śr 25.11', ton: 'kamien' },
      { tekst: 'Oferta wysłana', kiedy: 'czw 26.11', ton: 'kamien' },
      { tekst: 'Ostatni kontakt', kiedy: 'dziś 12:50 · nieodebrana', ton: 'nieodebrana' },
    ])
  })
})
