import { describe, it, expect } from 'vitest'
import { domyslneLiczenie, doPdf, kluczCeny, policz, pytania, zakresZdanie, zastosujZmiany, type DaneOfertyT, type Zmiana } from '../../supabase/functions/crm-oferta-tabela/logika.ts'

const poz = (lp: number, netto_szt: number, ilosc = 1, nazwa = `P${lp}`) => ({ lp, nazwa, opis: '', ilosc, jm: 'szt.', netto_szt, netto: netto_szt * ilosc, brutto_szt_z_pliku: null })
const baza = (over: Partial<DaneOfertyT> = {}): DaneOfertyT => ({
  pozycje: [poz(1, 1000, 2), poz(2, 500)], uslugi: [{ nazwa: 'Montaż', netto: 600 }], z_montazem: true,
  lokal_mieszkalny: true, rodzaj_lokalu: 'dom', powierzchnia_m2: 120, ...over,
})

describe('nowe liczenie ofert — logika kroku 2/3', () => {
  it('pyta o cenę, VAT i zakres; nie pyta o montaż, gdy ma kwotę', () => {
    const d = baza({ pozycje: [poz(1, 1000), poz(2, 0, 1, 'Klamka')] })
    expect(pytania(d, domyslneLiczenie()).map((p) => p.id)).toEqual(['cena-2', 'vat', 'zakres'])
  })
  it('pozycja gratis i montaż za 0 zł', () => {
    const d = baza({ pozycje: [poz(1, 0, 1, 'Osłonki gratis')], uslugi: [{ nazwa: 'Montaż', netto: 0 }] })
    expect(pytania(d, { ...domyslneLiczenie(), vat: '8%', zakres_ok: true }).map((p) => p.id)).toEqual(['montaz'])
  })
  it('bez montażu nie pyta o montaż ani zakres', () => {
    expect(pytania(baza({ z_montazem: false, uslugi: [] }), { ...domyslneLiczenie(), vat: '23%' })).toEqual([])
  })
  it('rabat jedną linijką od towaru, VAT 8%', () => {
    const s = policz(baza(), { ...domyslneLiczenie(), vat: '8%', rabat: { procent: 10, na: 'towar', z_pliku: null } })
    expect(s.towar).toBe(2500); expect(s.rabat).toBe(250); expect(s.netto).toBe(2850)
    expect(s.vat?.vat).toBe(228); expect(s.vat?.brutto).toBe(3078)
  })
  it('ceny od razu po rabacie: bez linijki, ta sama suma', () => {
    const l = { ...domyslneLiczenie(), vat: '23%' as const, po_rabacie: true, rabat: { procent: 10, na: 'towar' as const, z_pliku: null } }
    const p = doPdf(baza(), l)
    expect(p.rabat).toBeNull(); expect(p.pozycje[0].netto_szt).toBe(900); expect(p.sumy.netto).toBe(2850)
    expect(doPdf(baza(), { ...l, po_rabacie: false }).rabat).toEqual({ etykieta: 'Rabat 10%', kwota: 250 })
  })
  it('zdanie o zakresie', () => {
    expect(zakresZdanie(domyslneLiczenie().zakres, true)).toBe('Montaż z dostawą i pomiarem. Oferta nie obejmuje wniesienia, demontażu starych drzwi, utylizacji i obróbki.')
    expect(zakresZdanie({}, false)).toBe('Sam towar, bez dostawy i montażu.')
  })
})

describe('zmiana wiadomością — zastosujZmiany', () => {
  const pozycje = [poz(1, 1000, 2, 'Drzwi 80'), poz(2, 100, 5, 'Klamka'), poz(3, 50, 1, 'Osłonka')]
  const uslugi = [{ nazwa: 'Montaż', netto: 600 }]
  const z: Zmiana = {
    tekst: 'test', stan: 'gotowa', rabat: 5, niezrozumiane: [], uwagi: [],
    propozycje: [
      { id: 'p1', akcja: 'zmien', lp: 1, przed: pozycje[0], po: [{ ...poz(0, 1000, 2, 'Drzwi 90') }], cena: 'bez_zmian', opis: 'poz. 1: 80 → 90' },
      { id: 'p2', akcja: 'zmien', lp: 2, przed: pozycje[1], po: [poz(0, 100, 4, 'Klamka'), poz(0, 0, 1, 'Klamka WC')], cena: 'brak', opis: 'podział klamek' },
      { id: 'p3', akcja: 'usun', lp: 3, przed: pozycje[2], po: [], cena: 'bez_zmian', opis: 'bez osłonki' },
      { id: 'p4', akcja: 'dodaj', lp: 0, przed: null, po: [poz(0, 300, 1, 'Próg')], cena: 'wiadomosc', opis: 'nowy próg' },
    ],
    uslugi: [{ id: 'u1', akcja: 'zmien', nazwa: 'Montaż', przed: uslugi[0], po: { nazwa: 'Montaż', netto: 800 }, opis: 'montaż 800' }],
  }
  it('stosuje zaznaczone: zmiana na miejscu, podział, usunięcie, dodanie, usługa, rabat, historia', () => {
    const w = zastosujZmiany(pozycje, uslugi, domyslneLiczenie(), z, new Set(['p1', 'p2', 'p3', 'p4', 'u1', 'rabat']), { [kluczCeny('p2', 1)]: 120 })
    expect(w.pozycje.map((p) => [p.lp, p.nazwa, p.netto])).toEqual([[1, 'Drzwi 90', 2000], [2, 'Klamka', 400], [3, 'Klamka WC', 120], [4, 'Próg', 300]])
    expect(w.uslugi).toEqual([{ nazwa: 'Montaż', netto: 800 }])
    expect(w.l.rabat.procent).toBe(5); expect(w.l.zmiana).toBeNull(); expect(w.l.historia).toHaveLength(1)
  })
  it('niezaznaczone zostają bez zmian; brak ceny = 0 zł → pytanie', () => {
    const w = zastosujZmiany(pozycje, uslugi, domyslneLiczenie(), z, new Set(['p2']))
    expect(w.pozycje.map((p) => p.nazwa)).toEqual(['Drzwi 80', 'Klamka', 'Klamka WC', 'Osłonka'])
    expect(w.uslugi[0].netto).toBe(600); expect(w.l.rabat.procent).toBe(0)
    expect(pytania({ ...baza(), pozycje: w.pozycje }, { ...domyslneLiczenie(), vat: '8%', zakres_ok: true }).map((p) => p.id)).toEqual(['cena-3'])
  })
})
