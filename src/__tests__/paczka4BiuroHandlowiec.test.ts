// 11.12 (audyt UX, iteracja 3, Paczka 4 „Biuro i handlowiec”): czysta logika nowych zachowań.
import { describe, expect, it } from 'vitest'
import type { Order } from '../types'
import type { CrmMail, CrmRozmowa, CrmZdarzenie } from '../types/crm'
import { zdarzenieLabel } from '../types/crm'
import { createEmptyProductionStages } from '../utils'
import { szkicDoPrzywrocenia } from '../lib/crmSzkicNotatki'
import { waznoscOferty } from '../lib/crmOferta'
import { STAN_ZAMOWIENIA, stanZamowienia, uwagiZamowienia, type ZamowienieSklep } from '../lib/crmZamowienia'
import { zbudujHistorie } from '../lib/crmHistoria'
import { radaBezDniaTrasy, specyfikacja } from '../lib/kartaZlecenia'
import { podsumowaniePilnych } from '../lib/pilneMasowo'
import { complaintFixFields } from '../lib/stationLogic'

describe('CRM — szkic notatki (U13)', () => {
  it('przywraca szkic tylko, gdy różni się od zapisanej notatki', () => {
    expect(szkicDoPrzywrocenia(null, 'drzwi 90')).toBeNull()
    expect(szkicDoPrzywrocenia('drzwi 90 ', 'drzwi 90')).toBeNull()
    expect(szkicDoPrzywrocenia('drzwi 90, antracyt', 'drzwi 90')).toBe('drzwi 90, antracyt')
    expect(szkicDoPrzywrocenia('nowa', null)).toBe('nowa')
    // wyczyszczona notatka to też niezapisana zmiana
    expect(szkicDoPrzywrocenia('', 'drzwi 90')).toBe('')
  })
})

describe('CRM — ważność oferty ze sklepu (U56)', () => {
  const teraz = Date.parse('2026-12-11T12:00:00')
  it('„ważna do DD.MM” albo „wygasła” dla wysłanej / do sprawdzenia', () => {
    expect(waznoscOferty({ status: 'wyslana', rodzaj: 'sklep', link_wazny_do: '2026-12-18T12:00:00' }, teraz)).toEqual({ tekst: 'ważna do 18.12', wygasla: false })
    expect(waznoscOferty({ status: 'do_sprawdzenia', rodzaj: null, link_wazny_do: '2026-12-10T12:00:00' }, teraz)).toEqual({ tekst: 'wygasła', wygasla: true })
  })
  it('bez terminu, oferta PDF albo zamknięta — nic', () => {
    expect(waznoscOferty({ status: 'wyslana', rodzaj: 'sklep', link_wazny_do: null }, teraz)).toBeNull()
    expect(waznoscOferty({ status: 'wyslana', rodzaj: 'oficjalna', link_wazny_do: '2026-12-18T12:00:00' }, teraz)).toBeNull()
    expect(waznoscOferty({ status: 'zaakceptowana', rodzaj: 'sklep', link_wazny_do: '2026-12-10T12:00:00' }, teraz)).toBeNull()
    expect(waznoscOferty({ status: 'wyslana', rodzaj: 'sklep', link_wazny_do: 'zła data' }, teraz)).toBeNull()
  })
})

describe('CRM — zamówienie, którego zlecenie czeka w Weryfikacji (U63)', () => {
  const zlecenie = (extra: Record<string, unknown> = {}): Order =>
    ({ id: 1, order_number: '4685', category: 'STA', extra_fields: extra, release_date: null, shipped_at: null, production_stages: createEmptyProductionStages('STA') }) as unknown as Order
  const zam = (p: Partial<ZamowienieSklep> = {}): ZamowienieSklep =>
    ({ bl_id: 1, pozycje: [{ nazwa: 'Drzwi zewnętrzne Otto 01', atrybuty: null, sku: null, ilosc: 1, cena: 3800 }], paczki: [], paczka_nr: null, ...p }) as unknown as ZamowienieSklep

  it('needs_review → „Czeka na weryfikację”, bez flagi → w produkcji', () => {
    expect(stanZamowienia(zam(), [zlecenie({ needs_review: true })], 0, 'W produkcji')).toBe('weryfikacja')
    expect(STAN_ZAMOWIENIA.weryfikacja.label).toBe('Czeka na weryfikację')
    expect(stanZamowienia(zam(), [zlecenie()], 0, 'W produkcji')).toBe('prod')
  })
  it('reklamacja i wysyłka mają pierwszeństwo przed weryfikacją', () => {
    expect(stanZamowienia(zam(), [zlecenie({ needs_review: true })], 1, null)).toBe('reklamacja')
    expect(stanZamowienia(zam({ paczki: [{ nr: '1', kurier: 'dpd', status: 4, status_at: null }] }), [zlecenie({ needs_review: true })], 0, null)).toBe('wyslane')
  })
  it('list przewozowy przy zleceniu w weryfikacji — dalej „wymaga uwagi”', () => {
    const z = zam({ paczki: [{ nr: '1', kurier: 'dpd', status: 0, status_at: null }] })
    expect(uwagiZamowienia(z, [zlecenie({ needs_review: true })], 'weryfikacja', null)).toContain('list przewozowy już jest, a zlecenie KR jeszcze w produkcji')
  })
})

