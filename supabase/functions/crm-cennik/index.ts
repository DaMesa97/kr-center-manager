// crm-cennik (05.12.2026): wgrywanie cenników producentów z Ustawień CRM (zakładka „Cenniki”).
// Migracja: supabase/migrations/20261205210000_crm_cenniki_wgrywanie.sql.
//
// Aplikacja tnie plik od producenta na części (PDF po 1 stronie → crm-dokumenty/cenniki/…/czesc-NNN.pdf, Excel po ~120 wierszy → CSV)
// i woła 'wgraj'. Części czyta AI (po jednej, najwyżej 6 naraz: crm.cennik_czesc_pobierz) — od razu po wgraniu i z crona co minutę
// (crm_cennik_import → akcja 'krok'). Wiersze idą do crm.cennik_pozycje nowego źródła w stanie 'czyta'; po ostatniej części źródło
// przechodzi na 'do_zatwierdzenia'. Handlowiec poprawia wiersze w podglądzie i zatwierdza (crm.cennik_zatwierdz: poprzednia edycja → archiwum).
// AI tylko PRZEPISUJE ceny z pliku — nic nie liczy (poza netto ↔ brutto 23%, gdy plik podaje jedną z nich).
//
// Wejścia (POST JSON): x-internal-key (cron) albo JWT superadmina.
//  - krok                                   → czyta kolejne części w tle
//  - wgraj { producent, nazwa, edycja, rodzaj_drzwi, reguly, zastepuje_id, plik, plik_nazwa, czesci: [{ opis, plik?, tekst?, strona_od? }] }
//  - ponow { id }                           → części z błędem jeszcze raz
//  - zatwierdz { id }
//  - ustaw { id, nazwa?, edycja?, rodzaj_drzwi?, reguly?, stan?: 'gotowy' | 'archiwum' }
//  - pozycja { id?, zrodlo_id, pola }       → popraw / dodaj wiersz;  usun_pozycje { ids }
//  - usun { id }                            → cennik, który nie jest w użyciu (z plikami części)
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { claudeJson, naBase64, type Dokument } from '../crm-oferta-pdf/ai.ts'

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const BUCKET = 'crm-dokumenty'
const CORS_H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const odp = (status: number, dane: unknown) => new Response(JSON.stringify(dane), { status, headers: { ...CORS_H, 'Content-Type': 'application/json; charset=utf-8' } })
const KATEGORIE = ['skrzydlo', 'oscieznica', 'okucie', 'opcja', 'drzwi_zewnetrzne', 'dostawka', 'model', 'info', 'inne'] as const
const POLA_POZYCJI = ['kategoria', 'symbol', 'okleina', 'kolor', 'dostepnosc', 'wariant', 'szerokosci', 'mur_od_mm', 'mur_do_mm', 'netto', 'brutto', 'strona', 'uwaga', 'do_sprawdzenia'] as const

let kluczWewnetrzny: string | null = null

