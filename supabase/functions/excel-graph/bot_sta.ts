// Port z 04-05.12.2026 (56 zamówień STA z bota: 47 identycznych, 9 różnic = ręczne wiersze/poprawki biura). Stanów magazynowych z makra NIE odtwarzamy (decyzja 05.12).
// Zamówienia z bota (konfigurator) kategorii STA → wiersze w „Zamówienia STA.xlsm” (+ „Zamówienia ST.xlsm” dla Titan).
// Port 1:1 makra STA: Module4.dodajZamowienieBotBtn → walidujZamowienie → procesujZamowienie → dodajZamowienieDoArkusza
// (typZamowienia „BOT” → typ z firmaRealizujaca: MR → PA, KR → CA; kto zawsze „BOT”).
// Semantyka VBA zachowana tam, gdzie wpływa na wynik: JSON null = VBA Null (If/Else idzie w Else, If bez Else nic nie robi),
// brak klucza = Empty (= 0 / ""), tekst nieliczbowy porównywany z liczbą = Type mismatch (makro się wywala).
// Bez zależności zewnętrznych — Deno i Node 24.

export type Payload = Record<string, unknown>
export type WierszBota = { plik: string; tabela: string; wartosci: (string | number | null)[] }
export type Typ = 'PA' | 'CA' | 'WZ'
// numer: 'licznik' = pierwszy wiersz TEJ tabeli + 1; 'ostatni' = numer z ostatniej tabeli z licznikiem (tak robi makro)
export type Cel = { plik: 'STA' | 'ST'; arkusz: string; tabela: string; kolumn: number | null; numer: 'licznik' | 'ostatni' }

export const PLIK_STA = 'Zamówienia STA.xlsm'
export const PLIK_ST = 'Zamówienia ST.xlsm'
const TITAN = ['CORE', 'GUARD RC2', 'GUARD RC3']

// ---------- semantyka wartości VBA ----------
type V = string | number | boolean | null | undefined // null = Null, undefined = Empty
type B3 = boolean | null // VBA: True / False / Null
const v = (p: Payload, k: string): V => {
  const x = p[k]
  return x === null ? null : x === undefined ? undefined : typeof x === 'object' ? JSON.stringify(x) : (x as V)
}
// wartość do porównania z literałem liczbowym (x > 1, x < 1)
function num(x: V): number | null {
  if (x === null) return null
  if (x === undefined) return 0
  if (typeof x === 'number') return x
  if (typeof x === 'boolean') return x ? -1 : 0
  const t = x.trim().replace(',', '.')
  if (t !== '' && Number.isFinite(Number(t))) return Number(t)
  throw new Error(`Type mismatch (makro STA wywaliłoby się): „${x}” porównane z liczbą`)
}
const gt = (x: V, n: number): B3 => { const a = num(x); return a === null ? null : a > n }
const lt = (x: V, n: number): B3 => { const a = num(x); return a === null ? null : a < n }
const and = (...xs: B3[]): B3 => (xs.some((x) => x === false) ? false : xs.some((x) => x === null) ? null : true)
const or = (...xs: B3[]): B3 => (xs.some((x) => x === true) ? true : xs.some((x) => x === null) ? null : false)
const eqS = (x: V, s: string): B3 => (x === null ? null : x === undefined ? s === '' : String(x) === s)
const eqFalse = (x: V): B3 => (x === null ? null : x === undefined ? true : typeof x === 'boolean' ? !x : typeof x === 'number' ? x === 0 : false)
const tak = (b: B3) => b === true // If … Then (Null → nie wchodzi; If/Else → idzie w Else)
// CStr liczby jak w VBA (polskie ustawienia: przecinek dziesiętny)
const cstr = (x: V): string => (x === null || x === undefined ? '' : typeof x === 'number' ? String(x).replace('.', ',') : String(x))
// wartość wpisana do komórki: Null/Empty → pusta; tekst z samymi cyframi Excel i tak zamienia na liczbę
function komorka(x: V): string | number {
  if (x === null || x === undefined) return ''
  if (typeof x === 'number') return x
  if (typeof x === 'boolean') return x ? 'PRAWDA' : 'FAŁSZ'
  return /^-?\d+(,\d+)?$/.test(x.trim()) ? Number(x.trim().replace(',', '.')) : x
}

