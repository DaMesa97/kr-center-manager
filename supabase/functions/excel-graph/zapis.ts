// Zapis zamówienia z bota do skoroszytów przez Microsoft Graph (zamiast UiPath + makra) — 04–05.12.2026.
// Wołane z orders-intake (po utworzeniu zlecenia w programie) oraz z excel-graph (podgląd / test na kopiach „TEST …”).
// Przełącznik: integration_settings.excel_bot_zapis = lista kategorii oddzielona przecinkami (np. „Bastion,ST”); pusto = nikt nie wpisuje.
// Zasada: najpierw odczyt i sprawdzenie WSZYSTKICH tabel (numery, liczba kolumn), dopiero potem zapis. Od 05.12 bez UiPath:
// awaria (nic nie zapisano) → kolejka excel_bot_kolejka i ponowienie co 15 min; walidacja albo zapis częściowy → Weryfikacja.
// Stanów magazynowych z makr NIE odtwarzamy (05.12: magazyn przechodzi do programu, pliki magazynowe w Excelu nieużywane).
import { g, blad, token } from './graph.ts'
import { wierszBastion, walidujBastion, trescWebhooka, dzisSerial, nastepnyNumer, type Payload } from './bot.ts'
import { wierszST, typST, walidujST } from './bot_st.ts'
import { wierszeDisting, typDisting, walidujDisting } from './bot_disting.ts'
import { celeSTA, wierszeSTA, typSTA, walidujSTA, trescWebhookaSTA, numerDoWebhooka } from './bot_sta.ts'

export const DRIVE = 'b!F29pXbVRg0WtEcsFNTN2oaKtIyBPx35Jl_H-TxI_BX5SoSt41tg0RJO6tTn6jPND'
// skoroszyty w OneDrive konta krcenter (folder główny) i ich kopie testowe („TEST hasla …”, bez danych produkcyjnych do pisania)
export const PLIKI: Record<string, { id: string; test: string }> = {
  Bastion: { id: '01EFJRMKH4QMBXA3S62BBKUG5NAZQ75GIM', test: '01EFJRMKDU2IEYB4A4TNHLWTCF7UOM42K4' },
  STA: { id: '01EFJRMKA37QW2PTCFY5HKARYQXZCF6KHH', test: '01EFJRMKCN6MFGYQNGMBDII36JXG4IFBIZ' },
  ST: { id: '01EFJRMKFXYALRF44AQBB3YOIYQAJOPDN7', test: '01EFJRMKH6W3PB5G4DBJEYECPVB3Z5GNAR' },
  Disting: { id: '01EFJRMKANFATFDBFXDRBLMKPBUUOYJSZV', test: '01EFJRMKA44KFTRJFOGVDLLAM4Y5J27DD3' },
}

type Sb = { from: (t: string) => any }
type Wartosc = string | number | null
// cel zapisu: skoroszyt + tabela; numer 'licznik' = pierwszy wiersz tabeli + 1, 'ostatni' = numer poprzedniego celu (Naswietla w STA)
// rola: które zlecenie w programie dostaje numer z arkusza ('baza' = to z bota, 'ST' = noga ST Titana), arkusz = sheet_number_sheet
// ('para' = zlecenie partnera DISTING PLUS w STA, linked_order_id = zlecenie z bota)
type Cel = { plik: string; tabela: string; numer: 'licznik' | 'ostatni'; rola?: 'baza' | 'ST' | 'para'; arkusz?: string }
type Plan = { cele: Cel[]; wiersz: (numery: number[], data: number, i: number) => Wartosc[]; webhook: (numery: number[]) => string | null }
export type Zapisany = { plik: string; tabela: string; nr: number; rola?: string; arkusz?: string; kolizja?: boolean; filtry?: string[] }
export type WynikZapisu = {
  ok: boolean; tryb: string; plik?: string; tabela?: string; nr?: number; wiersz?: unknown; blad?: string
  zapisane?: Zapisany[]; numery?: number[]; webhook?: string | null; czas_ms?: number; etapy?: Record<string, number>
}

class Walidacja extends Error {}

// zamówienie z przycisku formularza w Excelu (nie z bota): orders-intake akcja 'formularz'
export const formularz = (p: Payload) => p.zrodlo === 'formularz'