type Czesc = { id: number; zrodlo_id: number; nr: number; opis: string; plik: string | null; tekst: string | null; strona_od: number | null; proby: number }
type Zrodlo = { id: number; producent: string; nazwa: string; edycja: string | null; rodzaj_drzwi: string | null; zastepuje_id: number | null; stan: string; plik: string | null }

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_H })
  if (req.method !== 'POST') return odp(405, { error: 'Tylko POST' })
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: 'crm' } })
  const kto = await autoryzuj(req, db)
  if (!kto) return odp(401, { error: 'Brak uprawnień (cenniki wgrywa superadmin)' })
  let b: Record<string, unknown>
  try { b = await req.json() } catch { return odp(400, { error: 'Oczekiwano JSON' }) }
  const akcja = String(b.akcja ?? '')
  try {
    if (akcja === 'krok') {
      wTle(petla(db))
      return odp(202, { ok: true })
    }
    if (kto.wew) return odp(403, { error: 'Ta akcja tylko z aplikacji' })

    if (akcja === 'wgraj') {
      const producent = tekst(b.producent, 80)
      const nazwa = tekst(b.nazwa, 160)
      const czesci = Array.isArray(b.czesci) ? b.czesci as Record<string, unknown>[] : []
      if (!producent || !nazwa) return odp(400, { error: 'Podaj producenta i nazwę cennika' })
      if (!czesci.length) return odp(400, { error: 'Plik nie ma żadnej strony / wiersza do odczytu' })
      if (czesci.length > 400) return odp(400, { error: 'Za duży plik (ponad 400 części) — podziel go' })
      const zastepuje = Number(b.zastepuje_id) || null
      let grupa: string | null = null
      if (zastepuje) {
        const { data: s } = await db.from('cennik_zrodla').select('id, producent, grupa, stan').eq('id', zastepuje).maybeSingle()
        if (!s || s.producent !== producent) return odp(400, { error: 'Zastępowany cennik jest innego producenta' })
        grupa = s.grupa
      }
      const { data: z, error } = await db.from('cennik_zrodla').insert({
        producent, nazwa, edycja: tekst(b.edycja, 60) || null, grupa: grupa ?? slug(nazwa), rodzaj_drzwi: rodzaj(b.rodzaj_drzwi),
        reguly: tekst(b.reguly, 12000) || null, zastepuje_id: zastepuje, plik: tekst(b.plik, 300) || null, plik_nazwa: tekst(b.plik_nazwa, 200) || null,
        stan: 'czyta', aktywny: false, utworzyl: kto.userId, postep: { czesci: czesci.length, start: new Date().toISOString() },
      }).select('id').single()
      if (error) throw new Error(error.message)
      const wiersze = czesci.map((c, i) => ({
        zrodlo_id: z.id, nr: i + 1, opis: tekst(c.opis, 120) || `część ${i + 1}`, plik: tekst(c.plik, 300) || null,
        tekst: typeof c.tekst === 'string' ? c.tekst.slice(0, 60000) : null, strona_od: Number(c.strona_od) || null,
      }))
      for (let i = 0; i < wiersze.length; i += 100) {
        const { error: e2 } = await db.from('cennik_import_czesci').insert(wiersze.slice(i, i + 100))
        if (e2) {
          await db.from('cennik_zrodla').delete().eq('id', z.id)
          throw new Error(e2.message)
        }
      }
      // od razu 3 równoległe odczyty (cron co minutę dokłada kolejne, razem najwyżej 6)
      wTle(Promise.all([petla(db), petla(db), petla(db)]))
      return odp(200, { ok: true, id: z.id })
    }

    const id = Number(b.id) || 0
    if (akcja === 'ponow') {
      const { data: z } = await db.from('cennik_zrodla').select('stan').eq('id', id).maybeSingle()
      if (!z) return odp(404, { error: 'Nie ma takiego cennika' })
      if (z.stan === 'gotowy' || z.stan === 'archiwum') return odp(400, { error: 'Cennik już zatwierdzony' })
      const { data: c } = await db.from('cennik_import_czesci').update({ stan: 'czeka', proby: 0, blad: null, updated_at: new Date().toISOString() })
        .eq('zrodlo_id', id).eq('stan', 'blad').select('id')
      if (!c?.length) return odp(400, { error: 'Nie ma części z błędem' })
      await db.from('cennik_zrodla').update({ stan: 'czyta' }).eq('id', id)
      wTle(Promise.all([petla(db), petla(db)]))
      return odp(200, { ok: true, czesci: c.length })
    }
    if (akcja === 'zatwierdz') {
      const { error } = await db.rpc('cennik_zatwierdz', { p_id: id })
      if (error) return odp(400, { error: error.message })
      return odp(200, { ok: true })
    }
    if (akcja === 'ustaw') {
      const { data: z } = await db.from('cennik_zrodla').select('stan').eq('id', id).maybeSingle()
      if (!z) return odp(404, { error: 'Nie ma takiego cennika' })
      const patch: Record<string, unknown> = {}
      if (b.nazwa !== undefined) { patch.nazwa = tekst(b.nazwa, 160); if (!patch.nazwa) return odp(400, { error: 'Nazwa nie może być pusta' }) }
      if (b.edycja !== undefined) patch.edycja = tekst(b.edycja, 60) || null
      if (b.rodzaj_drzwi !== undefined) patch.rodzaj_drzwi = rodzaj(b.rodzaj_drzwi)
      if (b.reguly !== undefined) patch.reguly = tekst(b.reguly, 12000) || null
      if (b.stan !== undefined) {
        if (!['gotowy', 'archiwum'].includes(String(b.stan))) return odp(400, { error: 'Zły stan' })
        if (!['gotowy', 'archiwum'].includes(z.stan)) return odp(400, { error: 'Najpierw zatwierdź cennik' })
        patch.stan = b.stan
        if (b.stan === 'archiwum') patch.aktywny = false
      }
      if (!Object.keys(patch).length) return odp(400, { error: 'Nic do zmiany' })
      const { error } = await db.from('cennik_zrodla').update(patch).eq('id', id)
      if (error) throw new Error(error.message)
      return odp(200, { ok: true })
    }
    if (akcja === 'pozycja') {
      const zrodloId = Number(b.zrodlo_id) || 0
      const { data: z } = await db.from('cennik_zrodla').select('id, producent, stan').eq('id', zrodloId).maybeSingle()
      if (!z) return odp(404, { error: 'Nie ma takiego cennika' })
      if (z.stan === 'czyta') return odp(409, { error: 'Cennik jeszcze się czyta — poczekaj do końca' })
      const pola = pozycjaZ(b.pola as Record<string, unknown> | undefined)
      if (b.id) {
        const { data, error } = await db.from('cennik_pozycje').update(pola).eq('id', Number(b.id)).eq('zrodlo_id', zrodloId).select('*').single()
        if (error) throw new Error(error.message)
        return odp(200, { ok: true, pozycja: data })
      }
      if (!pola.symbol || !pola.kategoria) return odp(400, { error: 'Nowy wiersz musi mieć kategorię i symbol' })
      const { data, error } = await db.from('cennik_pozycje').insert({ ...pola, zrodlo_id: zrodloId, producent: z.producent, atrybuty: { recznie: true } }).select('*').single()
      if (error) throw new Error(error.message)
      return odp(200, { ok: true, pozycja: data })
    }
    if (akcja === 'usun_pozycje') {
      const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Boolean)
      if (!ids.length) return odp(400, { error: 'Brak wierszy' })
      const { error } = await db.from('cennik_pozycje').delete().in('id', ids)
      if (error) throw new Error(error.message)
      return odp(200, { ok: true })
    }
    if (akcja === 'usun') {
      const { data: z } = await db.from('cennik_zrodla').select('id, stan, plik').eq('id', id).maybeSingle()
      if (!z) return odp(404, { error: 'Nie ma takiego cennika' })
      if (z.stan === 'gotowy') return odp(400, { error: 'Cennik jest w użyciu — najpierw go wyłącz' })
      const { data: zast } = await db.from('cennik_zrodla').select('id').eq('zastepuje_id', id).limit(1)
      const { data: cz } = await db.from('cennik_import_czesci').select('plik').eq('zrodlo_id', id)
      const pliki = [z.plik, ...(cz ?? []).map((c) => c.plik)].filter((p): p is string => !!p && p.startsWith('cenniki/'))
      for (let i = 0; i < pliki.length; i += 100) await db.storage.from(BUCKET).remove(pliki.slice(i, i + 100))
      if (zast?.length) await db.from('cennik_zrodla').update({ zastepuje_id: null }).eq('zastepuje_id', id)
      const { error } = await db.from('cennik_zrodla').delete().eq('id', id)
      if (error) throw new Error(error.message)
      return odp(200, { ok: true })
    }
    return odp(400, { error: 'Nieznana akcja' })
  } catch (e) {
    return odp(500, { error: e instanceof Error ? e.message : String(e) })
  }
})

