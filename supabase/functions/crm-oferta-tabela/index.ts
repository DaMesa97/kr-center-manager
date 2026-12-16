// crm-oferta-tabela: NOWE LICZENIE OFERT (04.12.2026), rodzaje „Konfiguracja PDF” (liczenie.tryb 'pdf') i „Cennik (rozpiska)”
// ('cennik': rozpiska.ts → elementy bez cen → ceny z crm.cennik_pozycje KR Center / DRE, brak = pytanie). Działa obok crm-oferta-pdf,
// Rodzaj „Sklep (rozpiska)” ('sklep'): dobór i koszyk w osobnej funkcji crm-oferta-sklep (sklepFn): rozpiska → produkty sklepu z opcjami
// (silnik ../crm-oferta) → tabela z cenami sklepu (brutto/1,23), dostawa kurierem; przy 'generuj' koszyk z linkiem + kupon PD- za rabat %,
// pozycje spoza sklepu jako Dopłata #48122. CRM_BEZ_LINKU=1 wyłącza tworzenie koszyka.
// Działa obok crm-oferta-pdf, niczego w nim nie zmienia: oferta nowego przepływu ma crm.oferty.liczenie (jsonb) i nigdy nie dostaje statusu 'przelicz'.
//
// Wejścia (POST JSON, JWT użytkownika z dostępem do CRM albo x-internal-key):
//   { akcja: 'odczytaj', oferta_id } – AI przepisuje konfigurację (pliki + tekst) → tabela pozycji (+ sklep, + cennik dla pozycji bez ceny),
//                                      stawka VAT i rabat z pliku → liczenie.stan = 'tabela'. Bez PDF-a. W tle (odpowiedź od razu).
//   { akcja: 'generuj', oferta_id }  – z tabeli (po odpowiedziach na pytania) → PDF + mail → status 'do_sprawdzenia', liczenie.stan = 'gotowa'.
//                                      Odmawia (400), gdy są otwarte pytania (logika.ts — ta sama, którą liczy ekran). W tle.
//   { akcja: 'zmiana', oferta_id, tekst } – Etap 2: wiadomość handlowca → propozycje zmian (było → będzie) w liczenie.zmiana;
//                                      cena: z wiadomości / jak inna pozycja / z cennika / brak = pytanie. Stosuje ekran (zastosujZmiany).
// Edycję tabeli (ceny, ilości, VAT, rabat, zakres) robi aplikacja wprost w crm.oferty (RLS oferty_crm_all).
// Moduły wspólne z crm-oferta-pdf (../crm-oferta-pdf/*.ts) — przy deployu wysyłane pełnymi ścieżkami, jak crm-szkic.

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { claudeJson, naBase64, type Zuzycie, type Dokument } from '../crm-oferta-pdf/ai.ts'
import { stylHandlowca, stylDoZapisu } from '../crm-oferta-pdf/styl.ts'
import { normalizujPozycje, sprawdzSume, fmt, type Pozycja, type Usluga } from '../crm-oferta-pdf/vat.ts'
import { generujPdf, type DaneOferty, type Czcionki } from '../crm-oferta-pdf/pdf.ts'
import { wycenaZCennika, producentZCennikiem, producenciZCennikiem, type OpcjeCennika } from '../crm-oferta-pdf/cennik.ts'
import { pozycjeZeSklepu } from '../crm-oferta-pdf/sklep.ts'
import { SCHEMA_ODCZYT, SCHEMA_MAIL, promptOdczytu, promptMailaOficjalnego, HANDLOWIEC, type Odczyt, type Mail } from '../crm-oferta-pdf/prompty.ts'
import { bezCeny, doPdf, liczenieZ, opisSum, przeliczPozycje, pytania, zakresZdanie, type Liczenie, type PozycjaT, type UslugaT,
  type Propozycja, type PropozycjaUslugi, type Zmiana, dobierzZdjecia, podpisZdjecia, producenciZdjec, type ZdjecieModelu,
  pozycjeZRozpiski, type RodzajDrzwi, rozdzielWejscie, type Wejscie } from './logika.ts'
import { SCHEMA_ROZPISKA, promptRozpiski, type Rozpiska } from './rozpiska.ts'
// rodzaj „Sklep”: dobór i koszyk liczy osobna funkcja crm-oferta-sklep (silnik ../crm-oferta się tu nie mieścił) — wołana przez sklepFn
const VAT_SKLEPU = 1.23
/** Dostawa kurierem z oferty sklepowej (jak crm-oferta: poza koszykiem, kwota brutto). */
const KURIER_BRUTTO = Number(Deno.env.get('CRM_KOSZT_KURIERA') ?? '300')
type WynikKoszykaOferty = {
  link: string | null; wazny_do: Date | null; zgodny: boolean | null; suma_koszyka: number | null
  kupon: { kod: string; procent: number; kwota: number } | null; sprawdz: string[]
}
type DoborSklepu =
  | { ok: true; streszczenie: string; dostawa: 'kurier' | 'odbior_osobisty' | 'nie_podano'; brakuje: string[]; pozycje: PozycjaT[]; doplaty: PozycjaT[]
      uwagi: string[]; domyslne: string[]; poza_wycena: string; rabat_procent: number
      /** 16.12: kwota dostawy (brutto) podana przez handlowca jako dopłata — idzie do usługi „Dostawa kurierem” zamiast domyślnej */
      dostawa_brutto?: number | null }
  | { ok: false; powod: string; pytania: string[]; streszczenie: string }

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined

const JSON_H = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
const CORS_H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const odp = (status: number, dane: unknown) => new Response(JSON.stringify(dane), { status, headers: JSON_H })
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const BUCKET = 'crm-dokumenty'
/** jak crm-oferta: CRM_BEZ_LINKU=1 wyłącza tworzenie koszyków w sklepie (rodzaj „Sklep”) */
const BEZ_LINKU = Deno.env.get('CRM_BEZ_LINKU') === '1'
const ZNACZNIK_LINKU = '[LINK_DO_KOSZYKA]'
const POPPINS = 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/poppins/'
const CZCIONKI: Record<keyof Czcionki, { sciezka: string; url: string }> = {
  light: { sciezka: 'szablon/Poppins-Light.ttf', url: POPPINS + 'Poppins-Light.ttf' },
  regular: { sciezka: 'szablon/Poppins-Regular.ttf', url: POPPINS + 'Poppins-Regular.ttf' },
  medium: { sciezka: 'szablon/Poppins-Medium.ttf', url: POPPINS + 'Poppins-Medium.ttf' },
  semibold: { sciezka: 'szablon/Poppins-SemiBold.ttf', url: POPPINS + 'Poppins-SemiBold.ttf' },
}
const dataPL = (d: Date) => d.toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric' })
let kluczWewnetrzny: string | null = null
let czcionkiCache: Czcionki | null = null

type Oferta = {
  id: string; lead_id: string | null; wersja: number; status: string; rodzaj: string; numer: string | null; producent: string | null
  konfiguracja_plik: string | null; konfiguracja_pliki: string[] | null; konfiguracja_tekst: string | null; sklep_tekst: string | null
  pozycje: PozycjaT[] | null; uslugi: UslugaT[] | null; zakres: string | null
  z_montazem: boolean | null; lokal_mieszkalny: boolean | null; rodzaj_lokalu: string | null; powierzchnia_m2: number | null
  handlowiec: string | null; mail_do: string | null; mail_temat: string | null; mail_tresc: string | null; streszczenie: string | null
  koszt_ai_usd: number | null; liczenie: unknown; liczenie_od: string | null
  /** rodzaj „Sklep”: kupon PD-… koszyka tej oferty (stary niewykorzystany kasujemy przy nowym PDF, dopóki oferta nie poszła) */
  kupon?: string | null; wyslano_at?: string | null
}