// ── plan zapisu dla kategorii (porty makr: bot.ts, bot_st.ts, bot_sta.ts) ──
export function planuj(kategoria: string, p: Payload): Plan {
  if (formularz(p) && kategoria !== 'Bastion') throw new Walidacja(`Dodawanie przez program dla ${kategoria} jeszcze nie jest gotowe — użyj starego przycisku`)
  if (kategoria === 'Bastion') {
    if (formularz(p)) {
      // przycisk w Excelu (dodajZamowienieCenterBtn = KR, dodajZamowienieProfilBtn = MR); kto, wartość i PROMO pyta Excel
      const msg = walidujBastion(p)
      if (msg) throw new Walidacja(msg)
      const typ = p.typ === 'MR' ? 'MR' as const : 'KR' as const
      const kto = String(p.kto ?? '').trim()
      if (!kto) throw new Walidacja('Prosze uzupelnic imie')
      const tabela = wierszBastion(p, 0, 0, kto, typ).tabela
      return {
        cele: [{ plik: 'Bastion', tabela, numer: 'licznik', rola: 'baza', arkusz: typ === 'MR' ? 'Profil' : 'Center' }],
        wiersz: (n, d) => wierszBastion(p, n[0], d, kto, typ).wartosci,
        // makro wysyła „nowe zamówienie” po każdym dodaniu z formularza → Make 1119694 (Wobi, szyby, zlecenie w programie)
        webhook: (n) => trescWebhooka(p, n[0], typ),
      }
    }
    const kto = p.nowyBot === 'TAK' ? 'NOWY BOT' : 'BOT'
    const tabela = wierszBastion(p, 0, 0, kto).tabela
    return {
      cele: [{ plik: 'Bastion', tabela, numer: 'licznik', rola: 'baza', arkusz: 'Center' }],
      wiersz: (n, d) => wierszBastion(p, n[0], d, kto).wartosci,
      // webhook „nowe zamówienie” z makra Bastion dla BOT praktycznie nie dochodzi (2 ze 126 w 30 dni) — program też go nie wysyła
      webhook: () => null,
    }
  }
  if (kategoria === 'ST') {
    const w = walidujST(p)
    if (w.bledy.length) throw new Walidacja(w.bledy.join('; '))
    const typ = typST(p)
    const tabela = wierszST(p, 0, 0).tabela
    return {
      cele: [{ plik: 'ST', tabela, numer: 'licznik', rola: 'baza', arkusz: typ === 'KR' ? 'Center' : typ === 'WZ' ? 'WZ' : '*' }],
      wiersz: (n, d) => wierszST(p, n[0], d, 'BOT').wartosci,
      webhook: () => null, // makro ST dla BOT webhooka nie wysyła (0 z 23 w 30 dni)
    }
  }
  if (kategoria === 'STA') {
    const msg = walidujSTA(p)
    if (msg) throw new Walidacja(msg)
    const typ = typSTA(p)
    const ark = typ === 'PA' ? 'Profil' : typ === 'CA' ? 'Center' : 'WZ'
    const cele: Cel[] = celeSTA(p).map((c) => ({
      plik: c.plik, tabela: c.tabela, numer: c.numer,
      ...(c.tabela === 'Tabela16' ? {} : { rola: c.plik === 'ST' ? 'ST' as const : 'baza' as const, arkusz: ark }),
    }))
    const ileLicznikow = cele.filter((c) => c.numer === 'licznik').length
    // makro buduje wiersze ze znanymi numerami; brakujące (późniejsze cele) uzupełniamy zerem — wiersz i nie używa numerów celów > i
    const pelne = (n: number[]) => [...n, ...new Array(Math.max(0, ileLicznikow - n.length)).fill(0)]
    return {
      cele,
      wiersz: (n, d, i) => wierszeSTA(p, pelne(n), d, 'BOT')[i].wartosci,
      // jedyna kategoria, w której makro dla BOT naprawdę wysyła „nowe zamówienie” (64 z 72 w 30 dni) → Make 1119694
      webhook: (n) => trescWebhookaSTA(p, numerDoWebhooka(p, n), typ),
    }
  }
  if (kategoria === 'Disting') {
    const bledy = walidujDisting(p)
    if (bledy.length) throw new Walidacja(bledy.join('; '))
    const typ = typDisting(p)
    const ark = typ === 'PD' ? 'Profil' : typ === 'CD' ? 'Center' : 'WZ'
    // Disting (licznik) → [Naswietla/Tabela16 z numerem Disting] → [DISTING PLUS: STA (własny licznik), zlecenie pary w programie]
    const cele: Cel[] = wierszeDisting(p, 0, 0, 'BOT').map((x) => ({
      plik: x.plik, tabela: x.tabela, numer: x.numer === 'tabela' ? 'licznik' as const : 'ostatni' as const,
      ...(x.tabela === 'Tabela16' ? {} : { rola: x.plik === 'STA' ? 'para' as const : 'baza' as const, arkusz: ark }),
    }))
    return {
      cele,
      wiersz: (n, d, i) => wierszeDisting(p, n[0], d, 'BOT', n[1] ?? 0)[i].wartosci,
      webhook: () => null, // makro Disting dla BOT webhooka praktycznie nie wysyła (1 z 35 w 30 dni) — nie zmieniamy zachowania
    }
  }
  throw new Walidacja(`Kategoria ${kategoria}: zapis przez program jeszcze nieobsługiwany (zlecenie do Weryfikacji)`)
}

