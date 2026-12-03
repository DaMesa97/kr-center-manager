// crm-oferta-pdf: OFERTA OFICJALNA Po Drzwi (PDF, drzwi z montażem) z konfiguracji zrobionej u producenta.
//
// Wejścia (POST JSON):
//   { akcja: 'przelicz', oferta_id }   – oferta rodzaj 'oficjalna' w statusie 'przelicz' (woła trigger crm.oferty przez pg_net)
//   { akcja: 'przelicz_wszystkie' }    – wszystkie oficjalne w 'przelicz' (cron co godzinę, siatka bezpieczeństwa)
//   { akcja: 'podglad_pdf', oferta_id | sciezka } – podpisany link (10 min) do PDF oferty albo dowolnego pliku z bucketu (podgląd, diagnostyka)
//   { akcja: 'wgraj_szablon', nazwa, base64 } – wgranie logo.png|logo.jpg albo Poppins-*.ttf do szablon/ (bez panelu Supabase)
//   Dokumenty klienta (karta pomiarowa, umowa, protokół) robi osobna funkcja crm-dokumenty (ten sam bucket, czcionki i logo).
// Autoryzacja jak crm-oferta: x-internal-key (vault), x-ingest-key (sekret) albo JWT użytkownika z dostępem do CRM.
//
// Przepływ świeżej oferty: pliki z konfiguratora (PDF/obrazy z bucketu crm-dokumenty; od 18.11 kilka naraz, oferty.konfiguracja_pliki)
// i/lub wklejony tekst (czytane RAZEM, nie albo-albo; #160) → AI PRZEPISUJE pozycje i ceny
// (nie liczy) → kod: netto, usługi własne (kwoty od handlowca), VAT: stawka z konfiguracji producenta jest źródłem prawdy (reguły w vat.ts
// tylko ostrzegają przy rozbieżności; liczone po swojemu, gdy plik stawki nie podaje), numer RRRR/MM/NNN z bazy → PDF (pdf.ts)
// do bucketu crm-dokumenty → krótki mail „w załączniku oferta nr …” → status 'do_sprawdzenia' + lista „sprawdź tylko to”.
// Poprawka handlowca (poprawka = tekst, pozycje są): AI zwraca nowe listy pozycji/usług → ten sam ciąg → NOWA wersja (ten sam numer).
// Błąd: oferta wraca do 'do_sprawdzenia' z „BŁĄD systemu” + zdarzenie 'blad'.
// Sekrety: ANTHROPIC_API_KEY (+ANTHROPIC_WORKSPACE_ID), CRM_INGEST_KEY. Czcionki Poppins (jak w szablonie wtyczki wycena-drzwi) pobierane raz z CDN i trzymane w buckecie (szablon/).
// Logo: plik szablon/logo.png albo szablon/logo.jpg w buckecie crm-dokumenty (aplikacja „Wgraj logo” albo akcja wgraj_szablon), pojawi się w nagłówku.

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { claudeJson, naBase64, type Zuzycie, type Dokument } from './ai.ts'
import { stylHandlowca, stylDoZapisu } from './styl.ts'
import { normalizujPozycje, sumaNetto, policzVat, policzVatZPliku, sprawdzSume, fmt, zaokr, type Pozycja, type Usluga, type WynikVat, type StawkaZPliku } from './vat.ts'
import { generujPdf, type DaneOferty, type Czcionki } from './pdf.ts'
import { wycenaZCennika, producentZCennikiem } from './cennik.ts'
import { pozycjeZeSklepu } from './sklep.ts'
import { SCHEMA_ODCZYT, SCHEMA_POPRAWKA_PDF, SCHEMA_MAIL, promptOdczytu, promptPoprawkiPdf, promptMailaOficjalnego, HANDLOWIEC,
  type Odczyt, type PoprawkaPdf, type Mail } from './prompty.ts'

const JSON_H = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
const CORS_H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-ingest-key' }
const odp = (status: number, dane: unknown) => new Response(JSON.stringify(dane), { status, headers: JSON_H })
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const BUCKET = 'crm-dokumenty'
const POPPINS = 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/poppins/'
const CZCIONKI: Record<keyof Czcionki, { sciezka: string; url: string }> = {
  light: { sciezka: 'szablon/Poppins-Light.ttf', url: POPPINS + 'Poppins-Light.ttf' },
  regular: { sciezka: 'szablon/Poppins-Regular.ttf', url: POPPINS + 'Poppins-Regular.ttf' },
  medium: { sciezka: 'szablon/Poppins-Medium.ttf', url: POPPINS + 'Poppins-Medium.ttf' },
  semibold: { sciezka: 'szablon/Poppins-SemiBold.ttf', url: POPPINS + 'Poppins-SemiBold.ttf' },
}
let kluczWewnetrzny: string | null = null
class BladWejscia extends Error {}
const dataPL = (d: Date) => d.toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric' })
let czcionkiCache: Czcionki | null = null

