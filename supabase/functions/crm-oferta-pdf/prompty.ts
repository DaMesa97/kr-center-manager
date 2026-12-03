// Prompty i schematy oferty oficjalnej: odczyt konfiguracji producenta, poprawka handlowca, krótki mail z załącznikiem.
// Zasada: AI przepisuje pozycje i ceny z konfiguracji, NIE liczy (sumy i VAT liczy kod w vat.ts).

import { blokStyluSystem, blokStyluUser, type Styl } from './styl.ts'

export const HANDLOWIEC = { imie: 'Magdalena', podpis: 'Magdalena\nPo Drzwi\ntel. 504 800 103\nkontakt@podrzwi.pl' }

const POZYCJA = {
  type: 'object',
  properties: {
    nazwa: { type: 'string', description: 'Nazwa pozycji jak w konfiguracji, np. „Drzwi zewnętrzne Otto 41 Noir Matt, system Alu extra”' },
    opis: { type: 'string', description: 'Parametry pozycji w jednej linii (kolor, rozmiar, kierunek, przeszklenie, okucia…); pusty, gdy brak' },
    ilosc: { type: 'number', description: 'Ilość z pliku; 0, gdy nie podano' },
    jm: { type: 'string', description: 'Jednostka: szt., kpl., mb, m²; pusty, gdy nie podano' },
    cena_netto_szt: { type: 'number', description: 'Cena jednostkowa netto DOKŁADNIE z pliku; 0, gdy plik nie podaje netto' },
    cena_brutto_szt: { type: 'number', description: 'Cena jednostkowa brutto DOKŁADNIE z pliku; 0, gdy plik nie podaje brutto' },
  },
  required: ['nazwa', 'opis', 'ilosc', 'jm', 'cena_netto_szt', 'cena_brutto_szt'],
  additionalProperties: false,
} as const

export const SCHEMA_ODCZYT = {
  type: 'object',
  properties: {
    producent: { type: 'string', description: 'KR Center, DRE, Bastion, Porta, Erkado, Vivento, Wikęd, Wiśniowski… albo pusty, gdy nie wynika z pliku' },
    pozycje: { type: 'array', items: POZYCJA, description: 'Wszystkie pozycje z ceną: drzwi/skrzydła, ościeżnice, okucia, dopłaty, akcesoria. Każda linia cennikowa osobno.' },
    ceny_w_pliku: { type: 'string', enum: ['netto', 'brutto', 'obie', 'brak'], description: 'Jakie ceny podaje plik' },
    vat_w_pliku: { type: 'string', enum: ['8%', '23%', 'brak'], description: 'Stawka VAT wskazana W PLIKU (np. „VAT 8%”, „ceny zawierają 23% VAT”); brak, gdy plik jej nie podaje' },
    suma_netto: { type: 'number', description: 'Suma netto podana W PLIKU (nie liczona); 0, gdy plik jej nie podaje' },
    suma_brutto: { type: 'number', description: 'Suma brutto podana W PLIKU; 0, gdy plik jej nie podaje' },
    waluta: { type: 'string' },
    uwagi: { type: 'array', items: { type: 'string' }, description: 'Co w pliku jest niejasne lub może być błędnie odczytane (np. nieczytelna kwota, pozycja bez ceny, rabat)' },
    klient_z_pliku: { type: 'string', description: 'Nazwisko/nazwa klienta, jeśli konfiguracja je zawiera; inaczej pusty' },
    streszczenie: { type: 'string', description: 'Jedno zdanie: co jest w konfiguracji (np. „2 komplety drzwi wewnętrznych DRE Estra 3, dąb, z ościeżnicami regulowanymi”)' },
  },
  required: ['producent', 'pozycje', 'ceny_w_pliku', 'vat_w_pliku', 'suma_netto', 'suma_brutto', 'waluta', 'uwagi', 'klient_z_pliku', 'streszczenie'],
  additionalProperties: false,
} as const
export type Odczyt = {
  producent: string; pozycje: { nazwa: string; opis: string; ilosc: number; jm: string; cena_netto_szt: number; cena_brutto_szt: number }[]
  ceny_w_pliku: 'netto' | 'brutto' | 'obie' | 'brak'; vat_w_pliku: '8%' | '23%' | 'brak'; suma_netto: number; suma_brutto: number; waluta: string; uwagi: string[]; klient_z_pliku: string; streszczenie: string
}

