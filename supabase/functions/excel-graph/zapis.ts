// Zapis zamówienia z bota do skoroszytu przez Microsoft Graph (zamiast UiPath + makra) — 04.12.2026.
// Wołane z orders-intake (po utworzeniu zlecenia w programie) oraz z excel-graph (podgląd / test na kopii „TEST …”).
// Przełącznik: integration_settings.excel_bot_zapis = lista kategorii oddzielona przecinkami (np. „Bastion”); pusto = UiPath jak dotąd.
// Gdy zapis się nie uda, orders-intake zwraca excel ≠ 'program' i Make woła UiPath jak wcześniej (nic nie ginie).
import { g, blad, token } from './graph.ts'
import { wierszBastion, trescWebhooka, dzisSerial, nastepnyNumer, type Payload, type WierszBota } from './bot.ts'

export const DRIVE = 'b!F29pXbVRg0WtEcsFNTN2oaKtIyBPx35Jl_H-TxI_BX5SoSt41tg0RJO6tTn6jPND'
// skoroszyty w OneDrive konta krcenter (folder główny)
export const PLIKI: Record<string, { id: string; arkusze: Record<string, string> }> = {
  Bastion: {
    id: '01EFJRMKH4QMBXA3S62BBKUG5NAZQ75GIM',
    // tabela → nazwa arkusza w excel-sync (sheet_number_sheet = wykonawca)
    arkusze: { zamowienia_center: 'Center', zamowienia_bold_center: 'Center', zamowienia_center_interior: 'Center' },
  },
}

type Sb = { from: (t: string) => any }
export type WynikZapisu = { ok: boolean; tryb: string; plik?: string; tabela?: string; nr?: number; wiersz?: unknown[]; blad?: string; kolizja?: boolean; filtry?: string[]; czas_ms?: number }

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

export async function wlaczoneKategorie(sb: Sb): Promise<string[]> {
  const { data } = await sb.from('integration_settings').select('value').eq('key', 'excel_bot_zapis').maybeSingle()
  return String(data?.value ?? '').split(',').map((x: string) => x.trim()).filter(Boolean)
}

function zbuduj(kategoria: string, p: Payload, nr: number, data: number, kto: string): WierszBota {
  if (kategoria === 'Bastion') return wierszBastion(p, nr, data, kto)
  throw new Error(`Kategoria ${kategoria}: zapis przez program jeszcze nieobsługiwany (zostaje UiPath)`)
}