// formatujWymiar: (szer - a) & " mm x " & (wys - b) & " mm" albo „NIE”
function formatujWymiar(s: V, w: V, a: number, b: number): string {
  if (tak(and(gt(s, 1), gt(w, 1)))) return `${cstr(num(s)! - a)} mm x ${cstr(num(w)! - b)} mm`
  return 'NIE'
}

// sprawdzRodzajOkuc
export function rodzajOkuc(okucia: V): string {
  const o = cstr(okucia)
  for (const [k, w] of [['THEO', 'THEO'], ['LOGO', 'LOGO'], ['HAGA', 'HAGA'], ['TRUST', 'TRUST'], ['SOLO', 'SOLO'], ['TECHNIC', 'TECHNIC'], ['CERES', 'CERES'], ['STANDARD', 'HAGA'], ['ROYAL', 'ROYAL']])
    if (o.includes(k)) return w
  return 'NIE'
}

// procesujZamowienie (BOT): firmaRealizujaca MR → PA, KR → CA; inny typ (poza „PA/CA/WZ”) = odrzucone, nic nie schodzi z magazynu
export function typSTA(p: Payload): Typ {
  const f = cstr(v(p, 'firmaRealizujaca'))
  const t = f === 'MR' ? 'PA' : f === 'KR' ? 'CA' : f
  if (t !== 'PA' && t !== 'CA' && t !== 'WZ') throw new Error(`Nieobsługiwany typ zamówienia: '${f}' (firmaRealizujaca)`)
  return t
}
export const czyTitan = (p: Payload) => TITAN.includes(cstr(v(p, 'system')))
const czyNaswietla = (p: Payload) =>
  tak(or(gt(v(p, 'wysokoscNaswietlaGornego'), 1), gt(v(p, 'szerokoscDostawkiBocznejA'), 1), gt(v(p, 'szerokoscDostawkiBocznejB'), 1)))

const ARK: Record<Typ, string> = { PA: 'Profil', CA: 'Center', WZ: 'WZ' }

// Kolejność zapisu jak w makrze: STA (tabela wg typu/systemu) → [Titan: ST *_titan] → [naświetle/dostawka: STA Naswietla/Tabela16]
export function celeSTA(p: Payload): Cel[] {
  const t = typSTA(p), a = ARK[t], tab = `zamowienia_${a.toLowerCase()}`
  const c: Cel[] = []
  if (czyTitan(p)) {
    c.push({ plik: 'STA', arkusz: `Zamowienia ${a} TITAN`, tabela: `${tab}_titan`, kolumn: 34, numer: 'licznik' })
    // ST: zamowienia_center_titan / _profil_titan mają 35 kolumn, _wz_titan 34 (makro i tak pisze do 35 — patrz RAPORT)
    c.push({ plik: 'ST', arkusz: `Zamowienia ${a} TITAN`, tabela: `${tab}_titan`, kolumn: t === 'WZ' ? 34 : 35, numer: 'licznik' })
  } else {
    c.push({ plik: 'STA', arkusz: `Zamowienia ${a}`, tabela: tab, kolumn: 42, numer: 'licznik' })
  }
  // liczba kolumn Tabela16 nieznana (brak nagłówków w zrzucie) — makro pisze 19
  if (czyNaswietla(p)) c.push({ plik: 'STA', arkusz: 'Naswietla', tabela: 'Tabela16', kolumn: null, numer: 'ostatni' })
  return c
}

