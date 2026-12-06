import { serve } from 'https://deno.land/std@0.224.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.43.0'
import { zapiszBota, wlaczoneKategorie, poZapisieLubBledzie, ponowKolejke, poZapisie, planuj } from '../excel-graph/zapis.ts'

// Helper: bezpieczny JSON parse
const safeJsonParse = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

// Puste etapy dla kategorii (zgodne z createEmptyProductionStages w aplikacji)
export const emptyStagesFor = (category: string): Record<string, string> => {
  // Mirrory Disting Plus są ASYMETRYCZNE (spójnie z aplikacją):
  // STA trzyma dist_* (podgląd ościeżnicy), Disting trzyma sta_e3/sta_e4 (podgląd skrzydła).
  if (category === 'STA') {
    return { e1: '', e2_1: '', e2_2: '', e3: '', e4: '', e5: '', dist_e1: '', dist_e2_1: '', dist_e2_2: '', dist_e5: '' }
  }
  if (category === 'Disting') {
    return { e1: '', e2_1: '', e2_2: '', e3: '', e4: '', e5: '', sta_e3: '', sta_e4: '' }
  }
  if (category === 'ST') {
    return { cnc: '', osc: '', skr: '', mon: '', mag: '', e1: '', e2: '', e3: '', e4: '', sta_e5: '' }
  }
  if (category === 'Bastion') {
    return {
      cnc: '', okleinowanie_skrzydla: '', okuwanie_skrzydla: '', oscieznica_cnc: '', oscieznica_skrecanie: '',
      magazyn_kontrola: '', stolarnia: '', magazyn_regulowana: '', regulowana_do_zlozenia: '',
    }
  }
  return {}
}

// Systemy Titana (CORE/GUARD RC2/RC3 — 'GUARD RC3' łapie też 'GUARD RC3 EI 30')
export const isTitanSystem = (system: unknown): boolean => {
  const u = String(system ?? '').toUpperCase()
  return u.includes('CORE') || u.includes('GUARD RC2') || u.includes('GUARD RC3')
}

// Firma realizująca z payloadu konfiguratora → extra_fields.wykonawca
// (wartości spójne z formularzem aplikacji: Center / Profil / WZ)
export const wykonawcaFromPayload = (payload: Record<string, unknown> | null): string | null => {
  const raw = String(payload?.firmaRealizujaca ?? '').trim().toUpperCase()
  if (raw === 'KR') return 'Center' // KR Center
  if (raw === 'MR') return 'Profil' // MR Profil
  return null
}

// Dopisanie wykonawcy do extra_fields zlecenia — wołane PRZED tworzeniem pary
// Disting Plus i nóg Titana, żeby partnerzy odziedziczyli wartość.
// Best-effort; istniejącego wykonawcy nie nadpisuje.
const applyWykonawca = async (
  supabase: any,
  orderId: number,
  payload: Record<string, unknown> | null,
): Promise<void> => {
  const wykonawca = wykonawcaFromPayload(payload)
  if (!wykonawca) return
  try {
    const { data: base, error } = await supabase.from('orders').select('id, extra_fields').eq('id', orderId).single()
    if (error || !base) return
    const ef = (base.extra_fields && typeof base.extra_fields === 'object') ? base.extra_fields as Record<string, unknown> : {}
    if (String(ef.wykonawca ?? '').trim()) return
    await supabase.from('orders').update({ extra_fields: { ...ef, wykonawca } }).eq('id', orderId)
  } catch (e) {
    console.error(`applyWykonawca(${orderId}):`, e)
  }
}

// Rezerwacja magazynowa po utworzeniu zlecenia (best-effort — błąd nie blokuje intake'u).
// Frontend robi to samo po ręcznym zapisie; guard w RPC chroni przed dublem.
const reserveStock = async (supabase: any, orderId: number): Promise<void> => {
  try {
    const { error } = await supabase.rpc('reserve_stock_for_order', { p_order_id: orderId })
    if (error) console.error(`reserve_stock_for_order(${orderId}):`, error.message)
  } catch (e) {
    console.error(`reserve_stock_for_order(${orderId}):`, e)
  }
}

