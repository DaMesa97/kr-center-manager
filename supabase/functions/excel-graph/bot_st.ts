// Port z 04-05.12.2026 (sprawdzony na 20 zamówieniach z bota ST: kolumny wpisywane przez makro 20/20). Stanów magazynowych z makra NIE odtwarzamy (decyzja 05.12: magazyn w programie).
// Zamówienia z bota (konfigurator) → wiersz w skoroszycie „Zamówienia ST.xlsm” (port 1:1 makra VBA, 04.12.2026).
// Źródło: Module4.dodajZamowienieBotBtn → walidujZamowienie → procesujZamowienie → dodajZamowienieDoArkusza (typ "BOT").
// Makro pisze JEDEN wiersz do JEDNEJ z trzech tabel (zależnie od firmaRealizujaca / systemu); numer = A2 arkusza + 1
// (A2 = pierwszy wiersz tabeli, ListRows.Add(1) wstawia na górę) — tak samo jak nastepnyNumer() w bot.ts.
// Bez zależności zewnętrznych: działa w Deno i w Node 24 (`node plik.ts`).

export type Payload = Record<string, unknown>
export type WierszBota = { plik: string; tabela: string; wartosci: (string | number | null)[] }
export type TypST = 'KR' | 'WZ' | 'TECHNIC'

const s = (v: unknown) => (v === null || v === undefined || v === false ? '' : String(v))
const liczba = (v: unknown) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : s(v) }

// typ → arkusz / tabela / liczba kolumn (nagłówki z naglowki_oryg.json)
export const TABELE_ST: Record<TypST, { arkusz: string; tabela: string; kolumn: number }> = {
  KR: { arkusz: 'Zamowienia Center', tabela: 'zamowienia_center', kolumn: 30 },
  WZ: { arkusz: 'Zamowienia WZ', tabela: 'zamowienia_wz', kolumn: 30 },
  TECHNIC: { arkusz: 'Zamowienia techniczne', tabela: 'zamowienia_techniczne', kolumn: 28 },
}

// procesujZamowienie: dla BOT typ = firmaRealizujaca, system TECHNIC/TECHNIC PLUS → TECHNIC; inne (np. „MR”) = odrzucenie
export function typST(p: Payload): string {
  const sys = s(p.system)
  if (sys === 'TECHNIC' || sys === 'TECHNIC PLUS') return 'TECHNIC'
  return s(p.firmaRealizujaca)
}

// sprawdzRodzajOkuc: pierwszy pasujący fragment nazwy okuć, inaczej „NIE”
export function rodzajOkuc(okucia: unknown): string {
  const o = s(okucia)
  const pary: [string, string][] = [['THEO', 'THEO'], ['LOGO', 'LOGO'], ['PROMO', 'LOGO'], ['HAGA', 'HAGA'], ['TRUST', 'TRUST'], ['SOLO', 'SOLO'], ['TECHNIC', 'TECHNIC'], ['CERES', 'CERES']]
  for (const [k, w] of pary) if (o.includes(k)) return w
  return 'NIE'
}

// normalizujKolor: wielkie litery, twarde spacje/taby → spacja, bez podwójnych spacji, bez polskich znaków (wielkich)
export function normalizujKolor(v: unknown): string {
  let x = s(v).replace(/ |\t/g, ' ')
  while (x.includes('  ')) x = x.replace(/  /g, ' ')
  x = x.trim().toUpperCase()
  const pl: Record<string, string> = { Ą: 'A', Ć: 'C', Ę: 'E', Ł: 'L', Ń: 'N', Ó: 'O', Ś: 'S', Ź: 'Z', Ż: 'Z' }
  return x.replace(/[ĄĆĘŁŃÓŚŹŻ]/g, (c) => pl[c])
}