export function promptOdczytu(producentPodany: string | null, zrodloOpis: string) {
  const system = 'Przepisujesz konfigurację drzwi z konfiguratora producenta (KR Center, DRE, Bastion, inni) do oferty Po Drzwi. '
    + 'Odpowiadasz wyłącznie JSON-em wg schematu. ZASADY TWARDE: (1) przepisujesz nazwy, ilości i ceny DOKŁADNIE tak, jak są w pliku, '
    + 'nie liczysz niczego, nie zaokrąglasz, nie przeliczasz netto↔brutto, nie dodajesz pozycji, których nie ma, nie stosujesz rabatów; '
    + '(2) każda linia z ceną to osobna pozycja (drzwi, ościeżnica, okucia, dopłata za kolor/szybę/próg, akcesoria), pozycje bez ceny '
    + '(opisowe) łączysz z opisem pozycji, do której należą; (3) jeśli plik podaje sumę, przepisz ją do suma_netto/suma_brutto, nie licz jej; '
    + 'stawkę VAT wskazaną w pliku przepisz do vat_w_pliku (konfiguracja producenta ma już właściwą stawkę dla tego klienta); '
    + '(4) do `uwagi` wpisujesz TYLKO to, co może zmienić kwoty albo pozycje (nieczytelna kwota lub ilość, rabat, waluta inna niż PLN, '
    + 'pozycja bez ceny, rozbieżność między pozycjami a sumą); NIE wpisujesz numeru konfiguracji, nazwy klienta, oceny czy dane są testowe, '
    + 'ani informacji, że ceny są brutto lub netto (to jest w ceny_w_pliku); '
    + '(5) `opis` to parametry w jednej linii, bez cen. Kwoty jako liczby (1 234,56 → 1234.56); '
    + '(6) KILKA KONFIGURACJI (#160, 18.11): handlowiec może dać kilka plików, zrzutów ekranu i/lub wklejony tekst – zwykle każda konfiguracja to '
    + 'INNE drzwi tego samego klienta (np. wejściowe i do garażu, kilka pokoi). Przepisujesz pozycje ze WSZYSTKICH, w kolejności źródeł; na początku '
    + '`opis` pierwszej pozycji każdej konfiguracji możesz dopisać, której dotyczy (np. „konfiguracja 2: drzwi do garażu”). Tę SAMĄ konfigurację '
    + 'pokazaną dwa razy (plik i jego przepisany tekst, dwa zrzuty tego samego ekranu, ten sam numer konfiguracji) przepisujesz raz i dopisujesz '
    + 'do `uwagi`, że była zdublowana. suma_netto / suma_brutto: przy kilku konfiguracjach podaj sumę sum z poszczególnych plików (dodajesz tylko '
    + 'sumy wydrukowane w plikach), a 0, gdy którakolwiek konfiguracja nie podaje sumy; streszczenie obejmuje wszystkie konfiguracje.'
  const user = `${zrodloOpis}${producentPodany ? `\nProducent wg handlowca: ${producentPodany}.` : ''}\n\nPrzepisz konfigurację do JSON.`
  return { system, user }
}