export async function wlaczoneKategorie(sb: Sb): Promise<string[]> {
  const { data } = await sb.from('integration_settings').select('value').eq('key', 'excel_bot_zapis').maybeSingle()
  return String(data?.value ?? '').split(',').map((x: string) => x.trim()).filter(Boolean)
}

type Filtr = { id: string; nazwa: string; kryteria: Record<string, unknown> }

// kolumny tabeli z włączonym filtrem (kryteria bez pustych pól — tak przyjmuje je filter/apply)
async function aktywneFiltry(t: string, tab: string, h: Record<string, string>): Promise<Filtr[]> {
  const r = await g(t, `${tab}/columns?$select=id,name&$expand=filter`, { headers: h })
  const kol = r.json.value as { id: string; name: string; filter?: { criteria?: Record<string, unknown> | null } }[] | undefined
  if (!kol) throw new Error(`Odczyt filtrów tabeli: ${blad(r.json)}`)
  return kol.filter((k) => k.filter?.criteria).map((k) => ({
    id: k.id, nazwa: k.name,
    kryteria: Object.fromEntries(Object.entries(k.filter!.criteria!).filter(([key, v]) => v !== null && v !== '' && !key.startsWith('@'))),
  }))
}

// jeden wiersz na górę tabeli: ochrona arkusza (bez hasła) i filtr tabeli zdjęte na czas zapisu, potem przywrócone.
// 05.12: przywrócenie zwracane osobno (przywroc) — przy przycisku formularza robi się w tle, po odpowiedzi do Excela.
// Przy błędzie zapisu przywracamy od razu.
async function dopisz(t: string, item: string, h: Record<string, string>, tabela: string, wartosci: Wartosc[], formuly: (string | null)[], nr: number, licznik: boolean, krok: (n: string) => void = () => {}): Promise<{ z: Zapisany; przywroc: () => Promise<void> }> {
  const tab = `${item}/workbook/tables/${encodeURIComponent(tabela)}`
  const z: Zapisany = { plik: '', tabela, nr }
  const ws = await g(t, `${tab}/worksheet?$select=name`, { headers: h })
  krok(`${tabela}:arkusz`)
  const wsPath = `${item}/workbook/worksheets/${encodeURIComponent(String(ws.json.name ?? ''))}/protection`
  // ochrona i filtry odczytane równolegle
  const [pr, filtryOdczyt] = await Promise.all([g(t, wsPath, { headers: h }), aktywneFiltry(t, tab, h).then((f) => f, (e: unknown) => e as Error)])
  krok(`${tabela}:ochrona+filtry`)
  let filtry: Filtr[] = []
  const przywroc = async () => {
    for (const f of filtry) {
      const a = await g(t, `${tab}/columns/${encodeURIComponent(f.id)}/filter/apply`, { method: 'POST', headers: h, body: JSON.stringify({ criteria: f.kryteria }) })
      if (a.status >= 300) console.error('excel-bot: nie przywrócono filtra', tabela, f.nazwa, blad(a.json))
    }
    if (pr.json.protected) {
      const p2 = await g(t, `${wsPath}/protect`, { method: 'POST', headers: h, body: JSON.stringify({ options: pr.json.options }) })
      if (p2.status >= 300) console.error('excel-bot: nie założono ochrony', tabela, blad(p2.json))
    }
  }
  if (pr.json.protected) {
    const u = await g(t, `${wsPath}/unprotect`, { method: 'POST', headers: h })
    if (u.status >= 300) throw new Error(`${tabela}: nie zdjęto ochrony arkusza: ${blad(u.json)}`)
    krok(`${tabela}:unprotect`)
  }
  // filtr (np. DZIEŃ TYGODNIA = PIĄTEK) blokuje wstawianie w Excelu online (InsertDeleteConflict)
  try {
    if (filtryOdczyt instanceof Error) throw filtryOdczyt
    filtry = filtryOdczyt
    if (filtry.length) {
      const c = await g(t, `${tab}/clearFilters`, { method: 'POST', headers: h })
      if (c.status >= 300) throw new Error(`${tabela}: nie zdjęto filtra tabeli: ${blad(c.json)}`)
      z.filtry = filtry.map((f) => f.nazwa)
      krok(`${tabela}:clearFilters`)
    }
    const add = await g(t, `${tab}/rows/add`, { method: 'POST', headers: h, body: JSON.stringify({ index: 0, values: [wartosci.map((v, i) => (formuly[i] ? null : v ?? ''))] }) })
    if (add.status >= 300) throw new Error(`${tabela}: dopisanie wiersza: ${blad(add.json)}`)
    krok(`${tabela}:rows/add`)
    if (formuly.some(Boolean)) {
      const f = await g(t, `${tab}/rows/itemAt(index=0)/range`, { method: 'PATCH', headers: h, body: JSON.stringify({ formulasR1C1: [formuly] }) })
      if (f.status >= 300) throw new Error(`${tabela}: formuły w nowym wierszu: ${blad(f.json)}`)
      krok(`${tabela}:formuly`)
    }
    // kolizja numeru (ktoś dopisał w tej samej chwili): drugi wiersz z numerem ≥ naszego → bierzemy kolejny
    if (licznik) {
      const drugi = await g(t, `${tab}/rows/itemAt(index=1)/range?$select=values`, { headers: h })
      krok(`${tabela}:kolizja`)
      const nr2 = Number((drugi.json.values as unknown[][] | undefined)?.[0]?.[0])
      if (nr2 >= nr) {
        z.nr = nr2 + 1
        z.kolizja = true
        await g(t, `${tab}/rows/itemAt(index=0)/range/cell(row=0,column=0)`, { method: 'PATCH', headers: h, body: JSON.stringify({ values: [[z.nr]] }) })
      }
    }
  } catch (e) {
    await przywroc()
    throw e
  }
  return { z, przywroc }
}