type Oferta = {
  id: string; lead_id: string | null; wersja: number; status: string; rodzaj: string; numer: string | null; producent: string | null
  konfiguracja_plik: string | null; konfiguracja_pliki: string[] | null; konfiguracja_tekst: string | null; pozycje: Pozycja[] | null; uslugi: Usluga[] | null; zakres: string | null
  z_montazem: boolean | null; lokal_mieszkalny: boolean | null; rodzaj_lokalu: 'mieszkanie' | 'dom' | 'uzytkowy' | null; powierzchnia_m2: number | null
  poprawka: string | null; handlowiec: string | null; mail_do: string | null; mail_temat: string | null; mail_tresc: string | null
  vat_stawka: string | null; vat_uwaga: string | null; streszczenie: string | null; sprawdz: string[] | null; koszt_ai_usd: number | null; mail_id: string | null; rozmowa_id: string | null; notatka: string | null; analiza: unknown
  /** 03.12: pozycje ze sklepu podrzwi.pl w tej samej ofercie (sklep.ts) */
  sklep_tekst?: string | null
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_H })
  if (req.method !== 'POST') return odp(405, { error: 'Tylko POST' })
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: 'crm' } })
  const kto = await autoryzuj(req, db)
  if (!kto) return odp(401, { error: 'Brak uprawnień' })
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return odp(400, { error: 'Oczekiwano JSON' }) }
  const akcja = String(body.akcja ?? '')
  try {
    if (akcja === 'przelicz') {
      const id = String(body.oferta_id ?? '')
      if (!id) return odp(400, { error: 'Brak oferta_id' })
      return odp(200, await przelicz(db, id, kto === 'uzytkownik' ? (body.user_id as string | undefined) ?? null : null))
    }
    if (akcja === 'podglad_pdf') {
      // podpisany link do PDF oferty (10 min) – do podglądu/diagnostyki; wymaga autoryzacji jak reszta
      let sciezka = typeof body.sciezka === 'string' ? body.sciezka : ''
      let o: { numer: string | null; wersja: number } | null = null
      if (!sciezka) {
        const { data } = await db.from('oferty').select('id, numer, wersja, plik_pdf').eq('id', String(body.oferta_id ?? '')).maybeSingle()
        if (!data?.plik_pdf) return odp(404, { error: 'Oferta nie ma pliku PDF' })
        sciezka = data.plik_pdf; o = data
      }
      const { data: s, error } = await db.storage.from(BUCKET).createSignedUrl(sciezka, 600)
      if (error || !s) return odp(500, { error: 'Nie utworzono linku: ' + (error?.message ?? '?') })
      return odp(200, { numer: o?.numer ?? null, wersja: o?.wersja ?? null, sciezka, url: s.signedUrl })
    }
    if (akcja === 'wgraj_szablon') {
      // wgranie pliku szablonu (logo albo czcionka) do bucketu szablon/ – bez panelu Supabase; tylko dozwolone nazwy
      const nazwa = String(body.nazwa ?? '')
      if (!/^(logo\.(png|jpe?g)|Poppins-(Light|Regular|Medium|SemiBold)\.ttf)$/.test(nazwa)) return odp(400, { error: 'nazwa: logo.png, logo.jpg albo Poppins-*.ttf' })
      const b64 = typeof body.base64 === 'string' ? body.base64 : ''
      if (!b64) return odp(400, { error: 'Brak base64' })
      const bajty = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      if (bajty.length < 100 || bajty.length > 5_000_000) return odp(400, { error: 'Plik pusty albo większy niż 5 MB' })
      const typ = nazwa.endsWith('.png') ? 'image/png' : nazwa.endsWith('.ttf') ? 'font/ttf' : 'image/jpeg'
      const { error } = await db.storage.from(BUCKET).upload(`szablon/${nazwa}`, bajty, { contentType: typ, upsert: true })
      if (error) return odp(500, { error: 'Nie zapisano: ' + error.message })
      if (nazwa.endsWith('.ttf')) czcionkiCache = null
      return odp(200, { ok: true, sciezka: `szablon/${nazwa}`, bajtow: bajty.length })
    }
    if (akcja === 'przelicz_wszystkie') {
      const { data } = await db.from('oferty').select('id').eq('status', 'przelicz').eq('rodzaj', 'oficjalna').order('created_at').limit(10)
      const wyniki = []
      for (const o of data ?? []) wyniki.push(await przelicz(db, o.id, null))
      return odp(200, { ok: true, policzono: wyniki.length, wyniki })
    }
    return odp(400, { error: 'Nieznana akcja' })
  } catch (e) {
    if (e instanceof BladWejscia) return odp(400, { error: e.message })
    return odp(500, { error: e instanceof Error ? e.message : String(e) })
  }
})

// --------------------------------------------------------------------------------------------
async function autoryzuj(req: Request, db: SupabaseClient): Promise<'system' | 'uzytkownik' | null> {
  const ingest = Deno.env.get('CRM_INGEST_KEY')
  if (ingest && req.headers.get('x-ingest-key') === ingest) return 'system'
  const wew = req.headers.get('x-internal-key')
  if (wew) {
    if (!kluczWewnetrzny) {
      const { data } = await db.rpc('klucz_wewnetrzny')
      kluczWewnetrzny = typeof data === 'string' ? data : null
    }
    if (kluczWewnetrzny && wew === kluczWewnetrzny) return 'system'
  }
  const auth = req.headers.get('Authorization')
  if (auth?.startsWith('Bearer ')) {
    const jwt = auth.slice(7)
    const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    const jakoUzytkownik = createClient(SUPABASE_URL, anon, { global: { headers: { Authorization: auth } } })
    const { data: u } = await jakoUzytkownik.auth.getUser(jwt)
    if (!u?.user) return null
    const { data: ma } = await jakoUzytkownik.rpc('current_user_has_crm')
    return ma === true ? 'uzytkownik' : null
  }
  return null
}