// rozszerzenie odczytu o rabat z pliku (reszta schematu i zasad jak w crm-oferta-pdf)
const SCHEMA_ODCZYT_T = {
  ...SCHEMA_ODCZYT,
  properties: {
    ...SCHEMA_ODCZYT.properties,
    rabat_w_pliku: {
      type: 'object',
      description: 'Rabat widoczny w pliku. procent 0 = plik nie pokazuje rabatu.',
      properties: {
        procent: { type: 'number', description: 'Procent rabatu z pliku, np. 10; 0 gdy brak albo gdy rabat jest tylko kwotowy' },
        ceny_po_rabacie: { type: 'boolean', description: 'true = ceny pozycji w pliku są JUŻ po rabacie (przepisane tak, jak są); false = rabat jest osobną linią albo na sumie' },
      },
      required: ['procent', 'ceny_po_rabacie'],
      additionalProperties: false,
    },
  },
  required: [...SCHEMA_ODCZYT.required, 'rabat_w_pliku'],
} as const
type OdczytT = Odczyt & { rabat_w_pliku?: { procent: number; ceny_po_rabacie: boolean } }
const ZASADA_RABATU = ' (7) RABAT (nowe liczenie): gdy ceny pozycji w pliku są już po rabacie — przepisz je tak, jak są, a procent podaj w rabat_w_pliku '
  + '(ceny_po_rabacie = true). Gdy rabat procentowy jest OSOBNĄ linią albo liczony od sumy — NIE przepisuj go jako pozycji, przepisz ceny przed rabatem, '
  + 'a procent podaj w rabat_w_pliku (ceny_po_rabacie = false). Rabat kwotowy (bez procentu) przepisz jako pozycję z ujemną ceną.'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_H })
  if (req.method !== 'POST') return odp(405, { error: 'Tylko POST' })
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: 'crm' } })
  const kto = await autoryzuj(req, db)
  if (!kto) return odp(401, { error: 'Brak uprawnień' })
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return odp(400, { error: 'Oczekiwano JSON' }) }
  const akcja = String(body.akcja ?? '')
  const id = String(body.oferta_id ?? '')
  if (!id) return odp(400, { error: 'Brak oferta_id' })
  const userId = kto.userId
  try {
    const { data: o, error } = await db.from('oferty').select('*').eq('id', id).maybeSingle()
    if (error) throw new Error(error.message)
    if (!o) return odp(404, { error: 'Nie ma takiej oferty' })
    const oferta = o as Oferta
    if (!oferta.liczenie) return odp(400, { error: 'To oferta starego przepływu (crm-oferta-pdf), nie nowego liczenia' })
    const l = liczenieZ(oferta.liczenie)
    const zajeta = oferta.liczenie_od && Date.now() - new Date(oferta.liczenie_od).getTime() < 5 * 60_000

    if (akcja === 'odczytaj') {
      if (zajeta) return odp(409, { error: 'Oferta właśnie się liczy — poczekaj chwilę' })
      if (['wyslana', 'zaakceptowana', 'odrzucona'].includes(oferta.status)) return odp(400, { error: 'Oferta już wysłana — zrób nową wersję' })
      // 06.12: handlowiec wybrał cennik (przy nowej ofercie albo „Cennik:” w tabeli) — zapamiętany w liczeniu, działa też przy zmianach
      if ('zrodla' in body) l.zrodla = zrodlaZBody(body.zrodla)
      // 16.12: tekst handlowca osobno od maili / rozmów klienta (dopłaty i rabat tylko z tekstu handlowca)
      if ('wejscie' in body) l.wejscie = wejscieZBody(body.wejscie)
      await db.from('oferty').update({ liczenie_od: new Date().toISOString(), liczenie: { ...l, stan: 'czyta', blad: null } }).eq('id', id)
      wTle(odczytaj(db, oferta, l, userId))
      return odp(202, { ok: true, oferta_id: id, stan: 'czyta' })
    }
    if (akcja === 'generuj') {
      if (zajeta) return odp(409, { error: 'Oferta właśnie się liczy — poczekaj chwilę' })
      if (['wyslana', 'zaakceptowana', 'odrzucona'].includes(oferta.status)) return odp(400, { error: 'Oferta już wysłana — zrób nową wersję' })
      const dane = daneT(oferta)
      const u = await ustawienia(db)
      const otwarte = pytania(dane, l, limityZ(u))
      if (otwarte.length) return odp(400, { error: `Najpierw odpowiedz na pytania: ${otwarte.map((p) => p.tekst).join('; ')}`, pytania: otwarte })
      if (!dane.pozycje.length) return odp(400, { error: 'Tabela nie ma pozycji' })
      await db.from('oferty').update({ liczenie_od: new Date().toISOString(), liczenie: { ...l, stan: 'generuje', blad: null } }).eq('id', id)
      wTle(generuj(db, oferta, l, u, userId))
      return odp(202, { ok: true, oferta_id: id, stan: 'generuje' })
    }
    if (akcja === 'zmiana') {
      const tekst = String(body.tekst ?? '').trim().slice(0, 4000)
      if (tekst.length < 3) return odp(400, { error: 'Napisz, co zmienić' })
      if (l.stan !== 'tabela') return odp(400, { error: 'Zmiany wiadomością robi się w kroku „Tabela i pytania”' })
      if (l.zmiana?.stan === 'liczy' && l.zmiana.od && Date.now() - new Date(l.zmiana.od).getTime() < 5 * 60_000) return odp(409, { error: 'Poprzednia zmiana jeszcze się liczy' })
      const z: Zmiana = { tekst, stan: 'liczy', blad: null, od: new Date().toISOString(), propozycje: [], uslugi: [], rabat: null, niezrozumiane: [], uwagi: [] }
      await db.from('oferty').update({ liczenie: { ...l, zmiana: z } }).eq('id', id)
      wTle(policzZmiane(db, oferta, l, tekst, userId))
      return odp(202, { ok: true, oferta_id: id, stan: 'liczy' })
    }
    return odp(400, { error: 'Nieznana akcja' })
  } catch (e) {
    return odp(500, { error: e instanceof Error ? e.message : String(e) })
  }
})

function wTle(p: Promise<unknown>) {
  const z = p.catch((e) => console.error('crm-oferta-tabela:', e))
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(z)
}

// --------------------------------------------------------------------------------------------
async function autoryzuj(req: Request, db: SupabaseClient): Promise<{ userId: string | null } | null> {
  const wew = req.headers.get('x-internal-key')
  if (wew) {
    if (!kluczWewnetrzny) {
      const { data } = await db.rpc('klucz_wewnetrzny')
      kluczWewnetrzny = typeof data === 'string' ? data : null
    }
    if (kluczWewnetrzny && wew === kluczWewnetrzny) return { userId: null }
  }
  const auth = req.headers.get('Authorization')
  if (auth?.startsWith('Bearer ')) {
    const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    const jakoUzytkownik = createClient(SUPABASE_URL, anon, { global: { headers: { Authorization: auth } } })
    const { data: u } = await jakoUzytkownik.auth.getUser(auth.slice(7))
    if (!u?.user) return null
    const { data: ma } = await jakoUzytkownik.rpc('current_user_has_crm')
    return ma === true ? { userId: u.user.id } : null
  }
  return null
}

/** Wywołanie crm-oferta-sklep (x-internal-key). Odpowiedź strumieniem: spacje podtrzymujące połączenie, na końcu JSON. */
async function sklepFn<T>(db: SupabaseClient, akcja: 'dobierz' | 'koszyk', dane: Record<string, unknown>, zuzycie: Zuzycie[]): Promise<T> {
  if (!kluczWewnetrzny) {
    const { data } = await db.rpc('klucz_wewnetrzny')
    kluczWewnetrzny = typeof data === 'string' ? data : null
  }
  if (!kluczWewnetrzny) throw new Error('Brak klucza wewnętrznego CRM — nie da się wywołać crm-oferta-sklep')
  const r = await fetch(`${SUPABASE_URL}/functions/v1/crm-oferta-sklep`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-internal-key': kluczWewnetrzny }, body: JSON.stringify({ akcja, ...dane }),
  })
  const t = await r.text()
  let j: Record<string, unknown>
  try { j = JSON.parse(t) } catch { throw new Error(`crm-oferta-sklep (${akcja}) ${r.status}: ${t.trim().slice(0, 300)}`) }
  if (Array.isArray(j.zuzycie)) zuzycie.push(...(j.zuzycie as Zuzycie[]))
  if (!r.ok || j.error) throw new Error(`Sklep (${akcja}): ${String(j.error ?? r.status)}`)
  return j as T
}

const daneT = (o: Oferta) => ({
  pozycje: (Array.isArray(o.pozycje) ? o.pozycje : []) as PozycjaT[],
  uslugi: (Array.isArray(o.uslugi) ? o.uslugi : []) as UslugaT[],
  z_montazem: o.z_montazem, lokal_mieszkalny: o.lokal_mieszkalny, rodzaj_lokalu: o.rodzaj_lokalu, powierzchnia_m2: o.powierzchnia_m2,
})
const limityZ = (u: Record<string, string | null>) => ({ mieszkanie: Number(u.vat_limit_mieszkanie_m2 ?? '150') || 150, dom: Number(u.vat_limit_dom_m2 ?? '300') || 300 })