// tryb: 'podglad' (nic nie zapisuje), 'test' (zapis do kopii „TEST …”), 'zapis' (oryginały)
// opt.tlo (05.12, przycisk formularza): przywrócenie ochrony/filtrów, zamknięcie sesji i wpis do excel_bot_zapisy idą w tle
// (EdgeRuntime.waitUntil) — Excel dostaje odpowiedź zaraz po dopisaniu wiersza. Bez opt.tlo wszystko czeka jak dawniej.
export async function zapiszBota(sb: Sb, p: Payload, opt: { tryb: 'podglad' | 'test' | 'zapis'; orderId?: number; tlo?: (pr: Promise<unknown>) => void }): Promise<WynikZapisu> {
  const start = Date.now()
  const kategoria = String(p.category ?? '')
  const wynik: WynikZapisu = { ok: false, tryb: opt.tryb, zapisane: [] }
  // 05.12: czasy kroków (ms od startu) — do logu, żeby było widać, co w Graph trwa
  const etapy: Record<string, number> = {}
  const krok = (n: string) => { etapy[n] = Date.now() - start }
  wynik.etapy = etapy
  const sesje: Record<string, { item: string; sid: string; nazwa: string }> = {}
  const przywrocenia: (() => Promise<void>)[] = []
  let t = ''
  let wiersze: { cel: Cel; nr: number; wartosci: Wartosc[]; formuly: (string | null)[] }[] = []
  try {
    const plan = planuj(kategoria, p)
    t = await token()
    krok("token")
    // 1) sesje skoroszytów + odczyt pierwszego wiersza każdej tabeli (numer, liczba kolumn, formuły) — nic jeszcze nie zapisujemy
    const gory: { w: unknown[]; f: unknown[] }[] = []
    for (const c of plan.cele) {
      if (!sesje[c.plik]) {
        const def = PLIKI[c.plik]
        if (!def) throw new Error(`Brak skoroszytu ${c.plik} w programie`)
        const item = `/drives/${DRIVE}/items/${opt.tryb === 'test' ? def.test : def.id}`
        // nazwa pliku i sesja równolegle (przed zapisem i tak sprawdzamy nazwę)
        const [meta, ses] = await Promise.all([
          g(t, `${item}?$select=name`),
          g(t, `${item}/workbook/createSession`, { method: 'POST', body: JSON.stringify({ persistChanges: opt.tryb !== 'podglad' }) }),
        ])
        krok(`${c.plik}:sesja`)
        const nazwa = String(meta.json.name ?? '')
        const sidTmp = String(ses.json.id ?? '')
        if (sidTmp) sesje[c.plik] = { item, sid: sidTmp, nazwa: nazwa || c.plik }
        if (!nazwa) throw new Error(`Nie widzę pliku ${c.plik}: ${blad(meta.json)}`)
        if (opt.tryb === 'test' && !nazwa.startsWith('TEST ')) throw new Error(`Tryb test tylko na kopii „TEST …” (to jest „${nazwa}”)`)
        if (!sidTmp) throw new Error(`Sesja skoroszytu ${nazwa}: ${blad(ses.json)}`)
      }
      const s = sesje[c.plik]
      const gora = await g(t, `${s.item}/workbook/tables/${encodeURIComponent(c.tabela)}/rows/itemAt(index=0)/range?$select=values,formulasR1C1`, { headers: { 'workbook-session-id': s.sid } })
      const w = (gora.json.values as unknown[][] | undefined)?.[0], f = (gora.json.formulasR1C1 as unknown[][] | undefined)?.[0]
      krok(`${c.tabela}:gora`)
      if (!w || !f) throw new Error(`Odczyt pierwszego wiersza ${s.nazwa} / ${c.tabela}: ${blad(gora.json)}`)
      gory.push({ w, f })
    }
    // 2) numery i wiersze
    const numery: number[] = []
    const data = dzisSerial()
    let ostatni = 0
    wiersze = plan.cele.map((c, i) => {
      const nr = c.numer === 'licznik' ? nastepnyNumer(gory[i].w[0]) : ostatni
      if (c.numer === 'licznik') numery.push(nr)
      ostatni = nr
      return { cel: c, nr, wartosci: [], formuly: [] }
    })
    wiersze.forEach((x, i) => {
      const szer = gory[i].w.length
      let v = plan.wiersz(numery.slice(0, plan.cele.slice(0, i + 1).filter((c) => c.numer === 'licznik').length), data, i)
      if (v.length > szer) throw new Error(`${sesje[x.cel.plik].nazwa} / ${x.cel.tabela}: tabela ma ${szer} kolumn, program chce wpisać ${v.length} — układ arkusza się zmienił`)
      if (v.length < szer) v = [...v, ...new Array(szer - v.length).fill(null)]
      // kolumny, których makro nie wypełnia: formuła z wiersza niżej (R1C1 = te same odwołania względne), inaczej puste
      x.formuly = gory[i].f.map((f, k) => (v[k] === null && typeof f === 'string' && f.startsWith('=') ? f : null))
      x.wartosci = v
    })
    wynik.numery = numery
    wynik.plik = sesje[plan.cele[0].plik].nazwa
    wynik.tabela = plan.cele[0].tabela
    wynik.nr = wiersze[0].nr
    wynik.wiersz = wiersze.map((x) => ({ plik: sesje[x.cel.plik].nazwa, tabela: x.cel.tabela, nr: x.nr, wiersz: x.wartosci.map((v, k) => x.formuly[k] ?? v) }))
    wynik.webhook = plan.webhook(numery)
    if (opt.tryb === 'podglad') { wynik.ok = true; return wynik }

    // 3) zapis po kolei (kolejność jak w makrze)
    for (const x of wiersze) {
      const s = sesje[x.cel.plik]
      const { z, przywroc } = await dopisz(t, s.item, { 'workbook-session-id': s.sid }, x.cel.tabela, x.wartosci, x.formuly, x.nr, x.cel.numer === 'licznik', krok)
      przywrocenia.push(przywroc)
      wynik.zapisane!.push({ ...z, plik: s.nazwa, rola: x.cel.rola, arkusz: x.cel.arkusz })
    }
    wynik.ok = true
    return wynik
  } catch (e) {
    wynik.blad = (e instanceof Walidacja ? 'Walidacja: ' : '') + (e instanceof Error ? e.message : String(e))
    return wynik
  } finally {
    wynik.czas_ms = Date.now() - start
    // ochrona + filtry z powrotem (w kolejności zapisu), zamknięcie sesji, log — w tle albo od razu
    const sprzatanie = async () => {
      for (const f of przywrocenia) await f().catch((e) => console.error('excel-bot przywrócenie:', e))
      krok("tlo:przywrocenie")
      for (const s of Object.values(sesje)) await g(t, `${s.item}/workbook/closeSession`, { method: 'POST', headers: { 'workbook-session-id': s.sid } }).catch(() => null)
      krok("tlo:closeSession")
      if (opt.tryb !== 'podglad') {
        const status = wynik.ok ? 'ok' : wynik.zapisane?.length ? 'czesciowo' : 'blad'
        await sb.from('excel_bot_zapisy').insert({
          order_id: opt.orderId ?? null, kategoria, plik: wynik.plik ?? null, tabela: wynik.tabela ?? null, nr: wynik.nr ?? null,
          tryb: opt.tryb, status, blad: wynik.blad ?? null, wiersz: { wiersze: wynik.wiersz ?? null, zapisane: wynik.zapisane, zrodlo: formularz(p) ? 'formularz' : 'bot', kto: p.kto ?? null, etapy }, czas_ms: wynik.czas_ms,
        }).then(() => null, () => null)
      }
    }
    if (opt.tlo) opt.tlo(sprzatanie()); else await sprzatanie()
  }
}