// --------------------------------------------------------------------------------------------
function wTle(p: Promise<unknown>) {
  const z = p.catch((e) => console.error('crm-cennik:', e))
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(z)
}

async function autoryzuj(req: Request, db: SupabaseClient): Promise<{ userId: string | null; wew: boolean } | null> {
  const wew = req.headers.get('x-internal-key')
  if (wew) {
    if (!kluczWewnetrzny) {
      const { data } = await db.rpc('klucz_wewnetrzny')
      kluczWewnetrzny = typeof data === 'string' ? data : null
    }
    if (kluczWewnetrzny && wew === kluczWewnetrzny) return { userId: null, wew: true }
  }
  const auth = req.headers.get('Authorization')
  if (auth?.startsWith('Bearer ')) {
    const jakoUzytkownik = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY') ?? '', { global: { headers: { Authorization: auth } } })
    const { data: u } = await jakoUzytkownik.auth.getUser(auth.slice(7))
    if (!u?.user) return null
    const { data: sa } = await jakoUzytkownik.rpc('current_user_is_superadmin')
    return sa === true ? { userId: u.user.id, wew: false } : null
  }
  return null
}

const tekst = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)
const rodzaj = (v: unknown) => (v === 'wewnetrzne' || v === 'zewnetrzne' ? v : null)
const slug = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'cennik'
const zaokr = (n: number) => Math.round(n * 100) / 100