/** „wg cennika KR Center: …, str. 14” — w nowym liczeniu bez wtrąceń o źródle (zostaje tylko „na zamówienie 4–6 tygodni”). */
function bezZrodla(opis: string): string {
  return opis.split(/;\s*/).map((c) => {
    if (!/^wg cennika /i.test(c)) return c
    const m = c.match(/·\s*(na zamówienie[^·]*)$/i)
    return m ? m[1].trim() : ''
  }).filter(Boolean).join('; ')
}

/** Nowe liczenie: cenniki producenta w użyciu (stan 'gotowy', też nieaktywne dla starego przepływu), zawężone do rodzaju drzwi;
 *  05.12: producenci z bazy (cenniki wgrywane w Ustawieniach), rodzaj po crm.cennik_zrodla.rodzaj_drzwi zamiast nazw grup KR.
 *  06.12: `zrodla` = cenniki wybrane przez handlowca (liczenie.zrodla) — wygrywają z rodzajem drzwi. */
const opcjeCennika = (rodzaj: RodzajDrzwi | null, producenci: string[], zrodla?: number[] | null): OpcjeCennika =>
  ({ wszystkieZrodla: true, zDre: true, rodzaj: rodzaj === 'wewnetrzne' || rodzaj === 'zewnetrzne' ? rodzaj : null, producenci, zrodla: zrodla ?? null })

/** 16.12: rozdział wejścia z ekranu (body.wejscie): tekst handlowca + opisy plików; śmieci → null (oferta liczona jak dotąd). */
const wejscieZBody = (x: unknown): Wejscie | null => {
  if (!x || typeof x !== 'object') return null
  const w = x as Record<string, unknown>
  const pliki = Array.isArray(w.pliki) ? w.pliki.slice(0, 10).map((p) => (typeof p === 'string' && p.trim() ? p.trim().slice(0, 300) : null)) : []
  return { handlowiec: String(w.handlowiec ?? '').slice(0, 20_000), ...(pliki.some(Boolean) ? { pliki } : {}) }
}

/** 06.12: wybór cennika z ekranu (body.zrodla) — dodatnie liczby całkowite, max 10; [] = program dobiera sam. */
const zrodlaZBody = (x: unknown): number[] | null => {
  const ids = (Array.isArray(x) ? x : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 10)
  return ids.length ? [...new Set(ids)] : null
}

