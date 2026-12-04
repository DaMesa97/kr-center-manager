import { describe, it, expect } from 'vitest'
import { domyslneLiczenie, doPdf, policz, pytania, zakresZdanie, type DaneOfertyT } from '../../supabase/functions/crm-oferta-tabela/logika.ts'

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
