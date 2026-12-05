// excel-graph: dostęp do skoroszytów zamówień w Office 365 przez Microsoft Graph (04.12.2026).
// Docelowo: program → Excel (dopisywanie/naprawa wierszy) i odczyt etapów co 15 min, bez UiPath i Make.
// Akcje odczytu (test, wiersze, formuly, naglowki…), zapis testowy tylko do kopii „TEST …”, akcja 'bot' = podgląd/test zapisu zamówienia z bota (bot.ts, zapis.ts).
// Dawniej tylko akcja 'test' (TYLKO ODCZYT): token aplikacji, wyszukanie plików „Zamówienia”, próba odczytu arkuszy/tabel.
// Sekrety: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (Edge Functions → Secrets). Autoryzacja: JWT z rolą service_role (verify_jwt true).

const JSON_H = { 'Content-Type': 'application/json' }
const odp = (status: number, dane: unknown) => new Response(JSON.stringify(dane, null, 2), { status, headers: JSON_H })
import { createClient } from 'npm:@supabase/supabase-js@2'
import { G, g, blad, token } from './graph.ts'
import { zapiszBota } from './zapis.ts'

// ZAPIS TYLKO do plików, których nazwa zaczyna się od „TEST ” (test 04.12; produkcja dopiero po akceptacji Tymka)
async function testZapisu(t: string, b: { akcja?: string; drive?: string; id?: string; nazwa?: string; tabela?: string; wiersz?: unknown[]; haslo?: string; indeks?: number }) {
  if (b.akcja === 'lista' && b.drive) {
    const r = await g(t, `/drives/${b.drive}/root/children?$select=name,id,size,lastModifiedDateTime&$top=200`)
    return { pliki: (r.json.value as Record<string, unknown>[] | undefined)?.map((x) => ({ nazwa: x.name, id: x.id, zmieniony: x.lastModifiedDateTime })) ?? blad(r.json) }
  }
  if (!b.drive || !b.id) throw new Error('Podaj drive i id')
  const item = `/drives/${b.drive}/items/${b.id}`
  const meta = await g(t, `${item}?$select=name,parentReference`)
  const nazwa = String(meta.json.name ?? '')
  if (b.akcja === 'gdzie') {
    const m = await g(t, `${item}?$select=name,webUrl,parentReference,createdBy`)
    const d = await g(t, `/drives/${b.drive}?$select=driveType,owner,webUrl,name`)
    return { plik: m.json.name, webUrl: m.json.webUrl, folder: (m.json.parentReference as { path?: string } | undefined)?.path, dysk: d.json }
  }
  if (b.akcja === 'kopia') {
    const nowa = String(b.nazwa ?? '')
    if (!nowa.startsWith('TEST ')) throw new Error('Kopia musi mieć nazwę zaczynającą się od „TEST ”')
    const r = await fetch(`${G}${item}/copy`, { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nowa }) })
    return { kopia: r.status, z: nazwa, nazwa: nowa, monitor: r.headers.get('location') ? 'tak' : 'nie' }
  }
  if (b.akcja === 'wersje') {
    // TYLKO ODCZYT (05.12): historia wersji pliku w OneDrive — kto i kiedy zapisał (diagnoza uszkodzonej kopii TEST)
    const m = await g(t, `${item}?$select=name,size,lastModifiedDateTime,lastModifiedBy`)
    const v = await g(t, `${item}/versions?$top=30`)
    return {
      plik: nazwa, rozmiar: m.json.size, zmieniony: m.json.lastModifiedDateTime, przez: m.json.lastModifiedBy,
      wersje: (v.json.value as Record<string, unknown>[] | undefined)?.map((x) => ({ id: x.id, kiedy: x.lastModifiedDateTime, rozmiar: x.size, przez: x.lastModifiedBy })) ?? blad(v.json),
    }
  }
  if (b.akcja === 'pobierz_link') {
    // TYLKO ODCZYT: krótkotrwały link do pobrania pliku (np. odczyt kodu makr z vbaProject.bin)
    const m = await g(t, item)   // downloadUrl nie przychodzi przy $select
    return { plik: nazwa, rozmiar: m.json.size, url: m.json['@microsoft.graph.downloadUrl'] ?? blad(m.json) }
  }
  const tab = `${item}/workbook/tables/${encodeURIComponent(b.tabela ?? '')}`
  if (b.akcja === 'naglowki') {
    const h = await g(t, `${tab}/headerRowRange?$select=values`)
    const n = await g(t, `${tab}/dataBodyRange?$select=rowCount,address`)
    const ile = Number(n.json.rowCount) || 0
    const ost = ile ? await g(t, `${tab}/rows/itemAt(index=${ile - 1})`) : null
    const pierwszy = ile ? await g(t, `${tab}/rows/itemAt(index=0)`) : null
    return { plik: nazwa, tabela: b.tabela, naglowki: (h.json.values as unknown[][] | undefined)?.[0] ?? blad(h.json), wierszy: ile || blad(n.json), zakres: n.json.address ?? null, pierwszy: (pierwszy?.json.values as unknown[][] | undefined)?.[0] ?? null, ostatni: (ost?.json.values as unknown[][] | undefined)?.[0] ?? (ost ? blad(ost.json) : null) }
  }
  if (b.akcja === 'wiersze') {
    // TYLKO ODCZYT: nagłówki + pierwsze N wierszy tabeli (nowe zlecenia są na górze)
    const ile = Math.min(Number(b.indeks) || 200, 2000)
    const h = await g(t, `${tab}/headerRowRange?$select=values`)
    const r = await g(t, `${tab}/rows?$top=${ile}&$select=index,values`)
    const wiersze = (r.json.value as { values: unknown[][] }[] | undefined)?.map((x) => x.values[0])
    return { plik: nazwa, tabela: b.tabela, naglowki: (h.json.values as unknown[][] | undefined)?.[0] ?? blad(h.json), wiersze: wiersze ?? blad(r.json) }
  }
  if (b.akcja === 'formuly') {
    // TYLKO ODCZYT: formuły (R1C1) dwóch pierwszych wierszy tabeli — które kolumny liczy Excel
    const out = []
    for (const i of [0, 1]) {
      const r = await g(t, `${tab}/rows/itemAt(index=${i})/range?$select=formulasR1C1`)
      out.push((r.json.formulasR1C1 as unknown[][] | undefined)?.[0] ?? blad(r.json))
    }
    return { plik: nazwa, tabela: b.tabela, formuly: out }
  }
  if (b.akcja === 'nazwa') {
    const nowa = String(b.nazwa ?? '')
    if (!nazwa.startsWith('TEST ') || !nowa.startsWith('TEST ')) throw new Error('Zmiana nazwy tylko „TEST …” → „TEST …”')
    const r = await g(t, item, { method: 'PATCH', body: JSON.stringify({ name: nowa }) })
    return { bylo: nazwa, jest: r.json.name ?? blad(r.json) }
  }
  if (b.akcja === 'ochrona') {
    const ws = await g(t, `${item}/workbook/worksheets?$select=name`)
    const out: Record<string, unknown> = {}
    for (const w of (ws.json.value as { name: string }[] | undefined) ?? []) {
      const pr = await g(t, `${item}/workbook/worksheets/${encodeURIComponent(w.name)}/protection`)
      out[w.name] = pr.json.protected ?? blad(pr.json)
    }
    return { plik: nazwa, chronione: out }
  }
  if (!nazwa.startsWith('TEST ')) throw new Error(`Zapis tylko do plików „TEST …” (to jest „${nazwa}”)`)
  if (b.akcja === 'przywroc_wersje') {
    // TYLKO kopie „TEST …”: przywrócenie wcześniejszej wersji z historii OneDrive (b.nazwa = id wersji)
    const r = await g(t, `${item}/versions/${encodeURIComponent(String(b.nazwa ?? ''))}/restoreVersion`, { method: 'POST' })
    return { plik: nazwa, wersja: b.nazwa, status: r.status, blad: blad(r.json) }
  }
  if (b.akcja === 'komorka_test') {
    const r = await g(t, `${item}/workbook/worksheets/${encodeURIComponent(b.tabela ?? '')}/range(address='A1')`, { method: 'PATCH', body: JSON.stringify({ values: [['test zapisu']] }) })
    return { plik: nazwa, arkusz: b.tabela, status: r.status, blad: blad(r.json) }
  }
  if (b.akcja === 'ochrona_test') {
    // na arkuszu bez ochrony: załóż ochronę bez hasła → zdejmij → załóż (czy API umie przełączać ochronę bez hasła)
    const wp = `${item}/workbook/worksheets/${encodeURIComponent(b.tabela ?? '')}/protection`
    const p1 = await g(t, `${wp}/protect`, { method: 'POST', body: JSON.stringify({ options: { allowFormatCells: false } }) })
    const s1 = await g(t, wp)
    const u1 = await g(t, `${wp}/unprotect`, { method: 'POST' })
    const s2 = await g(t, wp)
    return { arkusz: b.tabela, zalozenie: p1.status < 300 ? 'ok' : blad(p1.json), po_zalozeniu: s1.json.protected, zdjecie: u1.status < 300 ? 'ok' : blad(u1.json), po_zdjeciu: s2.json.protected }
  }
  if (b.akcja === 'cykl_ochrony') {
    // dla każdego arkusza z tabelą zamówień: zdejmij ochronę BEZ hasła i załóż z tymi samymi opcjami (w sesji skoroszytu)
    const ses = await g(t, `${item}/workbook/createSession`, { method: 'POST', body: JSON.stringify({ persistChanges: true }) })
    const sid = String(ses.json.id ?? '')
    const h = sid ? { 'workbook-session-id': sid } : {}
    const tabele = await g(t, `${item}/workbook/tables?$select=name`, { headers: h })
    const out: Record<string, unknown> = {}
    const zrobione = new Set<string>()
    for (const tb of (tabele.json.value as { name: string }[] | undefined) ?? []) {
      if (!/^zamowienia_/i.test(tb.name) || /wz12/i.test(tb.name)) continue
      const ws = await g(t, `${item}/workbook/tables/${encodeURIComponent(tb.name)}/worksheet?$select=name`, { headers: h })
      const arkusz = String(ws.json.name ?? '')
      if (zrobione.has(arkusz)) continue
      zrobione.add(arkusz)
      const wp = `${item}/workbook/worksheets/${encodeURIComponent(arkusz)}/protection`
      const pr = await g(t, wp, { headers: h })
      if (!pr.json.protected) { out[arkusz] = 'bez ochrony'; continue }
      const u = await g(t, `${wp}/unprotect`, { method: 'POST', headers: h })
      if (u.status >= 300) { out[arkusz] = `NIE ZDJĘTO: ${blad(u.json)}`; continue }
      const p2 = await g(t, `${wp}/protect`, { method: 'POST', headers: h, body: JSON.stringify({ options: pr.json.options }) })
      out[arkusz] = p2.status < 300 ? 'OK (zdjęta i założona bez hasła)' : `zdjęta, NIE założona: ${blad(p2.json)}`
    }
    if (sid) await g(t, `${item}/workbook/closeSession`, { method: 'POST', headers: h })
    return { plik: nazwa, sesja: !!sid, arkusze: out }
  }
  // arkusze zamówień mają ochronę arkusza: zdejmij (opcjonalnie hasłem), dopisz, załóż z tymi samymi opcjami
  const ark = await g(t, `${tab}/worksheet?$select=name`)
  const wsPath = `${item}/workbook/worksheets/${encodeURIComponent(String(ark.json.name ?? ''))}/protection`
  const pr = await g(t, wsPath)
  const opcje = pr.json.options ?? null
  // hasło ochrony arkuszy: sekret EXCEL_HASLO_ARKUSZY (z makr); pusty = ochrona bez hasła
  const haslo = b.haslo ?? Deno.env.get('EXCEL_HASLO_ARKUSZY') ?? ''
  let zdjeta: unknown = 'nie była'
  if (pr.json.protected) {
    const u = await g(t, `${wsPath}/unprotect`, { method: 'POST', body: JSON.stringify({ password: haslo }) })
    zdjeta = u.status < 300 ? 'tak' : blad(u.json)
    if (u.status >= 300) return { plik: nazwa, arkusz: ark.json.name, ochrona: zdjeta, haslo_z_sekretu: !b.haslo && !!Deno.env.get('EXCEL_HASLO_ARKUSZY'), dlugosc_hasla: haslo.length }
  }
  if (b.akcja === 'usun_test') {
    // usuwa wiersz o danym indeksie TYLKO, gdy pierwsza kolumna zaczyna się od „TEST-” (nasze wiersze testowe)
    const w = await g(t, `${tab}/rows/itemAt(index=${Number(b.indeks)})`)
    const nr = String((w.json.values as unknown[][] | undefined)?.[0]?.[0] ?? '')
    if (!nr.startsWith('TEST-')) return { plik: nazwa, indeks: b.indeks, pominieto: `pierwsza kolumna = „${nr}”, nie TEST-` }
    const d = await g(t, `${tab}/rows/itemAt(index=${Number(b.indeks)})`, { method: 'DELETE' })
    return { plik: nazwa, indeks: b.indeks, usunieto: d.status, blad: blad(d.json) }
  }
  // nowe zlecenia na GÓRĘ tabeli (index 0 = pierwszy wiersz pod nagłówkiem), jak wpisuje biuro
  const add = await g(t, `${tab}/rows/add`, { method: 'POST', body: JSON.stringify({ index: b.indeks ?? 0, values: [b.wiersz ?? []] }) })
  let zalozona: unknown = 'nie trzeba'
  if (pr.json.protected) {
    const p2 = await g(t, `${wsPath}/protect`, { method: 'POST', body: JSON.stringify({ options: opcje, password: haslo }) })
    zalozona = p2.status < 300 ? 'tak' : blad(p2.json)
  }
  return { plik: nazwa, arkusz: ark.json.name, zdjeta, dodano: add.status, indeks: add.json.index ?? null, blad: blad(add.json), zalozona, opcje }
}