// --------------------------------------------------------------------------------------------
async function odczytaj(db: SupabaseClient, o: Oferta, l0: Liczenie, userId: string | null) {
  const zuzycie: Zuzycie[] = []
  try {
    const { data: lead } = o.lead_id ? await db.from('leady').select('id, nazwa, podsumowanie, email, telefon, miejscowosc').eq('id', o.lead_id).maybeSingle() : { data: null }
    const l: Liczenie = { ...l0, uwagi: [], stan: 'tabela', blad: null, zmiana: null } // 16.12: stara zmiana odwołuje się do starych lp
    let producent = o.producent
    let streszczenie = ''
    let pozycje: PozycjaT[] = []

    // pliki z konfiguratora + wklejony tekst naraz (jak crm-oferta-pdf #160)
    const dokumenty: Dokument[] = []
    const czesci: string[] = []
    const cennikowa = l.tryb === 'cennik'
    const sklepowa = l.tryb === 'sklep'
    const plikCzego = cennikowa || sklepowa ? 'z rozpiską (skan / zdjęcie / PDF)' : 'z konfiguratora producenta'
    const pliki = [...new Set([...(o.konfiguracja_pliki ?? []), ...(o.konfiguracja_plik ? [o.konfiguracja_plik] : [])].filter(Boolean))]
    /** 16.12: opis pliku z ekranu (np. „załącznik maila klienta z 12.12 „Zamówienie””) albo null = plik od handlowca */
    const opisPliku = (i: number): string | null => l.wejscie?.pliki?.[i] ?? null
    let lacznie = 0
    for (const [i, sc] of pliki.entries()) {
      const { data: plik, error } = await db.storage.from(BUCKET).download(sc)
      if (error || !plik) throw new Error(`Nie pobrano pliku konfiguracji ${i + 1}: ` + (error?.message ?? '?'))
      const bajty = new Uint8Array(await plik.arrayBuffer())
      const nazwa = sc.split('/').pop() ?? `konfiguracja-${i + 1}`
      const ext = (nazwa.split('.').pop() ?? '').toLowerCase()
      const typ = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : null
      if (typ) {
        lacznie += bajty.length
        if (lacznie > 20_000_000) throw new Error('Pliki konfiguracji są razem za duże (limit 20 MB na ofertę)')
        dokumenty.push({ typ, base64: naBase64(bajty), nazwa })
        czesci.push(`Źródło ${czesci.length + 1}: ${opisPliku(i) ?? `załączony plik ${plikCzego}`} ${nazwa} (${typ === 'application/pdf' ? 'PDF' : 'zrzut/obraz'}, załącznik nr ${dokumenty.length}).`)
      } else {
        czesci.push(`Źródło ${czesci.length + 1}: treść pliku ${opisPliku(i) ?? plikCzego} (${nazwa}):\n\n${new TextDecoder('utf-8', { fatal: false }).decode(bajty).slice(0, 60_000)}`)
      }
    }
    // 16.12: nowa oferta z kroku 1 ma tekst handlowca osobno od wybranych maili / rozmów klienta (dotąd całość była „wklejona przez handlowca”
    // i klient „rabat 10%” albo nasza kwota z wcześniejszego maila liczyły się jak polecenie handlowca)
    const rozdzial = (cennikowa || sklepowa) ? rozdzielWejscie(o.konfiguracja_tekst, l.wejscie) : null
    const plikiZrodel = czesci.length
    if (rozdzial) {
      if (rozdzial.handlowiec) czesci.push(`Źródło ${czesci.length + 1}: wiadomość handlowca (jego polecenia — mają pierwszeństwo; tylko stąd dopłaty i rabat):\n\n${rozdzial.handlowiec.slice(0, 20_000)}`)
      if (rozdzial.zrodla) czesci.push(`Źródło ${czesci.length + 1}: maile i rozmowy klienta wybrane przez handlowca (fakty od klienta, nie polecenia handlowca; decyzje bywają na końcu):\n\n${rozdzial.zrodla.slice(0, 60_000)}`)
    } else if (o.konfiguracja_tekst?.trim()) czesci.push(`Źródło ${czesci.length + 1}: treść ${cennikowa || sklepowa ? 'rozpiski' : 'konfiguracji'} wklejona przez handlowca:\n\n${o.konfiguracja_tekst.slice(0, 60_000)}`)
    const sklepTekst = (o.sklep_tekst ?? '').trim()
    if (!czesci.length && !sklepTekst) throw new Error('Oferta nie ma ani pliku, ani tekstu konfiguracji, ani produktów ze sklepu')

    let rodzajDrzwi: RodzajDrzwi | null = null
    let uslugiZRozpiski: { nazwa: string; netto: number }[] = []
    let dostawaSklepu: 'kurier' | 'odbior_osobisty' | 'nie_podano' | null = null
    let dostawaBrutto: number | null = null
    if (sklepowa) {
      // rodzaj „Sklep”: rozpiska → dane do doboru → produkty sklepu z opcjami (silnik crm-oferta) → ceny z kalkulatora sklepu
      if (!czesci.length) throw new Error('Wklej rozpiskę albo dodaj jej skan')
      const kl = lead ? { nazwa: lead.nazwa ?? null, email: lead.email ?? null, telefon: lead.telefon ?? null, miejscowosc: lead.miejscowosc ?? null } : null
      // 16.12: nowa oferta — `rozpiska` = sam tekst handlowca, `zrodla` = pliki + maile / rozmowy klienta (pełne); stara — całość jako rozpiska
      const wejscie = rozdzial
        ? { rozpiska: rozdzial.handlowiec, zrodla: [...czesci.slice(0, plikiZrodel), rozdzial.zrodla ? `Maile i rozmowy klienta:\n\n${rozdzial.zrodla}` : ''].filter(Boolean).join('\n\n') }
        : { rozpiska: czesci.join('\n\n') }
      const d = await sklepFn<DoborSklepu>(db, 'dobierz', { ...wejscie, dokumenty, lead: kl }, zuzycie)
      streszczenie = d.streszczenie
      if (!d.ok) throw new Error(`Nie dobrano produktów ze sklepu: ${d.powod}${d.pytania.length ? ` Do ustalenia: ${d.pytania.join(' ')}` : ''}`)
      dostawaSklepu = d.dostawa
      dostawaBrutto = Number(d.dostawa_brutto) || null
      pozycje = [...d.pozycje, ...d.doplaty]
      l.uwagi.push(...d.uwagi, ...d.brakuje.map((b) => `Brakuje w rozpisce: ${b}`))
      if (d.domyslne.length) l.uwagi.push(...d.domyslne.map((x) => `Przyjęto domyślnie: ${x}`))
      if (d.poza_wycena) l.uwagi.push(`Poza wyceną: ${d.poza_wycena}`)
      const rb = Number(d.rabat_procent) || 0
      if (rb > 0 && rb <= 50) l.rabat = { ...l.rabat, procent: rb, na: 'towar' }
      // ceny sklepu są brutto z VAT 23%, oferta bez montażu
      l.vat = '23%'; l.vat_zrodlo = 'plik'
      l.zakres = { ...l.zakres, dostawa: dostawaSklepu !== 'odbior_osobisty' }
    } else if (czesci.length && cennikowa) {
      // rodzaj „Cennik”: rozpiska → elementy bez cen (ceny niżej z cennika producenta)
      const zrodloOpis = (czesci.length > 1 ? `Rozpiska jest w ${czesci.length} częściach (poniżej i w załącznikach) — to jedna rozpiska tego samego klienta.\n\n` : '')
        + czesci.join('\n\n')
      const pr = promptRozpiski(producent, zrodloOpis)
      const r = await claudeJson<Rozpiska>(pr.system, pr.user, SCHEMA_ROZPISKA, 'high', 'rozpiska', dokumenty)
      zuzycie.push(r.zuzycie)
      const rz = r.dane
      if (!rz.pozycje?.length) throw new Error('W rozpisce nie znaleziono żadnej pozycji')
      producent ||= rz.producent?.trim() || null
      streszczenie = rz.streszczenie
      rodzajDrzwi = rz.rodzaj_drzwi ?? null
      if (rz.vat === '8%' || rz.vat === '23%') { l.vat = rz.vat; l.vat_zrodlo = 'handlowiec' }
      pozycje = pozycjeZRozpiski(rz.pozycje, l.vat)
      uslugiZRozpiski = (rz.uslugi ?? []).filter((u) => u.nazwa?.trim() && Number(u.netto) > 0)
      l.uwagi.push(...(rz.uwagi ?? []))
    } else if (czesci.length) {
      const zrodloOpis = (czesci.length > 1 ? `Konfiguracji jest ${czesci.length} (źródła poniżej i w załącznikach). Przepisz pozycje ze wszystkich.\n\n` : '') + czesci.join('\n\n')
      const pr = promptOdczytu(producent, zrodloOpis)
      const r = await claudeJson<OdczytT>(pr.system + ZASADA_RABATU, pr.user, SCHEMA_ODCZYT_T, 'high', 'odczyt', dokumenty)
      zuzycie.push(r.zuzycie)
      const od = r.dane
      if (!od.pozycje?.length) throw new Error('W konfiguracji nie znaleziono żadnej pozycji')
      producent ||= od.producent?.trim() || null
      streszczenie = od.streszczenie
      const stawka = od.vat_w_pliku === '8%' ? 8 : od.vat_w_pliku === '23%' ? 23 : null
      const n = normalizujPozycje(od.pozycje, od.ceny_w_pliku, stawka)
      pozycje = n.pozycje.map((p) => ({ ...p, zrodlo: 'pdf' as const }))
      // „brak ceny w pliku, wpisz ręcznie” — w nowym liczeniu to pytanie w tabeli, nie uwaga
      l.uwagi.push(...n.uwagi.filter((x) => !/brak ceny w pliku/i.test(x)), ...(od.uwagi ?? []))
      const roznica = sprawdzSume(pozycje, Number(od.suma_netto) || 0, Number(od.suma_brutto) || 0, stawka)
      if (roznica) l.uwagi.unshift(roznica)
      if (od.waluta && !/pln|zł|zl/i.test(od.waluta)) l.uwagi.unshift(`Waluta w pliku: ${od.waluta}. Oferta zakłada PLN.`)
      if (stawka) { l.vat = stawka === 8 ? '8%' : '23%'; l.vat_zrodlo = 'plik' }
      const rb = od.rabat_w_pliku
      const proc = Number(rb?.procent) || 0
      if (proc > 0 && proc < 100) {
        if (rb?.ceny_po_rabacie) l.rabat = { ...l.rabat, z_pliku: proc }
        else l.rabat = { ...l.rabat, procent: proc, z_pliku: null }
      }
    }
    if (sklepTekst) {
      const sk = await pozycjeZeSklepu(db, sklepTekst, zuzycie)
      pozycje = [...pozycje, ...sk.pozycje.map((p) => ({ ...p, opis: p.opis === 'ze sklepu podrzwi.pl' ? '' : p.opis, zrodlo: 'sklep' as const }))]
      l.uwagi.push(...sk.uwagi)
      if (sk.pozycje.length && !streszczenie) streszczenie = `${sk.pozycje.length} poz. ze sklepu podrzwi.pl`
    }
    pozycje = pozycje.map((p, i) => ({ ...p, lp: i + 1 }))

    // pozycje bez ceny → cennik producenta (zasada 04.12: jest w cenniku = cena z cennika, nie ma = pytanie o cenę)
    const producenci = await producenciZCennikiem(db)
    if (!sklepowa && pozycje.some(bezCeny) && producentZCennikiem(producent, true, producenci)) {
      const kontekst = [o.konfiguracja_tekst ?? '', lead?.podsumowanie ? `Notatka / rozmowa z klientem: ${lead.podsumowanie}` : ''].filter(Boolean).join('\n\n')
      const wc = await wycenaZCennika(db, pozycje as Pozycja[], producent, kontekst, bezCeny, zuzycie, opcjeCennika(rodzajDrzwi, producenci, l.zrodla))
      if (wc.wycenione) {
        pozycje = wc.pozycje.map((p) => {
          const zCennika = /(^|;\s*)wg cennika /i.test(p.opis)
          return { ...p, opis: bezZrodla(p.opis), zrodlo: zCennika ? 'cennik' as const : ((p as PozycjaT).zrodlo ?? 'pdf') }
        })
        if (!producent) producent = producentZCennikiem(producent, true, producenci)
      }
      l.uwagi.push(...wc.uwagi.map((x) => x.replace(/,\s*str\.\s*[\d,\s]+(?=\))/g, '')))
    } else if (cennikowa && pozycje.some(bezCeny)) {
      l.uwagi.push(`Nie mamy cennika producenta ${producent ?? '(nie podano)'} — ceny pozycji wpisz w tabeli.`)
    }

    // usługi: z formularza; kwoty podane wprost w rozpisce uzupełniają puste (np. „Montaż” za 0 zł) albo dochodzą jako nowe
    let uslugi: UslugaT[] = (Array.isArray(o.uslugi) ? o.uslugi : []).map((x) => ({ nazwa: String(x.nazwa ?? '').trim(), netto: Number(x.netto) || 0, zrodlo: x.zrodlo ?? 'recznie' })).filter((x) => x.nazwa)
    for (const u of uslugiZRozpiski) {
      const nazwa = u.nazwa.trim()
      const montaz = /monta/i.test(nazwa) && !/demonta/i.test(nazwa)
      const i = uslugi.findIndex((x) => x.nazwa.toLowerCase() === nazwa.toLowerCase() || (montaz && /monta/i.test(x.nazwa) && !/demonta/i.test(x.nazwa)))
      if (i >= 0 && !(uslugi[i].netto > 0)) uslugi = uslugi.map((x, j) => (j === i ? { ...x, netto: Number(u.netto), zrodlo: 'wiadomosc' as const } : x))
      else if (i < 0) uslugi = [...uslugi, { nazwa, netto: Number(u.netto), zrodlo: 'wiadomosc' as const }]
    }
    // „Sklep”: dostawa jak w ofercie sklepowej — kurier (poza koszykiem, kwota brutto → netto) albo odbiór osobisty bez dopłaty.
    // 16.12: nie dubluj dostawy, gdy jest już wśród usług ALBO pozycji (dopłata „dostawa kurierem 300” + automatyczna = 600 zł);
    // kwota dostawy podana przez handlowca (dostawa_brutto z doboru) zastępuje domyślną
    const DOSTAWA_RE = /dostaw|kurier|transport|wysy[łl]k|przesy[łl]k/i
    if (sklepowa && dostawaSklepu !== 'odbior_osobisty' && !uslugi.some((u) => DOSTAWA_RE.test(u.nazwa)) && !pozycje.some((p) => DOSTAWA_RE.test(p.nazwa))) {
      const brutto = dostawaBrutto && dostawaBrutto > 0 ? dostawaBrutto : KURIER_BRUTTO
      uslugi = [...uslugi, { nazwa: 'Dostawa kurierem', netto: Math.round(brutto / VAT_SKLEPU * 100) / 100, zrodlo: dostawaBrutto ? 'wiadomosc' as const : 'recznie' as const }]
      if (dostawaSklepu === 'nie_podano' && !dostawaBrutto) l.uwagi.unshift(`Dostawa kurierem ${KURIER_BRUTTO} zł brutto przyjęta z założenia — w rozpisce nie ma, czy klient odbierze osobiście (wtedy usuń usługę).`)
    }
    const koszt = sumaKosztu(zuzycie)
    const { error } = await db.from('oferty').update({
      pozycje, uslugi, producent, streszczenie: streszczenie || null, liczenie: l, liczenie_od: null, sprawdz: [], status: 'robocza',
      koszt_ai_usd: (Number(o.koszt_ai_usd) || 0) + koszt, zuzycie_tokenow: zuzycie,
    }).eq('id', o.id)
    if (error) throw new Error('Nie zapisano tabeli: ' + error.message)
    const otwarte = pytania({ ...daneT(o), pozycje, uslugi }, l)
    await zdarzenie(db, { lead_id: o.lead_id, oferta_id: o.id, typ: 'przeliczono', kto: userId,
      opis: `Nowe liczenie: odczytano ${pozycje.length} poz.${otwarte.length ? `, ${otwarte.length} ${otwarte.length === 1 ? 'pytanie' : 'pytań'} do odpowiedzi` : ''}`,
      dane: { koszt_usd: koszt, rodzaj: 'oficjalna', tryb: l.tryb, pytania: otwarte.map((p) => p.id) } })
    if (o.lead_id) await db.from('leady').update({ nastepna_akcja: 'przygotuj_oferte', akcja_opis: `Sprawdź tabelę pozycji oferty${o.numer ? ` nr ${o.numer}` : ''}${otwarte.length ? ` i odpowiedz na ${otwarte.length} ${otwarte.length === 1 ? 'pytanie' : 'pytania'}` : ''}`.slice(0, 500) }).eq('id', o.lead_id)
  } catch (e) {
    await blad(db, o, l0, e, zuzycie, userId)
  }
}