function pozycjaZ(p: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of POLA_POZYCJI) {
    if (!p || !(k in p)) continue
    const v = p[k]
    if (k === 'kategoria') out[k] = (KATEGORIE as readonly string[]).includes(String(v)) ? v : 'inne'
    else if (k === 'do_sprawdzenia') out[k] = v === true
    else if (k === 'netto' || k === 'brutto') out[k] = v === '' || v == null || !Number.isFinite(Number(v)) ? null : zaokr(Number(v))
    else if (k === 'mur_od_mm' || k === 'mur_do_mm' || k === 'strona') out[k] = Number(v) > 0 ? Math.round(Number(v)) : null
    else if (k === 'symbol') out[k] = tekst(v, 200)
    else out[k] = tekst(v, 500) || null
  }
  return out
}

// --------------------------------------------------------------------------------------------
// Odczyt części: jedna pętla bierze kolejne części, dopóki nie minie ~2,5 min (część zaczęta później i tak się dokończy).
async function petla(db: SupabaseClient) {
  const start = Date.now()
  await sprzatnijPorzucone(db)
  while (Date.now() - start < 150_000) {
    const { data, error } = await db.rpc('cennik_czesc_pobierz')
    if (error) { console.error('cennik_czesc_pobierz:', error.message); return }
    const c = (data as Czesc[] | null)?.[0]
    if (!c) return
    await czytajCzesc(db, c)
    await domknij(db, c.zrodlo_id)
  }
}

/** Część „czyta” bez odpowiedzi > 8 min po 3 próbach = błąd (funkcja padła); źródło bez czekających części → podgląd. */
async function sprzatnijPorzucone(db: SupabaseClient) {
  const granica = new Date(Date.now() - 8 * 60_000).toISOString()
  const { data } = await db.from('cennik_import_czesci').update({ stan: 'blad', blad: 'Odczyt przerwany (limit czasu) — spróbuj ponownie', updated_at: new Date().toISOString() })
    .eq('stan', 'czyta').lt('od', granica).gte('proby', 3).select('zrodlo_id')
  for (const z of new Set((data ?? []).map((x) => x.zrodlo_id as number))) await domknij(db, z)
}

