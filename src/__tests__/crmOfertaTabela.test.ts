import { describe, it, expect } from 'vitest'
import { dobierzZdjecia, grupyCennika, pozycjeZRozpiski, domyslneLiczenie, doPdf, kluczCeny, policz, pytania, zakresZdanie, zastosujZmiany, rozdzielWejscie, type DaneOfertyT, type Zmiana } from '../../supabase/functions/crm-oferta-tabela/logika.ts'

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

describe('wizualizacja — dobierzZdjecia', () => {
  const kat = [
    { producent: 'KR Center', model: 'Verona Black 02', okleina_kolor: 'Kaszmir PRO Line', plik: 'modele/kr/vb02-k.png' },
    { producent: 'KR Center', model: 'Verona Black 02', okleina_kolor: 'Dąb PRO Line', plik: 'modele/kr/vb02-d.png' },
    { producent: 'KR Center', model: 'G-01 PROMO', okleina_kolor: null, plik: 'modele/kr/g-01.png' },
    { producent: 'DRE', model: 'STANDARD', okleina_kolor: null, plik: 'modele/dre/standard-81-1.png' },
    { producent: 'DRE', model: 'STANDARD 10', okleina_kolor: null, plik: 'modele/dre/standard-10-97-3.png' },
    { producent: 'DRE', model: 'STANDARD 10', okleina_kolor: null, plik: 'modele/dre/standard-10-81-1.png' },
    { producent: 'DRE', model: 'ESTRA 8', okleina_kolor: null, plik: 'modele/dre/estra-8.png' },
  ]
  const p = (lp: number, nazwa: string, opis = '') => ({ ...poz(lp, 100, 1, nazwa), opis })
  it('KR: model + okleina z opisu; bez okleiny przy kilku wariantach — brak zdjęcia', () => {
    const z = dobierzZdjecia([p(1, 'Skrzydło Verona 02 Black', 'okleina Dąb PRO Line, 80 prawe'), p(2, 'Verona Black 02'), p(3, 'Ościeżnica regulowana Verona'), p(4, 'Drzwi Bastion Titan, model G-01')], kat, 'KR Center')
    expect(z.map((x) => [x.plik, x.lp])).toEqual([['modele/kr/vb02-d.png', [1]], ['modele/kr/g-01.png', [4]]])
  })
  it('DRE: najdłuższy model (STANDARD 10, nie STANDARD), jedno zdjęcie na model, inny producent = nic', () => {
    const poz2 = [p(1, 'Skrzydło STANDARD 10, bezprzylgowe — pokojowe'), p(2, 'Skrzydło STANDARD 10 — łazienkowe'), p(3, 'Skrzydło ESTRA 80')]
    expect(dobierzZdjecia(poz2, kat, 'DRE').map((x) => [x.plik, x.lp])).toEqual([['modele/dre/standard-10-81-1.png', [1, 2]]])
    expect(dobierzZdjecia(poz2, kat, 'Erkado')).toEqual([])
  })
})

describe('rodzaj „Cennik (rozpiska)”', () => {
  it('grupy cennika: KR wg rodzaju drzwi, DRE całość', () => {
    expect(grupyCennika('KR Center', 'wewnetrzne')).toEqual(['wewnetrzne'])
    expect(grupyCennika('KR Center', 'zewnetrzne')).toEqual(['zewnetrzne-ulotka', 'zewnetrzne-katalog', 'bastion'])
    expect(grupyCennika('KR Center', 'oba')).toBeNull()
    expect(grupyCennika('DRE', 'wewnetrzne')).toBeNull()
  })
  it('pozycje z rozpiski: bez ceny = 0 (cennik albo pytanie), brutto ÷ stawka z rozpiski', () => {
    const p = pozycjeZRozpiski([
      { nazwa: 'Skrzydło Verona 02 80', opis: 'czarne, 2× lewe', ilosc: 2, jm: '', cena_netto_szt: 0, cena_brutto_szt: 0 },
      { nazwa: 'Klamka Orlando', opis: '', ilosc: 0, jm: 'szt.', cena_netto_szt: 0, cena_brutto_szt: 108 },
      { nazwa: '  ', opis: '', ilosc: 1, jm: '', cena_netto_szt: 5, cena_brutto_szt: 0 },
    ], '8%')
    expect(p).toHaveLength(2)
    expect(p[0]).toMatchObject({ lp: 1, netto_szt: 0, netto: 0, ilosc: 2, jm: 'szt.', zrodlo: 'wiadomosc' })
    expect(p[1]).toMatchObject({ lp: 2, netto_szt: 100, netto: 100, ilosc: 1 })
  })
})

