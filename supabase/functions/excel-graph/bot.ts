// Zamówienia z bota (konfigurator) → wiersz w skoroszycie „Zamówienia *.xlsm” (04.12.2026).
// Zastępuje makro dodajZamowienieBotBtn uruchamiane przez UiPath. Logika przepisana 1:1 z makr VBA
// (Bastion: Module4.dodajZamowienieDoArkusza, ścieżka typZamowienia = "BOT" → arkusze KR Center).
// Sprawdzone na 75 zamówieniach z bota z 13.11–4.12: różnice tylko tam, gdzie biuro poprawiło wiersz ręcznie później.

export type Payload = Record<string, unknown>
export type WierszBota = { plik: string; tabela: string; wartosci: (string | number | null)[] }

const s = (v: unknown) => (v === null || v === undefined || v === false ? '' : String(v))
const liczba = (v: unknown) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : s(v) }

const KOLEKCJE: Record<string, string> = { 'A-': 'ALU', 'B-': 'ALU BLACK', 'P-': 'ALU PATINA', 'R-': 'ALU RADIUS', 'N-': 'NOWOCZESNE', 'T-': 'TRADYCYJNE', ST: 'STANDARD', LA: 'LACOBEL', 'L-': 'LACOBEL', LU: 'LUX' }

// Bastion: kolumny tabel zamowienia_center / _bold_center / _center_interior (41 kolumn, numeracja jak .Range(n) w makrze)
export function wierszBastion(p: Payload, nr: number, dataSerial: number, kto: string, typ: 'KR' | 'MR' = 'KR'): WierszBota {
  let system = s(p.system), szer = s(p.szerokosc), osc = s(p.oscieznica), wys = s(p.wysokosc)
  let wiz = s(p.wizjer), okucia = s(p.okucia), uwagi = s(p.uwagi), kp = s(p.kolorProgu)
  const model = s(p.modelDrzwi)
  const kolekcja = KOLEKCJE[model.slice(0, 2)] ?? ''
  const typOsc = osc.slice(0, 4)
  const BOLD = system === 'BOLD' || system === 'BOLD PLUS'
  if (typOsc === 'STAL' && BOLD) system = 'BASIC'
  if (typOsc === 'STAL' && szer === '80') szer = '845'
  if (typOsc === 'STAL' && szer === '90') szer = '945'
  osc = ({ 'OŚCIEŻNICA DREWNIANA PEŁNA INTERIOR': 'DREWNIANA PEŁNA', 'OŚCIEŻNICA DREWNIANA OPASKOWA INTERIOR': 'DREWNIANA OPASKOWA', 'OŚCIEŻNICA DREWNIANA REGULOWANA INTERIOR': 'DREWNIANA REGULOWANA' } as Record<string, string>)[osc] ?? osc
  const boldTeraz = system === 'BOLD' || system === 'BOLD PLUS'
  if (boldTeraz && szer === '80') szer = '845'
  if (boldTeraz && szer === '90') szer = '945'
  // makro: puste → „BEZ WIZJERA”; „BRAK” biuro i tak poprawia na „BEZ WIZJERA” (7/7 przypadków w historii)
  if (wiz === '' || wiz === 'BRAK') wiz = 'BEZ WIZJERA'
  const BASIC = ['BASIC', 'BASIC PLUS', 'BASIC LOCK PLUS'], PREM = ['PREMIUM', 'PREMIUM RC2'], N = ['90', '80', '70'], NW = ['80 NW', '90 NW', '70 NW']
  const REG = ['DREWNIANA REGULOWANA', 'DREWNIANA OPASKOWA']
  const reguly: [() => boolean, string][] = [
    [() => BASIC.includes(system) && osc === 'DREWNIANA PEŁNA' && N.includes(szer), '208 Z OŚC'],
    [() => BASIC.includes(system) && osc === 'DREWNIANA PEŁNA' && NW.includes(szer), '205 Z OŚC'],
    [() => typOsc === 'STAL', '201.5 wf'],
    [() => system === 'BOLD' || system === 'BOLD PLUS', '201.5 wf'],
    [() => PREM.includes(system) && osc === 'DREWNIANA PEŁNA' && N.includes(szer), '207.3 Z OŚC'],
    [() => PREM.includes(system) && osc === 'DREWNIANA PEŁNA' && NW.includes(szer), '204.3 Z OŚC'],
    [() => BASIC.includes(system) && REG.includes(osc) && N.includes(szer), '206 Z OŚC'],
    [() => BASIC.includes(system) && REG.includes(osc) && NW.includes(szer), '203 Z OŚC'],
    [() => PREM.includes(system) && REG.includes(osc) && N.includes(szer), '205.3 Z OŚC'],
    [() => PREM.includes(system) && REG.includes(osc) && NW.includes(szer), '202.3 Z OŚC'],
    [() => osc === 'ZAB.OŚC.METAL.' && N.includes(szer), '203.5 Z OŚC'],
    [() => osc === 'ZAB.OŚC.METAL.' && NW.includes(szer), '200.5 Z OŚC'],
  ]
  for (const [war, w] of reguly) if (wys === '' && war()) wys = w
  const ks = s(p.kolorSkrzydlaCalk) + (s(p.kolorSkrzydlaWF) ? '/' + s(p.kolorSkrzydlaWF) : '')
  const ko = s(p.kolorOscieznicyCalk) + (s(p.kolorOscieznicyWF) ? '/' + s(p.kolorOscieznicyWF) : '')
  if (typOsc === 'STAL' && uwagi === '') uwagi = 'Z BOLCAMI ' + uwagi
  if ((system === 'BOLD' || system === 'BOLD PLUS') && uwagi === '') uwagi = 'BEZ BOLCÓW ' + uwagi
  if ((system === 'BASIC LOCK PLUS' || system === 'PREMIUM RC2') && okucia !== 'BRAK') okucia = okucia + ' 92'
  if (PREM.includes(system)) kp = kp + ' NISKI'
  if (system === 'BASIC LOCK PLUS' || system === 'PREMIUM RC2') uwagi = 'ZAMEK LISTWOWY MACO ' + uwagi
  // panel boczny (JSON z konfiguratora) → poszerzenia boczne do uwag (procesujPoszerzenieBoczne)
  const pb = p.panelBoczny
  if (pb && String(pb).trim() && pb !== 'NIE') {
    let ps = ''
    try {
      let kl = '', zaw = ''
      for (const it of JSON.parse(String(pb)) as { Nazwa?: string }[]) {
        const n = String(it?.Nazwa ?? '')
        if (/przeciwklamkowa/i.test(n)) kl = n
        else if (/klamkowa/i.test(n)) zaw = n
      }
      ps = [kl, zaw].filter(Boolean).join(', ')
    } catch { ps = '' }
    if (ps) uwagi = uwagi !== '' ? `${uwagi}, ${ps}` : ps.toUpperCase()
  }
  // arkusz wg typu (formularz: KR = Center, MR = Profil; bot zawsze KR) i systemu PO zmianach wyżej (STAL + BOLD → BASIC → zwykła tabela, jak w makrze)
  const czesc = typ === 'MR' ? 'profil' : 'center'
  const tabela = boldTeraz ? `zamowienia_bold_${czesc}` : system === 'SILENT' ? `zamowienia_${czesc}_interior` : `zamowienia_${czesc}`
  const w: (string | number | null)[] = new Array(41).fill(null)
  const ust = (i: number, v: string | number | null) => { w[i - 1] = v }
  ust(1, nr); ust(2, kolekcja); ust(3, model); ust(4, liczba(szer)); ust(5, `${s(p.kierunek)}, ${s(p.otwieranie)}`); ust(6, ks); ust(7, system)
  ust(8, liczba(p.ilosc)); ust(9, dataSerial); ust(10, s(p.nazwaFirmy)); ust(19, s(p.dzienProdukcji)); ust(21, okucia); ust(22, kp)
  ust(23, osc); ust(24, liczba(p.regulacjaOscieznicy)); ust(25, ko); ust(26, wys); ust(27, wiz); ust(28, uwagi); ust(33, s(p.uwagi2)); ust(35, s(p.promo))
  ust(37, s(p.numerZamowienia)); ust(38, liczba(p.wartoscKonfigurator)); ust(39, kto.toUpperCase()); ust(41, s(p.recordId))
  return { plik: 'Bastion', tabela, wartosci: w }
}