// Szerokość: konfigurator wysyła „90E”/„80N”/„100E”, w arkuszu ST jest liczba 90/80/100 (20/20 par, 73/73 wierszy BOT).
// Makro wpisuje wartość bez zmian, więc litera znika poza makrem (UiPath/podscenariusz Make albo parsowanie komórki) — odwzorowujemy wynik.
export function szerokoscST(v: unknown): string | number {
  return liczba(s(v).trim().replace(/\s*[A-Za-z]+$/, ''))
}

// Walidacja odrzucająca (walidujZamowienie + kontrola typu z procesujZamowienie). Zwraca listę komunikatów jak w makrze (pusta = OK).
// Sprawdzenia oparte na arkuszach Konfig_* skoroszytu ST nie są tu odtworzone (brak danych) — wymienia je `pominiete`.
export function walidujST(p: Payload): { bledy: string[]; pominiete: string[] } {
  const bledy: string[] = []
  const model = s(p.modelDrzwi), szkl = s(p.szklenie), sys = s(p.system), kolor = p.kolorSkrzydla, wys = s(p.wysokosc), szer = s(p.szerokosc)
  const pominiete = [
    'Konfig_Modele_Systemy (model w systemie)', 'Konfig_Modele_Szerokosci (szerokość bez N/E)', 'Konfig_Modele_Skrot (gdy wysokość < 1900 mm)',
    'Konfig_Kolory (kolor skrzydła w systemie/modelu)', 'Konfig_Szklenie_Modele + lista rodzajów szklenia', 'Konfig_Blachy_Modele + lista rodzajów blach',
  ]
  // formZamowieniaValidation
  if (['ORBITAL 15', 'LOGOS 01', 'GRAND 15', 'TECHNIC 01', 'TECHNIC PLUS 01'].includes(model) && szkl !== '' && szkl !== 'BRAK') {
    bledy.push(`Model ${model} nie ma szklenia!`); return { bledy, pominiete }
  }
  const pola: [unknown, string][] = [[p.nazwaFirmy, 'nazwe firmy'], [p.dzienProdukcji, 'dzien produkcji'], [p.modelDrzwi, 'model drzwi'], [p.kolorSkrzydla, 'kolor'],
    [p.szerokosc, 'szerokosc'], [p.kierunek, 'kierunek'], [p.wysokosc, 'wysokosc'], [p.otwieranie, 'otwieranie'], [p.okucia, 'okucia'], [p.ilosc, 'ilosc'], [p.system, 'system']]
  // brak klucza / false / 0 = odrzucenie; null i "" w VBA kończą się błędem wykonania (makro pada) — też traktujemy jako odrzucenie
  for (const [v, nazwa] of pola) if (v === undefined || v === null || v === false || v === 0 || v === '') { bledy.push(`Prosze uzupelnic ${nazwa}!`); return { bledy, pominiete } }
  // sprawdzPoprawnoscRozmiaru (część bez tabel)
  if ((sys === 'TECHNIC' || sys === 'TECHNIC PLUS') && wys !== 'STD') { bledy.push(`System ${sys} nie występuje w skrócie!`); return { bledy, pominiete } }
  const winTur = ['WINCHESTER', 'DAB TURNER'].includes(normalizujKolor(kolor))
  if (winTur && (szer === '100' || szer === '80')) { bledy.push(`Kolor ${s(kolor)} nie występuje w szerokości ${szer}`); return { bledy, pominiete } }
  if (winTur && ['GRAND 15', 'GRAND 23', 'GRAND 23B', 'GRAND 49', 'INOX 04'].includes(model)) { bledy.push(`Kolor ${s(kolor)} nie występuje w modelu ${model}`); return { bledy, pominiete } }
  // procesujZamowienie: typ spoza KR/WZ/TECHNIC → nic nie ściąga i nic nie zapisuje
  const typ = typST(p)
  if (!(typ in TABELE_ST)) bledy.push(`Nieobsługiwany typ zamówienia: '${typ}'.`)
  return { bledy, pominiete }
}