describe('rodzaj „Sklep”', () => {
  const sklepowa = { ...poz(1, 1000, 2, 'Drzwi Otto 49'), zrodlo: 'sklep' as const, sklep: { product_id: 31052, wybory: { Rozmiar: '100', Kierunek: 'prawe' }, brutto_szt: 1230 } }
  it('zmiana z produktem sklepu: wiersz zachowuje produkt i wybory (koszyk), usunięta pozycja znika', () => {
    const nowa = { ...poz(0, 800, 1, 'Drzwi Libre 31'), zrodlo: 'sklep' as const, sklep: { product_id: 40000, wybory: { Rozmiar: '90' }, brutto_szt: 984 } }
    const z: Zmiana = { tekst: 'poz 1 na Libre 31 90', stan: 'gotowa', rabat: null, niezrozumiane: [], uwagi: [], uslugi: [],
      propozycje: [{ id: 'p1', akcja: 'zmien', lp: 1, przed: sklepowa, po: [nowa], cena: 'sklep', opis: 'poz. 1: Otto 49 → Libre 31' }] }
    const w = zastosujZmiany([sklepowa, poz(2, 100)], [], domyslneLiczenie('sklep'), z, new Set(['p1']))
    expect(w.pozycje[0]).toMatchObject({ lp: 1, nazwa: 'Drzwi Libre 31', netto: 800, sklep: { product_id: 40000, wybory: { Rozmiar: '90' } } })
    expect(w.pozycje[1].sklep).toBeUndefined()
  })
  it('VAT 23% bez montażu: bez pytań o montaż i zakres', () => {
    const l = { ...domyslneLiczenie('sklep'), vat: '23%' as const }
    expect(pytania(baza({ pozycje: [sklepowa], uslugi: [], z_montazem: false }), l)).toEqual([])
    expect(zakresZdanie(l.zakres, false)).toBe('Dostawa towaru, bez montażu.')
  })
})

describe('rozdzielWejscie (16.12: tekst handlowca osobno od maili klienta)', () => {
  it('oferta sprzed 16.12 (bez wejscie) → null, liczenie jak dotąd', () => {
    expect(rozdzielWejscie('rabat 10%\n\n---\n\nMail od klienta', null)).toBeNull()
    expect(rozdzielWejscie('cokolwiek', undefined)).toBeNull()
  })
  it('tekst handlowca na początku, reszta = źródła klienta', () => {
    const t = 'Rabat 5%.\n\n---\n\nMail od klienta z 1.12:\nproszę o rabat 10%\n\n---\n\nRozmowa telefoniczna z 2.12:\nbiorę Titan'
    expect(rozdzielWejscie(t, { handlowiec: 'Rabat 5%.' })).toEqual({ handlowiec: 'Rabat 5%.', zrodla: 'Mail od klienta z 1.12:\nproszę o rabat 10%\n\n---\n\nRozmowa telefoniczna z 2.12:\nbiorę Titan' })
  })
  it('bez tekstu handlowca całość to źródła; sam tekst handlowca → puste źródła', () => {
    expect(rozdzielWejscie('Mail od klienta: 2 szt.', { handlowiec: '' })).toEqual({ handlowiec: '', zrodla: 'Mail od klienta: 2 szt.' })
    expect(rozdzielWejscie('Otto 49 orzech', { handlowiec: 'Otto 49 orzech' })).toEqual({ handlowiec: 'Otto 49 orzech', zrodla: '' })
  })
  it('tekst nie zaczyna się od tekstu handlowca → całość jako źródła (nic nie ginie)', () => {
    expect(rozdzielWejscie('inny tekst', { handlowiec: 'dopłata 200 zł' })).toEqual({ handlowiec: 'dopłata 200 zł', zrodla: 'inny tekst' })
  })
})