// STA Titan → dorób ST (ościeżnica) + Bastion (skrzydło do okuwania). Grupa w extra_fields.titan_group.
// testy 27.11 (runda 3): nieudana noga nie jest już pomijana po cichu — STA NIE dostaje wtedy titan_group (ponowne
// wywołanie może dorobić brakującą nogę; nóg tej grupy, które już są, nie dublujemy), za to needs_review + ostrzeżenie
// w warnings („nie powstała noga …: <błąd>”), żeby zlecenie trafiło do Weryfikacji.
const createTitanLegs = async (supabase: any, orderId: number): Promise<void> => {
  const { data: base, error } = await supabase.from('orders').select('*').eq('id', orderId).single()
  if (error || !base) return
  if (!isTitanSystem(base.system)) return
  if (String(base.category) !== 'STA') return
  const ef = (base.extra_fields && typeof base.extra_fields === 'object') ? base.extra_fields as Record<string, unknown> : {}
  if (ef.titan_group) return // już rozbite

  const staId = base.id
  const group = staId
  const { id, created_at, updated_at, ...rest } = base as Record<string, unknown>

  // nogi tej grupy, które już są (np. po wcześniejszym częściowym błędzie)
  const { data: existing, error: exErr } = await supabase.from('orders').select('id, order_number, category')
    .eq('extra_fields->>titan_group', String(group)).neq('id', staId)
  if (exErr) throw new Error(`odczyt nóg Titana: ${exErr.message}`)
  const legs = (Array.isArray(existing) ? existing : []) as Record<string, unknown>[]
  const problems: string[] = []
  const createLeg = async (category: 'ST' | 'Bastion', build: (nr: string) => Record<string, unknown>) => {
    const found = legs.find((l) => l.category === category)
    if (found) return found
    try {
      const nr = await nextOrderNumber(supabase, category)
      const { row, error: legErr } = await insertOrderWithNumberRetry(supabase, build(nr), category)
      if (row) { await reserveStock(supabase, Number(row.id)); return row }
      problems.push(`nie powstała noga ${category}: ${legErr ?? 'brak danych'}`)
    } catch (e) {
      problems.push(`nie powstała noga ${category}: ${e instanceof Error ? e.message : String(e)}`)
    }
    return null
  }

  // ST (ościeżnica)
  const stRow = await createLeg('ST', (nr) => ({
    ...rest, order_number: nr, category: 'ST', airtable_id: '', linked_order_id: staId,
    sta_ref: String(base.order_number ?? ''), st_sheet: '', release_date: null,
    production_stages: emptyStagesFor('ST'), extra_fields: { ...ef, titan_group: group, titan_role: 'ST' },
  }))
  // Bastion (skrzydło do okuwania)
  await createLeg('Bastion', (nr) => ({
    ...rest, order_number: nr, category: 'Bastion', airtable_id: '', linked_order_id: null, release_date: null,
    production_stages: emptyStagesFor('Bastion'), extra_fields: { ...ef, titan_group: group, titan_role: 'Bastion' },
  }))

  // dopnij linki na STA; grupa tylko przy komplecie nóg
  const prevWarnings = Array.isArray(ef.warnings) ? (ef.warnings as string[]) : []
  const upd: Record<string, unknown> = problems.length
    ? { extra_fields: { ...ef, needs_review: true, warnings: [...prevWarnings, ...problems] } }
    : { extra_fields: { ...ef, titan_group: group, titan_role: 'STA' } }
  if (stRow) { upd.linked_order_id = stRow.id; upd.st_sheet = stRow.order_number }
  const { error: updErr } = await supabase.from('orders').update(upd).eq('id', staId)
  if (updErr) console.error(`titan: zapis STA ${staId}:`, updErr.message)
}

// Kolizja unikalnego numeru (kategoria, numer) i INSERT z ponowieniem — kopia z orders-excel-intake/index.ts
// (funkcje Edge nie dzielą plików; zmieniaj obie kopie razem). testy 27.11 (runda 3): nogi Titana i para
// DISTING PLUS z bota kolidowały z równoległym intakiem (get_next_order_number = MAX+1 bez rezerwacji).
export const isOrderNumberCollision = (err: { code?: string; message?: string } | null | undefined): boolean =>
  !!err && (err.code === '23505' || /orders_unique_number_per_category/i.test(err.message ?? ''))