// Czy program wpisał coś do Excela (choć jeden wiersz — wtedy nie ponawiamy, żeby nie było dubla)
export const programWpisal = (w: WynikZapisu) => w.ok || (w.zapisane?.length ?? 0) > 0

// Po zapisie do oryginałów: numer arkusza w zleceniach (baza + noga ST Titana) + webhook jak z makra (Make 1119694)
export async function poZapisie(sb: Sb, _p: Payload, orderId: number | undefined, w: WynikZapisu): Promise<void> {
  if (w.tryb !== 'zapis' || !w.zapisane?.length) return
  const teraz = new Date().toISOString()
  if (orderId) {
    for (const z of w.zapisane) {
      if (!z.rola) continue
      let id: number | undefined = orderId
      if (z.rola === 'ST') {
        const { data } = await sb.from('orders').select('id').eq('extra_fields->>titan_group', String(orderId)).eq('extra_fields->>titan_role', 'ST').maybeSingle()
        id = data?.id
      } else if (z.rola === 'para') {
        const { data } = await sb.from('orders').select('id').eq('linked_order_id', orderId).eq('category', 'STA').maybeSingle()
        id = data?.id
      }
      if (!id) continue
      const { data } = await sb.from('orders').select('extra_fields').eq('id', id).maybeSingle()
      const ef = (data?.extra_fields ?? {}) as Record<string, unknown>
      await sb.from('orders').update({
        extra_fields: { ...ef, sheet_number: String(z.nr), sheet_number_sheet: z.arkusz ?? null, sheet_number_at: teraz,
          excel_zapis: { plik: z.plik, tabela: z.tabela, nr: z.nr, at: teraz, przez: 'program' } },
      }).eq('id', id)
    }
  }
  const { data: hook } = await sb.from('integration_settings').select('value').eq('key', 'excel_bot_webhook').maybeSingle()
  const url = String(hook?.value ?? '').trim()
  if (url.startsWith('https://hook.') && w.webhook) {
    await fetch(url, { method: 'POST', body: w.webhook }).catch((e) => console.error('excel-bot webhook:', e))
  }
}