// --------------------------------------------------------------------------------------------
async function przelicz(db: SupabaseClient, ofertaId: string, userId: string | null) {
  const granica = new Date(Date.now() - 5 * 60_000).toISOString()
  const { data: zajete, error: eZ } = await db.from('oferty').update({ liczenie_od: new Date().toISOString() })
    .eq('id', ofertaId).eq('status', 'przelicz').eq('rodzaj', 'oficjalna').or(`liczenie_od.is.null,liczenie_od.lt.${granica}`).select('*')
  if (eZ) throw new Error('Blokada oferty: ' + eZ.message)
  if (!zajete?.length) return { ok: true, oferta_id: ofertaId, pominieto: 'oferta nie jest oficjalna w statusie przelicz albo właśnie się liczy' }
  const o = zajete[0] as Oferta
  const zuzycie: Zuzycie[] = []
  const t0 = Date.now()
  try {
    const w = await policzOferte(db, o, zuzycie, userId)
    return { ok: true, ...w, czas_s: Math.round((Date.now() - t0) / 1000) }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const sprawdz = [`BŁĄD systemu: ${msg.slice(0, 300)}. Oferta nie została przygotowana; spróbuj „Przelicz” jeszcze raz albo zgłoś.`, ...(o.sprawdz ?? [])]
    await db.from('oferty').update({ status: 'do_sprawdzenia', liczenie_od: null, uwagi: msg.slice(0, 2000), sprawdz, koszt_ai_usd: sumaKosztu(zuzycie) || o.koszt_ai_usd }).eq('id', o.id)
    await zdarzenie(db, { lead_id: o.lead_id, oferta_id: o.id, typ: 'blad', opis: ('Oferta oficjalna: ' + msg).slice(0, 500), kto: userId })
    return { ok: false, oferta_id: o.id, blad: msg }
  }
}