const NUMBER_RETRIES = 5

const insertOrderWithNumberRetry = async (
  supabase: any,
  payload: Record<string, unknown>,
  category: string,
): Promise<{ row: Record<string, unknown> | null; error: string | null }> => {
  for (let attempt = 0; attempt < NUMBER_RETRIES; attempt++) {
    const { data, error } = await supabase.from('orders').insert([payload]).select('id, order_number, category').single()
    if (!error && data) return { row: data, error: null }
    if (!isOrderNumberCollision(error)) return { row: null, error: error?.message ?? 'insert failed' }
    await new Promise((r) => setTimeout(r, 50 + Math.floor(Math.random() * 250)))
    payload.order_number = await nextOrderNumber(supabase, category)
  }
  return { row: null, error: `kolizja numeru zlecenia (${category}) — ${NUMBER_RETRIES} prób bez powodzenia` }
}

// Następny numer zlecenia w danej kategorii — RPC w SQL (bez limitu 1000
// wierszy PostgREST). Stary wariant liczył MAX z obciętego tysiąca — stąd
// duble typu STA 2388 dla każdej pary DISTING PLUS.
const nextOrderNumber = async (supabase: any, category: string): Promise<string> => {
  const { data, error } = await supabase.rpc('get_next_order_number', { p_category: category })
  if (error || !data) throw new Error(`get_next_order_number(${category}): ${error?.message ?? 'brak danych'}`)
  return String(data)
}

// testy 27.11 (runda 3): nieudana para DISTING PLUS → zlecenie bazowe do Weryfikacji (needs_review + ostrzeżenie)
const flagPairProblem = async (supabase: any, base: Record<string, unknown>, problem: string): Promise<void> => {
  console.error('DISTING PLUS:', problem)
  const ef = (base.extra_fields && typeof base.extra_fields === 'object') ? base.extra_fields as Record<string, unknown> : {}
  const prevWarnings = Array.isArray(ef.warnings) ? (ef.warnings as string[]) : []
  const { error } = await supabase.from('orders').update({ extra_fields: { ...ef, needs_review: true, warnings: [...prevWarnings, problem] } }).eq('id', base.id)
  if (error) console.error(`DISTING PLUS: oznaczenie zlecenia ${base.id} do weryfikacji:`, error.message)
}

// DISTING PLUS: po utworzeniu zlecenia tworzymy powiązanego partnera (STA↔Disting)
// — tak samo jak formularz w aplikacji, żeby konfigurator/BOT też zakładał parę.
const createDistingPlusPartner = async (supabase: any, orderId: number): Promise<void> => {
  const { data: base, error } = await supabase.from('orders').select('*').eq('id', orderId).single()
  if (error || !base) return

  const sys = String(base.system ?? '').trim().toUpperCase().replace(/\s+/g, ' ')
  if (sys !== 'DISTING PLUS') return
  if (base.linked_order_id != null) return // już sparowane

  const baseCat = String(base.category ?? '')
  const partnerCat = baseCat === 'Disting' ? 'STA' : baseCat === 'STA' ? 'Disting' : null
  if (!partnerCat) return

  let partnerNumber: string
  try { partnerNumber = await nextOrderNumber(supabase, partnerCat) }
  catch (e) { await flagPairProblem(supabase, base, `nie powstała para DISTING PLUS (${partnerCat}): ${e instanceof Error ? e.message : String(e)}`); return }

  // Kopiujemy cały wiersz bazowy bez pól tożsamości/auto i z poprawnymi referencjami
  const { id, created_at, updated_at, ...rest } = base as Record<string, unknown>
  const partnerPayload: Record<string, unknown> = {
    ...rest,
    order_number: partnerNumber,
    category: partnerCat,
    airtable_id: '', // nie duplikujemy zewnętrznego recordId (dedup intake)
    linked_order_id: base.id,
    release_date: null,
    production_stages: emptyStagesFor(partnerCat),
    // referencje krzyżowe arkuszy
    disting_sheet: partnerCat === 'STA' ? String(base.order_number ?? '') : '',
    sta_sheet: partnerCat === 'Disting' ? String(base.order_number ?? '') : '',
  }

  // testy 27.11 (runda 3): ponowienie numeru przy kolizji; błąd → zlecenie bazowe do Weryfikacji (bez powiązania)
  const { row: partnerRow, error: pErr } = await insertOrderWithNumberRetry(supabase, partnerPayload, partnerCat)
  if (pErr || !partnerRow) {
    await flagPairProblem(supabase, base, `nie powstała para DISTING PLUS (${partnerCat}): ${pErr ?? 'brak danych'}`)
    return
  }

  const baseUpdate: Record<string, unknown> = { linked_order_id: partnerRow.id }
  if (baseCat === 'Disting') baseUpdate.sta_sheet = partnerRow.order_number
  else baseUpdate.disting_sheet = partnerRow.order_number
  const { error: linkErr } = await supabase.from('orders').update(baseUpdate).eq('id', base.id)
  if (linkErr) await flagPairProblem(supabase, base, `para DISTING PLUS ${partnerCat} ${partnerRow.order_number} powstała, ale nie zapisano powiązania: ${linkErr.message}`)

  await reserveStock(supabase, Number(partnerRow.id))
}