// ── 05.12.2026: bez UiPath. Awaria Excela/Graph → kolejka (ponowienie co 15 min, cron excel_bot_ponow → orders-intake
// akcja 'ponow_excel'), odrzucenie z walidacji makra albo zapis częściowy → zlecenie do Weryfikacji z powodem. ──
const PONOW_CO_MIN = 15, PONOW_MAX = 12

export async function doWeryfikacji(sb: Sb, orderId: number, tekst: string): Promise<void> {
  const { data } = await sb.from('orders').select('extra_fields').eq('id', orderId).maybeSingle()
  const ef = (data?.extra_fields ?? {}) as Record<string, unknown>
  const warnings = Array.isArray(ef.warnings) ? (ef.warnings as unknown[]).map(String) : []
  if (!warnings.includes(tekst)) warnings.push(tekst)
  await sb.from('orders').update({ extra_fields: { ...ef, needs_review: true, warnings } }).eq('id', orderId)
}

export type PoZapisie = 'program' | 'czesciowo' | 'kolejka' | 'odrzucone' | 'poddane'

export async function poZapisieLubBledzie(sb: Sb, p: Payload, orderId: number, w: WynikZapisu, proba = 1): Promise<PoZapisie> {
  const kat = String(p.category ?? '')
  const teraz = new Date().toISOString()
  const kolejka = (pola: Record<string, unknown>) =>
    sb.from('excel_bot_kolejka').upsert({ order_id: orderId, payload: p, proby: proba, updated_at: teraz, ...pola }, { onConflict: 'order_id' }).then(() => null, (e: unknown) => console.error('excel-bot kolejka:', e))
  if (programWpisal(w)) {
    await poZapisie(sb, p, orderId, w).catch((e) => console.error('excel-bot poZapisie:', e))
    if (proba > 1) await kolejka({ status: 'ok', ostatni_blad: null })
    if (w.ok) return 'program'
    const wpisane = (w.zapisane ?? []).map((z) => `${z.plik} / ${z.tabela} nr ${z.nr}`).join(', ')
    await doWeryfikacji(sb, orderId, `Excel (${kat}): wpisano tylko ${wpisane}, reszta nie weszła: ${w.blad ?? 'nieznany błąd'}`)
    return 'czesciowo'
  }
  const bladTxt = w.blad ?? 'nieznany błąd'
  if (bladTxt.startsWith('Walidacja: ')) {
    await doWeryfikacji(sb, orderId, `Nie wpisano do Excela (${kat}): ${bladTxt.slice('Walidacja: '.length)}`)
    await kolejka({ status: 'odrzucone', ostatni_blad: bladTxt })
    return 'odrzucone'
  }
  if (proba >= PONOW_MAX) {
    await doWeryfikacji(sb, orderId, `Nie wpisano do Excela (${kat}) po ${PONOW_MAX} próbach: ${bladTxt}`)
    await kolejka({ status: 'poddane', ostatni_blad: bladTxt })
    return 'poddane'
  }
  await kolejka({ status: 'czeka', ostatni_blad: bladTxt, nastepna_proba: new Date(Date.now() + PONOW_CO_MIN * 60_000).toISOString() })
  return 'kolejka'
}