// Wiersze w kolejności celeSTA(p). numery = po jednym na każdy cel z numer='licznik' (pierwszy wiersz tej tabeli + 1).
export function wierszeSTA(p: Payload, numery: number[], dataSerial: number, kto = 'BOT'): WierszBota[] {
  const cele = celeSTA(p)
  const titan = czyTitan(p)
  const typ = typSTA(p)
  let wizjer = v(p, 'wizjer'), pochwyt = v(p, 'pochwyt'), elektro = v(p, 'elektrozaczep'), szklenie = v(p, 'szklenie')
  let szklNasw = v(p, 'szklenieNaswietlaGornego'), szklDost = v(p, 'szklenieDostawkiBocznej')
  const hNasw = v(p, 'wysokoscNaswietlaGornego'), sNasw = v(p, 'szerokoscNaswietlaGornego')
  const dA = v(p, 'szerokoscDostawkiBocznejA'), dB = v(p, 'szerokoscDostawkiBocznejB'), hDost = v(p, 'wysokoscDostawkiBocznej')
  const posz = v(p, 'wymiarPoszerzenia')
  const wzor = tak(eqS(v(p, 'wzorDwustronny'), 'NIE')) ? 'JEDNOSTRONNY' : 'DWUSTRONNY' // Null/brak → DWUSTRONNY
  if (tak(or(eqS(wizjer, ''), eqFalse(wizjer)))) wizjer = 'NIE'
  if (tak(or(eqS(pochwyt, ''), eqFalse(pochwyt)))) pochwyt = 'NIE'
  if (tak(or(eqS(elektro, ''), eqFalse(elektro)))) elektro = 'NIE'
  if (tak(or(eqS(szklenie, ''), eqFalse(szklenie)))) szklenie = 'BRAK'
  // zmienna bez Dim (literówka w makrze) — gdy warunek Null zostaje Empty → pusta komórka ETAP 2.2
  let dostawkaNaswietle: V = undefined
  if (tak(and(lt(hNasw, 1), lt(dA, 1), lt(dB, 1)))) dostawkaNaswietle = '-'
  let wNasw: string, wSzybyNasw: string
  if (tak(gt(hNasw, 1))) { wNasw = formatujWymiar(sNasw, hNasw, 0, 0); wSzybyNasw = formatujWymiar(sNasw, hNasw, 95, 95) }
  else { wNasw = 'NIE'; szklNasw = 'NIE'; wSzybyNasw = 'NIE' }
  let wA = 'NIE', wSzA = 'NIE', wB = 'NIE', wSzB = 'NIE'
  if (tak(gt(dA, 1))) { wA = formatujWymiar(dA, hDost, 0, 0); wSzA = formatujWymiar(dA, hDost, 95, 115) }
  if (tak(gt(dB, 1))) { wB = formatujWymiar(dB, hDost, 0, 0); wSzB = formatujWymiar(dB, hDost, 95, 115) }
  let dostawka: string, szkloDost: string
  if (wA === 'NIE' && wB === 'NIE') { dostawka = 'NIE'; szkloDost = 'NIE'; szklDost = 'NIE' }
  else { dostawka = `${wA} / ${wB}`; szkloDost = `${wSzA} / ${wSzB}` }
  const poszerzenie = tak(gt(posz, 1)) ? `${cstr(posz)} mm` : 'NIE'
  const okucia = rodzajOkuc(v(p, 'okucia'))
  const K = (k: string) => komorka(v(p, k))
  const ktoU = kto.toUpperCase()

  const wyniki: WierszBota[] = []
  let ostatniNr = 0, nrSTA = 0, i = 0
  for (const c of cele) {
    const nr = c.numer === 'licznik' ? numery[i++] : ostatniNr
    if (nr === undefined) throw new Error(`Brak numeru dla ${c.plik}/${c.tabela}`)
    const w: (string | number | null)[] = new Array(c.kolumn ?? 19).fill(null)
    const ust = (n: number, x: V | string | number) => { if (n > w.length) w.length = n; w[n - 1] = komorka(x as V) }
    if (c.tabela === 'Tabela16') {
      ust(1, nr); ust(2, K('nazwaFirmy')); ust(3, dataSerial); ust(4, K('ilosc')); ust(5, K('system')); ust(6, K('modelDrzwi'))
      ust(7, K('kolorSkrzydla')); ust(8, K('kolorOscieznicy')); ust(9, K('szerokosc')); ust(10, K('kierunek')); ust(11, K('otwieranie'))
      ust(12, K('wysokosc')); ust(13, szklenie); ust(14, szklNasw); ust(15, wNasw); ust(16, wSzybyNasw); ust(17, szklDost); ust(18, dostawka); ust(19, szkloDost)
    } else {
      // wspólne kolumny 1–8 (6 = KOLEJNOŚĆ nie jest wpisywana)
      ust(1, nr); ust(2, K('nazwaFirmy')); ust(3, dataSerial); ust(4, K('dzienProdukcji')); ust(5, K('ilosc')); ust(7, K('system')); ust(8, K('modelDrzwi'))
      if (!titan) {
        ust(9, K('kolorSkrzydla')); ust(10, K('kolorOscieznicy')); ust(11, K('kolorProgu')); ust(12, K('szerokosc')); ust(13, K('kierunek'))
        ust(14, K('otwieranie')); ust(15, K('wysokosc')); ust(16, szklenie); ust(17, K('panelDekoracyjny')); ust(18, okucia); ust(19, pochwyt)
        ust(20, elektro); ust(21, wizjer); ust(22, wNasw); ust(23, szklNasw); ust(24, dostawka); ust(25, szklDost); ust(26, poszerzenie)
        ust(29, dostawkaNaswietle); ust(34, '-'); ust(35, K('uwagi')); ust(36, K('numerZamowienia')); ust(38, ktoU)
        ust(39, K('wartoscKonfigurator')); ust(41, K('recordId'))
      } else {
        ust(9, wzor); ust(10, K('kolorSkrzydla')); ust(11, K('kolorOscieznicy')); ust(12, K('kolorProgu')); ust(13, K('szerokosc'))
        ust(14, K('kierunek')); ust(15, K('otwieranie')); ust(16, K('wysokosc')); ust(17, szklenie); ust(18, K('panelDekoracyjny'))
        ust(19, okucia); ust(20, pochwyt); ust(21, elektro); ust(22, wizjer)
        if (c.plik === 'STA') {
          ust(27, K('uwagi')); ust(28, K('numerZamowienia')); ust(30, ktoU); ust(31, K('wartoscKonfigurator')); ust(33, K('recordId'))
          nrSTA = nr
        } else {
          // ST: „NR W ARKUSZU STA” = typ + numer z tabeli titan w STA (np. „CA 201”)
          ust(28, `${typ} ${nrSTA}`); ust(29, K('uwagi')); ust(30, K('numerZamowienia')); ust(32, ktoU); ust(33, K('wartoscKonfigurator')); ust(35, K('recordId'))
        }
      }
      ostatniNr = nr
    }
    wyniki.push({ plik: c.plik === 'STA' ? PLIK_STA : PLIK_ST, tabela: c.tabela, wartosci: w })
  }
  return wyniki
}