// --------------------------------------------------------------------------------------------
async function generuj(db: SupabaseClient, o: Oferta, l: Liczenie, u: Record<string, string | null>, userId: string | null) {
  const zuzycie: Zuzycie[] = []
  try {
    const { data: lead } = o.lead_id ? await db.from('leady').select('id, nazwa, telefon, email, miejscowosc, podsumowanie').eq('id', o.lead_id).maybeSingle() : { data: null }
    const dane = daneT(o)
    const pdfD = doPdf(dane, l, limityZ(u))
    const vat = pdfD.sumy.vat
    if (!vat) throw new Error('Brak stawki VAT')
    const zakres = dane.z_montazem !== false || !o.zakres ? zakresZdanie(l.zakres, dane.z_montazem !== false) : o.zakres
    const numer = o.numer ?? await (async () => {
      const { data: n, error } = await db.rpc('nastepny_numer_oferty')
      if (error || typeof n !== 'string') throw new Error('Nie nadano numeru oferty: ' + (error?.message ?? '?'))
      return n
    })()

    const dzis = new Date()
    const waznoscDni = Number(u.oferta_waznosc_dni ?? '14') || 14
    const waznaDo = new Date(dzis.getTime() + waznoscDni * 86400_000)
    const MIESIACE = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia']
    const [dd, mmm, rrrr] = dataPL(dzis).split('.')
    const miejscowosc = (u.firma_salon ?? '').match(/\d{2}-\d{3}\s+([^,]+)/)?.[1]?.trim() || 'Wodzisław Śląski'
    const pozycje = pdfD.pozycje.map((p, i) => ({ lp: i + 1, nazwa: p.nazwa, opis: p.opis, ilosc: p.ilosc, jm: p.jm, netto_szt: p.netto_szt, netto: p.netto, brutto_szt_z_pliku: p.brutto_szt_z_pliku }))
    const uslugi: Usluga[] = pdfD.uslugi.filter((x) => x.nazwa).map((x) => ({ nazwa: x.nazwa, netto: x.netto }))
    const dotyczy = o.streszczenie || (pozycje.length ? `${pozycje[0].nazwa}${pozycje.length > 1 ? ` i ${pozycje.length - 1} poz. dodatkowych` : ''}` : null)
    const tylkoSklep = l.tryb === 'sklep' || (dane.pozycje.length > 0 && dane.pozycje.every((p) => p.zrodlo === 'sklep'))
    const zrodloCen = tylkoSklep ? 'Ceny sklepu podrzwi.pl' : l.tryb === 'cennik' ? `Cennik producenta${o.producent ? ` ${o.producent}` : ''}` : `Konfiguracja producenta${o.producent ? ` ${o.producent}` : ''}`
    const podstawaCen = `${zrodloCen}${uslugi.length ? ' · usługi wg cennika Po Drzwi' : ''}`
    const styl = await stylHandlowca(db, o.handlowiec ?? userId, o.lead_id)

    // rodzaj „Sklep”: koszyk ze skonfigurowanymi produktami (+ dopłaty, + kupon z rabatem) — z cen PRZED rabatem, rabat liczy kupon
    let koszyk: WynikKoszykaOferty | null = null
    if (l.tryb === 'sklep') {
      const proc = Number(l.rabat.procent) || 0
      const rabatKoszyka = proc > 0 && proc <= 50 ? Math.round(proc * 100) / 100 : 0
      const k = await sklepFn<Omit<WynikKoszykaOferty, 'wazny_do'> & { wazny_do: string | null }>(db, 'koszyk', {
        pozycje: dane.pozycje, ofertaId: o.id, wersja: o.wersja, rabatProcent: rabatKoszyka, bezLinku: BEZ_LINKU,
        staryKupon: !o.wyslano_at && o.kupon && /^PD-/i.test(o.kupon) ? o.kupon : null,
      }, zuzycie)
      koszyk = { ...k, sprawdz: Array.isArray(k.sprawdz) ? k.sprawdz : [], wazny_do: k.wazny_do ? new Date(k.wazny_do) : null }
      if (proc > 50) koszyk.sprawdz.push(`Rabat ${proc}% jest tylko w PDF — kupon w koszyku najwyżej 50%.`)
      if (rabatKoszyka && l.rabat.na === 'wszystko' && dane.uslugi.some((u) => u.netto > 0)) koszyk.sprawdz.push('Rabat w PDF obejmuje też usługi (dostawę), a kupon w koszyku tylko towar — kwoty w koszyku i PDF różnią się o rabat od usług.')
    }
    const waznyKoszyk = koszyk?.wazny_do ? dataPL(koszyk.wazny_do) : null

    const daneOferty: DaneOferty = {
      numer, data: dataPL(dzis), data_slownie: `${Number(dd)} ${MIESIACE[Number(mmm) - 1]} ${rrrr}`, miejscowosc, wazna_do: dataPL(waznaDo), waznosc_dni: waznoscDni,
      klient: { nazwa: lead?.nazwa ?? null, telefon: lead?.telefon ?? null, email: lead?.email ?? null, miejscowosc: lead?.miejscowosc ?? null },
      producent: o.producent, dotyczy, podstawa_cen: podstawaCen,
      handlowiec: { imie: styl.imie || HANDLOWIEC.imie, tel: u.firma_tel ?? '+48 504 800 103', email: u.firma_email ?? 'kontakt@podrzwi.pl' },
      pozycje, uslugi, sumy: { towar: pdfD.sumy.towar, uslugi: pdfD.sumy.uslugi, razem: pdfD.sumy.netto }, rabat: pdfD.rabat,
      vat, zakres, firma: u,
      uwagi: koszyk?.link ? [`Zamówienie online: gotowy koszyk z pozycjami tej oferty${koszyk.kupon ? ' (z naliczonym rabatem)' : ''} jest pod linkiem w mailu${waznyKoszyk ? ` — ważny do ${waznyKoszyk}` : ''}.`] : [], logo: await zaladujLogo(db), wizualizacja: await zdjeciaDoPdf(db, o, l, dane.pozycje),
    }
    const pdf = await generujPdf(daneOferty, await zaladujCzcionki(db))
    const sciezka = `${o.lead_id ?? 'bez-klienta'}/oferta-${numer.replace(/\//g, '-')}-v${o.wersja}.pdf`
    const { error: eU } = await db.storage.from(BUCKET).upload(sciezka, pdf, { contentType: 'application/pdf', upsert: true })
    if (eU) throw new Error('Nie zapisano PDF: ' + eU.message)

    const mailWzor: Mail | null = o.mail_temat && o.mail_tresc ? { temat: o.mail_temat, tresc: o.mail_tresc } : null
    const pm = promptMailaOficjalnego({
      klient: lead?.nazwa ?? null, numer, producent: o.producent, streszczenie: dotyczy ?? '', brutto: fmt(vat.brutto), stawka: vat.stawka, zakres,
      waznaDo: dataPL(waznaDo), uslugi: uslugi.map((x) => x.nazwa), kontekst: lead?.podsumowanie ?? null, mailWzor,
      uwagiHandlowca: koszyk?.link
        ? `Klient może zamówić od razu przez gotowy koszyk w sklepie podrzwi.pl. Napisz to jednym zdaniem i w OSOBNEJ linii wpisz dokładnie ${ZNACZNIK_LINKU} (program wstawi tam link)${waznyKoszyk ? `; link jest ważny do ${waznyKoszyk}` : ''}.`
          + (koszyk.kupon ? ` Rabat ${koszyk.kupon.procent}% jest już naliczony w koszyku (kodu klient nie wpisuje).` : '')
        : '',
      zMontazem: dane.z_montazem !== false,
    }, styl)
    const sysMail = l.tryb === 'cennik' ? pm.system.replace('przygotowana na podstawie konfiguracji u producenta', 'przygotowana według cennika producenta')
      : l.tryb === 'sklep' ? pm.system.replace('przygotowana na podstawie konfiguracji u producenta', 'z produktów sklepu podrzwi.pl')
      : pm.system
    const rm = await claudeJson<Mail>(sysMail, pm.user, SCHEMA_MAIL, 'low', 'mail')
    zuzycie.push(rm.zuzycie)
    if (koszyk?.link) {
      // link wstawia kod (token sesji koszyka jest długi — model go nie przepisuje); bez znacznika dopisujemy go pod treścią
      const t = rm.dane.tresc
      rm.dane.tresc = t.includes(ZNACZNIK_LINKU) ? t.split(ZNACZNIK_LINKU).join(koszyk.link) : `${t.trimEnd()}\n\nLink do koszyka: ${koszyk.link}`
    }

    const koszt = sumaKosztu(zuzycie)
    const sprawdz = [...(koszyk?.sprawdz ?? []), ...(vat.uwaga ? [vat.uwaga] : []), ...l.uwagi]
    const { error } = await db.from('oferty').update({
      ...(koszyk ? {
        link_koszyka: koszyk.link, link_wazny_do: koszyk.wazny_do?.toISOString() ?? null, koszyk_zgodny: koszyk.zgodny,
        kupon: koszyk.kupon?.kod ?? null, kupon_procent: koszyk.kupon?.procent ?? null,
      } : {}),
      numer, zakres, netto: pdfD.sumy.netto, vat_stawka: vat.stawka, vat_kwota: vat.vat, brutto: vat.brutto,
      vat_uwaga: (vat.warunek8 ?? vat.uwaga ?? null), plik_pdf: sciezka, sprawdz, zalozenia: [],
      mail_do: lead?.email ?? o.mail_do ?? null, mail_temat: rm.dane.temat, mail_tresc: rm.dane.tresc, mail_styl: stylDoZapisu(styl, true),
      koszt_ai_usd: (Number(o.koszt_ai_usd) || 0) + koszt, status: 'do_sprawdzenia', liczenie_od: null, uwagi: null,
      liczenie: { ...l, stan: 'gotowa', blad: null },
    }).eq('id', o.id)
    if (error) throw new Error('Nie zapisano oferty: ' + error.message)
    await zdarzenie(db, { lead_id: o.lead_id, oferta_id: o.id, typ: 'przeliczono', kto: userId,
      opis: `Oferta ${numer} (nowe liczenie): ${pozycje.length} poz. + ${uslugi.length} usł. | ${opisSum(pdfD.sumy)} | PDF gotowy`,
      dane: { koszt_usd: koszt, rodzaj: 'oficjalna', tryb: l.tryb, po_rabacie: l.po_rabacie } })
    if (o.lead_id) await db.from('leady').update({ nastepna_akcja: 'przygotuj_oferte', akcja_opis: `Sprawdź i wyślij ofertę nr ${numer} (PDF): ${fmt(vat.brutto)} zł brutto z VAT ${vat.stawka}`.slice(0, 500) }).eq('id', o.lead_id)
  } catch (e) {
    await blad(db, o, l, e, zuzycie, userId)
  }
}