// formZamowieniaValidation (formularz i bot): puste pole = odrzucenie; SILENT nie wymaga otwierania ani wizjera (makro podstawia ND / BRAK WIZJERA)
export function walidujBastion(p: Payload): string | null {
  const silent = s(p.system) === 'SILENT'
  const pola: [string, string][] = [['nazwaFirmy', 'nazwe firmy'], ['dzienProdukcji', 'dzien produkcji'], ['modelDrzwi', 'model drzwi'], ['kolorSkrzydlaCalk', 'kolor skrzydla'],
    ['szerokosc', 'szerokosc'], ['kierunek', 'kierunek'], ['otwieranie', 'otwieranie'], ['okucia', 'okucia'], ['ilosc', 'ilosc'], ['system', 'system'],
    ['kolorProgu', 'kolor progu'], ['wizjer', 'wizjer'], ['oscieznica', 'oscieznice']]
  for (const [k, m] of pola) {
    if (silent && (k === 'otwieranie' || k === 'wizjer')) continue
    const v = p[k]
    if (v === undefined || v === null || v === false || String(v).trim() === '') return `Prosze uzupelnic ${m}!`
  }
  return null
}

// Treść webhooka „nowe zamówienie” jak w makrze (wyslijWebhookNoweZamowienie) — scenariusz Make 1119694:
// zamówienie pochwytu Wobi, szyby do naświetla/dostawki, powiązanie z programem (dynamic-handler).
export function trescWebhooka(p: Payload, nr: number, typ: string): string {
  const pary: [string, unknown][] = [
    ['Nazwa firmy', p.nazwaFirmy], ['Produkcja', p.dzienProdukcji], ['Ilość', p.ilosc], ['System', p.system], ['Model', p.modelDrzwi],
    ['Kolor skrzydła cał.', p.kolorSkrzydlaCalk], ['Kolor skrzydła WF', p.kolorSkrzydlaWF], ['Kolor ościeżnicy cał.', p.kolorOscieznicyCalk],
    ['Kolor ościeżnicy WF', p.kolorOscieznicyWF], ['Ościeżnica', p.oscieznica], ['Regulacja ościeżnicy', p.regulacjaOscieznicy], ['Kolor progu', p.kolorProgu],
    ['Szerokość', p.szerokosc], ['Kierunek', p.kierunek], ['Otwieranie', p.otwieranie], ['Wysokość', p.wysokosc], ['Szklenie', p.szklenie],
    ['Okucia', p.okucia], ['Pochwyt', ''], ['Wizjer', p.wizjer], ['Uwagi', p.uwagi], ['Uwagi 2', p.uwagi2], ['Poszerzenia boczne', 'NIE'],
    ['Numer zamówienia', p.numerZamowienia], ['Numer zlecenia', nr], ['Typ', typ],
  ]
  return pary.map(([k, v]) => `${k}=${s(v)}`).join('&')
}

// Excel: dni od 1899-12-30, dzień w strefie Europe/Warsaw (makro wpisuje Date = dzisiejsza data)
export function dzisSerial(): number {
  const d = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })
  return Math.round((Date.parse(d + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 86400000)
}

// numer z pierwszego wiersza tabeli (+1), z obsługą prefiksu „AUTO ” jak w makrze
export function nastepnyNumer(gora: unknown): number {
  let v = String(gora ?? '').trim()
  if (v.includes('AUTO')) v = v.slice(5)
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Nie umiem odczytać numeru z pierwszego wiersza: „${String(gora)}”`)
  return n + 1
}