async function domknij(db: SupabaseClient, zrodloId: number) {
  const { data: cz } = await db.from('cennik_import_czesci').select('stan, pozycji, koszt_usd, opis, blad').eq('zrodlo_id', zrodloId)
  const lista = cz ?? []
  const koszt = zaokr(lista.reduce((s, c) => s + (Number(c.koszt_usd) || 0), 0) * 100) / 100
  const gotowe = lista.filter((c) => c.stan === 'gotowe').length
  const bledy = lista.filter((c) => c.stan === 'blad')
  const postep = {
    czesci: lista.length, gotowe, bledy: bledy.length,
    bledne: bledy.slice(0, 20).map((c) => `${c.opis}: ${String(c.blad ?? '').slice(0, 160)}`),
    pozycji: lista.reduce((s, c) => s + (Number(c.pozycji) || 0), 0),
  }
  const trwa = lista.some((c) => c.stan === 'czeka' || c.stan === 'czyta')
  const { data: z } = await db.from('cennik_zrodla').select('stan, postep').eq('id', zrodloId).maybeSingle()
  if (!z) return
  const patch: Record<string, unknown> = { postep: { ...(z.postep ?? {}), ...postep, ...(trwa ? {} : { koniec: new Date().toISOString() }) }, koszt_ai_usd: koszt }
  if (!trwa && z.stan === 'czyta') patch.stan = postep.pozycji > 0 ? 'do_zatwierdzenia' : 'blad'
  await db.from('cennik_zrodla').update(patch).eq('id', zrodloId)
}

const SCHEMA = {
  type: 'object',
  properties: {
    wiersze: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kategoria: { type: 'string', enum: [...KATEGORIE] },
          symbol: { type: 'string', description: 'Model / symbol / nazwa produktu tak jak w cenniku (np. „VERONA 02”, „ORS3-90”, „ESTRA 1-6, 11”, „Klamka Orlando”, „Podcięcie wentylacyjne”)' },
          okleina: { type: 'string', description: 'Okleina / materiał / linia (np. „TOP Decor”, „PRO Line”, „CPL”); pusty, gdy nie dotyczy' },
          kolor: { type: 'string', description: 'Kolor / wykończenie; pusty, gdy nie dotyczy' },
          dostepnosc: { type: 'string', description: '„od ręki” / „na zamówienie” albo system/klasa drzwi zewnętrznych (np. „Disting”, „STA Normal”, „Guard RC2”), kolekcja dla wiersza „model”; pusty, gdy nie dotyczy' },
          wariant: { type: 'string', description: 'Wariant wpływający na cenę: zamek (klucz / WC / wkładka), szerokość opaski, wysokość, przylgowe/bezprzylgowe, element kompletu (klamka / szyld klucz / szyld WC) itp.; pusty, gdy nie dotyczy' },
          szerokosci: { type: 'string', description: 'Szerokości / rozmiary, których dotyczy cena (np. „60–90”, „100”, „90E”); pusty, gdy wszystkie' },
          mur_od_mm: { type: 'integer', description: 'Ościeżnica regulowana: dolna granica muru w mm; 0 gdy nie dotyczy' },
          mur_do_mm: { type: 'integer', description: 'Ościeżnica regulowana: górna granica muru w mm; 0 gdy nie dotyczy' },
          netto: { type: 'number', description: 'Cena netto w zł przepisana z pliku; 0 gdy plik podaje tylko brutto albo cena jest procentowa' },
          brutto: { type: 'number', description: 'Cena brutto w zł przepisana z pliku; 0 gdy plik podaje tylko netto' },
          strona: { type: 'integer', description: 'Strona w TEJ części pliku (1, 2…), z której jest wiersz; 0 dla Excela' },
          uwaga: { type: 'string', description: 'Krótko: dopłata procentowa („+30% ceny ościeżnicy”), ograniczenie („tylko Disting 90E”), komplet okuć w cenie, niejasność; pusty, gdy nic' },
          do_sprawdzenia: { type: 'boolean', description: 'true, gdy cena albo opis są nieczytelne / niepewne (wtedy w uwadze napisz, co sprawdzić)' },
        },
        required: ['kategoria', 'symbol', 'okleina', 'kolor', 'dostepnosc', 'wariant', 'szerokosci', 'mur_od_mm', 'mur_do_mm', 'netto', 'brutto', 'strona', 'uwaga', 'do_sprawdzenia'],
        additionalProperties: false,
      },
    },
    uwagi: { type: 'string', description: 'Czego w tej części nie dało się przepisać (np. „str. 2: tabela ucięta”); pusty, gdy wszystko' },
  },
  required: ['wiersze', 'uwagi'],
  additionalProperties: false,
} as const
type Wiersz = { kategoria: string; symbol: string; okleina: string; kolor: string; dostepnosc: string; wariant: string; szerokosci: string
  mur_od_mm: number; mur_do_mm: number; netto: number; brutto: number; strona: number; uwaga: string; do_sprawdzenia: boolean }