// numer zlecenia, który makro wysyła dalej (webhook, Airtable): dla Titan to numer z ST (zmienna nadpisana), inaczej z STA
export const numerDoWebhooka = (p: Payload, numery: number[]) => (czyTitan(p) ? numery[1] : numery[0])

// wyslijWebhookNoweZamowienie: POST surowego tekstu (bez kodowania URL) na hook.eu2.make.com/10dx8gxq…; wartości z payloadu bez przeróbek
export function trescWebhookaSTA(p: Payload, nr: number, typ: Typ): string {
  const pary: [string, V][] = [
    ['Nazwa firmy', v(p, 'nazwaFirmy')], ['Produkcja', v(p, 'dzienProdukcji')], ['System', v(p, 'system')], ['Model', v(p, 'modelDrzwi')],
    ['Kolor skrzydła', v(p, 'kolorSkrzydla')], ['Kolor ościeżnicy', v(p, 'kolorOscieznicy')], ['Kolor progu', v(p, 'kolorProgu')],
    ['Szerokość', v(p, 'szerokosc')], ['Kierunek', v(p, 'kierunek')], ['Wysokość', v(p, 'wysokosc')], ['Otwieranie', v(p, 'otwieranie')],
    ['Szklenie', v(p, 'szklenie')], ['Panel dekoracyjny', v(p, 'panelDekoracyjny')], ['Szerokość naświetla', v(p, 'szerokoscNaswietlaGornego')],
    ['Wysokość naświetla', v(p, 'wysokoscNaswietlaGornego')], ['Szklenie naświetla', v(p, 'szklenieNaswietlaGornego')],
    ['Szerokość dostawki bocznej A', v(p, 'szerokoscDostawkiBocznejA')], ['Szerokość dostawki bocznej B', v(p, 'szerokoscDostawkiBocznejB')],
    ['Wysokość dostawki', v(p, 'wysokoscDostawkiBocznej')], ['Szklenie dostawki', v(p, 'szklenieDostawkiBocznej')], ['Poszerzenie', v(p, 'wymiarPoszerzenia')],
    ['Wizjer', v(p, 'wizjer')], ['Okucia', v(p, 'okucia')], ['Pochwyt', v(p, 'pochwyt')], ['Elektrozaczep', v(p, 'elektrozaczep')],
    ['Oslonki', v(p, 'oslonki')], ['Ilość', v(p, 'ilosc')], ['Uwagi', v(p, 'uwagi')], ['Numer zamówienia', v(p, 'numerZamowienia')],
    ['Numer zlecenia', nr], ['Typ', typ],
  ]
  return pary.map(([k, x]) => `${k}=${cstr(x)}`).join('&')
}