describe('CRM — ślad w historii klienta (3.17, F)', () => {
  it('zmiana statusu umowy: rodzaj, numer, było → jest', () => {
    expect(zdarzenieLabel('umowa_status', { rodzaj: 'umowa', numer: '12/12/2026', bylo: 'projekt', jest: 'wyslana' })).toBe('Umowa nr 12/12/2026: Projekt → Wysłana')
    expect(zdarzenieLabel('umowa_status', { rodzaj: 'protokol', bylo: 'wyslana', jest: 'podpisana' })).toBe('Protokół odbioru: Wysłana → Podpisana')
    expect(zdarzenieLabel('notatka', { zrodlo: 'reczna' })).toBe('Notatka handlowca')
  })

  it('historia: notatka z treścią, zmiana statusu bez powtórzenia etykiety w opisie', () => {
    const z = (p: Partial<CrmZdarzenie>): CrmZdarzenie =>
      ({ id: 0, lead_id: 'L', oferta_id: null, typ: 'notatka', opis: null, dane: null, kto: 'u1', created_at: '2026-12-11T10:00:00Z', ...p }) as unknown as CrmZdarzenie
    const opisUmowy = zdarzenieLabel('umowa_status', { rodzaj: 'umowa', numer: '7', bylo: 'projekt', jest: 'podpisana' })
    const wpisy = zbudujHistorie(
      [
        z({ id: 1, typ: 'notatka', opis: 'drzwi 90 antracyt', dane: { zrodlo: 'reczna' } }),
        z({ id: 2, typ: 'umowa_status', opis: opisUmowy, dane: { rodzaj: 'umowa', numer: '7', bylo: 'projekt', jest: 'podpisana' }, created_at: '2026-12-11T11:00:00Z' }),
      ],
      [] as CrmRozmowa[],
      [] as CrmMail[],
      new Map([['u1', 'Ola']]),
    )
    const notatka = wpisy.find((w) => w.zrodloTyp === 'notatka')
    const umowa = wpisy.find((w) => w.zrodloTyp === 'umowa_status')
    expect(notatka?.typ).toBe('Notatka handlowca')
    expect(notatka?.opis).toBe('drzwi 90 antracyt')
    expect(notatka?.meta).toBe('Ola')
    expect(umowa?.typ).toBe('Umowa nr 7: Projekt → Podpisana')
    expect(umowa?.opis).toBe('')
  })
})

describe('karta zlecenia — słownik i plan (U3, U8)', () => {
  it('„Braki” zamiast „Usterki”, Uwagi tylko w osobnej sekcji', () => {
    const o = { model: 'X', notes: 'pilne', defects: 'brak klamki' } as unknown as Order
    expect(specyfikacja(o)).toEqual([
      { etykieta: 'Model', wartosc: 'X' },
      { etykieta: 'Braki', wartosc: 'brak klamki' },
    ])
  })
  it('rada bez dnia trasy zależna od roli', () => {
    expect(radaBezDniaTrasy(true)).toBe('uzupełnij dzień trasy w Kontrahentach')
    expect(radaBezDniaTrasy(false)).toBe('zapytaj logistykę o dzień trasy')
  })
})

describe('stanowisko — reklamacja (3.19)', () => {
  it('braki z pierwotnego zlecenia, wszystkie pola', () => {
    const f = complaintFixFields({ what_complained: 'skrzydło', reason: 'rysa', defects: 'brak wizjera' } as unknown as Order)
    expect(f.map((x) => x.label)).toEqual(['Reklamowane', 'Powód reklamacji', 'Braki z pierwotnego zlecenia'])
  })
})

describe('PILNE na zaznaczonych — podsumowanie (U110/T5)', () => {
  it('wszystko zapisane', () => {
    expect(podsumowaniePilnych(true, 20, 20)).toEqual({ tekst: 'PILNE: 20 z 20', wariant: 'success' })
    expect(podsumowaniePilnych(false, 3, 3)).toEqual({ tekst: 'Zdjęto PILNE: 3 z 3', wariant: 'success' })
  })
  it('część niezapisana — liczba z bazy i numery, które zostały', () => {
    const p = podsumowaniePilnych(true, 18, 20, ['4685', '4690'])
    expect(p.wariant).toBe('error')
    expect(p.tekst).toBe('PILNE: 18 z 20. Bez zmiany: 4685, 4690 — zostały zaznaczone')
    expect(podsumowaniePilnych(true, 0, 7, ['1', '2', '3', '4', '5', '6', '7']).tekst).toContain('1, 2, 3, 4, 5…')
  })
})
