// Port z 05.12.2026 (29 zamówień Disting z bota, 35 wierszy: zero błędów portu; różnice = późniejsze ręczne zmiany). Stanów magazynowych NIE odtwarzamy (decyzja 05.12).
// Zamówienia z bota (konfigurator) → skoroszyt „Zamówienia Disting.xlsm” (+ „Zamówienia STA.xlsm” przy DISTING PLUS).
// Port 1:1 makra Module4: dodajZamowienieBotBtn → walidujZamowienie → procesujZamowienie → dodajZamowienieDoArkusza
// (typZamowienia = "BOT", kto = "BOT"). Styl jak wierszBastion w excel-graph/bot.ts. Bez zależności; Deno i Node 24.
// Poza zakresem (opis w RAPORT.md): zdejmowanie stanów w „Główny magazyn.xlsm” + „Historia zużycia magazyn.xlsm”, arkusz „Logi”.

export type Payload = Record<string, unknown>
// numer: 'tabela' = pierwszy wiersz TEJ tabeli + 1 (jak Range("A2") + 1 w makrze); 'glowny' = numer wiersza głównego Disting
export type WierszBota = { plik: string; tabela: string; wartosci: (string | number | null)[]; numer: 'tabela' | 'glowny' }
type V = string | number | null

const liczba = (v: unknown): V => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : komorka(v) }
// wartość wpisywana przez makro do komórki: Null/Empty → pusta komórka
const komorka = (v: unknown): V => (v === null || v === undefined ? '' : typeof v === 'number' || typeof v === 'string' ? v : String(v))