// --------------------------------------------------------------------------------------------
// Etap 2: zmiana wiadomością. AI tylko rozpoznaje, CO zmienić; cenę ustala kod (wiadomość → ta sama pozycja w ofercie → cennik → pytanie).
const POZ_ZMIANY = {
  type: 'object',
  properties: {
    akcja: { type: 'string', enum: ['zmien', 'dodaj', 'usun'] },
    lp: { type: 'integer', description: 'lp OBECNEJ pozycji (zmien/usun); 0 przy dodaj' },
    nazwa: { type: 'string', description: 'PEŁNA nazwa pozycji PO zmianie (przy usun — obecna)' },
    opis: { type: 'string', description: 'PEŁNY opis parametrów PO zmianie, jedna linia, bez cen' },
    ilosc: { type: 'number', description: 'Ilość PO zmianie' },
    jm: { type: 'string' },
    cena_netto_szt: { type: 'number', description: 'Cena netto za szt. podana WPROST w wiadomości; 0 gdy nie podana' },
    cena_brutto_szt: { type: 'number', description: 'Cena BRUTTO za szt. podana wprost w wiadomości (gdy handlowiec pisze brutto); 0 gdy nie' },
    zmienia_cene: { type: 'boolean', description: 'true: zmienia się produkt/model/kolor/okleina/rozmiar/wariant (cena może być inna); false: tylko kierunek, ilość, opis bez wpływu na cenę' },
    jak_pozycja_lp: { type: 'integer', description: 'lp obecnej pozycji z DOKŁADNIE tym samym produktem i wariantem (program skopiuje jej cenę); 0 gdy brak' },
    opis_zmiany: { type: 'string', description: 'Krótko po polsku, np. „poz. 2: 80 → 90 prawe”' },
  },
  required: ['akcja', 'lp', 'nazwa', 'opis', 'ilosc', 'jm', 'cena_netto_szt', 'cena_brutto_szt', 'zmienia_cene', 'jak_pozycja_lp', 'opis_zmiany'],
  additionalProperties: false,
} as const
const SCHEMA_ZMIANA = {
  type: 'object',
  properties: {
    pozycje: { type: 'array', items: POZ_ZMIANY, description: 'TYLKO zmieniane, dodawane i usuwane pozycje towaru' },
    uslugi: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          akcja: { type: 'string', enum: ['zmien', 'dodaj', 'usun'] },
          nazwa: { type: 'string', description: 'Nazwa usługi (przy zmien/usun — jak w obecnej liście)' },
          netto: { type: 'number', description: 'Kwota netto z wiadomości; 0 gdy nie podana' },
          opis_zmiany: { type: 'string' },
        },
        required: ['akcja', 'nazwa', 'netto', 'opis_zmiany'], additionalProperties: false,
      },
    },
    rabat_procent: { type: 'number', description: 'Nowy rabat % z wiadomości; -1 gdy wiadomość nie dotyczy rabatu; 0 gdy każe usunąć rabat' },
    niezrozumiane: { type: 'array', items: { type: 'string' } },
  },
  required: ['pozycje', 'uslugi', 'rabat_procent', 'niezrozumiane'],
  additionalProperties: false,
} as const
type OdpZmiana = {
  pozycje: { akcja: 'zmien' | 'dodaj' | 'usun'; lp: number; nazwa: string; opis: string; ilosc: number; jm: string; cena_netto_szt: number; cena_brutto_szt: number
    zmienia_cene: boolean; jak_pozycja_lp: number; opis_zmiany: string }[]
  uslugi: { akcja: 'zmien' | 'dodaj' | 'usun'; nazwa: string; netto: number; opis_zmiany: string }[]
  rabat_procent: number; niezrozumiane: string[]
}
const SYSTEM_ZMIANA = 'Handlowiec Po Drzwi pisze zwykłym językiem, co zmienić w ofercie drzwi. Zamieniasz to na listę zmian pozycji, usług i rabatu. '
  + 'Odpowiadasz wyłącznie JSON-em wg schematu. ZASADY: (1) wypisujesz TYLKO to, czego dotyczy wiadomość; pozycji bez zmian nie wypisujesz; '
  + '(2) zmien = ta sama pozycja z nowymi parametrami: podaj PEŁNĄ nową nazwę, opis (stan po zmianie) i ilość; '
  + '(3) gdy wiadomość dzieli pozycję (np. 5 klamek: 4 do pokoi Orlando, 1 do łazienki Dallas) — zmien dla jednej części z jej ilością + dodaj dla reszty; '
  + '(4) ceny: cena_netto_szt / cena_brutto_szt TYLKO gdy handlowiec podał kwotę wprost; NIE zgadujesz i NIE liczysz cen; '
  + '(5) zmienia_cene = true, gdy zmienia się produkt, model, kolor, okleina, rozmiar, wariant; false, gdy tylko kierunek (lewe/prawe), ilość albo opis bez wpływu na cenę; '
  + '(6) jak_pozycja_lp: gdy nowy/zmieniony produkt jest DOKŁADNIE taki sam jak inna obecna pozycja — jej lp; inaczej 0; '
  + '(7) usługi (montaż, demontaż, dostawa, wniesienie…): kwoty netto od handlowca; '
  + '(8) rabat procentowy → rabat_procent (np. 10); -1 gdy wiadomość nie dotyczy rabatu; 0 gdy każe usunąć rabat; rabat kwotowy („300 zł rabatu”) = dodaj pozycję „Rabat” z ujemną cena_netto_szt; '
  + '(9) opis_zmiany krótko, np. „poz. 2: 80 → 90 prawe”, „klamki w pokojach → Orlando czarne”; '
  + '(10) czego nie da się jednoznacznie odwzorować — do niezrozumiane, nie zgaduj. Nie liczysz sum ani VAT.'

