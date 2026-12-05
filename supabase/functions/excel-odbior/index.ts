// excel-odbior (05.12.2026): Excel na hali sam odbiera zamówienia z bota — zamiast UiPath (i zamiast zapisu przez Graph,
// który psuje .xlsm otwarty w Excelu na komputerze). Kolejka: public.excel_odbior (migracja 20261205140000_excel_odbior.sql).
//
// Klucz API (nagłówek X-API-Key) z api_keys.allowed_categories zawierającym 'excel_odbior' — służy tylko do tych akcji.
//  - 'dodaj'     (Make 6060012, zamiast UiPath): { payload } → kategoria włączona w integration_settings.excel_odbior
//                (albo payload.test=true) → do kolejki, { odbior: true }; inaczej { odbior: false } i Make woła UiPath jak dawniej.
//  - 'odbierz'   (makro OdbiorProgram co ~45 s): { category, plik, komputer } → następne zamówienie { id, payload (tekst JSON) }
//                albo { id: null }. Plik „TEST …” dostaje tylko zamówienia testowe, oryginał tylko prawdziwe.
//  - 'potwierdz' (makro po wpisaniu): { id, ok, nr, blad } → status 'wpisane' / 'blad'; błąd → zlecenie do Weryfikacji.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.43.0'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, blad: 'Method not allowed' }, 405)
  const apiKey = req.headers.get('x-api-key') ?? ''
  if (!apiKey) return json({ ok: false, blad: 'Brak klucza' }, 401)
  let b: Record<string, unknown>
  try { b = await req.json() } catch { return json({ ok: false, blad: 'Zły JSON' }, 400) }

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: v, error: ve } = await sb.rpc('verify_api_key', { p_raw_key: apiKey })
  const k = v?.[0]
  if (ve || !k?.is_valid || !(Array.isArray(k.allowed_categories) && k.allowed_categories.includes('excel_odbior'))) {
    return json({ ok: false, blad: 'Zły klucz' }, 401)
  }

  try {
    if (b.akcja === 'dodaj') {
      const payload = typeof b.payload === 'string' ? JSON.parse(b.payload) : b.payload as Record<string, unknown>
      if (!payload || typeof payload !== 'object') return json({ ok: false, blad: 'Brak payload' }, 400)
      const kategoria = String(payload.category ?? '')
      const test = b.test === true
      const { data: s } = await sb.from('integration_settings').select('value').eq('key', 'excel_odbior').maybeSingle()
      const wlaczone = String(s?.value ?? '').split(',').map((x) => x.trim()).filter(Boolean)
      if (!test && !wlaczone.includes(kategoria)) return json({ ok: true, odbior: false })
      // powiązanie ze zleceniem w programie po recordId z Airtable (jeśli orders-intake już je założył)
      let orderId: number | null = null
      const rec = String(payload.recordId ?? '').trim()
      if (rec && !test) {
        const { data: o } = await sb.from('orders').select('id').eq('airtable_id', rec).eq('category', kategoria).limit(1).maybeSingle()
        orderId = o?.id ?? null
      }
      const { data: w, error } = await sb.from('excel_odbior').insert({ kategoria, payload, test, order_id: orderId }).select('id').single()
      if (error) throw new Error(error.message)
      return json({ ok: true, odbior: true, id: w.id })
    }

    if (b.akcja === 'odbierz') {
      const kategoria = String(b.category ?? ''), plik = String(b.plik ?? ''), komputer = String(b.komputer ?? '').slice(0, 120)
      if (!kategoria || !plik) return json({ ok: false, blad: 'Brak category / plik' }, 400)
      const { data, error } = await sb.rpc('excel_odbior_pobierz', { p_kategoria: kategoria, p_test: plik.startsWith('TEST '), p_komputer: komputer, p_plik: plik })
      if (error) throw new Error(error.message)
      const r = data?.[0]
      if (!r) return json({ ok: true, id: null })
      return json({ ok: true, id: r.id, proby: r.proby, payload: JSON.stringify(r.payload) })
    }

    if (b.akcja === 'potwierdz') {
      const id = Number(b.id)
      if (!id) return json({ ok: false, blad: 'Brak id' }, 400)
      const ok = b.ok === true
      const blad = ok ? null : String(b.blad ?? 'nieznany błąd').slice(0, 1000)
      const { data: r, error } = await sb.from('excel_odbior')
        .update({ status: ok ? 'wpisane' : 'blad', nr: b.nr != null && b.nr !== '' ? String(b.nr) : null, blad, updated_at: new Date().toISOString() })
        .eq('id', id).select('order_id, test').single()
      if (error) throw new Error(error.message)
      // błąd wpisu → zlecenie w programie do Weryfikacji z powodem (jak przy zapisie przez program)
      if (!ok && r?.order_id && !r.test) {
        const { data: o } = await sb.from('orders').select('extra_fields').eq('id', r.order_id).single()
        const ef = (o?.extra_fields && typeof o.extra_fields === 'object') ? o.extra_fields as Record<string, unknown> : {}
        const warnings = Array.isArray(ef.warnings) ? ef.warnings as string[] : []
        await sb.from('orders').update({ extra_fields: { ...ef, needs_review: true, warnings: [...warnings, `Excel nie wpisał zamówienia: ${blad}`] } }).eq('id', r.order_id)
      }
      return json({ ok: true })
    }

    return json({ ok: false, blad: 'Nieznana akcja' }, 400)
  } catch (e) {
    return json({ ok: false, blad: e instanceof Error ? e.message : String(e) }, 500)
  }
})