// ── semantyka VBA: JSON null = Null (porównanie daje Null, If traktuje jak fałsz); brak klucza = Empty ("" / 0) ──
type B3 = boolean | null
const i3 = (a: B3, b: B3): B3 => (a === false || b === false ? false : a === null || b === null ? null : true)
const lub3 = (a: B3, b: B3): B3 => (a === true || b === true ? true : a === null || b === null ? null : false)
const tak = (x: B3) => x === true
const eq = (v: unknown, t: string): B3 => (v === null ? null : v === undefined ? t === '' : String(v) === t)
const ne = (v: unknown, t: string): B3 => { const r = eq(v, t); return r === null ? null : !r }
const eqFalse = (v: unknown): B3 => (v === null ? null : v === undefined || v === false || v === 0)
// v > n / v < n: tekst w Variancie jest „większy” od każdej liczby (stąd wymiar "" zawiesiłby makro w formatujWymiar)
const gt = (v: unknown, n: number): B3 => (v === null ? null : v === undefined ? 0 > n : typeof v === 'number' ? v > n : typeof v === 'boolean' ? (v ? -1 : 0) > n : true)
const lt = (v: unknown, n: number): B3 => (v === null ? null : v === undefined ? 0 < n : typeof v === 'number' ? v < n : typeof v === 'boolean' ? (v ? -1 : 0) < n : false)
const w = (lista: readonly string[], v: unknown) => (typeof v === 'string' || typeof v === 'number') && lista.includes(String(v))
const pusteLubFalse = (v: unknown) => tak(lub3(eq(v, ''), eqFalse(v)))
const liczbaVBA = (v: unknown): number => { const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.')); if (!Number.isFinite(n)) throw new Error(`Makro: Type mismatch (wymiar „${String(v)}”)`); return n }
const tekstLiczby = (n: number) => String(n).replace('.', ',')

// ── listy modeli przepisane z makra (sprawdzPoprawnoscRozmiaru, sprawdzRodzajTloczenia, sprawdzRodzajBlachy, sprawdzRodzajSzklenia) ──
const D_80N: readonly string[] = [
  'OTELLO 01', 'OTELLO 02', 'OTELLO 03', 'OTELLO 04', 'OTELLO 05', 'OTELLO 05B', 'OTELLO 11', 'OTELLO 11B',
  'OTELLO 12', 'OTELLO 12B', 'OTELLO 17B', 'OTELLO 23', 'OTELLO 23B', 'OTELLO 31', 'OTELLO 31B', 'OTELLO 34',
  'OTELLO 34B', 'OTELLO 35', 'OTELLO 35B', 'OTELLO 49', 'NICOLO 01', 'NICOLO 04', 'NICOLO 05', 'NICOLO 05B',
  'NICOLO ROJAR 08', 'NICOLO 11', 'NICOLO 12', 'NICOLO 12B', 'NICOLO 17B', 'NICOLO 31', 'NICOLO 34', 'NICOLO 35',
  'NICOLO 35B', 'EZIO 11', 'EZIO 11B', 'EZIO 12', 'EZIO 12B', 'EZIO 13', 'EZIO 13B', 'EZIO 31',
  'EZIO 31B', 'EZIO 34', 'EZIO 34B', 'LIBERTO 11', 'LIBERTO 12', 'LIBERTO 12B', 'LIBERTO 13', 'LIBERTO 13B',
  'LIBERTO 31', 'LIBERTO 34', 'PARMA 12', 'PARMA 12B', 'PARMA 13', 'PARMA 13B', 'ASTRE 12', 'ASTRE 12B',
  'ASTRE 13', 'ASTRE 13B', 'TORINO 01', 'TORINO 02', 'TORINO 02B', 'TORINO 11', 'TORINO 11B', 'TORINO 12',
  'TORINO 12B', 'TORINO 13', 'TORINO 13B', 'TORINO 31', 'TORINO 31B', 'TORINO 34', 'TORINO 34B', 'VENTO 01',
  'VENTO 02', 'VENTO 02B', 'VENTO 11', 'VENTO 12', 'VENTO 12B', 'VENTO 13', 'VENTO 13B', 'VENTO 31',
  'VENTO 34', 'FIGARO ROJAR 04B',
]
const D_90E: readonly string[] = [
  'OTELLO 01', 'OTELLO 02', 'OTELLO 03', 'OTELLO 04', 'OTELLO 05', 'OTELLO 05B', 'OTELLO 11', 'OTELLO 11B',
  'OTELLO 12', 'OTELLO 12B', 'OTELLO 17B', 'OTELLO 23', 'OTELLO 23B', 'OTELLO 31', 'OTELLO 31B', 'OTELLO 32',
  'OTELLO 32B', 'OTELLO 33', 'OTELLO 33B', 'OTELLO 34', 'OTELLO 34B', 'OTELLO 35', 'OTELLO 35B', 'OTELLO 49',
  'NICOLO 01', 'NICOLO 04', 'NICOLO 05', 'NICOLO 05B', 'NICOLO ROJAR 08', 'NICOLO 11', 'NICOLO 12', 'NICOLO 12B',
  'NICOLO 17B', 'NICOLO 31', 'NICOLO 32', 'NICOLO 32B', 'NICOLO 33', 'NICOLO 33B', 'NICOLO 34', 'NICOLO 35',
  'NICOLO 35B', 'EZIO 11', 'EZIO 11B', 'EZIO 12', 'EZIO 12B', 'EZIO 13', 'EZIO 13B', 'EZIO 31',
  'EZIO 31B', 'EZIO 32', 'EZIO 32B', 'EZIO 33', 'EZIO 33B', 'EZIO 34', 'EZIO 34B', 'LIBERTO 11',
  'LIBERTO 12', 'LIBERTO 12B', 'LIBERTO 13', 'LIBERTO 13B', 'LIBERTO 31', 'LIBERTO 32', 'LIBERTO 32B', 'LIBERTO 33',
  'LIBERTO 33B', 'LIBERTO 34', 'PARMA 12', 'PARMA 12B', 'PARMA 13', 'PARMA 13B', 'ASTRE 12', 'ASTRE 12B',
  'ASTRE 13', 'ASTRE 13B', 'OLIVIO GLASS 01', 'OLIVIO GLASS 01B', 'OLIVIO GLASS 02', 'OLIVIO GLASS 03', 'FIGARO 02', 'FIGARO 03',
  'FIGARO 04', 'FIGARO 04B', 'FIGARO ROJAR 04B', 'MARIO 01', 'MARIO 04', 'MARIO 04B', 'MARIO 09', 'TORINO 01',
  'TORINO 02', 'TORINO 02B', 'TORINO 11', 'TORINO 11B', 'TORINO 12', 'TORINO 12B', 'TORINO 13', 'TORINO 13B',
  'TORINO 31', 'TORINO 31B', 'TORINO 32', 'TORINO 32B', 'TORINO 33', 'TORINO 33B', 'TORINO 34', 'TORINO 34B',
  'VENTO 01', 'VENTO 02', 'VENTO 02B', 'VENTO 11', 'VENTO 12', 'VENTO 12B', 'VENTO 13', 'VENTO 13B',
  'VENTO 31', 'VENTO 32', 'VENTO 32B', 'VENTO 33', 'VENTO 33B', 'VENTO 34B', 'VENTO 34',
]
const D_100E: readonly string[] = [
  'OTELLO 01', 'OTELLO 02', 'OTELLO 03', 'OTELLO 04', 'OTELLO 05', 'OTELLO 05B', 'OTELLO 11', 'OTELLO 11B',
  'OTELLO 12', 'OTELLO 12B', 'OTELLO 17B', 'OTELLO 23', 'OTELLO 23B', 'OTELLO 31', 'OTELLO 31B', 'OTELLO 32',
  'OTELLO 32B', 'OTELLO 33', 'OTELLO 33B', 'OTELLO 34', 'OTELLO 34B', 'OTELLO 35', 'OTELLO 35B', 'OTELLO 49',
  'EZIO 11', 'EZIO 11B', 'EZIO 12', 'EZIO 12B', 'EZIO 13', 'EZIO 13B', 'EZIO 31', 'EZIO 31B',
  'EZIO 32', 'EZIO 32B', 'EZIO 33', 'EZIO 33B', 'EZIO 34', 'EZIO 34B', 'PARMA 12', 'PARMA 12B',
  'PARMA 13', 'PARMA 13B', 'ASTRE 12', 'OLIVIO GLASS 01', 'OLIVIO GLASS 01B', 'OLIVIO GLASS 02', 'OLIVIO GLASS 03', 'TORINO 01',
  'TORINO 02', 'TORINO 02B', 'TORINO 11', 'TORINO 11B', 'TORINO 12', 'TORINO 12B', 'TORINO 13', 'TORINO 13B',
  'TORINO 31', 'TORINO 31B', 'TORINO 32', 'TORINO 32B', 'TORINO 33', 'TORINO 33B', 'TORINO 34', 'TORINO 34B',
  'FIGARO ROJAR 04B',
]
// DISTING PLUS: 80E, 90N, 90T, 90E i 100T mają w makrze identyczną listę
const P_WSZYSTKIE: readonly string[] = [
  'OTELLO 01', 'OTELLO 02', 'OTELLO 03', 'OTELLO 04', 'OTELLO 05', 'OTELLO 05B', 'OTELLO 11', 'OTELLO 11B',
  'OTELLO 12', 'OTELLO 12B', 'OTELLO 17B', 'OTELLO 23', 'OTELLO 23B', 'OTELLO 31', 'OTELLO 31B', 'OTELLO 32',
  'OTELLO 32B', 'OTELLO 33', 'OTELLO 33B', 'OTELLO 34', 'OTELLO 34B', 'OTELLO 35', 'OTELLO 35B', 'OTELLO 49',
  'NICOLO 01', 'NICOLO 04', 'NICOLO 05', 'NICOLO 05B', 'NICOLO ROJAR 08', 'NICOLO 11', 'NICOLO 12', 'NICOLO 12B',
  'NICOLO 17B', 'NICOLO 31', 'NICOLO 32', 'NICOLO 32B', 'NICOLO 33', 'NICOLO 33B', 'NICOLO 34', 'NICOLO 35',
  'NICOLO 35B', 'EZIO 11', 'EZIO 11B', 'EZIO 12', 'EZIO 12B', 'EZIO 13', 'EZIO 13B', 'EZIO 31',
  'EZIO 31B', 'EZIO 32', 'EZIO 32B', 'EZIO 33', 'EZIO 33B', 'EZIO 34', 'EZIO 34B', 'LIBERTO 11',
  'LIBERTO 12', 'LIBERTO 12B', 'LIBERTO 13', 'LIBERTO 13B', 'LIBERTO 31', 'LIBERTO 32', 'LIBERTO 32B', 'LIBERTO 33',
  'LIBERTO 33B', 'LIBERTO 34', 'PARMA 12', 'PARMA 12B', 'PARMA 13', 'PARMA 13B', 'ASTRE 12', 'ASTRE 12B',
  'ASTRE 13', 'ASTRE 13B', 'OLIVIO GLASS 01', 'OLIVIO GLASS 01B', 'OLIVIO GLASS 02', 'OLIVIO GLASS 03', 'TORINO 01', 'TORINO 02',
  'TORINO 02B', 'TORINO 11', 'TORINO 11B', 'TORINO 12', 'TORINO 12B', 'TORINO 13', 'TORINO 13B', 'TORINO 31',
  'TORINO 31B', 'TORINO 32', 'TORINO 32B', 'TORINO 33', 'TORINO 33B', 'TORINO 34', 'TORINO 34B', 'VENTO 01',
  'VENTO 02', 'VENTO 02B', 'VENTO 11', 'VENTO 12', 'VENTO 12B', 'VENTO 13', 'VENTO 13B', 'VENTO 31',
  'VENTO 32', 'VENTO 32B', 'VENTO 33', 'VENTO 33B', 'VENTO 34B', 'VENTO 34', 'FIGARO ROJAR 04B',
]
const R_DISTING: Record<string, readonly string[]> = { '80N': D_80N, '80E': [], '90N': [], '90T': [], '90E': D_90E, '100T': [], '100E': D_100E }
const R_PLUS: Record<string, readonly string[]> = { '80N': [], '80E': P_WSZYSTKIE, '90N': P_WSZYSTKIE, '90T': P_WSZYSTKIE, '90E': P_WSZYSTKIE, '100T': P_WSZYSTKIE, '100E': [] }
// niedostępne w skrócie (wysokość ≠ STD)
const SKROT: readonly string[] = [
  'OTELLO 32', 'OTELLO 32B', 'OTELLO 33', 'OTELLO 33B', 'NICOLO 32', 'NICOLO 32B', 'NICOLO 33', 'NICOLO 33B',
  'EZIO 32', 'EZIO 32B', 'EZIO 33', 'EZIO 33B', 'LIBERTO 32', 'LIBERTO 32B', 'LIBERTO 33', 'LIBERTO 33B',
  'TORINO 32', 'TORINO 32B', 'TORINO 33', 'TORINO 33B', 'VENTO 32', 'VENTO 32B', 'VENTO 33', 'VENTO 33B',
]
const GLADKIE: readonly string[] = [
  'OTELLO 01', 'OTELLO 02', 'OTELLO 03', 'OTELLO 04', 'OTELLO 05', 'OTELLO 05B', 'OTELLO 11', 'OTELLO 11B',
  'OTELLO 12', 'OTELLO 12B', 'OTELLO 17B', 'OTELLO 23', 'OTELLO 23B', 'OTELLO 31', 'OTELLO 31B', 'OTELLO 32',
  'OTELLO 32B', 'OTELLO 33', 'OTELLO 33B', 'OTELLO 34', 'OTELLO 34B', 'OTELLO 35', 'OTELLO 35B', 'OTELLO 49',
  'EZIO 11', 'EZIO 11B', 'EZIO 12', 'EZIO 12B', 'EZIO 13', 'EZIO 13B', 'EZIO 31', 'EZIO 31B',
  'EZIO 32', 'EZIO 32B', 'EZIO 33', 'EZIO 33B', 'EZIO 34', 'EZIO 34B', 'PARMA 12', 'PARMA 12B',
  'PARMA 13', 'PARMA 13B', 'OLIVIO GLASS 01', 'OLIVIO GLASS 01B', 'OLIVIO GLASS 02', 'OLIVIO GLASS 03', 'TORINO 01', 'TORINO 02',
  'TORINO 02B', 'TORINO 11', 'TORINO 11B', 'TORINO 12', 'TORINO 12B', 'TORINO 13', 'TORINO 13B', 'TORINO 31',
  'TORINO 31B', 'TORINO 32', 'TORINO 32B', 'TORINO 33', 'TORINO 33B', 'TORINO 34', 'TORINO 34B',
]
const T49: readonly string[] = [
  'NICOLO 01', 'NICOLO 04', 'NICOLO 05', 'NICOLO 05B', 'NICOLO ROJAR 08', 'NICOLO 11', 'NICOLO 12', 'NICOLO 12B',
  'NICOLO 17B', 'NICOLO 31', 'NICOLO 32', 'NICOLO 32B', 'NICOLO 33', 'NICOLO 33B', 'NICOLO 34', 'NICOLO 35',
  'NICOLO 35B', 'LIBERTO 11', 'LIBERTO 12', 'LIBERTO 12B', 'LIBERTO 13', 'LIBERTO 13B', 'LIBERTO 31', 'LIBERTO 32',
  'LIBERTO 32B', 'LIBERTO 33', 'LIBERTO 33B', 'LIBERTO 34', 'ASTRE 12', 'ASTRE 12B', 'ASTRE 13', 'ASTRE 13B',
  'VENTO 01', 'VENTO 02', 'VENTO 02B', 'VENTO 11', 'VENTO 12', 'VENTO 12B', 'VENTO 13', 'VENTO 13B',
  'VENTO 31', 'VENTO 32', 'VENTO 32B', 'VENTO 33', 'VENTO 33B', 'VENTO 34',
]
// W16 (FIGARO, MARIO) = wszystko spoza dwóch powyższych list
// [rodzaj blachy, model]
const BLACHY: readonly [string, string][] = [
  ['BRAK', 'OTELLO 01'], ['BRAK', 'NICOLO 01'], ['BRAK', 'MARIO 01'], ['BRAK', 'OLIVIO GLASS 01'], ['BRAK', 'OLIVIO GLASS 01B'],
  ['BRAK', 'OLIVIO GLASS 02'], ['BRAK', 'OLIVIO GLASS 03'], ['2', 'OTELLO 02'], ['2', 'FIGARO 02'], ['13', 'OTELLO 03'],
  ['14', 'OTELLO 04'], ['14', 'NICOLO 04'], ['15', 'OTELLO 05'], ['15', 'OTELLO 05B'], ['15', 'NICOLO 05'],
  ['15', 'NICOLO 05B'], ['11', 'NICOLO 11'], ['11', 'OTELLO 11'], ['11', 'OTELLO 11B'], ['12', 'OTELLO 12'],
  ['12', 'NICOLO 12'], ['12', 'OTELLO 12B'], ['12', 'NICOLO 12B'], ['16', 'NICOLO ROJAR 08'], ['17', 'OTELLO 17B'],
  ['17', 'NICOLO 17B'], ['31', 'OTELLO 31'], ['31', 'OTELLO 31B'], ['31', 'NICOLO 31'], ['32', 'OTELLO 32'],
  ['32', 'OTELLO 32B'], ['32', 'NICOLO 32'], ['32', 'NICOLO 32B'], ['33', 'OTELLO 33'], ['33', 'OTELLO 33B'],
  ['33', 'NICOLO 33'], ['33', 'NICOLO 33B'], ['34', 'OTELLO 34'], ['34', 'OTELLO 34B'], ['34', 'NICOLO 34'],
  ['35', 'OTELLO 35'], ['35', 'OTELLO 35B'], ['35', 'NICOLO 35'], ['35', 'NICOLO 35B'], ['5', 'FIGARO 03'],
  ['3', 'FIGARO 04'], ['3', 'FIGARO 04B'], ['23 PCV', 'MARIO 04'], ['23 PCV', 'MARIO 04B'], ['23 PCV', 'OTELLO 23'],
  ['23 PCV', 'OTELLO 23B'], ['49 PCV', 'MARIO 09'], ['49 PCV', 'OTELLO 49'], ['1 PATINA', 'ASTRE 12'], ['1 PATINA', 'ASTRE 12B'],
  ['1 PATINA', 'PARMA 12'], ['1 PATINA', 'PARMA 12B'], ['2 PATINA', 'ASTRE 13'], ['2 PATINA', 'ASTRE 13B'], ['2 PATINA', 'PARMA 13'],
  ['2 PATINA', 'PARMA 13B'], ['11 CZARNA', 'EZIO 11'], ['11 CZARNA', 'EZIO 11B'], ['11 CZARNA', 'LIBERTO 11'], ['11 CZARNA', 'FIGARO ROJAR 04B'],
  ['1 CZARNA', 'EZIO 12'], ['1 CZARNA', 'EZIO 12B'], ['1 CZARNA', 'LIBERTO 12'], ['1 CZARNA', 'LIBERTO 12B'], ['2 CZARNA', 'EZIO 13'],
  ['2 CZARNA', 'EZIO 13B'], ['2 CZARNA', 'LIBERTO 13'], ['2 CZARNA', 'LIBERTO 13B'], ['31 CZARNA', 'EZIO 31'], ['31 CZARNA', 'EZIO 31B'],
  ['31 CZARNA', 'LIBERTO 31'], ['32 CZARNA', 'EZIO 32'], ['32 CZARNA', 'EZIO 32B'], ['32 CZARNA', 'LIBERTO 32'], ['32 CZARNA', 'LIBERTO 32B'],
  ['33 CZARNA', 'EZIO 33'], ['33 CZARNA', 'EZIO 33B'], ['33 CZARNA', 'LIBERTO 33'], ['33 CZARNA', 'LIBERTO 33B'], ['34 CZARNA', 'EZIO 34'],
  ['34 CZARNA', 'EZIO 34B'], ['34 CZARNA', 'LIBERTO 34'], ['30 CZARNA PROSZEK', 'TORINO 01'], ['30 CZARNA PROSZEK', 'VENTO 01'], ['25 CZARNA PROSZEK', 'TORINO 02'],
  ['25 CZARNA PROSZEK', 'TORINO 02B'], ['25 CZARNA PROSZEK', 'VENTO 02'], ['25 CZARNA PROSZEK', 'VENTO 02B'], ['11 CZARNA PROSZEK', 'TORINO 11'], ['11 CZARNA PROSZEK', 'TORINO 11B'],
  ['11 CZARNA PROSZEK', 'VENTO 11'], ['1 CZARNA PROSZEK', 'TORINO 12'], ['1 CZARNA PROSZEK', 'TORINO 12B'], ['1 CZARNA PROSZEK', 'VENTO 12'], ['1 CZARNA PROSZEK', 'VENTO 12B'],
  ['2 CZARNA PROSZEK', 'TORINO 13'], ['2 CZARNA PROSZEK', 'TORINO 13B'], ['2 CZARNA PROSZEK', 'VENTO 13'], ['2 CZARNA PROSZEK', 'VENTO 13B'], ['31 CZARNA PROSZEK', 'TORINO 31'],
  ['31 CZARNA PROSZEK', 'TORINO 31B'], ['31 CZARNA PROSZEK', 'VENTO 31'], ['32 CZARNA PROSZEK', 'TORINO 32'], ['32 CZARNA PROSZEK', 'TORINO 32B'], ['32 CZARNA PROSZEK', 'VENTO 32'],
  ['32 CZARNA PROSZEK', 'VENTO 32B'], ['33 CZARNA PROSZEK', 'TORINO 33'], ['33 CZARNA PROSZEK', 'TORINO 33B'], ['33 CZARNA PROSZEK', 'VENTO 33'], ['33 CZARNA PROSZEK', 'VENTO 33B'],
  ['34 CZARNA PROSZEK', 'TORINO 34'], ['34 CZARNA PROSZEK', 'TORINO 34B'], ['34 CZARNA PROSZEK', 'VENTO 34'],
]
const SZK: Record<string, readonly string[]> = {
  brak_szklenia: ['OTELLO 01', 'NICOLO 01', 'MARIO 01', 'TORINO 01', 'TORINO 02', 'TORINO 02B', 'VENTO 01', 'VENTO 02', 'VENTO 02B'],
  szklenie_2: ['OTELLO 02', 'FIGARO 02'],
  szklenie_4: ['FIGARO 03'],
  szklenie_5: ['OTELLO 03', 'OTELLO 05', 'OTELLO 05B', 'OTELLO 35', 'OTELLO 35B', 'NICOLO 05', 'NICOLO 05B', 'NICOLO 35', 'NICOLO 35B', 'LIBERTO 13', 'LIBERTO 13B', 'EZIO 13', 'EZIO 13B', 'ASTRE 13', 'ASTRE 13B', 'PARMA 13', 'PARMA 13B', 'TORINO 13', 'TORINO 13B', 'VENTO 13', 'VENTO 13B'],
  szklenie_11: ['OTELLO 11', 'OTELLO 11B', 'OTELLO 31', 'OTELLO 31B', 'EZIO 11', 'EZIO 11B', 'EZIO 31', 'EZIO 31B', 'TORINO 11', 'TORINO 11B', 'TORINO 31', 'TORINO 31B', 'NICOLO 11', 'NICOLO 31', 'LIBERTO 11', 'LIBERTO 31', 'VENTO 11', 'VENTO 31', 'FIGARO 04', 'FIGARO 04B', 'FIGARO ROJAR 04B'],
  szklenie_12: ['OTELLO 04', 'OTELLO 12', 'OTELLO 12B', 'OTELLO 34', 'OTELLO 34B', 'NICOLO 04', 'NICOLO ROJAR 08', 'NICOLO 12', 'NICOLO 12B', 'NICOLO 34', 'LIBERTO 12', 'LIBERTO 12B', 'LIBERTO 34', 'EZIO 12', 'EZIO 12B', 'EZIO 34', 'EZIO 34B', 'ASTRE 12', 'ASTRE 12B', 'PARMA 12', 'PARMA 12B', 'VENTO 12', 'VENTO 12B', 'VENTO 34', 'TORINO 12', 'TORINO 12B', 'TORINO 34', 'TORINO 34B'],
  szklenie_17: ['OTELLO 17B', 'NICOLO 17B'],
  szklenie_23: ['MARIO 04', 'MARIO 04B', 'OTELLO 23', 'OTELLO 23B'],
  szklenie_49: ['MARIO 09', 'OTELLO 49'],
  szklenie_32: ['OTELLO 32', 'OTELLO 32B', 'EZIO 32', 'EZIO 32B', 'NICOLO 32', 'NICOLO 32B', 'LIBERTO 32', 'LIBERTO 32B', 'TORINO 32', 'TORINO 32B', 'VENTO 32', 'VENTO 32B'],
  szklenie_33: ['OTELLO 33', 'OTELLO 33B', 'EZIO 33', 'EZIO 33B', 'NICOLO 33', 'NICOLO 33B', 'LIBERTO 33', 'LIBERTO 33B', 'TORINO 33', 'TORINO 33B', 'VENTO 33', 'VENTO 33B'],
  szklenie_olivio_1: ['OLIVIO GLASS 01', 'OLIVIO GLASS 01B'],
  szklenie_olivio_2: ['OLIVIO GLASS 02'],
  szklenie_olivio_3: ['OLIVIO GLASS 03'],
}
const VALID_SZ: readonly string[] = [
  '12 LUSTRO', '12 LUSTRO P4', '12 SATYNA', '12 SATYNA-PASKI OTELLO', '12 SATYNA-PASKI NICOLO', '12 CZARNY ANTISOL',
  '12 PRZEZROCZYSTE', '5 LUSTRO', '5 LUSTRO P4', '5 SATYNA', '5 SATYNA-PASKI OTELLO', '5 SATYNA-PASKI NICOLO',
  '5 CZARNY ANTISOL', '5 LOFT 01', '5 PRZEZROCZYSTE', '11 LUSTRO', '11 LUSTRO P4', '11 SATYNA',
  '11 SATYNA-PASKI OTELLO', '11 SATYNA-PASKI NICOLO', '11 PRZEZROCZYSTE', '17 LUSTRO', '2 LUSTRO', '4 LUSTRO',
  '49 LUSTRO', '49 SATYNA', '49 SATYNA-PASKI', '49 PRZEZROCZYSTE', '23 LUSTRO', '23 SATYNA',
  '23 SATYNA-PASKI', '23 PRZEZROCZYSTE', '32 LUSTRO', '33 LUSTRO', 'OLIVIO 01 LUSTRO ONZ', 'OLIVIO 01 LUSTRO ODW',
  'OLIVIO 02 LUSTRO ONZ', 'OLIVIO 02 LUSTRO ODW', 'OLIVIO 03 LUSTRO ONZ', 'OLIVIO 03 LUSTRO ODW', 'BRAK',
]
const VALID_BL: readonly string[] = [
  '2', '3', '11', '14', '12', '16', '15', '13', '35', '17',
  '31', '32', '33', '34', '1 CZARNA', '2 CZARNA', '11 CZARNA', '31 CZARNA', '32 CZARNA', '33 CZARNA',
  '34 CZARNA', '1 CZARNA PROSZEK', '2 CZARNA PROSZEK', '11 CZARNA PROSZEK', '31 CZARNA PROSZEK', '32 CZARNA PROSZEK', '33 CZARNA PROSZEK', '34 CZARNA PROSZEK', '30 CZARNA PROSZEK', '25 CZARNA PROSZEK',
  '1 PATINA', '2 PATINA', '5', '23 PCV', '49 PCV', 'BRAK',
]

// ── typ zamówienia (procesujZamowienie): firmaRealizujaca MR → PD (Profil), KR → CD (Center) ──
export type TypDisting = 'PD' | 'CD' | 'WZ'
export function typDisting(p: Payload): TypDisting | null {
  let t = p.firmaRealizujaca
  if (t === 'MR') t = 'PD'
  else if (t === 'KR') t = 'CD'
  return t === 'PD' || t === 'CD' || t === 'WZ' ? t : null
}
const TABELA: Record<TypDisting, string> = { PD: 'zamowienia_profil', CD: 'zamowienia_center', WZ: 'zamowienia_wz' }
const KOLUMNY_DISTING: Record<TypDisting, number> = { PD: 41, CD: 42, WZ: 41 }

// ── pomocnicze z makra ──
export function rodzajOkuc(okucia: unknown): string {
  if (typeof okucia !== 'string' && typeof okucia !== 'number') return 'NIE' // Null → InStr = Null → żaden warunek
  const o = String(okucia)
  for (const k of ['THEO', 'LOGO', 'HAGA', 'TRUST', 'SOLO', 'TECHNIC', 'CERES']) if (o.includes(k)) return k
  return o.includes('STANDARD') ? 'HAGA' : 'NIE'
}
function tloczenie(model: unknown): 'gladkie' | 'T49' | 'W16' {
  return w(GLADKIE, model) ? 'gladkie' : w(T49, model) ? 'T49' : 'W16'
}
function rodzajBlachy(p: Payload): string {
  let model = String(p.modelDrzwi ?? '')
  if (p.panelDekoracyjny === 'CZARNY SZCZOTKOWANY') {
    if (model.includes('VENTO')) model = model.replaceAll('VENTO', 'LIBERTO')
    else if (model.includes('TORINO')) model = model.replaceAll('TORINO', 'EZIO')
  }
  // klucze Collection w VBA są bez rozróżniania wielkości liter
  return BLACHY.find(([, m]) => m.toUpperCase() === model.toUpperCase())?.[0] ?? 'Nieznany model'
}
function rodzajSzklenia(p: Payload): string | null {
  const m = p.modelDrzwi, sz = komorka(p.szklenie), ot = komorka(p.otwieranie)
  const k4 = String(m ?? '').slice(0, 4)
  const kol = ['OTEL', 'EZIO', 'TORI', 'PARM'].includes(k4) ? 'OTELLO' : ['NICO', 'LIBE', 'VENT', 'ASTR'].includes(k4) ? 'NICOLO' : ''
  const paski = (n: string) => (p.szklenie === 'SATYNA-PASKI' ? `${n} ${sz} ${kol}` : `${n} ${sz}`)
  if (w(SZK.brak_szklenia, m)) return 'BRAK'
  if (w(SZK.szklenie_2, m)) return `2 ${sz}`
  if (w(SZK.szklenie_4, m)) return `4 ${sz}`
  if (w(SZK.szklenie_5, m)) return paski('5')
  if (w(SZK.szklenie_11, m)) return paski('11')
  if (w(SZK.szklenie_12, m)) return paski('12')
  if (w(SZK.szklenie_17, m)) return `17 ${sz}`
  if (w(SZK.szklenie_23, m)) return `23 ${sz}`
  if (w(SZK.szklenie_49, m)) return `49 ${sz}`
  if (w(SZK.szklenie_32, m)) return `32 ${sz}`
  if (w(SZK.szklenie_33, m)) return `33 ${sz}`
  if (w(SZK.szklenie_olivio_1, m)) return `OLIVIO 01 ${sz} ${ot}`
  if (w(SZK.szklenie_olivio_2, m)) return `OLIVIO 02 ${sz} ${ot}`
  if (w(SZK.szklenie_olivio_3, m)) return `OLIVIO 03 ${sz} ${ot}`
  return null // Empty
}

// ── walidacja odrzucająca (walidujZamowienie + typ z procesujZamowienie). Pusta lista = makro zapisuje. ──
// Makro przy odrzuceniu: wpis do arkusza „Logi” (OSTRZEŻENIE z treścią + ODRZUCONE), zapis pliku, nic więcej.
export function walidujDisting(p: Payload): string[] {
  // formZamowieniaValidation: pierwsze braki przerywają
  const wymagane: [string, string][] = [['nazwaFirmy', 'nazwe firmy'], ['dzienProdukcji', 'dzien produkcji'], ['modelDrzwi', 'model drzwi'], ['kolorSkrzydla', 'kolor skrzydla'],
    ['kolorOscieznicy', 'kolor oscieznicy'], ['szerokosc', 'szerokosc'], ['kierunek', 'kierunek'], ['wysokosc', 'wysokosc'], ['otwieranie', 'otwieranie'], ['okucia', 'okucia'],
    ['ilosc', 'ilosc'], ['system', 'system'], ['rodzajProgu', 'rodzaj progu'], ['kolorProgu', 'kolor progu']]
  // IsEmpty (brak klucza) albo = False; JSON null przechodzi (Null = False → Null)
  for (const [k, opis] of wymagane) if (p[k] === undefined || p[k] === false || p[k] === 0) return [`Prosze uzupelnic ${opis}!`]
  const wN = p.wysokoscNaswietlaGornego, sN = p.szklenieNaswietlaGornego, dA = p.szerokoscDostawkiBocznejA, sD = p.szklenieDostawkiBocznej
  if (tak(i3(gt(wN, 1), lub3(eq(sN, ''), eqFalse(sN))))) return ['Prosze uzupelnic szklenie naswietla gornego']
  if (tak(i3(gt(dA, 1), lub3(eq(sD, ''), eqFalse(sD))))) return ['Prosze uzupelnic szklenie dostawki bocznej']
  if (tak(i3(sN !== undefined, lub3(eq(wN, ''), eqFalse(wN))))) return ['Prosze uzupelnic wymiar naswietla gornego']
  if (tak(i3(sD !== undefined, lub3(eq(dA, ''), eqFalse(dA))))) return ['Prosze uzupelnic wymiar dostawki bocznej']

  // sprawdzPoprawnoscZamowienia: pięć sprawdzeń, każde loguje swój komunikat
  const bledy: string[] = []
  const r = rozmiar(p); if (r) bledy.push(r)
  const k = kolor(p); if (k) bledy.push(k)
  const t = tloczenieIRozmiar(p); if (t) bledy.push(t)
  bledy.push(...szklenieIBlacha(p))
  const pd = panel(p); if (pd) bledy.push(pd)
  if (bledy.length) return bledy
  // procesujZamowienie: zanim cokolwiek zejdzie z magazynu
  if (!typDisting(p)) return [`Nieobsługiwany typ zamówienia: '${String(p.firmaRealizujaca ?? '')}'.`]
  return []
}

function rozmiar(p: Payload): string | null {
  const sys = p.system, m = p.modelDrzwi, sz = p.szerokosc, ks = p.kolorSkrzydla
  if (tak(i3(eq(sys, 'DISTING PLUS'), w(['80N', '100E'], sz)))) return `System ${komorka(sys)} nie wystepuje w szerokosci ${komorka(sz)}`
  if (tak(i3(eq(sys, 'DISTING'), w(['80E', '90N', '90T', '100T'], sz)))) return `System ${komorka(sys)} nie wystepuje w szerokosci ${komorka(sz)}`
  if (tak(i3(eq(ks, 'BIALY'), w(['80N', '100E'], sz)))) return `Kolor ${komorka(ks)} nie wystepuje w szerokosci ${komorka(sz)}`
  if (tak(i3(eq(ks, 'WINCHESTER'), eq(sz, '100E')))) return `Kolor ${komorka(ks)} nie wystepuje w szerokosci ${komorka(sz)}`
  const MARIO_FIGARO = ['MARIO 01', 'MARIO 04', 'MARIO 04B', 'MARIO 09', 'FIGARO 02', 'FIGARO 03', 'FIGARO 04', 'FIGARO 04B', 'FIGARO ROJAR 04B']
  if (tak(i3(lub3(lub3(eq(ks, 'DAB TURNER'), eq(ks, 'WINCHESTER')), eq(ks, 'BIALY')), w(MARIO_FIGARO, m)))) return `Kolor ${komorka(ks)} nie wystepuje w modelu ${komorka(m)}`
  if (tak(i3(ne(p.otwieranie, 'ONZ'), w(['TORINO 01', 'VENTO 01'], m)))) return `Model ${komorka(m)} nie wystepuje w otwieraniu ${komorka(p.otwieranie)}`
  if (tak(i3(ne(p.wysokosc, 'STD'), w(SKROT, m)))) return `Model ${komorka(m)} nie wystepuje w skrocie`
  // dostępność modelu w szerokości; inny system niż DISTING / DISTING PLUS → makro wywala się (For Each po Empty)
  const tab = sys === 'DISTING' ? R_DISTING : sys === 'DISTING PLUS' ? R_PLUS : null
  if (!tab) return `Makro: błąd wykonania (system „${komorka(sys)}” nieobsługiwany)`
  const lista = typeof sz === 'string' ? tab[sz] : undefined
  if (!lista || !w(lista, m)) return `Model ${komorka(m)} nie wystepuje w rozmiarze ${komorka(sz)}`
  return null
}
function kolor(p: Payload): string | null {
  if (tak(i3(eq(p.kolorSkrzydla, 'BIALY'), eq(p.system, 'DISTING PLUS')))) return `Kolor ${komorka(p.kolorSkrzydla)} nie wystepuje w systemie ${komorka(p.system)}`
  if (tak(i3(lub3(gt(p.szerokoscDostawkiBocznejA, 1), gt(p.wysokoscNaswietlaGornego, 1)), lub3(eq(p.kolorOscieznicy, 'BIALY'), eq(p.kolorOscieznicy, 'CZARNY')))))
    return `Kolor ${komorka(p.kolorOscieznicy)} nie jest dostępny dla dostawek i naswietli`
  return null
}
function tloczenieIRozmiar(p: Payload): string | null {
  const t = tloczenie(p.modelDrzwi)
  if (tak(i3(i3(eq(p.szerokosc, '100E'), t === 'T49' || t === 'W16'), eq(p.system, 'DISTING'))))
    return `Model ${komorka(p.modelDrzwi)} (tloczenie ${t}) nie wystepuje w systemie DISTING w szerokosci 100E`
  return null
}
function szklenieIBlacha(p: Payload): string[] {
  const rs = rodzajSzklenia(p)
  if (!w(VALID_SZ, rs)) return [p.szklenie === '' || p.szklenie === undefined ? 'Prosze uzupelnic szklenie!' : `Model ${komorka(p.modelDrzwi)} nie wystepuje w szkleniu ${komorka(p.szklenie)}`]
  if (!w(VALID_BL, rodzajBlachy(p))) return [`Model ${komorka(p.modelDrzwi)} nie jest dodany do systemu`]
  return []
}
function panel(p: Payload): string | null {
  const m = String(p.modelDrzwi ?? ''), pd = p.panelDekoracyjny
  const ma = (...k: string[]) => k.some((x) => m.includes(x))
  const zly = tak(i3(ma('OTELLO', 'NICOLO'), i3(ne(pd, 'INOX'), ne(pd, 'BRAK')))) || tak(i3(ma('PARMA', 'ASTRE'), ne(pd, 'PATINA')))
    || tak(i3(ma('TORINO', 'VENTO'), i3(ne(pd, 'CZARNY MATOWY'), ne(pd, 'CZARNY SZCZOTKOWANY'))))
  return zly ? `Model ${m} nie wystepuje z panelem dekoracyjnym w kolorze ${komorka(pd)}` : null
}

// formatujWymiar: oba wymiary > 1 → „(sz − obniżka) mm x (wys − obniżka) mm”, inaczej „NIE”
function formatujWymiar(sz: unknown, wy: unknown, os: number, ow: number): string {
  if (!tak(i3(gt(sz, 1), gt(wy, 1)))) return 'NIE'
  return `${tekstLiczby(liczbaVBA(sz) - os)} mm x ${tekstLiczby(liczbaVBA(wy) - ow)} mm`
}

// ── wiersze (dodajZamowienieDoArkusza), w kolejności zapisu makra ──
// 1) Disting: zamowienia_center (KR) / zamowienia_profil (MR) — numer = pierwszy wiersz tabeli + 1
// 2) Disting: arkusz „Naswietla”, tabela Tabela16 — tylko gdy naświetle (wys > 1) lub dostawka (szer A > 1); numer = ten sam co 1)
// 3) STA: tabela o tej samej nazwie co 1) — tylko DISTING PLUS; numer = pierwszy wiersz tabeli STA + 1; kol. 34 = „CD 3898”
// nr = numer wiersza 1), nrSTA = numer z tabeli STA (0, gdy jeszcze nieznany — wtedy tylko do ustalenia tabel)
export function wierszeDisting(p: Payload, nr: number, dataSerial: number, kto: string, nrSTA = 0): WierszBota[] {
  const typ = typDisting(p)
  if (!typ) throw new Error(`Nieobsługiwany typ zamówienia: '${String(p.firmaRealizujaca ?? '')}'`)
  const KTO = kto.toUpperCase()
  const g = (k: string) => komorka(p[k])
  const rOkuc = rodzajOkuc(p.okucia)
  const wizjer = pusteLubFalse(p.wizjer) ? 'NIE' : g('wizjer')
  const pochwyt = pusteLubFalse(p.pochwyt) ? 'NIE' : g('pochwyt')
  const elektrozaczep = pusteLubFalse(p.elektrozaczep) ? 'NIE' : g('elektrozaczep')
  const szklenie = pusteLubFalse(p.szklenie) ? 'BRAK' : g('szklenie')
  const sN = p.szerokoscNaswietlaGornego, wN = p.wysokoscNaswietlaGornego, dA = p.szerokoscDostawkiBocznejA, wD = p.wysokoscDostawkiBocznej
  // PAKOWANIE DOSTAWKI: „-” tylko gdy oba wymiary są liczbami < 1 (null → Null → zostaje Empty)
  const dostawkaNaswietle = tak(i3(lt(wN, 1), lt(dA, 1))) ? '-' : ''
  const jestNasw = tak(gt(wN, 1)), jestDost = tak(gt(dA, 1))
  const wymNasw = jestNasw ? formatujWymiar(sN, wN, 0, 0) : 'NIE'
  const szybaNasw = jestNasw ? formatujWymiar(sN, wN, 95, 95) : 'NIE'
  const szklNasw = jestNasw ? g('szklenieNaswietlaGornego') : 'NIE'
  const wymDost = jestDost ? formatujWymiar(dA, wD, 0, 0) : 'NIE'
  const szybaDost = jestDost ? formatujWymiar(dA, wD, 95, 105) : 'NIE'
  const szklDost = jestDost ? g('szklenieDostawkiBocznej') : 'NIE'
  const poszerzenie = tak(gt(p.wymiarPoszerzenia, 1)) ? `${g('wymiarPoszerzenia')} mm` : 'NIE'

  const tabela = TABELA[typ]
  const r: V[] = new Array(KOLUMNY_DISTING[typ]).fill(null)
  const u = (i: number, v: V) => { r[i - 1] = v }
  u(1, nr); u(2, g('nazwaFirmy')); u(3, dataSerial); u(4, g('dzienProdukcji')); u(5, liczba(p.ilosc)); u(7, g('system')); u(8, g('modelDrzwi'))
  u(9, g('kolorSkrzydla')); u(10, g('kolorOscieznicy')); u(11, g('rodzajProgu')); u(12, g('kolorProgu')); u(13, g('szerokosc')); u(14, g('kierunek'))
  u(15, g('otwieranie')); u(16, g('wysokosc')); u(17, szklenie); u(18, g('panelDekoracyjny')); u(19, rOkuc); u(20, pochwyt); u(21, elektrozaczep); u(22, wizjer)
  u(23, wymNasw); u(24, szklNasw); u(25, wymDost); u(26, szklDost); u(27, poszerzenie); u(33, dostawkaNaswietle)
  u(36, g('uwagi')); u(37, g('numerZamowienia')); u(38, KTO); u(39, liczba(p.wartoscKonfigurator)); u(40, g('recordId'))
  const wynik: WierszBota[] = [{ plik: 'Disting', tabela, wartosci: r, numer: 'tabela' }]

  if (jestNasw || jestDost) {
    // Tabela16 (arkusz „Naswietla”): makro wpisuje kolumny 1–19; liczba kolumn tabeli nieznana (brak nagłówków w danych)
    const n: V[] = [nr, g('nazwaFirmy'), dataSerial, liczba(p.ilosc), g('system'), g('modelDrzwi'), g('kolorSkrzydla'), g('kolorOscieznicy'), g('szerokosc'),
      g('kierunek'), g('otwieranie'), g('wysokosc'), szklenie, szklNasw, wymNasw, szybaNasw, szklDost, wymDost, szybaDost]
    wynik.push({ plik: 'Disting', tabela: 'Tabela16', wartosci: n, numer: 'glowny' })
  }

  if (p.system === 'DISTING PLUS') {
    // drugie zlecenie w STA (ościeżnica/etapy STA); bez wartości konfiguratora i Airtable ID
    const transport = jestNasw || jestDost ? '-' : ''
    const s: V[] = new Array(42).fill(null)
    const us = (i: number, v: V) => { s[i - 1] = v }
    us(1, nrSTA); us(2, g('nazwaFirmy')); us(3, dataSerial); us(4, g('dzienProdukcji')); us(5, liczba(p.ilosc)); us(7, g('system')); us(8, g('modelDrzwi'))
    us(9, g('kolorSkrzydla')); us(10, g('kolorOscieznicy')); us(11, g('kolorProgu')); us(12, g('szerokosc')); us(13, g('kierunek')); us(14, g('otwieranie'))
    us(15, g('wysokosc')); us(16, szklenie); us(17, g('panelDekoracyjny')); us(18, rOkuc); us(19, pochwyt); us(20, elektrozaczep); us(21, wizjer)
    us(22, wymNasw); us(23, szklNasw); us(24, wymDost); us(25, szklDost); us(26, poszerzenie); us(27, '-'); us(28, transport); us(29, '-')
    us(34, `${typ} ${nr}`); us(35, g('uwagi')); us(36, g('numerZamowienia')); us(38, KTO)
    wynik.push({ plik: 'STA', tabela, wartosci: s, numer: 'tabela' })
  }
  return wynik
}

// ── webhooki po zapisie (kolejność makra); adresy hooków Make trzymać w ustawieniach jak excel_bot_webhook, nie w kodzie ──
// 1) Airtable (Make): numer zlecenia Disting do rekordu konfiguratora. Treść JSON jak w makrze (wszystko jako tekst).
export function trescAirtable(nr: number, typ: TypDisting, recordId: unknown): string {
  return `{"numerZlecenia":"${nr}","typZamowienia":"${typ}","recordId":"${komorka(recordId)}"}`
}
// 2) „nowe zamówienie” (Make): surowy tekst „klucz=wartość&…”, bez kodowania URL. Wartości z payloadu (przed zmianami makra).
//    UWAGA: w makrze idzie PO ActiveWorkbook.Close skoroszytu z kodem — możliwe, że dla BOT nigdy nie wychodzi (RAPORT.md).
export function trescWebhookaDisting(p: Payload, nr: number, typ: TypDisting): string {
  const pary: [string, unknown][] = [
    ['Nazwa firmy', p.nazwaFirmy], ['Produkcja', p.dzienProdukcji], ['System', p.system], ['Model', p.modelDrzwi], ['Kolor skrzydła', p.kolorSkrzydla],
    ['Kolor ościeżnicy', p.kolorOscieznicy], ['Kolor progu', p.kolorProgu], ['Szerokość', p.szerokosc], ['Kierunek', p.kierunek], ['Wysokość', p.wysokosc],
    ['Otwieranie', p.otwieranie], ['Szklenie', p.szklenie], ['Panel dekoracyjny', p.panelDekoracyjny], ['Szerokość naświetla', p.szerokoscNaswietlaGornego],
    ['Wysokość naświetla', p.wysokoscNaswietlaGornego], ['Szklenie naświetla', p.szklenieNaswietlaGornego], ['Szerokość dostawki', p.szerokoscDostawkiBocznejA],
    ['Wysokość dostawki', p.wysokoscDostawkiBocznej], ['Szklenie dostawki', p.szklenieDostawkiBocznej], ['Poszerzenie', p.wymiarPoszerzenia], ['Wizjer', p.wizjer],
    ['Okucia', p.okucia], ['Pochwyt', p.pochwyt], ['Elektrozaczep', p.elektrozaczep], ['Ilość', p.ilosc], ['Uwagi', p.uwagi],
    ['Numer zamówienia', p.numerZamowienia], ['Numer zlecenia', nr], ['Typ', typ],
  ]
  return pary.map(([k, v]) => `${k}=${typeof v === 'boolean' ? String(v) : komorka(v)}`).join('&')
}