async function policzZmiane(db: SupabaseClient, o: Oferta, l0: Liczenie, tekst: string, userId: string | null) {
  const zuzycie: Zuzycie[] = []
  const zapisz = async (z: Zmiana) => {
    // tabela mogła się w międzyczasie zmienić (edycja na ekranie) — dopisujemy tylko zmianę do aktualnego liczenia
    const { data: akt } = await db.from('oferty').select('liczenie, koszt_ai_usd').eq('id', o.id).maybeSingle()
    const lk = liczenieZ(akt?.liczenie ?? l0)
    if (!lk.zmiana || lk.zmiana.tekst !== tekst) return // handlowiec w międzyczasie odrzucił albo wysłał inną
    await db.from('oferty').update({ liczenie: { ...lk, zmiana: z }, koszt_ai_usd: (Number(akt?.koszt_ai_usd) || 0) + sumaKosztu(zuzycie) }).eq('id', o.id)
  }
  try {
    const { pozycje, uslugi } = daneT(o)
    const user = `Producent oferty: ${o.producent ?? '(nie podano)'}\n\nObecne pozycje:\n`
      + (pozycje.map((p) => `lp ${p.lp}: ${p.nazwa}${p.opis ? ` — ${p.opis}` : ''} | ${p.ilosc} ${p.jm} | ${p.netto_szt} zł netto/szt.`).join('\n') || '(brak)')
      + `\n\nObecne usługi:\n${uslugi.map((u) => `${u.nazwa}: ${u.netto} zł netto`).join('\n') || '(brak)'}`
      + `\n\nObecny rabat: ${l0.rabat.procent || 0}%\n\nWiadomość handlowca: „${tekst}”`
    const r = await claudeJson<OdpZmiana>(SYSTEM_ZMIANA, user, SCHEMA_ZMIANA, 'high', 'zmiana')
    zuzycie.push(r.zuzycie)

    const poLp = new Map(pozycje.map((p) => [p.lp, p]))
    const niezrozumiane = [...(r.dane.niezrozumiane ?? [])]
    const propozycje: Propozycja[] = []
    const stawka = l0.vat === '8%' ? 1.08 : 1.23
    r.dane.pozycje.forEach((x, i) => {
      const id = `p${i + 1}`
      const przed = x.akcja === 'dodaj' ? null : poLp.get(Number(x.lp)) ?? null
      if (x.akcja !== 'dodaj' && !przed) { niezrozumiane.push(`${x.opis_zmiany} (nie ma pozycji ${x.lp})`); return }
      if (x.akcja === 'usun') { propozycje.push({ id, akcja: 'usun', lp: przed!.lp, przed, po: [], cena: 'bez_zmian', opis: x.opis_zmiany }); return }
      const wzor = Number(x.jak_pozycja_lp) ? poLp.get(Number(x.jak_pozycja_lp)) : undefined
      let netto = 0
      let cena: Propozycja['cena'] = 'brak'
      if (Number(x.cena_netto_szt)) { netto = Number(x.cena_netto_szt); cena = 'wiadomosc' }
      else if (Number(x.cena_brutto_szt)) { netto = Math.round(Number(x.cena_brutto_szt) / stawka * 100) / 100; cena = 'wiadomosc' }
      else if (wzor) { netto = wzor.netto_szt; cena = 'oferta' }
      // 16.12: pozycja bez ceny (0 zł) nie jest „bez zmian” — idzie do cennika (oferta 2026/12/008, okucia czarne)
      else if (przed && !x.zmienia_cene && przed.netto_szt > 0) { netto = przed.netto_szt; cena = 'bez_zmian' }
      const po = przeliczPozycje({
        lp: 0, nazwa: x.nazwa?.trim() || przed?.nazwa || 'Pozycja', opis: x.opis?.trim() ?? '', ilosc: Number(x.ilosc) > 0 ? Number(x.ilosc) : (przed?.ilosc ?? 1),
        jm: x.jm?.trim() || przed?.jm || 'szt.', netto_szt: netto, netto: 0, brutto_szt_z_pliku: null, zrodlo: 'wiadomosc',
      })
      propozycje.push({ id, akcja: x.akcja, lp: przed?.lp ?? 0, przed, po: [po], cena, opis: x.opis_zmiany })
    })

    // brak ceny → cennik producenta (zasada 04.12: jest w cenniku = cena z cennika; nie ma = pytanie o cenę)
    const uwagi: string[] = []
    if (l0.tryb === 'sklep') {
      // „Sklep”: zmieniona / nowa pozycja musi mieć produkt sklepu z wyborami (inaczej koszyk dostałby ją jako dopłatę) — dobór od nowa
      // dla tej jednej pozycji; sama zmiana ilości zostawia produkt; kwota podana wprost w wiadomości = dopłata w koszyku.
      const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
      for (const p of propozycje) {
        if (p.akcja === 'usun' || !p.po.length) continue
        const x = p.po[0]
        const przed = p.przed
        if (przed?.sklep && norm(przed.nazwa) === norm(x.nazwa) && norm(przed.opis) === norm(x.opis)) {
          p.po = [przeliczPozycje({ ...przed, ilosc: x.ilosc })]
          p.cena = 'bez_zmian'
          continue
        }
        if (p.cena === 'wiadomosc') continue
        const opis = [`Pozycja po zmianie: ${x.nazwa}${x.opis ? ` — ${x.opis}` : ''}, ilość ${x.ilosc}.`,
          przed ? `Poprzednio: ${przed.nazwa}${przed.opis ? ` — ${przed.opis}` : ''}${przed.sklep ? ` (ID produktu: ${przed.sklep.product_id})` : ''}.` : '',
          `Zmiana: ${p.opis}.`, `Wiadomość handlowca: ${tekst}`].filter(Boolean).join('\n')
        try {
          const d = await sklepFn<DoborSklepu>(db, 'dobierz', { rozpiska: opis }, zuzycie)
          if (d.ok && d.pozycje.length) {
            p.po = d.pozycje.map((q, i) => ({ ...q, lp: i + 1 }))
            p.cena = 'sklep'
            uwagi.push(...d.uwagi.map((u) => `${p.opis}: ${u}`))
          } else {
            uwagi.push(`${p.opis}: nie dobrano produktu sklepu (${d.ok ? 'brak pozycji' : d.powod}) — podaj cenę, w koszyku pójdzie jako dopłata.`)
          }
        } catch (e) {
          uwagi.push(`${p.opis}: dobór ze sklepu nie wyszedł (${e instanceof Error ? e.message : String(e)}) — podaj cenę, w koszyku pójdzie jako dopłata.`)
        }
        if (p.cena !== 'sklep') { p.cena = 'brak'; p.po = p.po.map((r) => przeliczPozycje({ ...r, netto_szt: 0, sklep: undefined })) }
      }
    }
    const doCennika = l0.tryb === 'sklep' ? [] : propozycje.filter((p) => p.cena === 'brak' && p.po.length)
    const producenci = doCennika.length ? await producenciZCennikiem(db) : []
    if (doCennika.length && producentZCennikiem(o.producent, true, producenci)) {
      const tmp: Pozycja[] = doCennika.map((p, i) => ({ ...p.po[0], lp: i + 1, netto_szt: 0, netto: 0 }))
      const kontekst = [`Zmiana handlowca: ${tekst}`, `Pozostałe pozycje oferty:\n${pozycje.map((p) => `${p.nazwa} — ${p.opis}`).join('\n')}`].join('\n\n')
      const wc = await wycenaZCennika(db, tmp, o.producent, kontekst, () => true, zuzycie, opcjeCennika(null, producenci, l0.zrodla))
      const skad = wc.skad ?? []
      doCennika.forEach((p, i) => {
        const wiersze = wc.pozycje.filter((_, k) => skad[k] === i + 1)
        if (wiersze.length && wiersze.every((w) => w.netto_szt > 0)) {
          p.po = wiersze.map((w) => ({ ...w, opis: bezZrodla(w.opis), zrodlo: 'cennik' as const }))
          p.cena = 'cennik'
        }
      })
      uwagi.push(...wc.uwagi.map((x) => x.replace(/,\s*str\.\s*[\d,\s]+(?=\))/g, '')))
    }

    const obecneU = new Map(uslugi.map((u) => [u.nazwa.trim().toLowerCase(), u]))
    const propU: PropozycjaUslugi[] = (r.dane.uslugi ?? []).map((u, i) => {
      const przed = obecneU.get(u.nazwa.trim().toLowerCase()) ?? null
      const akcja = u.akcja === 'zmien' && !przed ? 'dodaj' : u.akcja
      const nazwa = przed?.nazwa ?? u.nazwa.trim()
      const netto = Number(u.netto) || (przed?.netto ?? 0)
      return { id: `u${i + 1}`, akcja, nazwa, przed, po: akcja === 'usun' ? null : { nazwa, netto, zrodlo: 'wiadomosc' as const }, opis: u.opis_zmiany }
    })
    const rb = Number(r.dane.rabat_procent)
    await zapisz({ tekst, stan: 'gotowa', blad: null, od: new Date().toISOString(), propozycje, uslugi: propU, rabat: rb >= 0 ? rb : null, niezrozumiane, uwagi })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await zapisz({ tekst, stan: 'blad', blad: msg.slice(0, 500), propozycje: [], uslugi: [], rabat: null, niezrozumiane: [], uwagi: [] })
    await zdarzenie(db, { lead_id: o.lead_id, oferta_id: o.id, typ: 'blad', opis: ('Zmiana wiadomością: ' + msg).slice(0, 500), kto: userId })
  }
}