async function policzOferte(db: SupabaseClient, o: Oferta, zuzycie: Zuzycie[], userId: string | null) {
  const { data: lead } = o.lead_id ? await db.from('leady').select('id, nazwa, telefon, email, miejscowosc, podsumowanie').eq('id', o.lead_id).maybeSingle() : { data: null }
  const u = await ustawienia(db)
  const limity = { mieszkanie: Number(u.vat_limit_mieszkanie_m2 ?? '150') || 150, dom: Number(u.vat_limit_dom_m2 ?? '300') || 300 }
  const poprawkaTekst = (o.poprawka ?? '').trim()
  const trybPoprawki = poprawkaTekst.length > 0 && Array.isArray(o.pozycje) && o.pozycje.length > 0

  const sprawdz: string[] = []
  let pozycje: Pozycja[]
  let uslugi: Usluga[] = Array.isArray(o.uslugi) ? o.uslugi.map((x) => ({ nazwa: String(x.nazwa ?? '').trim(), netto: Number(x.netto) || 0 })).filter((x) => x.nazwa) : []
  let zakres = o.zakres
  let producent = o.producent
  let streszczenie = ''
  let uwagiDoMaila = ''
  let mailWzor: Mail | null = null
  let poprawkaWynik: PoprawkaPdf | null = null
  // stawka VAT z konfiguracji producenta (źródło prawdy); przy poprawce odtwarzana z poprzedniej wersji
  let stawkaZPliku: StawkaZPliku = null

  if (trybPoprawki) {
    if ((o.vat_uwaga ?? '').startsWith('Stawka VAT z konfiguracji producenta')) stawkaZPliku = o.vat_stawka === '8%' ? 8 : o.vat_stawka === '23%' ? 23 : null
    const pr = promptPoprawkiPdf(o.pozycje, uslugi, zakres, poprawkaTekst)
    const r = await claudeJson<PoprawkaPdf>(pr.system, pr.user, SCHEMA_POPRAWKA_PDF, 'high', 'poprawka')
    zuzycie.push(r.zuzycie)
    poprawkaWynik = r.dane
    const n = normalizujPozycje(r.dane.pozycje, 'netto', stawkaZPliku)
    pozycje = n.pozycje
    sprawdz.push(...n.uwagi)
    uslugi = r.dane.uslugi.map((x) => ({ nazwa: String(x.nazwa ?? '').trim(), netto: Number(x.netto) || 0 })).filter((x) => x.nazwa)
    if (r.dane.zakres.trim()) zakres = r.dane.zakres.trim()
    uwagiDoMaila = r.dane.do_maila ?? ''
    sprawdz.push(...(r.dane.niezrozumiane ?? []).map((x) => `Poprawka niezrozumiana przez system: ${x}`))
    mailWzor = o.mail_temat && o.mail_tresc ? { temat: o.mail_temat, tresc: o.mail_tresc } : null
    streszczenie = `${pozycje.length} ${pozycje.length === 1 ? 'pozycja' : 'pozycje'} wg konfiguracji producenta`
    // 03.12 (Tymek: „prośby poprawienia ofert nie dodają rabatu” — 03.12 „Wlicz rabat 10%” wróciło jako niezrozumiane): rabat % liczy kod
    const rb = r.dane.rabat
    const proc = Number(rb?.procent) || 0
    if (rb && proc > 0 && proc < 100) {
      const f = 1 - proc / 100
      const wybrane = rb.na === 'pozycje' && rb.pozycje?.length ? new Set(rb.pozycje.map(Number)) : null
      const przed = zaokr(pozycje.reduce((s, p) => s + p.netto, 0) + (rb.na === 'wszystko' ? uslugi.reduce((s, u) => s + u.netto, 0) : 0))
      let objete = 0
      const juzByl = pozycje.some((p) => /rabat \d/i.test(p.opis))
      pozycje = pozycje.map((p) => {
        if ((wybrane && !wybrane.has(p.lp)) || !(p.netto_szt > 0)) return p
        objete++
        const nowa = zaokr(p.netto_szt * f)
        return { ...p, netto_szt: nowa, netto: zaokr(nowa * p.ilosc), brutto_szt_z_pliku: null,
          opis: [p.opis, `rabat ${proc}% (przed rabatem ${fmt(p.netto_szt)} zł netto/szt.)`].filter(Boolean).join('; ') }
      })
      if (rb.na === 'wszystko') uslugi = uslugi.map((u) => (u.netto > 0 ? { ...u, netto: zaokr(u.netto * f), nazwa: /rabat/i.test(u.nazwa) ? u.nazwa : `${u.nazwa} (po rabacie ${proc}%)` } : u))
      const po = zaokr(pozycje.reduce((s, p) => s + p.netto, 0) + (rb.na === 'wszystko' ? uslugi.reduce((s, u) => s + u.netto, 0) : 0))
      sprawdz.unshift(`Rabat ${proc}% na ${rb.na === 'wszystko' ? 'towar i usługi' : rb.na === 'pozycje' ? `pozycje ${[...(wybrane ?? [])].join(', ')}` : 'towar'} (${objete} poz.): netto ${fmt(przed)} → ${fmt(po)} zł.`
        + (juzByl ? ' UWAGA: oferta miała już rabat — nowy policzono od cen po poprzednim rabacie.' : '')
        + (rb.na === 'towar' && uslugi.length ? ' Usługi bez rabatu (napisz „rabat na wszystko”, jeśli też).' : ''))
      if (!r.dane.streszczenie?.trim() || /nie wprowadzono|bez zmian/i.test(r.dane.streszczenie)) poprawkaWynik = { ...r.dane, streszczenie: `Rabat ${proc}% (${rb.na === 'wszystko' ? 'towar i usługi' : 'towar'}).` }
    }
  } else {
    // odczyt konfiguracji producenta: WSZYSTKIE pliki z bucketu (konfiguracja_pliki + konfiguracja_plik) i wklejony tekst naraz (#160, 18.11:
    // „nie da się wkleić dwóch konfiguracji, żeby zrobić ofertę na więcej niż jedną sztukę drzwi” – dotąd plik wygrywał z tekstem, a plik był jeden)
    const dokumenty: Dokument[] = []
    const czesci: string[] = []
    const pliki = [...new Set([...(o.konfiguracja_pliki ?? []), ...(o.konfiguracja_plik ? [o.konfiguracja_plik] : [])].filter(Boolean))]
    let lacznie = 0
    for (const [i, sc] of pliki.entries()) {
      const { data: plik, error } = await db.storage.from(BUCKET).download(sc)
      if (error || !plik) throw new Error(`Nie pobrano pliku konfiguracji ${i + 1} z bucketu: ` + (error?.message ?? '?'))
      const bajty = new Uint8Array(await plik.arrayBuffer())
      const nazwa = sc.split('/').pop() ?? `konfiguracja-${i + 1}`
      const ext = (nazwa.split('.').pop() ?? '').toLowerCase()
      const typ = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : null
      if (typ) {
        lacznie += bajty.length
        if (lacznie > 20_000_000) throw new Error('Pliki konfiguracji są razem za duże (limit 20 MB na ofertę); zmniejsz zrzuty albo wgraj PDF')
        dokumenty.push({ typ, base64: naBase64(bajty), nazwa })
        czesci.push(`Źródło ${czesci.length + 1}: załączony plik z konfiguratora producenta ${nazwa} (${typ === 'application/pdf' ? 'PDF' : 'zrzut/obraz'}, załącznik nr ${dokumenty.length}).`)
      } else {
        const tekst = new TextDecoder('utf-8', { fatal: false }).decode(bajty).slice(0, 60_000)
        czesci.push(`Źródło ${czesci.length + 1}: treść pliku z konfiguratora producenta (${nazwa}):\n\n${tekst}`)
      }
    }
    if (o.konfiguracja_tekst?.trim()) czesci.push(`Źródło ${czesci.length + 1}: treść konfiguracji wklejona przez handlowca:\n\n${o.konfiguracja_tekst.slice(0, 60_000)}`)
    const sklepTekst = (o.sklep_tekst ?? '').trim()
    if (!czesci.length && !sklepTekst) throw new Error('Oferta nie ma ani pliku, ani tekstu konfiguracji, ani produktów ze sklepu')
    if (!czesci.length) {
      // 03.12: sama lista ze sklepu (bez konfiguratora producenta)
      pozycje = []
      streszczenie = ''
    } else {
    const zrodloOpis = (czesci.length > 1 ? `Konfiguracji jest ${czesci.length} (źródła poniżej i w załącznikach). Przepisz pozycje ze wszystkich.\n\n` : '')
      + czesci.join('\n\n')
    const pr = promptOdczytu(producent, zrodloOpis)
    const r = await claudeJson<Odczyt>(pr.system, pr.user, SCHEMA_ODCZYT, 'high', 'odczyt', dokumenty)
    zuzycie.push(r.zuzycie)
    const od = r.dane
    if (!od.pozycje?.length) throw new Error('W konfiguracji nie znaleziono żadnej pozycji z ceną')
    producent ||= od.producent?.trim() || null
    streszczenie = od.streszczenie
    stawkaZPliku = od.vat_w_pliku === '8%' ? 8 : od.vat_w_pliku === '23%' ? 23 : null
    const n = normalizujPozycje(od.pozycje, od.ceny_w_pliku, stawkaZPliku)
    pozycje = n.pozycje
    sprawdz.push(...n.uwagi)
    sprawdz.push(...(od.uwagi ?? []).map((x) => `Z odczytu konfiguracji: ${x}`))
    const roznica = sprawdzSume(pozycje, Number(od.suma_netto) || 0, Number(od.suma_brutto) || 0, stawkaZPliku)
    if (roznica) sprawdz.unshift(roznica)
    if (od.waluta && !/pln|zł|zl/i.test(od.waluta)) sprawdz.unshift(`Waluta w pliku: ${od.waluta}. Oferta zakłada PLN.`)
    if (od.klient_z_pliku && lead?.nazwa && !od.klient_z_pliku.toLowerCase().includes(lead.nazwa.toLowerCase().split(' ').pop() ?? '')) {
      sprawdz.push(`Klient w pliku konfiguracji („${od.klient_z_pliku}”) nie pasuje do klienta w CRM („${lead.nazwa}”). Sprawdź, czy to właściwy plik.`)
    }
    if (!od.pozycje.length) sprawdz.push('Konfiguracja nie zawiera pozycji.')
    }
    // 03.12 (wariant 1 Tymka): pozycje ze sklepu w tym samym PDF, ceny z katalogu crm.produkty (brutto 23% → netto)
    if (sklepTekst) {
      const sk = await pozycjeZeSklepu(db, sklepTekst, zuzycie)
      pozycje = [...pozycje, ...sk.pozycje].map((p, i) => ({ ...p, lp: i + 1 }))
      sprawdz.push(...sk.uwagi)
      if (sk.pozycje.length) {
        const zeSklepu = `${sk.pozycje.length} ${sk.pozycje.length === 1 ? 'pozycja' : sk.pozycje.length < 5 ? 'pozycje' : 'pozycji'} ze sklepu podrzwi.pl`
        streszczenie = streszczenie ? `${streszczenie}; do tego ${zeSklepu}` : zeSklepu
        sprawdz.push('Pozycje ze sklepu: ceny z katalogu sklepu (brutto 23% przeliczone na netto); w ofercie VAT liczony wg obiektu jak dla całości.')
      }
    }
  }

  // 27.11 (wariant 2): pozycje bez ceny → cennik producenta z bazy (ulotka KR Center ze skilla wycena-drzwi). AI wskazuje wiersz, kwotę
  // wstawia kod; czego nie dopasuje, zostaje za 0 zł i niżej blokuje PDF („BRAK CEN”).
  let cennikOpis: string | null = null
  const bezCenyF = (p: Pozycja) => p.netto_szt === 0 && !CELOWO_ZERO.test(`${p.nazwa} ${p.opis}`)
  if (pozycje.some(bezCenyF) && producentZCennikiem(producent)) {
    const kontekst = [o.konfiguracja_tekst ?? '', poprawkaTekst ? `Poprawka handlowca: ${poprawkaTekst}` : '', lead?.podsumowanie ? `Notatka / rozmowa z klientem: ${lead.podsumowanie}` : '']
      .filter(Boolean).join('\n\n')
    const wc = await wycenaZCennika(db, pozycje, producent, kontekst, bezCenyF, zuzycie)
    if (wc.wycenione) {
      pozycje = wc.pozycje
      cennikOpis = `Cennik ${producentZCennikiem(producent)}`
      if (!producent) producent = producentZCennikiem(producent)
      for (let i = sprawdz.length - 1; i >= 0; i--) if (/brak ceny w pliku|nie zawiera żadnych cen|pozycje bez ceny/i.test(sprawdz[i])) sprawdz.splice(i, 1)
    }
    sprawdz.unshift(...wc.uwagi)
  }

  // sumy i VAT (kod)
  const sumy = sumaNetto(pozycje, uslugi)
  const warunki = { z_montazem: o.z_montazem !== false, lokal_mieszkalny: o.lokal_mieszkalny, rodzaj_lokalu: o.rodzaj_lokalu, powierzchnia_m2: o.powierzchnia_m2 != null ? Number(o.powierzchnia_m2) : null }
  const vat: WynikVat = stawkaZPliku ? policzVatZPliku(sumy.razem, stawkaZPliku, warunki, limity) : policzVat(sumy.razem, warunki, limity)
  if (vat.uwaga) sprawdz.unshift(vat.uwaga)
  if (!stawkaZPliku) sprawdz.push(`Konfiguracja producenta nie podaje stawki VAT; przyjęto ${vat.stawka} wg danych o obiekcie. Jeśli producent wystawił konfigurację z inną stawką, popraw.`)
  if (o.z_montazem !== false && !uslugi.some((x) => /monta/i.test(x.nazwa))) sprawdz.push('Oferta „z montażem”, ale w usługach nie ma pozycji montażu. Dodaj kwotę montażu (poprawka) albo oznacz ofertę jako bez montażu.')
  if (!zakres) sprawdz.push('Brak zdania o zakresie oferty (co obejmuje, czego nie): dopisz w poprawce, np. „Towar z montażem, dostawa i wniesienie wliczone, bez obróbki murarskiej”.')
  if (!lead?.email) sprawdz.push('Brak adresu e-mail klienta.')

  // 27.11 (Tymek): pozycja towaru za 0 zł = brak ceny w konfiguracji → bez PDF-a i maila (wcześniej powstawał PDF z drzwiami po 0 zł,
  // np. gdy wklejono sam opis bez cen). Zero celowe (gratis, w cenie, w komplecie) przechodzi; rabaty (ujemne) też.
  const bezCeny = pozycje.filter((p) => p.netto_szt === 0 && !CELOWO_ZERO.test(`${p.nazwa} ${p.opis}`))
  const brakCen = bezCeny.length > 0
  if (brakCen) {
    for (let i = sprawdz.length - 1; i >= 0; i--) if (/brak ceny w pliku/i.test(sprawdz[i])) sprawdz.splice(i, 1)
    const nazwy = bezCeny.slice(0, 4).map((p) => `„${p.nazwa}”`).join(', ') + (bezCeny.length > 4 ? ` i ${bezCeny.length - 4} innych` : '')
    sprawdz.unshift(`${BRAK_CEN_PREFIX} ${bezCeny.length} ${bezCeny.length === 1 ? 'pozycja nie ma' : bezCeny.length < 5 ? 'pozycje nie mają' : 'pozycji nie ma'} ceny: ${nazwy}. ` +
      `PDF i mail nie powstały, żeby klient nie dostał oferty z cenami 0 zł. Wpisz ceny w poprawce, np. „${bezCeny[0].nazwa}: [cena] zł netto za szt.”. ` +
      'Pozycja ma być za darmo? Napisz w poprawce „… gratis”.')
  }

  // numer, daty
  let numer = o.numer
  if (!numer && !brakCen) {
    const { data: n, error } = await db.rpc('nastepny_numer_oferty')
    if (error || typeof n !== 'string') throw new Error('Nie nadano numeru oferty: ' + (error?.message ?? '?'))
    numer = n
  }
  const dzis = new Date()
  const waznoscDni = Number(u.oferta_waznosc_dni ?? '14') || 14
  const waznaDo = new Date(dzis.getTime() + waznoscDni * 86400_000)
  const MIESIACE = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia']
  const [dd, mmm, rrrr] = dataPL(dzis).split('.')
  const dataSlownie = `${Number(dd)} ${MIESIACE[Number(mmm) - 1]} ${rrrr}`
  const miejscowosc = (u.firma_salon ?? '').match(/\d{2}-\d{3}\s+([^,]+)/)?.[1]?.trim() || 'Wodzisław Śląski'
  if (brakCen) return await zapiszBezCen(db, o, { pozycje, uslugi, zakres, producent, streszczenie, sprawdz, zuzycie, userId, trybPoprawki, poprawkaTekst, poprawkaWynik, bezCeny: bezCeny.length })
  if (!numer) throw new Error('Brak numeru oferty')

  const dotyczy = (!trybPoprawki && streszczenie) ? streszczenie : (trybPoprawki && o.streszczenie) ? o.streszczenie
    : pozycje.length ? `${pozycje[0].nazwa}${pozycje.length > 1 ? ` i ${pozycje.length - 1} poz. dodatkowych` : ''}` : null
  const zeSklepuJest = pozycje.some((p) => p.opis === 'ze sklepu podrzwi.pl')
  const tylkoSklep = zeSklepuJest && pozycje.every((p) => p.opis === 'ze sklepu podrzwi.pl')
  const podstawaCen = `${tylkoSklep ? 'Ceny sklepu podrzwi.pl' : cennikOpis ?? `Konfiguracja producenta${producent ? ` ${producent}` : ''}`}${zeSklepuJest && !tylkoSklep ? ' · pozycje ze sklepu wg cen podrzwi.pl' : ''}${uslugi.length ? ' · usługi wg cennika Po Drzwi' : ''}`

  // #159: imię w PDF i mail w stylu handlowca oferty (zlecający / wpisujący poprawkę → ostatnio piszący do klienta → domyślny)
  const styl = await stylHandlowca(db, o.handlowiec ?? userId, o.lead_id)

  // PDF
  const czcionki = await zaladujCzcionki(db)
  const logo = await zaladujLogo(db)
  const dane: DaneOferty = {
    numer, data: dataPL(dzis), data_slownie: dataSlownie, miejscowosc, wazna_do: dataPL(waznaDo), waznosc_dni: waznoscDni,
    klient: { nazwa: lead?.nazwa ?? null, telefon: lead?.telefon ?? null, email: lead?.email ?? null, miejscowosc: lead?.miejscowosc ?? null },
    producent, dotyczy, podstawa_cen: podstawaCen, handlowiec: { imie: styl.imie || HANDLOWIEC.imie, tel: u.firma_tel ?? '+48 504 800 103', email: u.firma_email ?? 'kontakt@podrzwi.pl' },
    pozycje, uslugi, sumy, vat, zakres, uwagi: [], firma: u, logo,
  }
  const pdf = await generujPdf(dane, czcionki)
  const sciezka = `${o.lead_id ?? 'bez-klienta'}/oferta-${numer.replace(/\//g, '-')}-v${trybPoprawki ? o.wersja + 1 : o.wersja}.pdf`
  const { error: eU } = await db.storage.from(BUCKET).upload(sciezka, pdf, { contentType: 'application/pdf', upsert: true })
  if (eU) throw new Error('Nie zapisano PDF w buckecie: ' + eU.message)

  // mail (AI, krótki)
  const pm = promptMailaOficjalnego({
    klient: lead?.nazwa ?? null, numer, producent, streszczenie, brutto: fmt(vat.brutto), stawka: vat.stawka, zakres,
    waznaDo: dataPL(waznaDo), uslugi: uslugi.map((x) => x.nazwa), kontekst: lead?.podsumowanie ?? null, uwagiHandlowca: uwagiDoMaila, mailWzor,
    zMontazem: o.z_montazem !== false,
  }, styl)
  const rm = await claudeJson<Mail>(pm.system, pm.user, SCHEMA_MAIL, 'low', 'mail')
  zuzycie.push(rm.zuzycie)

  const koszt = sumaKosztu(zuzycie)
  const pola = {
    numer, producent, pozycje, uslugi, zakres, netto: sumy.razem, vat_stawka: vat.stawka, vat_kwota: vat.vat, brutto: vat.brutto, streszczenie: trybPoprawki ? o.streszczenie : streszczenie,
    vat_uwaga: (vat.zrodlo === 'plik' ? 'Stawka VAT z konfiguracji producenta. ' : '') + (vat.warunek8 ?? vat.uwaga ?? '') || null,
    plik_pdf: sciezka, sprawdz, zalozenia: [], mail_do: lead?.email ?? o.mail_do ?? null, mail_temat: rm.dane.temat, mail_tresc: rm.dane.tresc, mail_styl: stylDoZapisu(styl, true),
    koszt_ai_usd: koszt, zuzycie_tokenow: zuzycie, status: 'do_sprawdzenia', liczenie_od: null, uwagi: null as string | null,
  }
  let ofertaId = o.id
  let wersja = o.wersja
  if (trybPoprawki) {
    wersja = o.wersja + 1
    const { data: nowa, error } = await db.from('oferty').insert({
      ...pola, lead_id: o.lead_id, rodzaj: 'oficjalna', wersja, poprzednia_id: o.id, handlowiec: o.handlowiec,
      konfiguracja_plik: o.konfiguracja_plik, konfiguracja_pliki: o.konfiguracja_pliki ?? [], konfiguracja_tekst: o.konfiguracja_tekst, sklep_tekst: o.sklep_tekst ?? null, z_montazem: o.z_montazem, lokal_mieszkalny: o.lokal_mieszkalny,
      rodzaj_lokalu: o.rodzaj_lokalu, powierzchnia_m2: o.powierzchnia_m2, poprawka: poprawkaTekst, poprawka_wynik: poprawkaWynik,
    }).select('id').single()
    if (error) throw new Error('Nie zapisano nowej wersji: ' + error.message)
    ofertaId = nowa.id
    await db.from('oferty').update({ status: 'robocza', liczenie_od: null }).eq('id', o.id)
    await zdarzenie(db, { lead_id: o.lead_id, oferta_id: ofertaId, typ: 'poprawka', kto: userId,
      opis: `Oferta ${numer} v${o.wersja} → v${wersja}: „${poprawkaTekst.slice(0, 200)}” | ${poprawkaWynik?.streszczenie ?? ''} | brutto ${fmt(vat.brutto)} zł`,
      dane: { niezrozumiane: poprawkaWynik?.niezrozumiane ?? [], koszt_usd: koszt, rodzaj: 'oficjalna' } })
  } else {
    const { error } = await db.from('oferty').update(pola).eq('id', o.id)
    if (error) throw new Error('Nie zapisano oferty: ' + error.message)
    await zdarzenie(db, { lead_id: o.lead_id, oferta_id: o.id, typ: 'przeliczono', kto: userId,
      opis: `Oferta oficjalna ${numer}: ${pozycje.length} poz. + ${uslugi.length} usł. | netto ${fmt(sumy.razem)} zł | VAT ${vat.stawka} | brutto ${fmt(vat.brutto)} zł | PDF gotowy`,
      dane: { koszt_usd: koszt, sprawdz, rodzaj: 'oficjalna' } })
  }
  if (o.lead_id) {
    await db.from('leady').update({ nastepna_akcja: 'przygotuj_oferte', akcja_opis: `Sprawdź i wyślij ofertę nr ${numer} (PDF): ${fmt(vat.brutto)} zł brutto z VAT ${vat.stawka}${producent ? `, ${producent}` : ''}`.slice(0, 500) }).eq('id', o.lead_id)
  }
  return { oferta_id: ofertaId, wersja, numer, netto: sumy.razem, vat: vat.stawka, brutto: vat.brutto, plik_pdf: sciezka, pozycji: pozycje.length, koszt_usd: Number(koszt.toFixed(4)) }
}

