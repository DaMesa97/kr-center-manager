import { describe, expect, it } from 'vitest'
import { dniReklamacji, doPrzypisania, klientReklamacji, numerReklamacji, pasujeReklamacja, szukajReklamacji, wymagaReakcji, type CrmReklamacja } from '../lib/crmReklamacje'

const teraz = new Date('2026-12-01T12:00:00')
const rek = (p: Partial<CrmReklamacja>): CrmReklamacja => ({
  id: 'r1', numer: 3, lead_id: 'l1', status: 'w_toku', rodzaj: 'wada', wynik: null, opis: 'Wkładka za krótka', notatka: null,
  nr_zamowienia: '50043032', bl_id: null, termin: null, zrodlo: 'mail',
  ostatnia_aktywnosc_at: '2026-12-01T10:00:00', zamknieta_at: null, zamknieta_kto: null, created_by: null,
  created_at: '2026-11-25T09:00:00', updated_at: '2026-12-01T10:00:00',
  lead: { id: 'l1', nazwa: 'Seweryn', email: 'klient@example.com', telefon: '600100200', miejscowosc: 'Łódź', status: 'nowy' },
  ...p,
})

describe('crmReklamacje', () => {
  it('numer R-n', () => {
    expect(numerReklamacji({ numer: 12 })).toBe('R-12')
  })

  it('wymaga reakcji: nowa zawsze, zamknięta nigdy', () => {
    expect(wymagaReakcji(rek({ status: 'nowa' }), teraz)).toBe(true)
    expect(wymagaReakcji(rek({ status: 'zamknieta', termin: '2026-11-01' }), teraz)).toBe(false)
  })

  it('wymaga reakcji: w toku bez ruchu od ponad 2 dni', () => {
    expect(wymagaReakcji(rek({}), teraz)).toBe(false)
    expect(wymagaReakcji(rek({ ostatnia_aktywnosc_at: '2026-11-28T10:00:00', updated_at: '2026-11-28T10:00:00' }), teraz)).toBe(true)
  })

  it('wymaga reakcji: minął termin także przy „czeka…”', () => {
    expect(wymagaReakcji(rek({ status: 'czeka_dostawca', termin: '2026-12-01' }), teraz)).toBe(true)
    expect(wymagaReakcji(rek({ status: 'czeka_dostawca', termin: '2026-12-05' }), teraz)).toBe(false)
    expect(wymagaReakcji(rek({ status: 'czeka_klient', ostatnia_aktywnosc_at: '2026-11-01T00:00:00', updated_at: '2026-11-01T00:00:00' }), teraz)).toBe(false)
  })

  it('filtry', () => {
    expect(pasujeReklamacja(rek({}), 'otwarte', teraz)).toBe(true)
    expect(pasujeReklamacja(rek({ status: 'zamknieta' }), 'otwarte', teraz)).toBe(false)
    expect(pasujeReklamacja(rek({ status: 'zamknieta' }), 'zamknieta', teraz)).toBe(true)
    expect(pasujeReklamacja(rek({ status: 'zamknieta' }), 'wszystkie', teraz)).toBe(true)
    expect(pasujeReklamacja(rek({ status: 'nowa' }), 'reakcja', teraz)).toBe(true)
  })

  it('dni: do dziś albo do zamknięcia', () => {
    expect(dniReklamacji(rek({}), teraz)).toBe(6)
    expect(dniReklamacji(rek({ zamknieta_at: '2026-11-27T09:00:00' }), teraz)).toBe(2)
  })

  it('szukanie po kliencie, numerze sprawy, zamówieniu i opisie', () => {
    const r = rek({})
    expect(szukajReklamacji(r, 'sewer')).toBe(true)
    expect(szukajReklamacji(r, 'R-3')).toBe(true)
    expect(szukajReklamacji(r, '50043032')).toBe(true)
    expect(szukajReklamacji(r, 'wkładka')).toBe(true)
    expect(szukajReklamacji(r, '600 100 200')).toBe(true)
    expect(szukajReklamacji(r, 'kowalski')).toBe(false)
    expect(szukajReklamacji(r, '  ')).toBe(true)
  })
  // 01.12 (właściciel: SUUS przysłał mail o szkodzie → reklamacja klienta przesyłki, przewoźnik nie jest klientem)
  it('od przewoźnika bez klienta: do przypisania, wymaga reakcji, czytelna nazwa; szukanie po przewoźniku i nr przesyłki', () => {
    const r = rek({ lead_id: null, lead: null, status: 'w_toku', rodzaj: 'transport', przewoznik: 'SUUS', nr_przesylki: 'MKRI260131552' })
    expect(doPrzypisania(r)).toBe(true)
    expect(wymagaReakcji(r, teraz)).toBe(true)
    expect(klientReklamacji(r)).toBe('Przewoźnik SUUS — klient do przypisania')
    expect(szukajReklamacji(r, 'suus')).toBe(true)
    expect(szukajReklamacji(r, 'MKRI260131552')).toBe(true)
    // z klientem: zwykła reklamacja
    const z = rek({ przewoznik: 'SUUS', nr_przesylki: 'MKRI260131552' })
    expect(doPrzypisania(z)).toBe(false)
    expect(klientReklamacji(z)).toBe('Seweryn')
    expect(wymagaReakcji(z, teraz)).toBe(false)
    // stara reklamacja bez klienta i bez przewoźnika (przed migracją): bez zmian
    expect(doPrzypisania(rek({ lead_id: null, lead: null }))).toBe(false)
    expect(klientReklamacji(rek({ lead_id: null, lead: null }))).toBe('—')
  })
})