Deno.serve(async (req) => {
  // verify_jwt = true: podpis sprawdza bramka Supabase, tu tylko rola z tokenu (wyłącznie klucz serwisowy)
  let rola = ''
  try { rola = JSON.parse(atob((req.headers.get('authorization') ?? '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role ?? '' } catch { /* zły token */ }
  if (rola !== 'service_role') return odp(401, { error: 'Brak uprawnień' })
  const body = await req.json().catch(() => ({})) as { akcja?: string; region?: string; q?: string; drive?: string; id?: string; nazwa?: string; tabela?: string; wiersz?: unknown[]; haslo?: string; indeks?: number }
  if (body.akcja === 'kopia' || body.akcja === 'gdzie' || body.akcja === 'lista' || body.akcja === 'nazwa' || body.akcja === 'naglowki' || body.akcja === 'wiersze' || body.akcja === 'formuly' || body.akcja === 'pobierz_link' || body.akcja === 'dodaj_test' || body.akcja === 'ochrona' || body.akcja === 'komorka_test' || body.akcja === 'ochrona_test' || body.akcja === 'usun_test' || body.akcja === 'cykl_ochrony' || body.akcja === 'wersje' || body.akcja === 'przywroc_wersje') {
    try { return odp(200, await testZapisu(await token(), body)) } catch (e) { return odp(200, { error: e instanceof Error ? e.message : String(e) }) }
  }
  if (body.akcja === 'bot') {
    // zamówienie z bota → wiersz w skoroszycie: 'podglad' (bez zapisu) albo 'test' (kopie „TEST hasla …” wszystkich skoroszytów)
    const b2 = body as { tryb?: string; payload?: Record<string, unknown>; orderId?: number }
    if (b2.tryb !== 'podglad' && b2.tryb !== 'test') return odp(400, { error: 'tryb: podglad albo test (zapis do oryginału robi orders-intake)' })
    const sb = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')
    return odp(200, await zapiszBota(sb, b2.payload ?? {}, { tryb: b2.tryb, orderId: b2.orderId }))
  }
  if (body.akcja !== 'test') return odp(400, { error: 'Nieznana akcja' })
  try {
    const t = await token()
    const wynik: Record<string, unknown> = { token: 'ok' }
    const szukaj = await g(t, '/search/query', {
      method: 'POST',
      body: JSON.stringify({ requests: [{ entityTypes: ['driveItem'], query: { queryString: body.q || 'Zamówienia' }, region: body.region ?? 'EUR', from: 0, size: 25 }] }),
    })
    if (szukaj.status !== 200) { wynik.szukaj = { status: szukaj.status, blad: blad(szukaj.json) }; return odp(200, wynik) }
    const hity = ((szukaj.json.value as { hitsContainers?: { hits?: { resource: Record<string, unknown> }[] }[] }[])?.[0]?.hitsContainers?.[0]?.hits ?? [])
      .map((h) => h.resource)
      .filter((r) => /\.xls[xm]$/i.test(String(r.name ?? '')))
    const pliki = []
    for (const r of hity) {
      const ref = r.parentReference as { driveId?: string } | undefined
      const p: Record<string, unknown> = { nazwa: r.name, rozmiar: r.size, zmieniony: r.lastModifiedDateTime, drive: ref?.driveId, id: r.id }
      if (ref?.driveId && r.id) {
        if (body.q) { pliki.push(p); continue }
        const ws = await g(t, `/drives/${ref.driveId}/items/${r.id}/workbook/worksheets?$select=name`)
        p.arkusze = ws.status === 200 ? (ws.json.value as { name: string }[]).map((x) => x.name) : { status: ws.status, blad: blad(ws.json) }
        if (ws.status === 200) {
          const tb = await g(t, `/drives/${ref.driveId}/items/${r.id}/workbook/tables?$select=name,showFilterButton`)
          p.tabele = tb.status === 200 ? (tb.json.value as { name: string }[]).map((x) => x.name) : { status: tb.status, blad: blad(tb.json) }
        }
      }
      pliki.push(p)
    }
    wynik.pliki = pliki
    return odp(200, wynik)
  } catch (e) {
    return odp(200, { error: e instanceof Error ? e.message : String(e) })
  }
})