type Odp = { wiersze: Wiersz[]; uwagi: string }

async function czytajCzesc(db: SupabaseClient, c: Czesc) {
  const teraz = () => new Date().toISOString()
  try {
    const { data: zd } = await db.from('cennik_zrodla').select('id, producent, nazwa, edycja, rodzaj_drzwi, zastepuje_id, stan, plik').eq('id', c.zrodlo_id).single()
    const z = zd as Zrodlo
    // przykłady wierszy z edycji, którą nowa zastępuje — to samo nazewnictwo = porównanie cen w podglądzie działa
    let przyklady = ''
    if (z.zastepuje_id) {
      const { data: p } = await db.from('cennik_pozycje').select('kategoria, symbol, okleina, kolor, dostepnosc, wariant, szerokosci, mur_od_mm, mur_do_mm, netto')
        .eq('zrodlo_id', z.zastepuje_id).order('id').limit(600)
      const w = (p ?? []).filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 40)) === 0).slice(0, 40)
      if (w.length) przyklady = '\n\nTAK WYGLĄDAJĄ WIERSZE POPRZEDNIEJ EDYCJI tego cennika — trzymaj się tego samego nazewnictwa i podziału pól:\n'
        + w.map((x) => JSON.stringify(Object.fromEntries(Object.entries(x).filter(([, v]) => v !== null && v !== '')))).join('\n')
    }
    const dokumenty: Dokument[] = []
    let wejscie = ''
    if (c.plik) {
      const { data: f, error } = await db.storage.from(BUCKET).download(c.plik)
      if (error || !f) throw new Error(`Nie pobrano części pliku: ${error?.message ?? 'brak pliku'}`)
      const ext = c.plik.split('.').pop()?.toLowerCase()
      const typ: Dokument['typ'] = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
      dokumenty.push({ typ, base64: naBase64(new Uint8Array(await f.arrayBuffer())), nazwa: `${z.nazwa} — ${c.opis}` })
      wejscie = `Część pliku: ${c.opis}${c.strona_od ? ` (pierwsza strona tej części to strona ${c.strona_od} całego pliku)` : ''}. Przepisz wszystkie ceny z załączonych stron.`
    } else {
      wejscie = `Część arkusza Excel (${c.opis}) jako CSV — przepisz wszystkie ceny:\n\n${c.tekst ?? ''}`
    }
    const system = `Przepisujesz cennik producenta drzwi ${z.producent} („${z.nazwa}”${z.edycja ? `, edycja ${z.edycja}` : ''}`
      + `${z.rodzaj_drzwi ? `, drzwi ${z.rodzaj_drzwi === 'wewnetrzne' ? 'wewnętrzne' : 'zewnętrzne'}` : ''}) na wiersze tabeli. Odpowiadasz wyłącznie JSON-em wg schematu. ZASADY: `
      + '(1) jeden wiersz = jedna cena; tabela z kolumnami (okleiny, kolory, systemy, rozmiary, warianty) → osobny wiersz dla każdej komórki z ceną; '
      + '(2) ceny PRZEPISUJESZ dokładnie, niczego nie liczysz ani nie zaokrąglasz; netto i brutto tylko te, które stoją w pliku (drugą policzy program); kolumna bez opisu netto/brutto — wpisz do netto, do_sprawdzenia = true i napisz w uwadze; '
      + '(3) kategoria: skrzydlo = skrzydło drzwi wewnętrznych; oscieznica = ościeżnica (regulowana: zakres muru w mm w mur_od_mm/mur_do_mm, cm przelicz ×10); okucie = klamki, szyldy, rozety, wkładki, komplety okuć; '
      + 'opcja = dopłaty i akcesoria (podcięcie, wypełnienie, osłonki, listwy, dopłaty za rozmiar); drzwi_zewnetrzne = drzwi zewnętrzne (cena kompletu: model × system × rozmiar); dostawka = doświetla / dostawki boczne i górne; '
      + 'model = przypisanie modelu do kolekcji / grupy cenowej BEZ ceny (kolekcja w polu dostepnosc); info = ważna informacja cenowa bez ceny (np. „komplet okuć w cenie drzwi”); inne = reszta z ceną; '
      + '(4) dopłata procentowa: netto 0, brutto 0, w uwadze stawka (np. „+30% ceny ościeżnicy”); '
      + '(5) symbol modelu zapisuj tak jak w cenniku, także zakresy („ESTRA 1-6, 11”) — nie rozbijaj ich; '
      + '(6) pomijasz okładkę, zdjęcia bez cen, teksty reklamowe, spisy treści, dane kontaktowe; ograniczenia i przypisy przy cenach wpisz w uwagę wiersza; '
      + '(7) nieczytelna cena albo niepewny odczyt → do_sprawdzenia = true i uwaga, co sprawdzić; nie zgaduj; '
      + '(8) strona = numer strony w TEJ części (1, 2…), dla Excela 0.'
      + przyklady
    const r = await claudeJson<Odp>(system, wejscie, SCHEMA, 'low', 'cennik-import', dokumenty)
    const wiersze = (r.dane.wiersze ?? []).filter((w) => String(w.symbol ?? '').trim()).map((w) => {
      let netto = Number(w.netto) > 0 ? zaokr(Number(w.netto)) : null
      let brutto = Number(w.brutto) > 0 ? zaokr(Number(w.brutto)) : null
      if (netto == null && brutto != null) netto = zaokr(brutto / 1.23)
      if (brutto == null && netto != null) brutto = zaokr(netto * 1.23)
      const kategoria = (KATEGORIE as readonly string[]).includes(w.kategoria) ? w.kategoria : 'inne'
      return {
        zrodlo_id: c.zrodlo_id, producent: z.producent, kategoria, symbol: tekst(w.symbol, 200),
        okleina: tekst(w.okleina, 200) || null, kolor: tekst(w.kolor, 200) || null, dostepnosc: tekst(w.dostepnosc, 200) || null,
        wariant: tekst(w.wariant, 300) || null, szerokosci: tekst(w.szerokosci, 100) || null,
        mur_od_mm: Number(w.mur_od_mm) > 0 ? Math.round(Number(w.mur_od_mm)) : null, mur_do_mm: Number(w.mur_do_mm) > 0 ? Math.round(Number(w.mur_do_mm)) : null,
        netto, brutto, strona: c.strona_od && Number(w.strona) > 0 ? c.strona_od + Number(w.strona) - 1 : (c.strona_od ?? null),
        uwaga: tekst(w.uwaga, 500) || null, do_sprawdzenia: w.do_sprawdzenia === true, atrybuty: { czesc: c.nr },
      }
    })
    // ponowny odczyt części: najpierw wiersze z poprzedniej próby
    await db.from('cennik_pozycje').delete().eq('zrodlo_id', c.zrodlo_id).eq('atrybuty->>czesc', String(c.nr))
    for (let i = 0; i < wiersze.length; i += 500) {
      const { error } = await db.from('cennik_pozycje').insert(wiersze.slice(i, i + 500))
      if (error) throw new Error(`Zapis wierszy: ${error.message}`)
    }
    const uw = tekst(r.dane.uwagi, 500)
    await db.from('cennik_import_czesci').update({ stan: 'gotowe', pozycji: wiersze.length, blad: uw ? `Uwaga AI: ${uw}` : null, koszt_usd: zaokr(r.koszt_usd * 10000) / 10000, updated_at: teraz() }).eq('id', c.id)
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500)
    console.error(`crm-cennik część ${c.zrodlo_id}/${c.nr}:`, msg)
    await db.from('cennik_import_czesci').update({ stan: c.proby >= 3 ? 'blad' : 'czeka', blad: msg, updated_at: teraz() }).eq('id', c.id)
  }
}