// --------------------------------------------------------------------------------------------
/** Prefiks pierwszego punktu „sprawdź” przy ofercie zatrzymanej bez cen (aplikacja pokazuje wtedy krok „Uzupełnij ceny”). */
const BRAK_CEN_PREFIX = 'BRAK CEN:'
/** Pozycja za 0 zł świadomie (nie blokuje PDF-a). */
const CELOWO_ZERO = /gratis|w cenie|w komplecie|wliczon|bez dopłat|bez dopłaty|bezpłatn/i

/** Oferta zatrzymana: pozycje zapisane (żeby poprawka z cenami miała na czym pracować), bez numeru, PDF-a, maila i kwot. */
async function zapiszBezCen(db: SupabaseClient, o: Oferta, w: {
  pozycje: Pozycja[]; uslugi: Usluga[]; zakres: string | null; producent: string | null; streszczenie: string; sprawdz: string[]; zuzycie: Zuzycie[]
  userId: string | null; trybPoprawki: boolean; poprawkaTekst: string; poprawkaWynik: PoprawkaPdf | null; bezCeny: number
}) {
  const koszt = sumaKosztu(w.zuzycie)
  const pola = {
    numer: o.numer, producent: w.producent, pozycje: w.pozycje, uslugi: w.uslugi, zakres: w.zakres, netto: null, vat_stawka: null, vat_kwota: null, brutto: null,
    streszczenie: w.trybPoprawki ? o.streszczenie : w.streszczenie, vat_uwaga: null, plik_pdf: null, sprawdz: w.sprawdz, zalozenia: [],
    mail_temat: null, mail_tresc: null, koszt_ai_usd: koszt, zuzycie_tokenow: w.zuzycie, status: 'do_sprawdzenia', liczenie_od: null, uwagi: null as string | null,
  }
  let ofertaId = o.id
  let wersja = o.wersja
  if (w.trybPoprawki) {
    wersja = o.wersja + 1
    const { data: nowa, error } = await db.from('oferty').insert({
      ...pola, lead_id: o.lead_id, rodzaj: 'oficjalna', wersja, poprzednia_id: o.id, handlowiec: o.handlowiec, mail_do: o.mail_do,
      konfiguracja_plik: o.konfiguracja_plik, konfiguracja_pliki: o.konfiguracja_pliki ?? [], konfiguracja_tekst: o.konfiguracja_tekst, sklep_tekst: o.sklep_tekst ?? null, z_montazem: o.z_montazem, lokal_mieszkalny: o.lokal_mieszkalny,
      rodzaj_lokalu: o.rodzaj_lokalu, powierzchnia_m2: o.powierzchnia_m2, poprawka: w.poprawkaTekst, poprawka_wynik: w.poprawkaWynik,
    }).select('id').single()
    if (error) throw new Error('Nie zapisano nowej wersji: ' + error.message)
    ofertaId = nowa.id
    await db.from('oferty').update({ status: 'robocza', liczenie_od: null }).eq('id', o.id)
  } else {
    const { error } = await db.from('oferty').update(pola).eq('id', o.id)
    if (error) throw new Error('Nie zapisano oferty: ' + error.message)
  }
  await zdarzenie(db, { lead_id: o.lead_id, oferta_id: ofertaId, typ: 'przeliczono', kto: w.userId,
    opis: `Oferta oficjalna${o.numer ? ` ${o.numer}` : ''} v${wersja}: ${w.bezCeny} poz. bez ceny, PDF wstrzymany do uzupełnienia cen`,
    dane: { koszt_usd: koszt, sprawdz: w.sprawdz, rodzaj: 'oficjalna', brak_cen: w.bezCeny } })
  if (o.lead_id) {
    await db.from('leady').update({ nastepna_akcja: 'przygotuj_oferte', akcja_opis: `Uzupełnij ceny w ofercie${o.numer ? ` nr ${o.numer}` : ''}: ${w.bezCeny} poz. bez ceny, PDF nie powstał`.slice(0, 500) }).eq('id', o.lead_id)
  }
  return { oferta_id: ofertaId, wersja, numer: o.numer, brak_cen: w.bezCeny, plik_pdf: null, pozycji: w.pozycje.length, koszt_usd: Number(koszt.toFixed(4)) }
}