// Helper: standardowa odpowiedź JSON
const jsonResponse = (body: unknown, status = 200) => {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, X-API-Key, Authorization',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
  })
}

serve(async (req) => {
  const startTime = Date.now()

  // CORS preflight
  if (req.method === 'OPTIONS') {
    return jsonResponse({}, 200)
  }

  // Tylko POST
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  // 05.12.2026: cron excel_bot_ponow (co 15 min) — ponowienie zapisów do Excela po awarii. Autoryzacja kluczem wewnętrznym
  // (vault crm_oferta_key, jak funkcje CRM), nie kluczem API integracji; bez wpisu w api_logs.
  const kluczWew = req.headers.get('x-internal-key')
  if (kluczWew) {
    const sbUrl = Deno.env.get('SUPABASE_URL')!, sbKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const { data: oczekiwany } = await createClient(sbUrl, sbKey, { db: { schema: 'crm' } }).rpc('klucz_wewnetrzny')
    if (!oczekiwany || kluczWew !== oczekiwany) return jsonResponse({ error: 'Unauthorized' }, 401)
    const b = safeJsonParse(await req.text()) as Record<string, unknown> | null
    if (b?.akcja !== 'ponow_excel') return jsonResponse({ error: 'Nieznana akcja' }, 400)
    try {
      return jsonResponse({ ok: true, ponowione: await ponowKolejke(createClient(sbUrl, sbKey)) }, 200)
    } catch (e) {
      return jsonResponse({ ok: false, blad: e instanceof Error ? e.message : String(e) }, 500)
    }
  }

  // Pobierz API key z header
  const apiKey = req.headers.get('x-api-key') || req.headers.get('X-API-Key')
  if (!apiKey) {
    return jsonResponse({ error: 'Missing X-API-Key header' }, 401)
  }

  // Pobierz body
  const bodyText = await req.text()
  const body = safeJsonParse(bodyText) as Record<string, unknown> | null
  if (!body) {
    return jsonResponse({ error: 'Invalid JSON body' }, 400)
  }

  // Inicjalizuj Supabase admin client (service_role)
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const supabase = createClient(supabaseUrl, serviceKey)

  let apiKeyId: number | null = null
  let statusCode = 500
  let responseBody: unknown = null
  let errorMessage: string | null = null

  try {
    // 1) Weryfikuj API key
    const { data: verifyData, error: verifyError } = await supabase.rpc('verify_api_key', {
      p_raw_key: apiKey,
    })

    if (verifyError) {
      throw new Error(`verify_api_key error: ${verifyError.message}`)
    }

    const verification = verifyData?.[0]
    if (!verification?.is_valid) {
      statusCode = 401
      responseBody = { error: 'Invalid API key' }
      return jsonResponse(responseBody, statusCode)
    }

    apiKeyId = verification.key_id
    const rateLimit = verification.rate_limit_per_minute || 60

    // 2) Sprawdź rate limit
    const { data: rateLimitOk, error: rateLimitError } = await supabase.rpc('check_rate_limit', {
      p_api_key_id: apiKeyId,
      p_limit: rateLimit,
    })

    if (rateLimitError) {
      throw new Error(`check_rate_limit error: ${rateLimitError.message}`)
    }

    if (rateLimitOk === false) {
      statusCode = 429
      responseBody = { error: `Rate limit exceeded (${rateLimit} requests per minute)` }
      return jsonResponse(responseBody, statusCode)
    }

    // 2b) 05.12.2026: przyciski formularza w Excelu (moduł VBA „FormularzProgram”) — klucz z allowed_categories 'formularz' służy TYLKO do tego.
    // Program sprawdza zamówienie, wpisuje wiersz przez Graph i wysyła webhook „nowe zamówienie” jak makro (Make 1119694 →
    // Wobi, szyby, zlecenie w programie). Nic nie trafia do kolejki: przy błędzie człowiek przy Excelu dostaje komunikat.
    // klucz formularza = api_keys.allowed_categories zawiera 'formularz' (bez dodatkowego zapytania)
    const kluczFormularza = Array.isArray(verification.allowed_categories) && verification.allowed_categories.includes('formularz')
    if (kluczFormularza || body.akcja === 'formularz') {
      if (!kluczFormularza || body.akcja !== 'formularz') {
        statusCode = 403; responseBody = { ok: false, blad: 'Ten klucz nie służy do tej operacji' }
        return jsonResponse(responseBody, statusCode)
      }
      const kategoria = String(body.category ?? '')
      const test = String(body.plik ?? '').startsWith('TEST ')
      const { data: wl } = await supabase.from('integration_settings').select('value').eq('key', 'excel_formularz').maybeSingle()
      const wlaczone = String(wl?.value ?? '').split(',').map((x) => x.trim()).filter(Boolean)
      if (!test && !wlaczone.includes(kategoria)) {
        statusCode = 409; responseBody = { ok: false, blad: `Dodawanie przez program dla ${kategoria} nie jest jeszcze włączone — użyj starego przycisku` }
        return jsonResponse(responseBody, statusCode)
      }
      const p = { ...body, zrodlo: 'formularz' }
      // szybkie sprawdzenie przed pytaniami o imię / wartość / PROMO (bez Excela, nic nie zapisuje)
      if (body.tylkoSprawdz) {
        try {
          planuj(kategoria, { ...p, kto: String(body.kto ?? '').trim() || '?' })
          statusCode = 200; responseBody = { ok: true, blad: null }
        } catch (e) {
          statusCode = 422; responseBody = { ok: false, blad: e instanceof Error ? e.message : String(e) }
        }
        return jsonResponse(responseBody, statusCode)
      }
      // 05.12: odpowiedź do Excela zaraz po dopisaniu wiersza; ochrona/filtry, zamknięcie sesji, log i webhook — w tle
      const wTle = (globalThis as { EdgeRuntime?: { waitUntil: (pr: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.bind((globalThis as { EdgeRuntime?: unknown }).EdgeRuntime)
      const w = await zapiszBota(supabase, p, { tryb: test ? 'test' : 'zapis', tlo: wTle })
      if (w.ok && !test) {
        const hook = poZapisie(supabase, p, undefined, w).catch((e) => console.error('formularz webhook:', e))
        if (wTle) wTle(hook); else await hook
      }
      const walidacja = (w.blad ?? '').startsWith('Walidacja: ')
      statusCode = w.ok ? 200 : walidacja ? 422 : (w.zapisane?.length ? 207 : 502)
      responseBody = {
        ok: w.ok, nr: w.zapisane?.[0]?.nr ?? w.nr ?? null, plik: w.plik ?? null, tabela: w.tabela ?? null, test,
        zapisane: (w.zapisane ?? []).map((z) => ({ plik: z.plik, tabela: z.tabela, nr: z.nr })),
        blad: w.blad ? w.blad.replace(/^Walidacja: /, '') : null,
      }
      return jsonResponse(responseBody, statusCode)
    }

    // 3) Wywołaj create_bot_order RPC
    const intakeMetadata = {
      received_at: new Date().toISOString(),
      ip_address: req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown',
      user_agent: req.headers.get('user-agent') || 'unknown',
    }

    const { data: orderData, error: orderError } = await supabase.rpc('create_bot_order', {
      p_payload: body,
      p_api_key_id: apiKeyId,
      p_intake_metadata: intakeMetadata,
    })

    if (orderError) {
      // Sprawdź czy to duplikat (recordId albo identyczny payload)
      if (orderError.message.includes('juz istnieje (duplikat)') || orderError.message.includes('Duplikat:')) {
        statusCode = 409
        responseBody = { error: 'Duplicate order', detail: orderError.message }
      } else {
        statusCode = 400
        responseBody = { error: 'Failed to create order', detail: orderError.message }
      }
      return jsonResponse(responseBody, statusCode)
    }

    const result = orderData?.[0]

    // 3b) DISTING PLUS → utwórz powiązanego partnera (best-effort, nie blokuje odpowiedzi)
    if (result?.order_id) {
      // firma realizująca (KR/MR) z payloadu — przed parą/nogami, żeby odziedziczyły
      await applyWykonawca(supabase, Number(result.order_id), body)
      try {
        await createDistingPlusPartner(supabase, Number(result.order_id))
      } catch (pairErr) {
        console.error('DISTING PLUS pairing error:', pairErr)
      }
      try {
        await createTitanLegs(supabase, Number(result.order_id))
      } catch (titanErr) {
        console.error('TITAN legs error:', titanErr)
      }
      // rezerwacja magazynowa głównego zlecenia (nogi rezerwują się w helperach)
      await reserveStock(supabase, Number(result.order_id))
    }

    // 3c) wiersz w skoroszycie „Zamówienia *.xlsm” wpisuje program (Microsoft Graph) — od 05.12.2026 bez UiPath.
    // excel: 'program' (wpisane), 'kolejka' (awaria Excela — cron ponowi co 15 min), 'odrzucone' / 'czesciowo' / 'poddane'
    // (zlecenie w Weryfikacji z powodem), 'wylaczone' (kategoria poza integration_settings.excel_bot_zapis — nikt nie wpisuje).
    let excel: { tryb: string; nr?: number; blad?: string } = { tryb: 'wylaczone' }
    if (result?.order_id) {
      const orderId = Number(result.order_id)
      try {
        if ((await wlaczoneKategorie(supabase)).includes(String(body.category ?? ''))) {
          const w = await zapiszBota(supabase, body, { tryb: 'zapis', orderId })
          excel = { tryb: await poZapisieLubBledzie(supabase, body, orderId, w), nr: w.nr, blad: w.blad }
        }
      } catch (e) {
        excel = { tryb: 'blad', blad: e instanceof Error ? e.message : String(e) }
        console.error('excel-bot 3c:', e)
      }
    }

    // 4) Sukces
    statusCode = 200
    responseBody = {
      success: true,
      order_id: result?.order_id,
      order_number: result?.order_number,
      needs_review: result?.needs_review || false,
      warnings: result?.warnings || [],
      excel: excel.tryb,
      excel_nr: excel.nr ?? null,
      excel_blad: excel.blad ?? null,
    }

    return jsonResponse(responseBody, statusCode)
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : String(err)
    statusCode = 500
    responseBody = { error: 'Internal server error', detail: errorMessage }
    return jsonResponse(responseBody, statusCode)
  } finally {
    // Log request (best effort, ignore errors)
    try {
      await supabase.rpc('log_api_request', {
        p_api_key_id: apiKeyId,
        p_endpoint: '/orders/intake',
        p_method: 'POST',
        p_status_code: statusCode,
        p_request_body: body,
        p_response_body: responseBody,
        p_ip_address: req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip'),
        p_user_agent: req.headers.get('user-agent'),
        p_duration_ms: Date.now() - startTime,
        p_error_message: errorMessage,
      })
    } catch (logErr) {
      console.error('Failed to log request:', logErr)
    }
  }
})