// ---------------------------------------------------------------- poprawka handlowca (zwykły tekst → nowe listy)
export const SCHEMA_POPRAWKA_PDF = {
  type: 'object',
  properties: {
    pozycje: { type: 'array', items: POZYCJA, description: 'PEŁNA lista pozycji po poprawce (nie tylko zmienione)' },
    uslugi: { type: 'array', items: { type: 'object', properties: { nazwa: { type: 'string' }, netto: { type: 'number' } }, required: ['nazwa', 'netto'], additionalProperties: false },
      description: 'PEŁNA lista usług własnych po poprawce' },
    zakres: { type: 'string', description: 'Zdanie o zakresie oferty po poprawce (pusty = bez zmian)' },
    do_maila: { type: 'string', description: 'Uwagi handlowca do treści maila; pusty, gdy brak' },
    niezrozumiane: { type: 'array', items: { type: 'string' }, description: 'Fragmenty poprawki, których nie dało się odwzorować' },
    streszczenie: { type: 'string', description: 'Jedno zdanie: co zmieniono' },
    // 03.12 (Tymek: „prośby poprawienia ofert nie dodają rabatu”): rabat procentowy liczy KOD, AI tylko go rozpoznaje
    rabat: {
      type: 'object',
      description: 'Rabat procentowy z poprawki (np. „wlicz rabat 10%”). procent 0 = brak rabatu w tej poprawce.',
      properties: {
        procent: { type: 'number', description: 'Procent rabatu, np. 10; 0 gdy poprawka nie prosi o rabat' },
        na: { type: 'string', enum: ['towar', 'wszystko', 'pozycje'], description: 'towar = wszystkie pozycje towaru (domyślnie); wszystko = towar i usługi (gdy handlowiec pisze: na wszystko / na całość / z montażem / z usługami); pozycje = tylko wskazane pozycje' },
        pozycje: { type: 'array', items: { type: 'integer' }, description: 'Przy na = pozycje: numery lp z OBECNEJ listy pozycji; inaczej pusta lista' },
      },
      required: ['procent', 'na', 'pozycje'],
      additionalProperties: false,
    },
  },
  required: ['pozycje', 'uslugi', 'zakres', 'do_maila', 'niezrozumiane', 'streszczenie', 'rabat'],
  additionalProperties: false,
} as const
export type PoprawkaPdf = {
  pozycje: Odczyt['pozycje']; uslugi: { nazwa: string; netto: number }[]; zakres: string; do_maila: string; niezrozumiane: string[]; streszczenie: string
  rabat?: { procent: number; na: 'towar' | 'wszystko' | 'pozycje'; pozycje: number[] }
}

export function promptPoprawkiPdf(pozycje: unknown, uslugi: unknown, zakres: string | null, poprawka: string) {
  const system = 'Handlowiec Po Drzwi sprawdził ofertę oficjalną (PDF) i napisał poprawkę zwykłym językiem. Odwzorowujesz ją na nowe listy '
    + 'pozycji i usług. Odpowiadasz wyłącznie JSON-em wg schematu. Zmieniasz TYLKO to, czego dotyczy poprawka; pozostałe pozycje '
    + 'przepisujesz bez zmian, z tymi samymi cenami (cena_netto_szt = obecne netto_szt). Nowa cena pojawia się tylko, gdy handlowiec ją podał. '
    + 'Usługi: kwoty netto podane przez handlowca. Jeśli poprawka dotyczy treści maila, wpisz ją do `do_maila`. Czego nie da się '
    + 'odwzorować, wpisz do `niezrozumiane`, nie zgaduj. Nie liczysz sum ani VAT. Gdy handlowiec pisze, że pozycja jest gratis / w cenie / za darmo, '
    + 'zostaw cenę 0 i dopisz w `opis` słowo „gratis”. '
    + 'RABAT PROCENTOWY (np. „wlicz rabat 10%”, „upust 5% na drzwi”, „10% rabatu na całość”): NIE przeliczasz cen i NIE pytasz o nowe ceny — '
    + 'pozycje i usługi przepisujesz bez zmian, a w `rabat` podajesz procent i zakres: `towar` (domyślnie, gdy handlowiec nie mówi inaczej), '
    + '`wszystko` (gdy pisze: na wszystko, na całość, z montażem, z usługami), `pozycje` (gdy wskazuje konkretne pozycje — wtedy ich numery lp z obecnej listy). '
    + 'Kwotę po rabacie policzy program. Rabat kwotowy („300 zł rabatu”) to nie procent: dopisz pozycję „Rabat” z ujemną ceną netto (cena_netto_szt = -300, ilość 1). Bez rabatu: procent 0, na = towar, pozycje = [].'
  const user = `Obecne pozycje:\n${JSON.stringify(pozycje, null, 1)}\n\nObecne usługi:\n${JSON.stringify(uslugi, null, 1)}\n\nObecny zakres: ${zakres ?? '(brak)'}\n\nPoprawka handlowca: „${poprawka}”`
  return { system, user }
}