async function ustawienia(db: SupabaseClient): Promise<Record<string, string | null>> {
  const { data } = await db.from('ustawienia').select('klucz, wartosc')
  const out: Record<string, string | null> = {}
  for (const r of data ?? []) out[r.klucz] = r.wartosc
  return out
}

/** Czcionki Poppins: najpierw bucket (szablon/), przy braku pobranie z CDN i zapis do bucketu na przyszłość. */
async function zaladujCzcionki(db: SupabaseClient): Promise<Czcionki> {
  if (czcionkiCache) return czcionkiCache
  const jedna = async (c: { sciezka: string; url: string }): Promise<Uint8Array> => {
    const { data } = await db.storage.from(BUCKET).download(c.sciezka)
    if (data && data.size > 10_000) return new Uint8Array(await data.arrayBuffer())
    const r = await fetch(c.url)
    if (!r.ok) throw new Error(`Nie pobrano czcionki ${c.url}: HTTP ${r.status}`)
    const bajty = new Uint8Array(await r.arrayBuffer())
    await db.storage.from(BUCKET).upload(c.sciezka, bajty, { contentType: 'font/ttf', upsert: true })
    return bajty
  }
  czcionkiCache = { light: await jedna(CZCIONKI.light), regular: await jedna(CZCIONKI.regular), medium: await jedna(CZCIONKI.medium), semibold: await jedna(CZCIONKI.semibold) }
  return czcionkiCache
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