// Wiersz tabeli (numeracja jak .Range(n) w makrze; kolumny, których makro nie wpisuje = null)
export function wierszST(p: Payload, nr: number, dataSerial: number, kto = 'BOT'): WierszBota {
  const typ = typST(p) as TypST
  const def = TABELE_ST[typ]
  if (!def) throw new Error(`Nieobsługiwany typ zamówienia ST: '${typ}' (makro odrzuca, nic nie zapisuje)`)
  const wizjer = s(p.wizjer) === '' ? 'NIE' : s(p.wizjer)
  const pochwyt = s(p.pochwyt) === '' ? 'NIE' : s(p.pochwyt)
  const szklenie = s(p.szklenie) === '' ? 'BRAK' : s(p.szklenie)
  const w: (string | number | null)[] = new Array(def.kolumn).fill(null)
  const ust = (i: number, v: string | number | null) => { w[i - 1] = v }
  ust(1, nr); ust(2, s(p.nazwaFirmy)); ust(3, dataSerial); ust(4, s(p.dzienProdukcji)); ust(5, liczba(p.ilosc))
  ust(7, s(p.system)); ust(8, s(p.modelDrzwi)); ust(9, s(p.kolorSkrzydla)); ust(10, szerokoscST(p.szerokosc)); ust(11, s(p.kierunek))
  ust(12, s(p.otwieranie)); ust(13, s(p.wysokosc)); ust(14, szklenie); ust(15, rodzajOkuc(p.okucia)); ust(16, pochwyt); ust(17, wizjer)
  if (typ !== 'TECHNIC') {
    ust(25, s(p.uwagi)); ust(26, s(p.numerZamowienia)); ust(27, kto.toUpperCase())
    // makro czyta klucz „wartoscKonfigurtor” (literówka) → zawsze puste (73/73 wierszy BOT); celowo puste jak w makrze
    ust(28, '')
    ust(29, s(p.recordId))
  } else {
    ust(18, 'NIE') // progTechnic: dla BOT zawsze "" → „NIE”
    ust(26, s(p.uwagi)); ust(27, s(p.numerZamowienia)); ust(28, kto.toUpperCase())
  }
  return { plik: 'ST', tabela: def.tabela, wartosci: w }
}

// Wersja listowa (jednolita z innymi kategoriami): makro ST zawsze pisze dokładnie jeden wiersz
export function wierszeST(p: Payload, nr: number, dataSerial: number, kto = 'BOT'): WierszBota[] {
  return [wierszST(p, nr, dataSerial, kto)]
}

// Webhook „nowe zamówienie” (wyslijWebhookNoweZamowienie) — surowy tekst bez kodowania URL, POST.
// Wartości z danych wejściowych (nie z wiersza): Kolor = kolorSkrzydla, Okucia = pełna nazwa, Typ = KR/WZ/TECHNIC.
export function trescWebhookaST(p: Payload, nr: number): string {
  const pary: [string, unknown][] = [
    ['Nazwa firmy', p.nazwaFirmy], ['Produkcja', p.dzienProdukcji], ['System', p.system], ['Model', p.modelDrzwi], ['Kolor', p.kolorSkrzydla],
    ['Szerokość', p.szerokosc], ['Kierunek', p.kierunek], ['Wysokość', p.wysokosc], ['Otwieranie', p.otwieranie], ['Szklenie', p.szklenie],
    ['Wizjer', p.wizjer], ['Okucia', p.okucia], ['Pochwyt', p.pochwyt], ['Ilość', p.ilosc], ['Uwagi', p.uwagi],
    ['Numer zamówienia', p.numerZamowienia], ['Numer zlecenia', nr], ['Typ', typST(p)],
  ]
  return pary.map(([k, v]) => `${k}=${s(v)}`).join('&')
}

// Webhook numeru zlecenia do Airtable (wyslijNumerZleceniaDoAirtable) — JSON, wysyłany PRZED webhookiem „nowe zamówienie”
export function trescAirtableST(p: Payload, nr: number): string {
  return `{"numerZlecenia":"${nr}","typZamowienia":"${typST(p)}","recordId":"${s(p.recordId)}"}`
}