// ---------------------------------------------------------------- mail z załącznikiem
export const SCHEMA_MAIL = {
  type: 'object',
  properties: { temat: { type: 'string' }, tresc: { type: 'string' } },
  required: ['temat', 'tresc'], additionalProperties: false,
} as const
export type Mail = { temat: string; tresc: string }

export function promptMailaOficjalnego(dane: {
  klient: string | null; numer: string; producent: string | null; streszczenie: string; brutto: string; stawka: string; zakres: string | null
  waznaDo: string; uslugi: string[]; kontekst: string | null; uwagiHandlowca: string; mailWzor: Mail | null
  /** 03.12: oferta z PDF nie zawsze jest z montażem */
  zMontazem?: boolean
}, styl: Styl | null = null) {
  // #159 (18.11): mail w imieniu i stylu handlowca oferty, nie stałej „Magdaleny”
  let system = `Piszesz krótki mail do klienta w imieniu ${styl?.imie ?? HANDLOWIEC.imie} z Po Drzwi, do którego załączona jest oficjalna oferta PDF `
    + `(${dane.zMontazem === false ? 'drzwi bez montażu' : 'drzwi z montażem'}, przygotowana na podstawie konfiguracji u producenta). `
    + ' Odpowiadasz wyłącznie JSON-em: `temat` (max 8 słów, z numerem oferty) '
    + 'i `tresc` (czysty tekst). Ton ciepły i konkretny, po polsku, 80–140 słów. Zaczynasz od „Dzień dobry Panie X / Pani Y”, gdy znasz nazwisko '
    + '(poprawny wołacz), inaczej „Dzień dobry”. Zasady: (1) piszesz, że oferta jest w załączniku, podajesz numer, czego dotyczy (jedno zdanie) '
    + 'i kwotę brutto razem ze stawką VAT; (2) wymieniasz, co obejmuje zakres (usługi), jednym zdaniem; (3) podajesz, do kiedy oferta jest ważna; '
    + '(4) nie wymyślasz terminów montażu ani rabatów; (5) jeśli jest kontekst rozmowy/notatki, nawiązujesz do niego jednym zdaniem; '
    + (styl ? '(6) podpis wg zasady PODPIS poniżej.' : `(6) kończysz dokładnie podpisem:\n${HANDLOWIEC.podpis}`)
  if (styl) system += '\n\n' + blokStyluSystem(styl) + ' Styl dotyczy sposobu pisania; zasady (1)–(5) obowiązują zawsze.'
  if (dane.mailWzor) system += '\n\nTo poprawka przed wysłaniem (klient poprzedniej wersji nie widział): zachowaj ton i układ poprzedniego maila, zmień tylko to, co wynika z nowych danych. Nie pisz o „zmianie” ani „poprawce”.'
  let user = `Numer oferty: ${dane.numer}\nKlient: ${dane.klient ?? '(nazwisko nieznane)'}\nProducent: ${dane.producent ?? '?'}\nCo obejmuje: ${dane.streszczenie}\n`
    + `Kwota brutto: ${dane.brutto} zł (VAT ${dane.stawka})\nUsługi w cenie: ${dane.uslugi.join(', ') || 'brak'}\nZakres: ${dane.zakres ?? '(nie podano)'}\nWażna do: ${dane.waznaDo}`
  if (dane.kontekst) user += `\n\nKontekst (rozmowa/notatka):\n${dane.kontekst.slice(0, 3000)}`
  if (dane.mailWzor) user += `\n\nPoprzednia wersja maila:\nTemat: ${dane.mailWzor.temat}\n${dane.mailWzor.tresc}`
  if (dane.uwagiHandlowca) user += `\n\nUwagi handlowca do treści maila: ${dane.uwagiHandlowca}`
  if (styl) user += blokStyluUser(styl)
  return { system, user }
}