// tryb: 'podglad' (nic nie zapisuje), 'test' (zapis do kopii „TEST …” podanej w plikId), 'zapis' (oryginał)
export async function zapiszBota(sb: Sb, p: Payload, opt: { tryb: 'podglad' | 'test' | 'zapis'; orderId?: number; plikId?: string }): Promise<WynikZapisu> {
  const start = Date.now()
  const kategoria = String(p.category ?? '')
  const wynik: WynikZapisu = { ok: false, tryb: opt.tryb }
  let sid = ''
  let t = ''
  let item = ''
  try {
    const def = PLIKI[kategoria]
    if (!def) throw new Error(`Kategoria ${kategoria}: brak skoroszytu w programie`)
    t = await token()
    item = `/drives/${DRIVE}/items/${opt.tryb === 'test' ? opt.plikId : def.id}`
    const meta = await g(t, `${item}?$select=name`)
    const nazwa = String(meta.json.name ?? '')
    if (!nazwa) throw new Error(`Nie widzę pliku: ${blad(meta.json)}`)
    if (opt.tryb === 'test' && !nazwa.startsWith('TEST ')) throw new Error(`Tryb test tylko na kopii „TEST …” (to jest „${nazwa}”)`)
    wynik.plik = nazwa
    const kto = p.nowyBot === 'TAK' ? 'NOWY BOT' : 'BOT'
    // tabela zależy tylko od danych (system), numer z pierwszego wiersza tej tabeli
    const wstepny = zbuduj(kategoria, p, 0, 0, kto)
    const tabela = wstepny.tabela
    wynik.tabela = tabela
    const ses = await g(t, `${item}/workbook/createSession`, { method: 'POST', body: JSON.stringify({ persistChanges: opt.tryb !== 'podglad' }) })
    sid = String(ses.json.id ?? '')
    if (!sid) throw new Error(`Sesja skoroszytu: ${blad(ses.json)}`)
    const h = { 'workbook-session-id': sid }
    const tab = `${item}/workbook/tables/${encodeURIComponent(tabela)}`
    const gora = await g(t, `${tab}/rows/itemAt(index=0)/range?$select=values,formulasR1C1`, { headers: h })
    const goraW = (gora.json.values as unknown[][] | undefined)?.[0]
    const goraF = (gora.json.formulasR1C1 as unknown[][] | undefined)?.[0]
    if (!goraW || !goraF) throw new Error(`Odczyt pierwszego wiersza ${tabela}: ${blad(gora.json)}`)
    const nr = nastepnyNumer(goraW[0])
    const w = zbuduj(kategoria, p, nr, dzisSerial(), kto)
    if (w.wartosci.length !== goraW.length) throw new Error(`Tabela ${tabela} ma ${goraW.length} kolumn, program zna ${w.wartosci.length} — układ arkusza się zmienił`)
    // kolumny, których makro nie wypełnia: formuła z wiersza niżej (R1C1 = te same odwołania względne), inaczej puste
    const formuly = goraF.map((f, i) => (w.wartosci[i] === null && typeof f === 'string' && f.startsWith('=') ? f : null))
    const wartosci = w.wartosci.map((v) => (v === null ? '' : v))
    wynik.nr = nr
    wynik.wiersz = w.wartosci.map((v, i) => formuly[i] ?? v)
    if (opt.tryb === 'podglad') { wynik.ok = true; return wynik }

    // ochrona arkusza (bez hasła): zdejmij → dopisz na górę → załóż z tymi samymi opcjami
    const ws = await g(t, `${tab}/worksheet?$select=name`, { headers: h })
    const wsPath = `${item}/workbook/worksheets/${encodeURIComponent(String(ws.json.name ?? ''))}/protection`
    const pr = await g(t, wsPath, { headers: h })
    if (pr.json.protected) {
      const u = await g(t, `${wsPath}/unprotect`, { method: 'POST', headers: h })
      if (u.status >= 300) throw new Error(`Nie zdjęto ochrony arkusza: ${blad(u.json)}`)
    }
    // filtr w tabeli (np. DZIEŃ TYGODNIA = PIĄTEK) blokuje wstawianie w Excelu online (InsertDeleteConflict):
    // zapamiętaj kryteria → zdejmij → dopisz → nałóż te same kryteria
    let filtry: Filtr[] = []
    try {
      filtry = await aktywneFiltry(t, tab, h)
      if (filtry.length) {
        const c = await g(t, `${tab}/clearFilters`, { method: 'POST', headers: h })
        if (c.status >= 300) throw new Error(`Nie zdjęto filtra tabeli: ${blad(c.json)}`)
        wynik.filtry = filtry.map((f) => f.nazwa)
      }
      const add = await g(t, `${tab}/rows/add`, { method: 'POST', headers: h, body: JSON.stringify({ index: 0, values: [wartosci.map((v, i) => (formuly[i] ? null : v))] }) })
      if (add.status >= 300) throw new Error(`Dopisanie wiersza: ${blad(add.json)}`)
      if (formuly.some(Boolean)) {
        const f = await g(t, `${tab}/rows/itemAt(index=0)/range`, { method: 'PATCH', headers: h, body: JSON.stringify({ formulasR1C1: [formuly] }) })
        if (f.status >= 300) throw new Error(`Formuły w nowym wierszu: ${blad(f.json)}`)
      }
      // kolizja numeru (ktoś dopisał w tej samej chwili): drugi wiersz z tym samym numerem → bierzemy kolejny
      const drugi = await g(t, `${tab}/rows/itemAt(index=1)/range?$select=values`, { headers: h })
      const nr2 = Number((drugi.json.values as unknown[][] | undefined)?.[0]?.[0])
      if (nr2 >= nr) {
        const nowy = nr2 + 1
        await g(t, `${tab}/rows/itemAt(index=0)/range/cell(row=0,column=0)`, { method: 'PATCH', headers: h, body: JSON.stringify({ values: [[nowy]] }) })
        wynik.kolizja = true
        wynik.nr = nowy
      }
    } finally {
      for (const f of filtry) {
        const a = await g(t, `${tab}/columns/${encodeURIComponent(f.id)}/filter/apply`, { method: 'POST', headers: h, body: JSON.stringify({ criteria: f.kryteria }) })
        if (a.status >= 300) console.error('excel-bot: nie przywrócono filtra', f.nazwa, blad(a.json))
      }
      if (pr.json.protected) {
        const p2 = await g(t, `${wsPath}/protect`, { method: 'POST', headers: h, body: JSON.stringify({ options: pr.json.options }) })
        if (p2.status >= 300) console.error('excel-bot: nie założono ochrony', blad(p2.json))
      }
    }
    wynik.ok = true
    return wynik
  } catch (e) {
    wynik.blad = e instanceof Error ? e.message : String(e)
    return wynik
  } finally {
    if (sid) await g(t, `${item}/workbook/closeSession`, { method: 'POST', headers: { 'workbook-session-id': sid } }).catch(() => null)
    wynik.czas_ms = Date.now() - start
    if (opt.tryb !== 'podglad') {
      await sb.from('excel_bot_zapisy').insert({
        order_id: opt.orderId ?? null, kategoria, plik: wynik.plik ?? null, tabela: wynik.tabela ?? null, nr: wynik.nr ?? null,
        tryb: opt.tryb, status: wynik.ok ? 'ok' : 'blad', blad: wynik.blad ?? null, wiersz: wynik.wiersz ?? null, czas_ms: wynik.czas_ms,
      }).then(() => null, () => null)
    }
  }
}

// Po udanym zapisie do oryginału: numer arkusza w zleceniu + webhook jak z makra (Make 1119694: pochwyty Wobi, szyby, dynamic-handler)
export async function poZapisie(sb: Sb, p: Payload, orderId: number | undefined, w: WynikZapisu): Promise<void> {
  if (!w.ok || w.tryb !== 'zapis' || !w.nr) return
  const def = PLIKI[String(p.category ?? '')]
  if (orderId) {
    const { data } = await sb.from('orders').select('extra_fields').eq('id', orderId).maybeSingle()
    const ef = (data?.extra_fields ?? {}) as Record<string, unknown>
    await sb.from('orders').update({
      extra_fields: { ...ef, sheet_number: String(w.nr), sheet_number_sheet: def?.arkusze[w.tabela ?? ''] ?? null, sheet_number_at: new Date().toISOString(),
        excel_zapis: { plik: w.plik, tabela: w.tabela, nr: w.nr, at: new Date().toISOString(), przez: 'program' } },
    }).eq('id', orderId)
  }
  const { data: hook } = await sb.from('integration_settings').select('value').eq('key', 'excel_bot_webhook').maybeSingle()
  const url = String(hook?.value ?? '').trim()
  if (url.startsWith('https://hook.')) {
    await fetch(url, { method: 'POST', body: trescWebhooka(p, w.nr, 'BOT') }).catch((e) => console.error('excel-bot webhook:', e))
  }
}