async function blad(db: SupabaseClient, o: Oferta, l: Liczenie, e: unknown, zuzycie: Zuzycie[], userId: string | null) {
  const msg = e instanceof Error ? e.message : String(e)
  // po błędzie odczytu bez tabeli zostaje „blad” (ekran: „Czytaj ponownie”); po błędzie generowania wracamy do tabeli z komunikatem
  const stan = Array.isArray(o.pozycje) && o.pozycje.length ? 'tabela' : 'blad'
  await db.from('oferty').update({ liczenie_od: null, liczenie: { ...l, stan, blad: msg.slice(0, 500) }, koszt_ai_usd: (Number(o.koszt_ai_usd) || 0) + sumaKosztu(zuzycie) }).eq('id', o.id)
  await zdarzenie(db, { lead_id: o.lead_id, oferta_id: o.id, typ: 'blad', opis: ('Nowe liczenie oferty: ' + msg).slice(0, 500), kto: userId })
}

async function ustawienia(db: SupabaseClient): Promise<Record<string, string | null>> {
  const { data } = await db.from('ustawienia').select('klucz, wartosc')
  const out: Record<string, string | null> = {}
  for (const r of data ?? []) out[r.klucz] = r.wartosc
  return out
}

async function zaladujCzcionki(db: SupabaseClient): Promise<Czcionki> {
  if (czcionkiCache) return czcionkiCache
  const jedna = async (c: { sciezka: string; url: string }): Promise<Uint8Array> => {
    const { data } = await db.storage.from(BUCKET).download(c.sciezka)
    if (data && data.size > 10_000) return new Uint8Array(await data.arrayBuffer())
    const r = await fetch(c.url)
    if (!r.ok) throw new Error(`Nie pobrano czcionki ${c.url}: HTTP ${r.status}`)
    return new Uint8Array(await r.arrayBuffer())
  }
  czcionkiCache = { light: await jedna(CZCIONKI.light), regular: await jedna(CZCIONKI.regular), medium: await jedna(CZCIONKI.medium), semibold: await jedna(CZCIONKI.semibold) }
  return czcionkiCache
}

/** Etap 3: zdjęcia modeli do „Wybrane modele” — wybór handlowca z kroku 3 (liczenie.zdjecia) albo dobór automatyczny. Błędy pobrania = bez zdjęcia. */
async function zdjeciaDoPdf(db: SupabaseClient, o: Oferta, l: Liczenie, pozycje: PozycjaT[]): Promise<{ bajty: Uint8Array; podpis: string }[]> {
  if (Array.isArray(l.zdjecia) && !l.zdjecia.length) return []
  const prod = producenciZdjec(o.producent)
  const zapytanie = db.from('zdjecia_modeli').select('producent, model, okleina_kolor, plik')
  const { data } = Array.isArray(l.zdjecia) ? await zapytanie.in('plik', l.zdjecia) : prod.length ? await zapytanie.in('producent', prod) : { data: [] }
  const kat = (data ?? []) as ZdjecieModelu[]
  const wybrane = Array.isArray(l.zdjecia)
    ? l.zdjecia.map((p) => kat.find((k) => k.plik === p)).filter((z): z is ZdjecieModelu => !!z).map((z) => ({ plik: z.plik, podpis: podpisZdjecia(z) }))
    : dobierzZdjecia(pozycje, kat, o.producent)
  const out: { bajty: Uint8Array; podpis: string }[] = []
  for (const z of wybrane.slice(0, 8)) {
    const { data: plik } = await db.storage.from(BUCKET).download(z.plik)
    if (plik && plik.size > 100) out.push({ bajty: new Uint8Array(await plik.arrayBuffer()), podpis: z.podpis })
  }
  return out
}

async function zaladujLogo(db: SupabaseClient): Promise<DaneOferty['logo']> {
  for (const [nazwa, typ] of [['szablon/logo.png', 'png'], ['szablon/logo.jpg', 'jpg'], ['szablon/logo.jpeg', 'jpg']] as const) {
    const { data } = await db.storage.from(BUCKET).download(nazwa)
    if (data && data.size > 100) return { bajty: new Uint8Array(await data.arrayBuffer()), typ }
  }
  return null
}

function sumaKosztu(z: Zuzycie[]): number {
  return z.reduce((s, x) => s + (x.input_tokens * 4 + x.output_tokens * 20) / 1_000_000, 0)
}

async function zdarzenie(db: SupabaseClient, z: { lead_id?: string | null; oferta_id?: string | null; typ: string; opis?: string; dane?: unknown; kto?: string | null }) {
  const { error } = await db.from('zdarzenia').insert({ lead_id: z.lead_id ?? null, oferta_id: z.oferta_id ?? null, typ: z.typ, opis: z.opis ?? null, dane: z.dane ?? null, kto: z.kto ?? null })
  if (error) console.error('zdarzenie:', error.message)
}