// Cron co 15 min: ponowienie zapisów, które nie weszły z powodu awarii (maks. 10 na raz)
export async function ponowKolejke(sb: Sb): Promise<{ id: number; order_id: number; wynik: string }[]> {
  const { data } = await sb.from('excel_bot_kolejka').select('id, order_id, payload, proby')
    .eq('status', 'czeka').lte('nastepna_proba', new Date().toISOString()).order('nastepna_proba').limit(10)
  const wyniki: { id: number; order_id: number; wynik: string }[] = []
  for (const r of (data ?? []) as { id: number; order_id: number; payload: Payload; proby: number }[]) {
    const { data: o } = await sb.from('orders').select('id, extra_fields').eq('id', r.order_id).maybeSingle()
    if (!o || (o.extra_fields as Record<string, unknown> | null)?.excel_zapis) {
      await sb.from('excel_bot_kolejka').update({ status: 'ok', updated_at: new Date().toISOString(), ostatni_blad: o ? 'już w Excelu' : 'zlecenie usunięte' }).eq('id', r.id)
      wyniki.push({ id: r.id, order_id: r.order_id, wynik: 'pominiete' })
      continue
    }
    const w = await zapiszBota(sb, r.payload, { tryb: 'zapis', orderId: r.order_id })
    wyniki.push({ id: r.id, order_id: r.order_id, wynik: await poZapisieLubBledzie(sb, r.payload, r.order_id, w, r.proby + 1) })
  }
  return wyniki
}