// wyslijNumerZleceniaDoAirtable: POST JSON na hook.eu2.make.com/wriesfor… (tylko kto = BOT, na samym końcu)
export const trescAirtableSTA = (nr: number, typ: Typ, recordId: unknown) =>
  JSON.stringify({ numerZlecenia: String(nr), typZamowienia: typ, recordId: cstr(recordId as V) })

// Walidacja odrzucająca (walidujZamowienie) — CZĘŚCIOWO: formularz, próg, kolor, panel, reguły „twarde” z rozmiaru.
// NIE przeniesione: listy model×szerokość (sprawdzPoprawnoscRozmiaru), tłoczenie (sprawdzRodzajTloczenia),
// szklenie/blacha (sprawdzRodzajSzklenia/sprawdzRodzajBlachy). Zwraca komunikat jak w makrze albo null.
export function walidujSTA(p: Payload): string | null {
  const g = (k: string) => v(p, k)
  const wym: [string, string][] = [['nazwaFirmy', 'nazwe firmy'], ['dzienProdukcji', 'dzien produkcji'], ['modelDrzwi', 'model drzwi'], ['kolorSkrzydla', 'kolor skrzydla'],
    ['kolorOscieznicy', 'kolor oscieznicy'], ['szerokosc', 'szerokosc'], ['kierunek', 'kierunek'], ['wysokosc', 'wysokosc'], ['otwieranie', 'otwieranie'], ['okucia', 'okucia'],
    ['ilosc', 'ilosc'], ['system', 'system'], ['kolorProgu', 'kolor progu'], ['panelDekoracyjny', 'panel dekoracyjny']]
  // IsEmpty(x) Or x = False — null z JSON przechodzi (Null), brak klucza nie
  for (const [k, m] of wym) if (g(k) === undefined || tak(eqFalse(g(k)))) return `Prosze uzupelnic ${m}!`
  const szN = g('szklenieNaswietlaGornego'), szD = g('szklenieDostawkiBocznej')
  if (tak(and(gt(g('wysokoscNaswietlaGornego'), 1), or(eqS(szN, ''), eqFalse(szN))))) return 'Prosze uzupelnic szklenie naswietla gornego'
  if (tak(and(or(gt(g('szerokoscDostawkiBocznejA'), 1), gt(g('szerokoscDostawkiBocznejB'), 1)), or(eqS(szD, ''), eqFalse(szD))))) return 'Prosze uzupelnic szklenie dostawki bocznej'
  if (tak(and(szN !== undefined, or(eqS(g('wysokoscNaswietlaGornego'), ''), eqFalse(g('wysokoscNaswietlaGornego')))))) return 'Prosze uzupelnic wymiar naswietla gornego'
  const s = cstr(g('system')), m = cstr(g('modelDrzwi')), sz = cstr(g('szerokosc')), ks = cstr(g('kolorSkrzydla')), ko = cstr(g('kolorOscieznicy'))
  const wys = cstr(g('wysokosc')), otw = cstr(g('otwieranie')), panel = g('panelDekoracyjny')
  // sprawdzPoprawnoscRozmiaru — reguły jawne (bez list modeli)
  const skrot = ['OTELLO', 'NICOLO', 'EZIO', 'LIBERTO', 'TORINO', 'VENTO'].flatMap((x) => ['32', '32B', '33', '33B'].map((n) => `${x} ${n}`))
  if (wys !== 'STD' && skrot.includes(m)) return `Model ${m} nie wystepuje w skrocie`
  if (wys !== 'STD' && s === 'NORMAL PLUS RC2') return `System ${s} nie wystepuje w skrocie`
  if (s === 'BASIC' && (sz === '80E' || sz === '90N')) return `System ${s} nie wystepuje w szerokosci ${sz}`
  if (['NORMAL', 'NORMAL PLUS', 'NORMAL PLUS RC2', 'DISTING PLUS'].includes(s) && sz === '80N') return `System ${s} nie wystepuje w szerokosci ${sz}`
  if (s === 'NORMAL PLUS RC2' && rodzajOkuc(g('okucia')) !== 'TRUST') return `System ${s} nie wystepuje z okuciami ${cstr(g('okucia'))}`
  if (ks === 'BIALY' && (sz === '80N' || sz === '100E')) return `Kolor ${ks} nie wystepuje w szerokosci ${sz}`
  if ((ks === 'WINCHESTER' || ks === 'BIALY') && ['MARIO 01', 'MARIO 04', 'MARIO 04B', 'MARIO 09', 'FIGARO 02', 'FIGARO 03', 'FIGARO 04', 'FIGARO 04B'].includes(m)) return `Kolor ${ks} nie wystepuje w modelu ${m}`
  if (otw !== 'ONZ' && (m === 'TORINO 01' || m === 'VENTO 01')) return `Model ${m} nie wystepuje w otwieraniu ${otw}`
  if (!['80N', '80E', '90N', '90T', '90E', '100T', '100E'].includes(sz)) return `Model ${m} nie wystepuje w rozmiarze ${sz}`
  // Titan: tylko 80N i 90E, modele G-01…G-09 (+ PROMO); listy dla pozostałych systemów nieprzeniesione
  const gModele = Array.from({ length: 9 }, (_, k) => `G-0${k + 1}`).flatMap((x) => [x, `${x} PROMO`])
  if (TITAN.includes(s) && !((sz === '80N' || sz === '90E') && gModele.includes(m))) return `Model ${m} nie wystepuje w rozmiarze ${sz}`
  // sprawdzPoprawnoscKoloru
  if (ks === 'BIALY' && s === 'DISTING PLUS') return `Kolor ${ks} nie wystepuje w systemie ${s}`
  if (tak(and(or(gt(g('szerokoscDostawkiBocznejA'), 1), gt(g('szerokoscDostawkiBocznejB'), 1), gt(g('wysokoscNaswietlaGornego'), 1)), ko === 'BIALY' || ko === 'CZARNY')))
    return `Kolor ${ko} nie jest dostępny dla dostawek i naswietli`
  if ((ks === 'DAB TURNER' || ks === 'ANTRACYT STRUKTURA') && s === 'BASIC') return `Kolor ${ks} nie wystepuje w systemie ${s}`
  // sprawdzPoprawnoscProgu (rodzajProgu z bota zawsze null → nie działa)
  if (cstr(g('rodzajProgu')) === 'NISKI' && g('rodzajProgu') !== null) {
    if (wys !== 'STD') return 'Niski prog nie jest dostepny ze skrotem!'
    if (tak(or(gt(g('szerokoscDostawkiBocznejA'), 0), gt(g('szerokoscDostawkiBocznejB'), 0)))) return 'Niski prog nie jest dostepny z dostawka boczna!'
    if (sz === '80N') return `Niski prog nie jest dostepny w rozmiarze ${sz}`
  }
  // sprawdzPoprawnoscSzklenia — tylko reguła jawna
  const szk = cstr(g('szklenie')) || 'BRAK'
  if (s === 'NORMAL PLUS RC2' && szk !== 'LUSTRO' && szk !== 'BRAK') return `System ${s} nie wystepuje ze szkleniem ${szk}`
  // sprawdzPoprawnoscPaneluDekoracyjnego (Null w panelu → porównania Null → reguła nie odrzuca)
  const pS = cstr(panel), pN = panel === null
  const ma = (x: string) => m.includes(x)
  let blad: string | null = null
  const nieMa = `Model ${m} nie wystepuje z panelem dekoracyjnym w kolorze ${pS}`
  if (!pN && (ma('OTELLO') || ma('NICOLO')) && pS !== 'INOX' && pS !== 'BRAK') blad = nieMa
  else if (!pN && (ma('PARMA') || ma('ASTRE')) && pS !== 'PATINA') blad = nieMa
  else if (!pN && (ma('TORINO') || ma('VENTO')) && pS !== 'CZARNY MATOWY' && pS !== 'CZARNY SZCZOTKOWANY') blad = nieMa
  if (TITAN.includes(s) && !pN && m !== 'G-01 PROMO' && pS === 'BRAK') blad = 'Wybierz kolor panelu dekoracyjnego!'
  if (!pN && (m === 'G-04 PROMO' || m === 'G-08 PROMO') && (pS === 'INOX' || pS === 'CZARNY MATOWY')) blad = nieMa
  if (!pN && m === 'G-05 PROMO' && pS !== 'CZARNY MATOWY') blad = nieMa
  if (['G-02', 'G-03', 'G-06', 'G-07'].includes(m) && pS === 'CZARNY SZCZOTKOWANY') blad = nieMa
  return blad
}
