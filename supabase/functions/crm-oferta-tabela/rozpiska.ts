// Rodzaj „Cennik (rozpiska)” nowego liczenia ofert (04.12.2026): AI tylko przepisuje rozpiskę (mail klienta, wiadomość
// handlowca, skan papierowej rozpiski po pomiarze) na elementy do wyceny — BEZ cen. Ceny wstawia kod z crm.cennik_pozycje
// (wycenaZCennika), czego nie da się jednoznacznie dopasować → pytanie o cenę w tabeli. Zasady jak w skillu wycena-drzwi
// (każdy element osobno, ościeżnica po murze, WC = łazienka), ale przy rozbieżnościach obowiązują ustalenia z Tymkiem.

const POZ = {
  type: 'object',
  properties: {
    nazwa: { type: 'string', description: 'Element i model jak w rozpisce, np. „Skrzydło Verona 02 80”, „Ościeżnica regulowana”, „Klamka Orlando”, „Szyld WC”' },
    opis: { type: 'string', description: 'Parametry w jednej linii: okleina/kolor, szerokość, kierunek (np. „2× lewe, 1× prawe”), zamek (klucz/WC/wkładka), mur lub zakres ościeżnicy, pomieszczenia; bez cen' },
    ilosc: { type: 'number', description: 'Łączna ilość tego elementu; 0 gdy rozpiska nie mówi' },
    jm: { type: 'string', description: 'szt. / kpl.; pusty gdy nie wiadomo' },
    cena_netto_szt: { type: 'number', description: 'Cena netto za szt. TYLKO gdy podana wprost w rozpisce; inaczej 0' },
    cena_brutto_szt: { type: 'number', description: 'Cena brutto za szt. TYLKO gdy podana wprost (jako brutto); inaczej 0' },
  },
  required: ['nazwa', 'opis', 'ilosc', 'jm', 'cena_netto_szt', 'cena_brutto_szt'],
  additionalProperties: false,
} as const

export const SCHEMA_ROZPISKA = {
  type: 'object',
  properties: {
    producent: { type: 'string', description: 'KR Center, DRE albo inny — gdy wynika z rozpiski (marka, nazwy modeli); pusty gdy nie wiadomo' },
    rodzaj_drzwi: { type: 'string', enum: ['wewnetrzne', 'zewnetrzne', 'oba'], description: 'Czy rozpiska dotyczy drzwi wewnętrznych, zewnętrznych (wejściowych), czy obu. Drzwi wejściowe do mieszkania z klatki schodowej (wewnątrzklatkowe, antywłamaniowe RC2/RC3, akustyczne dB, np. Bastion) to zewnetrzne, nie wewnętrzne' },
    pozycje: { type: 'array', items: POZ, description: 'Elementy do wyceny, każdy osobno' },
    uslugi: {
      type: 'array',
      description: 'Usługi z kwotą podaną wprost (montaż, demontaż, dostawa, wniesienie…); bez kwoty nie wpisuj',
      items: { type: 'object', properties: { nazwa: { type: 'string' }, netto: { type: 'number' } }, required: ['nazwa', 'netto'], additionalProperties: false },
    },
    vat: { type: 'string', enum: ['8%', '23%', 'brak'], description: 'Stawka VAT TYLKO gdy podana wprost; inaczej brak' },
    uwagi: { type: 'array', items: { type: 'string' }, description: 'Czego brakuje do wyceny albo co jest nieczytelne (np. „pokój 2: nie podano okleiny”)' },
    streszczenie: { type: 'string', description: 'Jedno zdanie: co obejmuje rozpiska (np. „5 kompletów drzwi wewnętrznych KR Center Verona 02, czarne, z ościeżnicami regulowanymi”)' },
  },
  required: ['producent', 'rodzaj_drzwi', 'pozycje', 'uslugi', 'vat', 'uwagi', 'streszczenie'],
  additionalProperties: false,
} as const

export type Rozpiska = {
  producent: string; rodzaj_drzwi: 'wewnetrzne' | 'zewnetrzne' | 'oba'
  pozycje: { nazwa: string; opis: string; ilosc: number; jm: string; cena_netto_szt: number; cena_brutto_szt: number }[]
  uslugi: { nazwa: string; netto: number }[]; vat: '8%' | '23%' | 'brak'; uwagi: string[]; streszczenie: string
}

export function promptRozpiski(producentPodany: string | null, zrodloOpis: string) {
  const system = 'Przepisujesz rozpiskę drzwi (mail klienta, wiadomość handlowca albo skan odręcznej rozpiski po pomiarze) na listę elementów '
    + 'do wyceny z cennika producenta. Odpowiadasz wyłącznie JSON-em wg schematu. NIE podajesz cen z pamięci i NIE liczysz — ceny wstawi program z cennika. ZASADY: '
    + '(1) każdy element to osobna pozycja: skrzydło, ościeżnica, klamka, każdy szyld/rozeta (na klucz, WC, wkładkę), osłonki zawiasów, '
    + 'dopłaty i opcje (podcięcie wentylacyjne, tuleje, dodatkowy zamek, przeszklenie); drzwi zewnętrzne = jedna pozycja drzwi + osobno dopłaty/okucia, jeśli wymienione; '
    + '(2) elementy identyczne (ten sam model, okleina/kolor, szerokość, wariant zamka) łączysz w jedną pozycję z łączną ilością; różnica tylko w kierunku — '
    + 'też łączysz i wpisujesz w opis, np. „2× lewe, 1× prawe”; pomieszczenia wpisz w opis; drzwi wyceniane KOMPLETEM ze skrzydłem i ościeżnicą '
    + '(Bastion, Bastion Interior, Titan) łączysz tylko przy tym samym typie ościeżnicy (regulowana / stała pełna / opaskowa / stalowa) — '
    + 'np. 5 z regulowaną i 2 ze stałą to dwie pozycje; '
    + '(3) wariant zamka: łazienka / WC / toaleta = WC; pokój = na klucz, chyba że rozpiska mówi inaczej; '
    + '(4) ościeżnica: przepisz DOKŁADNIE grubość muru albo zakres regulacji z rozpiski (np. „mur 12 cm”, „OR 10–14”) — przedział dobierze program; '
    + '(5) nie dodajesz elementów, których rozpiska nie wymienia (nie dopisuj klamki ani ościeżnicy „bo zwykle są”); gdy brakuje parametru, '
    + 'od którego zależy cena (model, okleina/kolor, szerokość, rodzaj ościeżnicy), zostaw pozycję z tym, co wiadomo, i wpisz brak do `uwagi`; '
    + '(6) ceny tylko podane wprost (netto albo brutto); usługi z kwotą do `uslugi`; VAT tylko podany wprost; '
    + '(7) skan odręczny: czego nie da się odczytać — do `uwagi`, nie zgaduj; '
    + '(8) nazwa krótka (element + model), parametry w opisie, jedna linia, bez cen.'
  const user = `${zrodloOpis}${producentPodany ? `\nProducent wg handlowca: ${producentPodany}.` : ''}\n\nPrzepisz rozpiskę do JSON.`
  return { system, user }
}
