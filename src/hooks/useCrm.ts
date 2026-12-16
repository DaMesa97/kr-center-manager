// =====================================================================
// Dostęp do danych modułu „CRM Po Drzwi” (schemat `crm`, brief 14.11.2026).
// Wszystko przez supabase.schema('crm') — PostgREST musi mieć schemat `crm`
// na liście Exposed schemas, inaczej dostajemy PGRST106 (crmErrorFrom tłumaczy
// to na komunikat dla admina). RLS: osoba bez dostępu widzi puste wyniki.
// Frontend TYLKO czyta i zmienia status oferty (wyslana / przelicz); logikę
// ofert (nowa wersja po poprawce, mail, cena) robi Edge Function drugiej sesji.
// =====================================================================
import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import type {
  CrmAlertTest,
  CrmEtykieta,
  CrmLead,
  CrmMail,
  CrmOferta,
  CrmPocztaTest,
  CrmPomocStrona,
  CrmPoprawkaRow,
  CrmRozmowa,
  CrmSkrzynka,
  CrmSprawdzenieSkrzynek,
  CrmUstawienie,
  CrmZamowienieKlienta,
  CrmZasada,
  CrmZdarzenie,
} from '../types/crm'
import { CRM_AKCJA, zdarzenieLabel } from '../types/crm'
import { CRM_DOKUMENTY_BUCKET, CRM_EDGE_DOKUMENTY, CRM_EDGE_SZKIC, CRM_FOLLOW_UP_DAYS, CRM_LOGO_PATH, CRM_NAGRANIE_BUCKET, CRM_OPEN_STATUSES, CRM_PROBKI_STYLU_ILE } from '../types/crm'
import type { CrmDokument, CrmDokumentOdp, CrmDuplikat, CrmDuplikatLeada, CrmDzienWolny, CrmHistoriaWyslanych, CrmLicznik, CrmSzkic, CrmSzkicOdp, CrmMailOfertyOdp, CrmUsluga, CrmZamknijZadanie } from '../types/crm'
import { fnErrorMessage } from '../lib/fnError'
import { klientStatusPoOdstapieniu } from '../lib/crmUmowa'
import { normalizujNip, nipPoprawny } from '../lib/nip'
import { normalizePlPhone } from '../utils/crmPhone'
import { isoLocal } from '../utils/crmTermin'
import { fetchAllPages } from '../lib/fetchPaged'
import type { ProbaRow } from '../lib/crmProba'
import type { Order } from '../types'
import type { BlStatus, Powiazanie, ReklamacjaKr, ZamowienieSklep } from '../lib/crmZamowienia'
import { REKLAMACJA_STATUS, REKLAMACJA_WYNIK, numerReklamacji, type CrmReklamacja } from '../lib/crmReklamacje'
import { parsePowierzchnia } from '../lib/crmWynik'

const crm = () => supabase.schema('crm')

export type CrmError = {
  kind: 'schema_not_exposed' | 'no_access' | 'other' | 'duplikat'
  message: string
  /** 24.11: 'duplikat' — inny klient ma już ten telefon / e-mail; ekran proponuje połączenie (polacz_leady) */
  inny?: { id: string; nazwa: string | null; telefon: string | null; email: string | null; status: string }
}

export function crmErrorFrom(e: { code?: string; message?: string } | null | undefined): CrmError | null {
  if (!e) return null
  const code = String(e.code ?? '')
  if (code === 'PGRST106') {
    return {
      kind: 'schema_not_exposed',
      message:
        'Schemat „crm” nie jest wystawiony w API Supabase. Administrator: panel Supabase → Project Settings → Data API → Exposed schemas → dopisać „crm”.',
    }
  }
  if (code === '42501') return { kind: 'no_access', message: 'Brak dostępu do danych CRM Po Drzwi.' }
  return { kind: 'other', message: e.message || 'Nieznany błąd' }
}

const LEAD_EMBED = 'lead:leady(id, nazwa, miejscowosc, telefon, email, kategoria, status, nastepna_akcja, nastepny_krok, akcja_opis, wynik_at)'
const OFERTA_LIST_COLS =
  'id, lead_id, rozmowa_id, wersja, poprzednia_id, status, produkt, cena_razem, dostawa, dostawa_koszt, koszyk_zgodny, sprawdz, mail_do, wyslano_at, liczenie_od, uwagi, created_at, updated_at, rodzaj, numer, brutto, netto, vat_stawka, plik_pdf, konfiguracja_plik, konfiguracja_pliki, z_montazem, streszczenie, nazwa'

type Result<T> = { data: T; error: CrmError | null }

/**
 * Oferty do sprawdzenia bez tych, których klient ma już wynik (zamówił / przegrał) — tam nie ma czego wysyłać.
 * 27.11 (testy agentów): oferta zrobiona PO wyniku (np. klient zamówił w sklepie, potem oferta z montażem pod umowę) zostaje.
 */
export function bezZamknietychKlientow<T extends { created_at?: string | null; lead?: { status?: string | null; wynik_at?: string | null } | null }>(rows: T[]): T[] {
  return rows.filter((o) => {
    if (o.lead?.status !== 'wygrany' && o.lead?.status !== 'przegrany') return true
    const wynik = o.lead?.wynik_at ? Date.parse(o.lead.wynik_at) : NaN
    const powstala = o.created_at ? Date.parse(o.created_at) : NaN
    return Number.isFinite(wynik) && Number.isFinite(powstala) && powstala > wynik
  })
}

export async function fetchOferty(onlyOpen: boolean): Promise<Result<CrmOferta[]>> {
  let q = crm()
    .from('oferty')
    .select(`${OFERTA_LIST_COLS}, ${LEAD_EMBED}`)
    .order('created_at', { ascending: false })
    .limit(300)
  if (onlyOpen) q = q.in('status', [...CRM_OPEN_STATUSES])
  const { data, error } = await q
  const rows = (data ?? []) as unknown as CrmOferta[]
  // 27.11 (Tymek): „Do sprawdzenia” bez ofert klientów, którzy już zamówili albo przegrali — robił się śmietnik
  return { data: onlyOpen ? bezZamknietychKlientow(rows) : rows, error: crmErrorFrom(error) }
}

export async function fetchOferta(id: string): Promise<Result<CrmOferta | null>> {
  const { data, error } = await crm().from('oferty').select('*, lead:leady(*)').eq('id', id).maybeSingle()
  return { data: (data ?? null) as unknown as CrmOferta | null, error: crmErrorFrom(error) }
}

/** Wszystkie wersje ofert leada (łańcuch poprzednia_id układamy po stronie widoku). */
export async function fetchOfertyLeada(leadId: string): Promise<Result<CrmOferta[]>> {
  const { data, error } = await crm()
    .from('oferty')
    // testy 27.11 (runda 3): bez `pozycje` blokada „Umowa” przy cenach 0 zł (pozycjeBezCeny) nigdy nie działała
    .select(`${OFERTA_LIST_COLS}, pozycje`)
    .eq('lead_id', leadId)
    .order('wersja', { ascending: true })
    .order('created_at', { ascending: true })
  return { data: (data ?? []) as unknown as CrmOferta[], error: crmErrorFrom(error) }
}

export async function fetchZdarzenia(filter: { ofertaId?: string; leadId?: string }): Promise<Result<CrmZdarzenie[]>> {
  // 500 NAJNOWSZYCH (malejąco + odwrócenie) — rosnąco z limitem przy bogatej historii ucinało najświeższe zdarzenia
  let q = crm().from('zdarzenia').select('*').order('created_at', { ascending: false }).limit(500)
  if (filter.ofertaId) q = q.eq('oferta_id', filter.ofertaId)
  else if (filter.leadId) q = q.eq('lead_id', filter.leadId)
  const { data, error } = await q
  return { data: ((data ?? []) as unknown as CrmZdarzenie[]).reverse(), error: crmErrorFrom(error) }
}

export async function fetchLead(id: string): Promise<Result<CrmLead | null>> {
  const { data, error } = await crm().from('leady').select('*').eq('id', id).maybeSingle()
  return { data: (data ?? null) as unknown as CrmLead | null, error: crmErrorFrom(error) }
}

export async function fetchRozmowy(leadId: string): Promise<Result<CrmRozmowa[]>> {
  const { data, error } = await crm()
    .from('rozmowy')
    .select('*')
    .eq('lead_id', leadId)
    .order('data_rozmowy', { ascending: false, nullsFirst: false })
  return { data: (data ?? []) as unknown as CrmRozmowa[], error: crmErrorFrom(error) }
}

const isoDatePlusDays = (days: number): string => {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return isoLocal(d) // lokalna data (toISOString = UTC, po północy dawał wczoraj)
}

/**
 * „Wysłane”: status=wyslana, wyslano_at=now(), sprawdzil=ja + zdarzenie `wyslano`.
 * Pilot (brief pkt 6): frontend czyści akcję na leadzie i ustawia follow_up za 3 dni.
 */
/** error = status oferty się nie zmienił; bezFollowUpu = oferta wysłana, ale zadanie follow-up nie zapisało się (zwiad 21.11 — wcześniej tylko console.warn, a toast obiecywał follow-up) */
export async function markOfertaWyslana(oferta: CrmOferta, userId: string): Promise<{ error: CrmError | null; bezFollowUpu?: string; zadanieBezZmian?: boolean }> {
  const { error } = await crm()
    .from('oferty')
    .update({ status: 'wyslana', wyslano_at: new Date().toISOString(), sprawdzil: userId })
    .eq('id', oferta.id)
  if (error) return { error: crmErrorFrom(error) }
  const { error: zErr } = await crm().from('zdarzenia').insert({
    lead_id: oferta.lead_id,
    oferta_id: oferta.id,
    typ: 'wyslano',
    opis: `Mail do ${oferta.mail_do || 'klienta'} wysłany przez handlowca (z aplikacji)`,
    kto: userId,
  })
  // zdarzenie to historia, nie blokujemy na nim — status już zmieniony
  if (zErr) console.warn('crm.zdarzenia wyslano:', zErr.message)
  if (oferta.lead_id) {
    const cena = oferta.cena_razem != null ? ` (${Math.round(Number(oferta.cena_razem))} zł)` : ''
    const { data: lRows, error: lErr } = await crm()
      .from('leady')
      .update({
        nastepna_akcja: 'follow_up',
        nastepny_krok: isoDatePlusDays(CRM_FOLLOW_UP_DAYS),
        akcja_opis: `Follow-up po ofercie v${oferta.wersja}${cena}: zapytaj, czy klient podjął decyzję.`,
        akcja_od: new Date().toISOString(),
      })
      .eq('id', oferta.lead_id)
      // runda 4 (tester CRM): bez warunku nadpisywało umówiony pomiar / montaż / reklamację i dawało „Zapytaj
      // o decyzję” klientowi, który już zamówił — te same warunki co trigger crm.po_wyslaniu_oferty, plus nie dla wygranego
      .or('nastepna_akcja.is.null,nastepna_akcja.in.(przygotuj_oferte,follow_up,dopytaj)')
      .neq('status', 'wygrany')
      .select('id')
    if (lErr) {
      console.warn('crm.leady follow_up:', lErr.message)
      return { error: null, bezFollowUpu: lErr.message }
    }
    // runda 5: warunek nie objął klienta (umówiony pomiar / montaż / reklamacja albo „Zamówił”) — mówimy to wprost
    if (!lRows || lRows.length === 0) return { error: null, zadanieBezZmian: true }
  }
  return { error: null }
}

/** „Przelicz”: poprawka=tekst, status=przelicz. Nową wersję tworzy backend (trigger → crm-oferta). */
export async function requestOfertaPrzelicz(oferta: CrmOferta, poprawka: string, userId?: string | null): Promise<CrmError | null> {
  // 24.11 (Tymek): handlowiec = kto zlecił — crm-oferta pisze mail w jego stylu, nie domyślnej Magdaleny
  const { error } = await crm().from('oferty').update({ poprawka, status: 'przelicz', ...(userId ? { handlowiec: userId } : {}) }).eq('id', oferta.id)
  return crmErrorFrom(error)
}

/** Ponowienie po „BŁĄD systemu”: ten sam update statusu, poprawka bez zmian. */
/** Handlowiec przeczytał ustalenia z rozmowy / maila i chce policzyć ofertę (status wstrzymana → przelicz). */
export async function zlecOferteWstrzymana(ofertaId: string): Promise<CrmError | null> {
  const { error } = await crm().rpc('zlec_oferte_wstrzymana', { p_oferta_id: ofertaId })
  return crmErrorFrom(error)
}

/**
 * 21.11 (oferta v2): poprawka ustaleń PRZED pierwszym liczeniem (status wstrzymana). crm-oferta przy świeżej
 * ofercie czyta oferty.analiza (całość idzie do promptu doboru i maila), a nie pole poprawka — więc dopisujemy
 * „poprawka_handlowca” do analizy tej oferty i zlecamy liczenie jak „Ustalenia OK”.
 */
export async function poprawUstaleniaIPolicz(oferta: CrmOferta, tekst: string): Promise<CrmError | null> {
  const t = tekst.trim()
  if (!t) return { kind: 'other', message: 'Wpisz, co poprawić' }
  if (!oferta.analiza || typeof oferta.analiza !== 'object') return { kind: 'other', message: 'Ta oferta nie ma zapisanych ustaleń — popraw notatkę na karcie klienta i zleć ofertę stamtąd' }
  const poprzednia = typeof (oferta.analiza as Record<string, unknown>).poprawka_handlowca === 'string' ? String((oferta.analiza as Record<string, unknown>).poprawka_handlowca) : ''
  const analiza = { ...(oferta.analiza as Record<string, unknown>), poprawka_handlowca: poprzednia ? `${poprzednia}\n${t}` : t }
  const { error } = await crm().from('oferty').update({ analiza }).eq('id', oferta.id).eq('status', 'wstrzymana')
  if (error) return crmErrorFrom(error)
  return zlecOferteWstrzymana(oferta.id)
}

export async function retryOfertaPrzelicz(oferta: CrmOferta, userId?: string | null): Promise<CrmError | null> {
  const { error } = await crm().from('oferty').update({ status: 'przelicz', ...(userId ? { handlowiec: userId } : {}) }).eq('id', oferta.id)
  return crmErrorFrom(error)
}

/**
 * 24.11 (Tymek, Perzanowski): system nie dobrał produktu i zadał pytania (oferty.pytania). Odpowiedzi handlowca
 * dopisujemy do oferty.analiza.odpowiedzi_handlowca (cała analiza idzie do promptu doboru, prefiltr szuka w nich linii
 * i wzoru) i zlecamy liczenie od nowa (status przelicz → trigger → crm-oferta). Tylko oferta w do_sprawdzenia.
 */
export async function odpowiedzIPolicz(oferta: CrmOferta, tekst: string, userId: string | null): Promise<CrmError | null> {
  const t = tekst.trim()
  if (!t) return { kind: 'other', message: 'Odpowiedz przynajmniej na jedno pytanie' }
  if (!oferta.analiza || typeof oferta.analiza !== 'object') return { kind: 'other', message: 'Ta oferta nie ma zapisanych ustaleń — zleć ofertę od nowa z karty klienta' }
  const poprzednie = typeof oferta.analiza.odpowiedzi_handlowca === 'string' ? oferta.analiza.odpowiedzi_handlowca : ''
  const analiza = { ...oferta.analiza, odpowiedzi_handlowca: poprzednie ? `${poprzednie}\n${t}` : t }
  const { data, error } = await crm().from('oferty').update({ analiza, status: 'przelicz', liczenie_od: null, ...(userId ? { handlowiec: userId } : {}) }).eq('id', oferta.id).eq('status', 'do_sprawdzenia').select('id')
  if (error) return crmErrorFrom(error)
  if (!data?.length) return { kind: 'other', message: 'Ta oferta nie czeka już na odpowiedzi (ktoś ją właśnie przeliczył albo zmienił)' }
  const { error: zErr } = await crm().from('zdarzenia').insert({
    lead_id: oferta.lead_id, oferta_id: oferta.id, typ: 'oferta_zlecona', kto: userId,
    opis: `Handlowiec odpowiedział na pytania systemu — oferta liczy się od nowa: ${t.slice(0, 300)}`,
    dane: { zrodlo: 'klik', odpowiedzi: t },
  })
  if (zErr) console.warn('crm.zdarzenia oferta_zlecona:', zErr.message)
  return null
}

// ---- Zadania handlowca = kolumny na leadzie (brief pkt 6) ----

export type CrmZadanieRow = CrmLead & {
  /** aktywna oferta leada (przelicz / do_sprawdzenia), jeśli jest */
  oferta?: Pick<CrmOferta, 'id' | 'status' | 'wersja' | 'cena_razem' | 'liczenie_od' | 'nazwa'> | null
}

export async function fetchZadania(): Promise<Result<CrmZadanieRow[]>> {
  const { data, error } = await crm()
    .from('leady')
    .select('*')
    .not('nastepna_akcja', 'is', null)
    .order('nastepny_krok', { ascending: true, nullsFirst: false })
    .order('akcja_od', { ascending: true })
    .limit(300)
  if (error) return { data: [], error: crmErrorFrom(error) }
  const leads = (data ?? []) as unknown as CrmLead[]
  const ids = leads.map((l) => l.id)
  const byLead = new Map<string, CrmZadanieRow['oferta']>()
  if (ids.length > 0) {
    const { data: ofs } = await crm()
      .from('oferty')
      .select('id, lead_id, status, wersja, cena_razem, liczenie_od, nazwa')
      .in('lead_id', ids)
      .in('status', [...CRM_OPEN_STATUSES])
      .order('wersja', { ascending: false })
    for (const o of (ofs ?? []) as Array<{ id: string; lead_id: string; status: string; wersja: number; cena_razem: number | null; liczenie_od: string | null; nazwa: string | null }>) {
      if (!byLead.has(o.lead_id)) byLead.set(o.lead_id, o)
    }
  }
  return { data: leads.map((l) => ({ ...l, oferta: byLead.get(l.id) ?? null })), error: null }
}

/**
 * „Zrobione” z następnym krokiem (brief pkt 20): rpc crm.zamknij_zadanie sam zapisuje zdarzenie zadanie_zrobione,
 * ustawia następne zadanie (nastepna_akcja + termin za N dni + opis) i przy wyslano_oferte status klienta 'oferta'.
 * Z nastepna_akcja=null zamyka bez kolejnego kroku; na kliencie bez zadania po prostu ustawia nowe („Dodaj zadanie”).
 */
/** Wynik klienta (brief pkt 31): 'w_grze' = „Przywróć do gry”. */
export type CrmWynik = 'wygrany' | 'przegrany' | 'w_grze'

/**
 * rpc crm.oznacz_wynik: status leada + powód/notatka/kto/kiedy, zamyka zadanie, oferta → zaakceptowana
 * (wygrany) albo wysłane → odrzucona (przegrany), zdarzenie do historii. Przywrócenie stawia nowe zadanie.
 */
export async function oznaczWynik(
  leadId: string,
  wynik: CrmWynik,
  opts: { powod?: string | null; notatka?: string | null; ofertaId?: string | null } = {},
): Promise<CrmError | null> {
  const { error } = await crm().rpc('oznacz_wynik', {
    p_lead_id: leadId,
    p_wynik: wynik,
    p_powod: opts.powod ?? null,
    p_notatka: opts.notatka?.trim() || null,
    p_oferta_id: opts.ofertaId ?? null,
  })
  // funkcji nie ma w bazie (np. stara baza testowa) — nic nie zapisujemy bokiem
  if (error && error.code === 'PGRST202') {
    return { kind: 'other', message: 'Oznaczanie wyniku czeka jeszcze na aktualizację bazy CRM — spróbuj za chwilę.' }
  }
  // pozostałe błędy serwer zwraca jako wyjątki po polsku (brak powodu, notatka przy „inne”, oferta innego klienta) — pokazujemy wprost
  if (error) return { kind: 'other', message: error.message || 'Nie udało się zapisać wyniku' }
  return null
}

/**
 * Brief pkt 32 (29.11): kolejne zamówienie u klienta, który już zamówił. Klient „Zamówił” wraca do gry (status
 * „Ma ofertę”), a poprzednie zamówienie zostaje w crm.zamowienia_klienta i w statystykach (inaczej niż „Cofnij »Zamówił«”).
 */
export async function noweZamowienie(leadId: string, notatka?: string | null): Promise<CrmError | null> {
  const { error } = await crm().rpc('nowe_zamowienie', { p_lead_id: leadId, p_notatka: notatka?.trim() || null })
  if (error && error.code === 'PGRST202') {
    return { kind: 'other', message: '„Nowe zamówienie” czeka jeszcze na aktualizację bazy CRM — spróbuj za chwilę.' }
  }
  // wyjątki serwera są po polsku (np. „Klient nie ma jeszcze zamówienia – zwykła nowa oferta wystarczy”)
  if (error) return { kind: 'other', message: error.message || 'Nie udało się zapisać nowego zamówienia' }
  return null
}

/**
 * Zamówienia klienta (widok crm.zamowienia_klienta, brief pkt 32): jedno zdarzenie „wygrany” = jedno zamówienie,
 * bez cofniętych. Bez `leadId` — wszystkie (statystyki), wtedy z autorem zamówienia (kto) z crm.zdarzenia.
 */
export async function fetchZamowieniaKlienta(leadId?: string): Promise<Result<CrmZamowienieKlienta[]>> {
  const { data, error } = await fetchAllPages<CrmZamowienieKlienta>(
    (from, to) => {
      let q = crm().from('zamowienia_klienta').select('lead_id, zdarzenie_id, zamowiono_at, kwota, zrodlo, bl_id, oferta_id, opis')
      if (leadId) q = q.eq('lead_id', leadId)
      return q.order('zamowiono_at', { ascending: false }).order('zdarzenie_id', { ascending: false }).range(from, to)
    },
    { max: 10000 },
  )
  if (error) {
    // widoku nie ma jeszcze w bazie — karta i statystyki działają jak przed 29.11
    if (error.code === 'PGRST205' || error.code === '42P01') return { data: [], error: null }
    return { data: [], error: crmErrorFrom(error) }
  }
  const rows: CrmZamowienieKlienta[] = (data ?? []).map((r) => ({ ...r, kwota: r.kwota == null ? null : Number(r.kwota) }))
  if (!leadId && rows.length) {
    // autor zamówienia (statystyki „kto zamknął”) — widok go nie ma, bierzemy z samych zdarzeń „wygrany”
    const kto = await fetchAllPages<{ id: number; kto: string | null }>(
      (from, to) => crm().from('zdarzenia').select('id, kto').eq('typ', 'wygrany').order('id').range(from, to),
      { max: 10000 },
    )
    if (!kto.error) {
      const m = new Map(kto.data.map((z) => [Number(z.id), z.kto]))
      for (const r of rows) r.kto = m.get(Number(r.zdarzenie_id)) ?? null
    }
  }
  return { data: rows, error: null }
}

/**
 * #167 (23.11): lejek Nowy → „Ma ofertę” ręcznie — oferta poszła poza systemem (mail z Outlooka, PDF
 * z LiczOkno). Rpc dopisuje zdarzenie „oferta wysłana poza systemem” i ustawia status 'oferta';
 * zadanie klienta zostaje. Zamknięty klient (zamówił / przegrany) → wyjątek po polsku z serwera.
 */
export async function oznaczOfertePozaSystemem(leadId: string, notatka?: string | null): Promise<CrmError | null> {
  const { error } = await crm().rpc('oznacz_oferte_poza_systemem', { p_lead_id: leadId, p_notatka: notatka?.trim() || null })
  if (error && error.code === 'PGRST202') return { kind: 'other', message: 'Ta funkcja czeka jeszcze na aktualizację bazy CRM — spróbuj za chwilę.' }
  if (error) return { kind: 'other', message: error.message || 'Nie udało się oznaczyć oferty' }
  return null
}

export async function zamknijZadanie(leadId: string, z: CrmZamknijZadanie): Promise<CrmError | null> {
  const { error } = await crm().rpc('zamknij_zadanie', {
    p_lead_id: leadId,
    p_nastepna_akcja: z.nastepna_akcja,
    p_za_dni: z.za_dni,
    p_opis: z.opis?.trim() || null,
    p_wyslano_oferte: z.wyslano_oferte,
  })
  if (error) return crmErrorFrom(error)
  // konkretna data z kalendarza: rpc liczy dziś+za_dni po czasie serwera (UTC), więc dopinamy dokładny termin;
  // trigger leady_termin_roboczy sam przesunie weekend/święto
  if (z.nastepna_akcja && z.termin) {
    const { error: e2 } = await crm().from('leady').update({ nastepny_krok: z.termin }).eq('id', leadId)
    if (e2) return crmErrorFrom(e2)
  }
  return null
}

// ---- Kontakty (brief pkt 20): wszyscy klienci + ostatnia oferta ----

// ── Usuwanie (zgłoszenie #142, Tymek 16.11): klient, oferta, zadanie ──────────
// RLS: leady/oferty = ALL dla osób z dostępem do CRM; FK kaskadowe (oferty, rozmowy,
// zdarzenia, dokumenty) sprzątają resztę, maile zostają bez lead_id. Pliki PDF z bucketu
// crm-dokumenty usuwamy najlepiej jak się da (błąd pliku nie blokuje usunięcia rekordu).
async function removeCrmFiles(paths: Array<string | null | undefined>): Promise<void> {
  const list = paths.filter((p): p is string => !!p && p.trim().length > 0)
  if (list.length === 0) return
  const { error } = await supabase.storage.from('crm-dokumenty').remove(list)
  if (error) console.warn('[CRM] nie usunięto plików:', error.message)
}

/**
 * D20 (28.11, RODO): usuwanie w funkcji serwerowej crm-dokumenty (akcja 'usun') — rekord jako użytkownik, potem pliki
 * z bucketu (aplikacja nie ma prawa kasować plików). 'stara_funkcja' = crm-dokumenty jeszcze bez tej akcji
 * („Nieznana akcja”) → usuwamy po staremu z aplikacji (rekord, potem próba skasowania plików).
 */
async function usunPrzezSerwer(body: { lead_id?: string; oferta_id?: string }): Promise<CrmError | null | 'stara_funkcja'> {
  try {
    const { data, error } = await supabase.functions.invoke<{ ok?: boolean; error?: string; blad_plikow?: string | null }>(CRM_EDGE_DOKUMENTY, { body: { akcja: 'usun', ...body } })
    if (error) {
      const msg = await fnErrorMessage(error, 'Funkcja crm-dokumenty nie odpowiada')
      return /Nieznana akcja/i.test(msg) ? 'stara_funkcja' : { kind: 'other', message: msg }
    }
    if (!data?.ok) return { kind: 'other', message: data?.error ?? 'Pusta odpowiedź funkcji crm-dokumenty' }
    if (data.blad_plikow) console.warn('[CRM] rekord usunięty, część plików została:', data.blad_plikow)
    return null
  } catch (e) {
    return { kind: 'other', message: e instanceof Error ? e.message : String(e) }
  }
}

/** Usuwa klienta razem z ofertami, rozmowami, historią, dokumentami i plikami PDF (D20). Nieodwracalne. */
export async function deleteLead(id: string): Promise<CrmError | null> {
  const r = await usunPrzezSerwer({ lead_id: id })
  if (r !== 'stara_funkcja') return r
  const [{ data: of }, { data: dk }] = await Promise.all([
    crm().from('oferty').select('plik_pdf').eq('lead_id', id),
    crm().from('dokumenty').select('plik_pdf').eq('lead_id', id),
  ])
  const { error } = await crm().from('leady').delete().eq('id', id)
  if (error) return crmErrorFrom(error)
  // dopiero po usunięciu rekordu (wcześniej odwrotnie: błąd usunięcia zostawiał klienta bez plików)
  await removeCrmFiles([...(of ?? []), ...(dk ?? [])].map((r) => (r as { plik_pdf: string | null }).plik_pdf))
  return null
}

/** Usuwa jedną ofertę (i jej zdarzenia); dokumenty i maile tracą tylko powiązanie. */
/** 21.11: tytuł oferty (null = podpowiedź). Oferta PDF: wszystkie wersje z tym samym numerem; zdarzenie w historii klienta. */
export async function nazwijOferte(oferta: Pick<CrmOferta, 'id' | 'lead_id' | 'numer' | 'rodzaj' | 'nazwa'>, nazwa: string | null, userId: string): Promise<CrmError | null> {
  const n = nazwa?.trim() ? nazwa.trim().slice(0, 120) : null
  let q = crm().from('oferty').update({ nazwa: n })
  q = oferta.rodzaj === 'oficjalna' && oferta.numer && oferta.lead_id ? q.eq('lead_id', oferta.lead_id).eq('numer', oferta.numer) : q.eq('id', oferta.id)
  const { error } = await q
  if (error) return crmErrorFrom(error)
  if (oferta.lead_id) {
    await crm().from('zdarzenia').insert({
      lead_id: oferta.lead_id,
      oferta_id: oferta.id,
      typ: 'oferta_nazwa',
      opis: n ? `Tytuł oferty: „${n}”${oferta.nazwa ? ` (było „${oferta.nazwa}”)` : ''}` : 'Usunięto tytuł oferty',
      kto: userId,
      dane: { zrodlo: 'klik', z: oferta.nazwa ?? null, na: n },
    })
  }
  return null
}

export async function deleteOferta(oferta: Pick<CrmOferta, 'id' | 'plik_pdf'>): Promise<CrmError | null> {
  const r = await usunPrzezSerwer({ oferta_id: oferta.id })
  if (r !== 'stara_funkcja') return r
  const { error } = await crm().from('oferty').delete().eq('id', oferta.id)
  if (error) return crmErrorFrom(error)
  await removeCrmFiles([oferta.plik_pdf])
  return null
}

/** Zmienia zadanie (typ / termin / opis) bez oznaczania „zrobione” — termin przelicza trigger dni roboczych. */
export async function edytujZadanie(lead: CrmLead, z: CrmZamknijZadanie, userId: string): Promise<CrmError | null> {
  if (!z.nastepna_akcja) return { kind: 'other', message: 'Wybierz rodzaj zadania' }
  const dzis = new Date()
  const termin = new Date(dzis.getFullYear(), dzis.getMonth(), dzis.getDate() + Math.max(0, z.za_dni))
  const terminIso = z.termin || `${termin.getFullYear()}-${String(termin.getMonth() + 1).padStart(2, '0')}-${String(termin.getDate()).padStart(2, '0')}`
  const opis = `${CRM_AKCJA[z.nastepna_akcja]?.hint ?? ''}${z.opis ? ` ${z.opis}` : ''}`.trim().slice(0, 500)
  const { error } = await crm().from('leady').update({ nastepna_akcja: z.nastepna_akcja, nastepny_krok: terminIso, akcja_opis: opis || null, akcja_od: new Date().toISOString() }).eq('id', lead.id)
  if (error) return crmErrorFrom(error)
  await crm().from('zdarzenia').insert({
    lead_id: lead.id,
    typ: 'zadanie_zmienione',
    opis: `Zmieniono zadanie: ${lead.nastepna_akcja ?? '—'} → ${z.nastepna_akcja}, termin ${terminIso}${z.opis ? ` · ${z.opis}` : ''}`.slice(0, 500),
    kto: userId,
    dane: { zrodlo: 'klik', z: lead.nastepna_akcja, na: z.nastepna_akcja },
  })
  return null
}

/** #162: ręczna wartość klienta (null = wróć do kwoty z oferty); ślad w historii: wartosc_zmieniona (kto i kiedy). */
export async function ustawWartoscKlienta(lead: CrmLead, kwota: number | null, userId: string): Promise<CrmError | null> {
  const { error } = await crm().from('leady').update({ wartosc_szac: kwota }).eq('id', lead.id)
  if (error) return crmErrorFrom(error)
  const fmt = (v: number | null) =>
    v == null ? '—' : `${Number(v).toLocaleString('pl-PL', Number.isInteger(Number(v)) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`
  await crm().from('zdarzenia').insert({
    lead_id: lead.id,
    typ: 'wartosc_zmieniona',
    opis: kwota == null ? `Usunięto wartość wpisaną ręcznie (${fmt(lead.wartosc_szac)}) — liczy się kwota z oferty` : `Wartość klienta wpisana ręcznie: ${fmt(kwota)}${lead.wartosc_szac != null ? ` (było ${fmt(lead.wartosc_szac)})` : ''}`,
    kto: userId,
    dane: { zrodlo: 'klik', z: lead.wartosc_szac, na: kwota },
  })
  return null
}

/** Zdejmuje zadanie z klienta bez oznaczania „zrobione” (ślad w historii: zadanie_usuniete). */
export async function usunZadanie(lead: CrmLead, userId: string): Promise<CrmError | null> {
  const { error } = await crm().from('leady').update({ nastepna_akcja: null, nastepny_krok: null, akcja_opis: null, akcja_od: null }).eq('id', lead.id)
  if (error) return crmErrorFrom(error)
  await crm().from('zdarzenia').insert({
    lead_id: lead.id,
    typ: 'zadanie_usuniete',
    opis: `Usunięto zadanie: ${lead.nastepna_akcja ?? ''} ${lead.akcja_opis ?? ''}`.trim(),
    kto: userId,
    dane: { zrodlo: 'klik', akcja: lead.nastepna_akcja },
  })
  return null
}

export type CrmKontaktRow = CrmLead & {
  ostatnia_oferta?: Pick<CrmOferta, 'id' | 'status' | 'wersja' | 'cena_razem' | 'rodzaj' | 'numer' | 'brutto' | 'created_at' | 'nazwa'> | null
}

/** Statystyki CRM (21.11): wysłane oferty z kwotą i datą wysłania (do 5000). */
export async function fetchOfertyWyslane(): Promise<Result<Array<{ lead_id: string | null; wyslano_at: string | null; rodzaj: string | null; brutto: number | null; cena_razem: number | null }>>> {
  // porcjami po 1000 — PostgREST ucina odpowiedź do 1000 wierszy, .limit(5000) po cichu dawał 1000 (zwiad 21.11)
  const { data, error } = await fetchAllPages<{ lead_id: string | null; wyslano_at: string | null; rodzaj: string | null; brutto: number | null; cena_razem: number | null }>(
    (from, to) => crm().from('oferty').select('lead_id, wyslano_at, rodzaj, brutto, cena_razem').not('wyslano_at', 'is', null).order('wyslano_at', { ascending: false }).order('id', { ascending: false }).range(from, to),
    { max: 5000 },
  )
  return { data: (data ?? []) as Array<{ lead_id: string | null; wyslano_at: string | null; rodzaj: string | null; brutto: number | null; cena_razem: number | null }>, error: crmErrorFrom(error) }
}

/** 28.11 tryb próbny: oceny „wysłałbym sam” z widoku crm.v_oferty_proba (od 28.11, porcjami). */
export async function fetchProbaOfert(): Promise<Result<ProbaRow[]>> {
  const { data, error } = await fetchAllPages<ProbaRow>(
    (from, to) => crm().from('v_oferty_proba').select('id, kategoria, od_reki, wyslalbym, powody, wyslana, poprawek, bez_zmian, w_toku').order('created_at', { ascending: false }).order('id').range(from, to),
    { max: 5000 },
  )
  return { data: (data ?? []) as ProbaRow[], error: crmErrorFrom(error) }
}

export async function fetchKontakty(): Promise<Result<CrmKontaktRow[]>> {
  const { data, error } = await fetchAllPages<CrmLead>(
    (from, to) => crm().from('leady').select('*').order('updated_at', { ascending: false }).order('id', { ascending: false }).range(from, to).overrideTypes<CrmLead[], { merge: false }>(),
    { max: 5000 },
  )
  if (error) return { data: [], error: crmErrorFrom(error) }
  const leads = (data ?? []) as unknown as CrmLead[]
  const byLead = new Map<string, CrmKontaktRow['ostatnia_oferta']>()
  // ostatnia oferta per klient (najnowsza wersja, każdy status) — jedno zapytanie, porcjami po 200 id
  const ids = leads.map((l) => l.id)
  for (let i = 0; i < ids.length; i += 200) {
    const { data: ofs } = await crm()
      .from('oferty')
      .select('id, lead_id, status, wersja, cena_razem, rodzaj, numer, brutto, created_at, nazwa')
      .in('lead_id', ids.slice(i, i + 200))
      .neq('status', 'robocza')
      .order('created_at', { ascending: false })
    for (const o of (ofs ?? []) as Array<NonNullable<CrmKontaktRow['ostatnia_oferta']> & { lead_id: string }>) {
      if (!byLead.has(o.lead_id)) byLead.set(o.lead_id, o)
    }
  }
  return { data: leads.map((l) => ({ ...l, ostatnia_oferta: byLead.get(l.id) ?? null })), error: null }
}

/** 03.12: osoby z dostępem do CRM (do wyboru opiekuna). */
export async function fetchUzytkownicyCrm(): Promise<Result<Array<{ id: string; nazwa: string }>>> {
  const { data, error } = await crm().rpc('uzytkownicy_crm')
  return { data: (data ?? []) as Array<{ id: string; nazwa: string }>, error: crmErrorFrom(error) }
}

/** 03.12: opiekun klienta (null = bez opiekuna); historia zmian zapisuje się w bazie (trigger). */
export async function ustawOpiekuna(leadId: string, opiekun: string | null): Promise<CrmError | null> {
  const { error } = await crm().from('leady').update({ opiekun }).eq('id', leadId)
  return crmErrorFrom(error)
}

/** Dane kontaktowe klienta (karta klienta, edycja): telefon normalizowany do +48…, 23505 = numer już jest u innego klienta. */
export async function updateLeadDane(id: string, d: { nazwa: string; telefon: string; email: string; miejscowosc: string; profil_social?: string; zrodlo?: string | null; zrodlo_szczegol?: string; firma?: CrmFirmaPola }): Promise<CrmError | null> {
  if (d.firma && d.firma.nip.trim() && !nipPoprawny(d.firma.nip)) return { kind: 'other', message: 'NIP jest niepoprawny — 10 cyfr, sprawdź, czy nie ma literówki.' }
  const telefon = d.telefon.trim() ? normalizePlPhone(d.telefon) : null
  if (d.telefon.trim() && !telefon) return { kind: 'other', message: 'Nieprawidłowy numer telefonu — wpisz 9 cyfr albo z prefiksem +48.' }
  const email = d.email.trim().toLowerCase() || null
  const profil_social = (d.profil_social ?? '').trim() || null
  // #166: klient z Facebooka/Instagrama może mieć tylko profil
  if (!telefon && !email && !profil_social) return { kind: 'other', message: 'Klient musi mieć telefon, e-mail albo profil (Facebook / Instagram).' }
  // 24.11 (Tymek): ten sam telefon / e-mail ma już inny klient (np. zamówienie ze sklepu założyło drugi wpis) —
  // zamiast suchego błędu zwracamy 'duplikat' z danymi tamtego klienta, a ekran proponuje połączenie obu w jednego
  const warunki: string[] = []
  if (telefon) warunki.push(`telefon.eq.${telefon}`)
  // testy 27.11 (runda 3): adres bez cudzysłowu — przecinek psuł zapytanie, a błąd był pomijany (kontrola duplikatu znikała)
  if (email) warunki.push(`email.ilike."${email.replace(/["\\%]/g, '')}"`)
  if (warunki.length) {
    const { data: inni, error: blDup } = await crm().from('leady').select('id, nazwa, telefon, email, status').neq('id', id).or(warunki.join(',')).limit(1)
    if (blDup) return { kind: 'other', message: `Nie sprawdzono, czy inny klient ma ten telefon / e-mail: ${blDup.message}` }
    const inny = (inni?.[0] ?? null) as CrmError['inny'] | null
    if (inny) {
      const czym = telefon && inny.telefon === telefon ? `numer ${telefon}` : `adres ${email}`
      return { kind: 'duplikat', message: `Ten ${czym} ma już klient „${inny.nazwa || inny.telefon || inny.email || '?'}”.`, inny }
    }
  }
  const { error } = await crm()
    .from('leady')
    .update({
      nazwa: d.nazwa.trim() || null, telefon, email, miejscowosc: d.miejscowosc.trim() || null, profil_social,
      // 27.11 (CRM v3): źródło i jego szczegół poprawiane w „Edytuj dane klienta” (tylko gdy ekran je przysłał)
      ...(d.zrodlo !== undefined ? { zrodlo: d.zrodlo || null } : {}),
      ...(d.zrodlo_szczegol !== undefined ? { zrodlo_szczegol: d.zrodlo_szczegol.trim() || null } : {}),
      // 27.11: firma klienta (NIP + dane z rejestru) — tylko gdy ekran je przysłał
      ...(d.firma ? firmaDoZapisu(d.firma) : {}),
    })
    .eq('id', id)
  if (error?.code === '23505') return { kind: 'other', message: 'Inny klient ma już ten numer telefonu.' }
  return crmErrorFrom(error)
}

// ---- Oferta oficjalna z montażem, PDF (brief pkt 21) ----

/** brief pkt 29: rpc przyjmuje maks. 10 plików, crm-oferta-pdf czyta razem do 20 MB */
export const KONFIGURACJA_MAX_PLIKOW = 10
export const KONFIGURACJA_MAX_MB_RAZEM = 20

/** Wszystkie pliki konfiguracji oferty (pkt 29); starsze wiersze mają tylko konfiguracja_plik. */
export function konfiguracjaPliki(o: Pick<CrmOferta, 'konfiguracja_plik' | 'konfiguracja_pliki'>): string[] {
  const lista = Array.isArray(o.konfiguracja_pliki) ? o.konfiguracja_pliki.filter(Boolean) : []
  if (lista.length) return lista
  return o.konfiguracja_plik ? [o.konfiguracja_plik] : []
}

export type OfertaOficjalnaForm = {
  /** brief pkt 29 (#160): kilka plików naraz (w tym zrzuty wklejone Ctrl+V); razem z tekstem */
  konfiguracja_pliki: File[]
  konfiguracja_tekst: string
  /** 03.12: produkty ze sklepu podrzwi.pl w tej samej ofercie (link albo nazwa + ilość, po jednym w linii) */
  sklep_tekst: string
  producent: string
  uslugi: CrmUsluga[]
  zakres: string
  z_montazem: boolean
  lokal_mieszkalny: boolean | null
  rodzaj_lokalu: string
  powierzchnia_m2: string
}

/**
 * Upload plików z konfiguratora (PDF/JPG/PNG/WEBP/GIF) do crm-dokumenty + rpc zlec_oferte_oficjalna
 * → id oferty (po ~20–40 s do_sprawdzenia). Pkt 29: wiele plików + tekst razem; p_konfiguracja_plik
 * = pierwszy (zgodność), p_konfiguracja_pliki = wszystkie.
 */
export async function zlecOferteOficjalna(leadId: string, f: OfertaOficjalnaForm): Promise<Result<string | null>> {
  const pliki = f.konfiguracja_pliki.slice(0, KONFIGURACJA_MAX_PLIKOW)
  const sciezki: string[] = []
  const stamp = Date.now()
  for (let i = 0; i < pliki.length; i++) {
    const file = pliki[i]
    const ext = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '') || 'pdf'
    const sciezka = `${leadId}/konfiguracja-${stamp}-${i}.${ext}`
    const up = await supabase.storage.from(CRM_DOKUMENTY_BUCKET).upload(sciezka, file, { contentType: file.type || undefined, upsert: false })
    if (up.error) {
      // nie zostawiamy osieroconych plików z tej próby
      if (sciezki.length) await supabase.storage.from(CRM_DOKUMENTY_BUCKET).remove(sciezki)
      return { data: null, error: { kind: 'other', message: `Nie udało się wgrać pliku „${file.name}”: ${up.error.message}` } }
    }
    sciezki.push(sciezka)
  }
  const tekst = f.konfiguracja_tekst.trim() || null
  const sklep = f.sklep_tekst.trim() || null
  if (!sciezki.length && !tekst && !sklep) return { data: null, error: { kind: 'other', message: 'Dodaj plik z konfiguratora, wklej treść konfiguracji albo produkty ze sklepu.' } }
  // runda 10: „150 m2” / „ok. 150” dawały NaN i do bazy szedł null bez słowa (pole steruje kontrolą VAT 8%)
  const m2 = parsePowierzchnia(f.powierzchnia_m2)
  if (m2 != null && Number.isNaN(m2)) {
    if (sciezki.length) await supabase.storage.from(CRM_DOKUMENTY_BUCKET).remove(sciezki)
    return { data: null, error: { kind: 'other', message: `Nie rozumiem powierzchni „${f.powierzchnia_m2.trim()}” — wpisz samą liczbę m², np. 150 albo 82,5.` } }
  }
  const { data, error } = await crm().rpc('zlec_oferte_oficjalna', {
    p_lead_id: leadId,
    p_konfiguracja_plik: sciezki[0] ?? null,
    p_konfiguracja_tekst: tekst,
    p_uslugi: f.uslugi.filter((u) => u.nazwa.trim()).map((u) => ({ nazwa: u.nazwa.trim(), netto: Number(u.netto) || 0 })),
    p_zakres: f.zakres.trim() || null,
    p_z_montazem: f.z_montazem,
    p_lokal_mieszkalny: f.lokal_mieszkalny,
    p_rodzaj_lokalu: f.rodzaj_lokalu || null,
    p_powierzchnia_m2: m2,
    p_producent: f.producent.trim() || null,
    p_konfiguracja_pliki: sciezki,
    // 03.12: tylko gdy są — stara baza bez tego parametru dalej przyjmie zlecenie
    ...(sklep ? { p_sklep_tekst: sklep } : {}),
  })
  return { data: (data as string | null) ?? null, error: crmErrorFrom(error) }
}

// ---- Nowe liczenie ofert (04.12.2026, na razie test superadmina): tabela pozycji + pytania, funkcja crm-oferta-tabela ----
// Oferta ma crm.oferty.liczenie (jsonb) i nigdy nie dostaje statusu 'przelicz' — stary crm-oferta-pdf jej nie rusza.
// Logika pytań/sum/rabatu: supabase/functions/crm-oferta-tabela/logika.ts (ten sam plik liczy w funkcji i na ekranie).
export const CRM_EDGE_TABELA = 'crm-oferta-tabela'

/** Upload plików + rpc zlec_oferte_tabela (status robocza, liczenie.stan = czyta) + start odczytu w tle.
 *  tryb 'cennik': pliki = skan/zdjęcie rozpiski, tekst = rozpiska (mail klienta / wiadomość handlowca), ceny z cennika producenta. */
export async function zlecOferteTabela(leadId: string, f: OfertaOficjalnaForm, tryb: 'pdf' | 'cennik' | 'sklep' = 'pdf', zrodla?: number[] | null,
  /** 16.12: tekst handlowca osobno od maili / rozmów klienta (konfiguracja_tekst = handlowiec + źródła) i opisy plików (kolejność konfiguracja_pliki) */
  wejscie?: { handlowiec: string; pliki?: (string | null)[] }): Promise<Result<string | null>> {
  const pliki = f.konfiguracja_pliki.slice(0, KONFIGURACJA_MAX_PLIKOW)
  const sciezki: string[] = []
  const stamp = Date.now()
  for (let i = 0; i < pliki.length; i++) {
    const file = pliki[i]
    const ext = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '') || 'pdf'
    const sciezka = `${leadId}/konfiguracja-${stamp}-${i}.${ext}`
    const up = await supabase.storage.from(CRM_DOKUMENTY_BUCKET).upload(sciezka, file, { contentType: file.type || undefined, upsert: false })
    if (up.error) {
      if (sciezki.length) await supabase.storage.from(CRM_DOKUMENTY_BUCKET).remove(sciezki)
      return { data: null, error: { kind: 'other', message: `Nie udało się wgrać pliku „${file.name}”: ${up.error.message}` } }
    }
    sciezki.push(sciezka)
  }
  const tekst = f.konfiguracja_tekst.trim() || null
  const sklep = f.sklep_tekst.trim() || null
  if (!sciezki.length && !tekst && !sklep) return { data: null, error: { kind: 'other', message: 'Dodaj plik z konfiguratora, wklej treść konfiguracji albo produkty ze sklepu.' } }
  const m2 = parsePowierzchnia(f.powierzchnia_m2)
  if (m2 != null && Number.isNaN(m2)) {
    if (sciezki.length) await supabase.storage.from(CRM_DOKUMENTY_BUCKET).remove(sciezki)
    return { data: null, error: { kind: 'other', message: `Nie rozumiem powierzchni „${f.powierzchnia_m2.trim()}” — wpisz samą liczbę m², np. 150 albo 82,5.` } }
  }
  const { data, error } = await crm().rpc('zlec_oferte_tabela', {
    p_lead_id: leadId,
    p_konfiguracja_pliki: sciezki,
    p_konfiguracja_tekst: tekst,
    p_uslugi: f.uslugi.filter((u) => u.nazwa.trim()).map((u) => ({ nazwa: u.nazwa.trim(), netto: Number(u.netto) || 0, zrodlo: 'recznie' })),
    p_z_montazem: f.z_montazem,
    p_lokal_mieszkalny: f.lokal_mieszkalny,
    p_rodzaj_lokalu: f.rodzaj_lokalu || null,
    p_powierzchnia_m2: m2,
    p_producent: f.producent.trim() || null,
    p_sklep_tekst: sklep,
    p_tryb: tryb,
  })
  if (error) return { data: null, error: crmErrorFrom(error) }
  const id = (data as string | null) ?? null
  // odczyt rusza w tle; błąd startu nie kasuje oferty — ekran pokaże „Czytaj ponownie”
  // 06.12: rodzaj „Cennik” — wybrane cenniki (crm.cennik_zrodla.id) idą z odczytem i zostają w liczeniu oferty
  if (id) await ofertaTabelaAkcja(id, 'odczytaj', undefined, { ...(zrodla?.length ? { zrodla } : {}), ...(wejscie ? { wejscie } : {}) })
  return { data: id, error: null }
}

/** crm-oferta-tabela: 'odczytaj' (AI → tabela), 'generuj' (tabela → PDF + mail) albo 'zmiana' (wiadomość → propozycje do zatwierdzenia).
 *  Odpowiedź od razu, praca w tle (ekran słucha realtime). */
export async function ofertaTabelaAkcja(
  ofertaId: string, akcja: 'odczytaj' | 'generuj' | 'zmiana', tekst?: string, extra?: { zrodla?: number[]; wejscie?: { handlowiec: string; pliki?: (string | null)[] } },
): Promise<CrmError | null> {
  try {
    const { data, error } = await supabase.functions.invoke<{ ok?: boolean; error?: string }>(CRM_EDGE_TABELA, { body: { akcja, oferta_id: ofertaId, ...(tekst ? { tekst } : {}), ...(extra ?? {}) } })
    if (error) return { kind: 'other', message: await fnErrorMessage(error, 'Funkcja crm-oferta-tabela nie odpowiada') }
    if (!data?.ok) return { kind: 'other', message: data?.error || 'Funkcja crm-oferta-tabela nie przyjęła zlecenia' }
    return null
  } catch (e) {
    return { kind: 'other', message: e instanceof Error ? e.message : 'Błąd funkcji crm-oferta-tabela' }
  }
}

/** Zapis edycji tabeli (pozycje, usługi, liczenie: VAT, rabat, zakres) wprost w crm.oferty (RLS oferty_crm_all). */
export async function zapiszTabeleOferty(ofertaId: string, patch: Record<string, unknown>): Promise<CrmError | null> {
  const { error } = await crm().from('oferty').update(patch).eq('id', ofertaId)
  return crmErrorFrom(error)
}

/** Etap 3 nowego liczenia: katalog zdjęć modeli (crm.zdjecia_modeli) dla producentów oferty. */
export async function zdjeciaModeli(producenci: string[]): Promise<Result<{ producent: string; model: string; okleina_kolor: string | null; plik: string }[]>> {
  if (!producenci.length) return { data: [], error: null }
  const { data, error } = await crm().from('zdjecia_modeli').select('producent, model, okleina_kolor, plik').in('producent', producenci).limit(2000)
  return { data: data ?? [], error: crmErrorFrom(error) }
}

// ---- Cenniki producentów (05.12.2026): Ustawienia → Cenniki, funkcja crm-cennik ----
// Plik od producenta tniemy tu (PDF po 1 stronie, Excel po ~120 wierszy), części idą do crm-dokumenty/cenniki/…,
// funkcja czyta je przez AI w tle; źródło: czyta → do_zatwierdzenia → (Zatwierdź) gotowy, poprzednia edycja → archiwum.
export const CRM_EDGE_CENNIK = 'crm-cennik'
export type CrmCennikStan = 'czyta' | 'do_zatwierdzenia' | 'blad' | 'gotowy' | 'archiwum'
export type CrmCennikPostep = { czesci?: number; gotowe?: number; bledy?: number; bledne?: string[]; pozycji?: number; start?: string; koniec?: string }
export type CrmCennik = {
  id: number; producent: string; nazwa: string; edycja: string | null; grupa: string | null; rodzaj_drzwi: 'wewnetrzne' | 'zewnetrzne' | null
  stan: CrmCennikStan; aktywny: boolean; reguly: string | null; plik: string | null; plik_nazwa: string | null; zastepuje_id: number | null
  postep: CrmCennikPostep; koszt_ai_usd: number; created_at: string; zatwierdzono: string | null; pozycji: number
}
export type CrmCennikPozycja = {
  id: number; zrodlo_id: number; kategoria: string; symbol: string; okleina: string | null; kolor: string | null; dostepnosc: string | null
  wariant: string | null; szerokosci: string | null; mur_od_mm: number | null; mur_do_mm: number | null; netto: number | null; brutto: number | null
  strona: number | null; uwaga: string | null; do_sprawdzenia: boolean
}
export type CrmCennikCzesc = { id: number; nr: number; opis: string; stan: 'czeka' | 'czyta' | 'gotowe' | 'blad'; proby: number; pozycji: number | null; blad: string | null }
export type CrmCennikPorownanie = {
  jest_poprzednia: boolean; nowe?: number; usuniete?: number; wspolne?: number; zmienione?: number; srednia_zmiana_proc?: number | null
  najwieksze?: { kategoria: string; symbol: string; okleina: string | null; kolor: string | null; wariant: string | null; bylo: number; jest: number; proc: number }[]
  przyklady_nowych?: { kategoria: string; symbol: string; okleina: string | null; kolor: string | null; wariant: string | null; netto: number | null }[]
  przyklady_usunietych?: { kategoria: string; symbol: string; okleina: string | null; kolor: string | null; wariant: string | null; netto: number | null }[]
}
export type CrmCennikMeta = { producent: string; nazwa: string; edycja: string; rodzaj_drzwi: '' | 'wewnetrzne' | 'zewnetrzne'; reguly: string; zastepuje_id: number | null }

export async function fetchCenniki(): Promise<Result<CrmCennik[]>> {
  const { data, error } = await crm().from('cennik_zrodla').select('*, cennik_pozycje(count)').order('producent').order('created_at', { ascending: false })
  const rows = ((data ?? []) as unknown as (Omit<CrmCennik, 'pozycji'> & { cennik_pozycje?: { count: number }[] })[]).map(({ cennik_pozycje, ...z }) => ({
    ...z, postep: (z.postep ?? {}) as CrmCennikPostep, koszt_ai_usd: Number(z.koszt_ai_usd) || 0, pozycji: cennik_pozycje?.[0]?.count ?? 0,
  }))
  return { data: rows, error: crmErrorFrom(error) }
}

export async function fetchCennikPozycje(zrodloId: number): Promise<Result<CrmCennikPozycja[]>> {
  const { data, error } = await fetchAllPages<CrmCennikPozycja>(
    (from, to) => crm().from('cennik_pozycje')
      .select('id, zrodlo_id, kategoria, symbol, okleina, kolor, dostepnosc, wariant, szerokosci, mur_od_mm, mur_do_mm, netto, brutto, strona, uwaga, do_sprawdzenia')
      .eq('zrodlo_id', zrodloId).order('strona', { ascending: true, nullsFirst: false }).order('id').range(from, to),
    { max: 20000 },
  )
  const rows = (data ?? []).map((r) => ({ ...r, netto: r.netto == null ? null : Number(r.netto), brutto: r.brutto == null ? null : Number(r.brutto) }))
  return { data: rows, error: error ? crmErrorFrom(error) : null }
}

export async function fetchCennikCzesci(zrodloId: number): Promise<Result<CrmCennikCzesc[]>> {
  const { data, error } = await crm().from('cennik_import_czesci').select('id, nr, opis, stan, proby, pozycji, blad').eq('zrodlo_id', zrodloId).order('nr').limit(1000)
  return { data: (data ?? []) as CrmCennikCzesc[], error: crmErrorFrom(error) }
}

export async function cennikPorownanie(zrodloId: number): Promise<Result<CrmCennikPorownanie | null>> {
  const { data, error } = await crm().rpc('cennik_porownanie', { p_id: zrodloId })
  return { data: (data as CrmCennikPorownanie | null) ?? null, error: crmErrorFrom(error) }
}

/** Lista producentów z cennikiem do wyboru w formularzu oferty (domyślnie KR Center i DRE, zanim przyjdzie z bazy). */
export function useProducenciCennikow(): string[] {
  const [lista, setLista] = useState<string[]>(['KR Center', 'DRE'])
  useEffect(() => {
    let zyje = true
    void producenciCennikow().then((l) => { if (zyje && l.length) setLista(l) })
    return () => { zyje = false }
  }, [])
  return lista
}

/** 06.12: cenniki w użyciu do wyboru przy ofercie (rodzaj „Cennik”) — handlowiec może wskazać konkretny, np. Katalog Bastion. */
export type CrmCennikDoOferty = { id: number; producent: string; nazwa: string; edycja: string | null; rodzaj_drzwi: 'wewnetrzne' | 'zewnetrzne' | null }
export function useCennikiDoOfert(): CrmCennikDoOferty[] | null {
  const [lista, setLista] = useState<CrmCennikDoOferty[] | null>(null)
  useEffect(() => {
    let zyje = true
    void crm().from('cennik_zrodla').select('id, producent, nazwa, edycja, rodzaj_drzwi').eq('stan', 'gotowy').order('producent').order('nazwa')
      .then(({ data }) => { if (zyje) setLista((data ?? []) as CrmCennikDoOferty[]) })
    return () => { zyje = false }
  }, [])
  return lista
}

/** Producenci z cennikiem w użyciu (nowe liczenie ofert, rodzaj „Cennik”). */
export async function producenciCennikow(): Promise<string[]> {
  const { data } = await crm().from('cennik_zrodla').select('producent').eq('stan', 'gotowy')
  return [...new Set(((data ?? []) as { producent: string }[]).map((x) => x.producent))].sort((a, b) => a.localeCompare(b, 'pl'))
}

/** Akcje funkcji crm-cennik (ponow, zatwierdz, ustaw, pozycja, usun_pozycje, usun). */
export async function cennikAkcja<T = Record<string, unknown>>(akcja: string, body: Record<string, unknown>): Promise<Result<T | null>> {
  try {
    const { data, error } = await supabase.functions.invoke<T & { ok?: boolean; error?: string }>(CRM_EDGE_CENNIK, { body: { akcja, ...body } })
    if (error) return { data: null, error: { kind: 'other', message: await fnErrorMessage(error, 'Funkcja crm-cennik nie odpowiada') } }
    if (!data?.ok) return { data: null, error: { kind: 'other', message: data?.error || 'Funkcja crm-cennik nie przyjęła zlecenia' } }
    return { data, error: null }
  } catch (e) {
    return { data: null, error: { kind: 'other', message: e instanceof Error ? e.message : 'Błąd funkcji crm-cennik' } }
  }
}

const csvKomorka = (v: unknown): string => {
  const s = String(v ?? '').replace(/\r?\n/g, ' ').trim()
  return /[;"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Wgranie cennika: cięcie pliku na części, upload do crm-dokumenty/cenniki/<znacznik>/, start odczytu w crm-cennik. */
export async function wgrajCennik(file: File, meta: CrmCennikMeta, postep: (tekst: string) => void): Promise<Result<number | null>> {
  const ext = (file.name.split('.').pop() || '').toLowerCase()
  const folder = `cenniki/${Date.now()}`
  const wgrane: string[] = []
  const blad = async (message: string): Promise<Result<number | null>> => {
    if (wgrane.length) await supabase.storage.from(CRM_DOKUMENTY_BUCKET).remove(wgrane)
    return { data: null, error: { kind: 'other', message } }
  }
  const wgraj = async (sciezka: string, tresc: Blob, typ: string): Promise<string | null> => {
    for (let proba = 1; proba <= 3; proba++) {
      const { error } = await supabase.storage.from(CRM_DOKUMENTY_BUCKET).upload(sciezka, tresc, { contentType: typ, upsert: true })
      if (!error) { wgrane.push(sciezka); return null }
      if (proba === 3) return error.message
      await new Promise((r) => setTimeout(r, 1000 * proba))
    }
    return null
  }
  const czesci: { opis: string; plik?: string; tekst?: string; strona_od?: number }[] = []
  try {
    if (ext === 'pdf') {
      postep('Dzielę PDF na strony…')
      const { PDFDocument } = await import('pdf-lib')
      const src = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true })
      const n = src.getPageCount()
      if (!n) return blad('PDF nie ma stron')
      if (n > 400) return blad(`PDF ma ${n} stron — najwyżej 400. Podziel go na mniejsze pliki.`)
      let gotowe = 0
      const strona = async (i: number) => {
        const d = await PDFDocument.create()
        const [p] = await d.copyPages(src, [i])
        d.addPage(p)
        const sciezka = `${folder}/czesc-${String(i + 1).padStart(3, '0')}.pdf`
        const e = await wgraj(sciezka, new Blob([(await d.save()) as unknown as BlobPart], { type: 'application/pdf' }), 'application/pdf')
        if (e) throw new Error(`Nie udało się wgrać strony ${i + 1}: ${e}`)
        czesci[i] = { opis: `str. ${i + 1}`, plik: sciezka, strona_od: i + 1 }
        postep(`Wgrywam strony: ${++gotowe} z ${n}`)
      }
      for (let i = 0; i < n; i += 4) await Promise.all([i, i + 1, i + 2, i + 3].filter((k) => k < n).map(strona))
    } else if (['xlsx', 'xlsm', 'xls', 'csv', 'ods'].includes(ext)) {
      postep('Czytam arkusz…')
      const XLSX = await import('xlsx')
      const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' })
      for (const nazwa of wb.SheetNames) {
        const wiersze = (XLSX.utils.sheet_to_json(wb.Sheets[nazwa], { header: 1, blankrows: false, defval: '' }) as unknown[][])
          .filter((r) => r.some((c) => String(c ?? '').trim()))
        if (!wiersze.length) continue
        // pierwsze 3 wiersze (tytuł, nagłówki kolumn) idą do każdej części, żeby AI wiedziało, co jest w kolumnach
        const naglowek = wiersze.slice(0, Math.min(3, wiersze.length))
        const dane = wiersze.slice(naglowek.length)
        const porcje = dane.length ? Math.ceil(dane.length / 120) : 1
        for (let k = 0; k < porcje; k++) {
          const kawalek = dane.slice(k * 120, (k + 1) * 120)
          const od = naglowek.length + k * 120 + 1
          czesci.push({
            opis: `${nazwa}, wiersze ${kawalek.length ? `${od}–${od + kawalek.length - 1}` : `1–${naglowek.length}`}`,
            tekst: [...naglowek, ...kawalek].map((r) => r.map(csvKomorka).join(';')).join('\n'),
          })
        }
      }
      if (!czesci.length) return blad('Arkusz jest pusty')
    } else if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
      const typ = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
      const sciezka = `${folder}/czesc-001.${ext === 'jpeg' ? 'jpg' : ext}`
      const e = await wgraj(sciezka, file, typ)
      if (e) return blad(`Nie udało się wgrać pliku: ${e}`)
      czesci.push({ opis: 'zdjęcie', plik: sciezka, strona_od: 1 })
    } else {
      return blad('Wgraj PDF, Excel (xlsx, xls, csv) albo zdjęcie cennika')
    }
    if (czesci.length > 400) return blad(`Plik ma ${czesci.length} części — najwyżej 400. Podziel go na mniejsze pliki.`)
    // oryginał do wglądu (limit bucketu 25 MB — większy zostaje tylko w częściach)
    let plik: string | null = null
    if (file.size <= 25 * 1024 * 1024) {
      postep('Wgrywam oryginał…')
      const sciezka = `${folder}/oryginal.${ext.replace(/[^a-z0-9]/g, '') || 'bin'}`
      if (!(await wgraj(sciezka, file, file.type || 'application/octet-stream'))) plik = sciezka
    }
    postep('Zlecam odczyt…')
    const r = await cennikAkcja<{ id: number }>('wgraj', {
      ...meta, rodzaj_drzwi: meta.rodzaj_drzwi || null, plik, plik_nazwa: file.name, czesci,
    })
    if (r.error) return blad(r.error.message)
    return { data: r.data?.id ?? null, error: null }
  } catch (e) {
    return blad(e instanceof Error ? e.message : String(e))
  }
}

/** Linki do kilku plików z crm-dokumenty naraz (miniatury zdjęć modeli), ważne 10 min. */
export async function signedUrlsDokumentow(sciezki: string[]): Promise<Record<string, string>> {
  if (!sciezki.length) return {}
  const { data } = await supabase.storage.from(CRM_DOKUMENTY_BUCKET).createSignedUrls(sciezki, 600)
  const out: Record<string, string> = {}
  for (const x of data ?? []) if (x.path && x.signedUrl) out[x.path] = x.signedUrl
  return out
}

/** Link do pobrania dokumentu z prywatnego bucketu crm-dokumenty (PDF oferty, plik konfiguracji), ważny 10 min. */
export async function signedUrlDokument(sciezka: string): Promise<Result<string | null>> {
  const { data, error } = await supabase.storage.from(CRM_DOKUMENTY_BUCKET).createSignedUrl(sciezka, 600)
  return { data: data?.signedUrl ?? null, error: error ? { kind: 'other', message: error.message } : null }
}

/** Logo do nagłówka PDF (superadmin): zawsze pod szablon/logo.png, nadpisanie. */
export async function uploadLogo(file: File): Promise<CrmError | null> {
  const { error } = await supabase.storage.from(CRM_DOKUMENTY_BUCKET).upload(CRM_LOGO_PATH, file, { contentType: 'image/png', upsert: true })
  return error ? { kind: 'other', message: error.message } : null
}

// ---- Dokumenty klienta (brief pkt 22): karta pomiarowa / umowa / protokół ----

export async function fetchDokumenty(leadId: string): Promise<Result<CrmDokument[]>> {
  const { data, error } = await crm().from('dokumenty').select('*').eq('lead_id', leadId).order('created_at', { ascending: false })
  return { data: (data ?? []) as unknown as CrmDokument[], error: crmErrorFrom(error) }
}

/**
 * RLS: aplikacja zmienia w crm.dokumenty TYLKO status (np. umowa → wyslana po Autenti, → podpisana po podpisie).
 * `slad` (11.12, Paczka 4, F/U12): wpis `umowa_status` w historii klienta — było → jest, kto. Błąd wpisu
 * nie cofa zmiany statusu (to tylko historia).
 */
export async function updateDokumentStatus(
  id: string,
  status: string,
  slad?: { dokument: Pick<CrmDokument, 'lead_id' | 'oferta_id' | 'rodzaj' | 'numer' | 'status'>; userId: string | null },
): Promise<CrmError | null> {
  const { error } = await crm().from('dokumenty').update({ status, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) return crmErrorFrom(error)
  if (slad && slad.dokument.status !== status) {
    const d = slad.dokument
    const { error: zErr } = await crm().from('zdarzenia').insert({
      lead_id: d.lead_id,
      oferta_id: d.oferta_id,
      typ: 'umowa_status',
      opis: zdarzenieLabel('umowa_status', { rodzaj: d.rodzaj, numer: d.numer, bylo: d.status, jest: status }),
      kto: slad.userId,
      dane: { dokument_id: id, rodzaj: d.rodzaj, numer: d.numer, bylo: d.status, jest: status, zrodlo: 'klik' },
    })
    if (zErr) console.warn('[CRM] status dokumentu: nie zapisano zdarzenia w historii:', zErr.message)
  }
  return null
}

/**
 * D19 (28.11): odstąpienie od PODPISANEJ umowy → „anulowana”, powód w historii klienta (rpc crm.odstap_od_umowy;
 * trigger w bazie przepuszcza podpisana → anulowana tylko z tej funkcji). Baza bez migracji (PGRST202 — nie ma ani
 * rpc, ani blokady): zmiana statusu wprost + zdarzenie w historii, żeby powód nie przepadł.
 * D19 (doprecyzowanie): po migracji 20261128052200 rpc oznacza też klienta „Przegrany (rezygnacja)” i zwraca
 * klient_status — `klientStatus` ('przegrany' albo null, gdy baza tego jeszcze nie robi / klient już był przegrany).
 */
export async function odstapOdUmowy(
  d: Pick<CrmDokument, 'id' | 'lead_id' | 'oferta_id' | 'numer'>,
  powod: string,
  userId: string | null,
): Promise<{ error: CrmError | null; klientStatus: string | null }> {
  const { data, error } = await crm().rpc('odstap_od_umowy', { p_dokument_id: d.id, p_powod: powod })
  if (!error) return { error: null, klientStatus: klientStatusPoOdstapieniu(data) }
  if (error.code !== 'PGRST202') return { error: { kind: error.code === '42501' ? 'no_access' : 'other', message: error.message || 'Nie udało się zapisać odstąpienia od umowy' }, klientStatus: null }
  const e1 = await updateDokumentStatus(d.id, 'anulowana')
  if (e1) return { error: e1, klientStatus: null }
  const { error: e2 } = await crm().from('zdarzenia').insert({
    lead_id: d.lead_id,
    oferta_id: d.oferta_id,
    typ: 'umowa_odstapienie',
    opis: `Odstąpienie od umowy nr ${d.numer ?? '?'}: ${powod}.`,
    kto: userId,
    dane: { dokument_id: d.id, numer: d.numer, powod, zrodlo: 'klik' },
  })
  if (e2) console.warn('[CRM] odstąpienie od umowy: nie zapisano zdarzenia w historii:', e2.message)
  return { error: null, klientStatus: null }
}

export type GenerujDokument = {
  rodzaj: 'karta_pomiarowa' | 'umowa' | 'protokol'
  lead_id: string
  /** umowa: oferta oficjalna z montażem */
  oferta_id?: string
  /** regeneracja istniejącego dokumentu (umowa zachowuje numer); protokół: id umowy */
  dokument_id?: string
  dane: Record<string, unknown>
}

/**
 * Wywołanie Edge Function crm-dokumenty: synchronicznie (kilka sekund, zimny start do ~1 min),
 * z JWT użytkownika. 400 = brak danych („Brakuje: …”) — tekst błędu pokazujemy jak jest.
 */
export async function generujDokument(req: GenerujDokument): Promise<Result<CrmDokumentOdp | null>> {
  const { data: auth } = await supabase.auth.getUser()
  const body = { akcja: 'dokument', ...req, user_id: auth.user?.id ?? null }
  try {
    const { data, error } = await supabase.functions.invoke<CrmDokumentOdp>(CRM_EDGE_DOKUMENTY, { body })
    if (error) return { data: null, error: { kind: 'other', message: await fnErrorMessage(error, 'Funkcja crm-dokumenty nie odpowiada') } }
    if (!data?.ok || !data.dokument_id) return { data: null, error: { kind: 'other', message: (data as { error?: string } | null)?.error ?? 'Pusta odpowiedź funkcji crm-dokumenty' } }
    return { data, error: null }
  } catch (e) {
    return { data: null, error: { kind: 'other', message: e instanceof Error ? e.message : String(e) } }
  }
}

export async function fetchLiczniki(): Promise<Result<CrmLicznik[]>> {
  const { data, error } = await crm().from('liczniki').select('*').order('klucz')
  return { data: (data ?? []) as unknown as CrmLicznik[], error: crmErrorFrom(error) }
}

/** Numer startowy ofert: wartość = ostatni UŻYTY numer (następna oferta dostanie +1). */
export async function saveLicznik(klucz: string, wartosc: number): Promise<CrmError | null> {
  const { error } = await crm().from('liczniki').upsert({ klucz, wartosc, updated_at: new Date().toISOString() }, { onConflict: 'klucz' })
  return crmErrorFrom(error)
}

/** Rozmowy, których system nie przetworzył (sekcja „Błędy systemu”, tylko superadmin). */
export type CrmBladRozmowy = CrmRozmowa & {
  lead?: Pick<CrmLead, 'id' | 'nazwa' | 'telefon'> | null
  /** licznik ponowień z pg_cron (rozmowy.raw._proby, maks. 6) */
  proby?: string | null
}

export async function fetchBledyRozmow(): Promise<Result<CrmBladRozmowy[]>> {
  const { data, error } = await crm()
    .from('rozmowy')
    .select('id, lead_id, data_rozmowy, created_at, kierunek, czas_s, numer_dzwoniacego, status_przetwarzania, blad, proby:raw->>_proby, lead:leady(id, nazwa, telefon)')
    .eq('status_przetwarzania', 'blad')
    .order('data_rozmowy', { ascending: false, nullsFirst: false })
    .limit(50)
  return { data: (data ?? []) as unknown as CrmBladRozmowy[], error: crmErrorFrom(error) }
}

/** Imiona do kolumny „kto” w historii (profiles, schemat public). */
export async function fetchProfileNames(ids: string[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))]
  const out = new Map<string, string>()
  if (uniq.length === 0) return out
  const { data } = await supabase.from('profiles').select('id, full_name, initials').in('id', uniq)
  for (const r of (data ?? []) as Array<{ id: string; full_name?: string | null; initials?: string | null }>) {
    out.set(r.id, (r.full_name || r.initials || '').trim() || r.id.slice(0, 8))
  }
  return out
}

// ---- Dostęp do CRM (crm.dostep) — tylko superadmin pisze (RLS) ----

export type CrmDostepRow = { user_id: string; nadal: string | null; nadano_at: string; uwagi: string | null }

export async function fetchCrmDostep(): Promise<Result<CrmDostepRow[]>> {
  const { data, error } = await crm().from('dostep').select('user_id, nadal, nadano_at, uwagi')
  return { data: (data ?? []) as unknown as CrmDostepRow[], error: crmErrorFrom(error) }
}

export async function grantCrmDostep(userId: string, grantedBy: string): Promise<CrmError | null> {
  const { error } = await crm().from('dostep').insert({ user_id: userId, nadal: grantedBy })
  return crmErrorFrom(error)
}

export async function revokeCrmDostep(userId: string): Promise<CrmError | null> {
  const { error } = await crm().from('dostep').delete().eq('user_id', userId)
  return crmErrorFrom(error)
}

// ---- Skrzynki pocztowe (crm.skrzynki, brief pkt 11) ----
// Hasło: nigdy nie logujemy, nie trzymamy dłużej niż do zapisu, idzie TYLKO do
// rpc ustaw_skrzynke (vault) i do funkcji crm-mail-sent (test połączenia).

export async function fetchSkrzynki(): Promise<Result<CrmSkrzynka[]>> {
  const { data, error } = await crm().from('skrzynki').select('*').order('nazwa', { ascending: true })
  return { data: (data ?? []) as unknown as CrmSkrzynka[], error: crmErrorFrom(error) }
}

export type SkrzynkaForm = {
  nazwa: string
  host: string
  port: number
  login: string
  aktywna: boolean
  czyta_wyslane: boolean
  folder_wyslane: string
  czyta_odebrane: boolean
  folder_odebrane: string
  handlowiec: string
  /** właściciel (skrzynka osobista); null = wspólna. Zwykły użytkownik: rpc i tak wymusza auth.uid() */
  user_id: string | null
}

/** `id` null = nowa skrzynka. `haslo`: null = zostaw dotychczasowe, '' = usuń, tekst = ustaw (semantyka rpc). */
export async function saveSkrzynka(id: string | null, form: SkrzynkaForm, haslo: string | null): Promise<Result<CrmSkrzynka | null>> {
  const { data, error } = await crm().rpc('ustaw_skrzynke', {
    p_id: id,
    p_nazwa: form.nazwa.trim(),
    p_host: form.host.trim(),
    p_port: form.port,
    p_login: form.login.trim(),
    p_haslo: haslo,
    p_aktywna: form.aktywna,
    p_czyta_wyslane: form.czyta_wyslane,
    p_folder_wyslane: form.folder_wyslane.trim() || 'Sent',
    p_czyta_odebrane: form.czyta_odebrane,
    p_folder_odebrane: form.folder_odebrane.trim() || 'INBOX',
    p_handlowiec: form.handlowiec.trim() || null,
    p_user_id: form.user_id,
  })
  const row = Array.isArray(data) ? (data[0] ?? null) : (data ?? null)
  return { data: row as CrmSkrzynka | null, error: crmErrorFrom(error) }
}

/** Kasuje hasło z vault i wiersz; maile zostają (skrzynka_id → null), punkt startu przepada. */
export async function deleteSkrzynka(id: string): Promise<CrmError | null> {
  const { error } = await crm().rpc('usun_skrzynke', { p_id: id })
  return crmErrorFrom(error)
}

async function invokeMailSent<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('crm-mail-sent', { body })
  if (error) throw new Error(await fnErrorMessage(error, 'Funkcja crm-mail-sent nie odpowiada'))
  if (!data) throw new Error('Pusta odpowiedź funkcji crm-mail-sent')
  return data
}

/**
 * Załącznik maila na żądanie (27.11): funkcja pobiera wiadomość ze skrzynki IMAP, wycina plik nr `nr`
 * (kolejność jak crm.maile.zalaczniki), trzyma go w bucket crm-zalaczniki i zwraca podpisany link na 10 min.
 */
export async function linkZalacznika(mailId: string, nr: number): Promise<{ url: string } | { blad: string }> {
  try {
    const r = await invokeMailSent<{ ok?: boolean; url?: string; blad?: string; error?: string }>({ akcja: 'zalacznik', mail_id: mailId, nr })
    if (r.ok && r.url) return { url: r.url }
    return { blad: r.blad || r.error || 'Nie udało się pobrać załącznika' }
  } catch (e) {
    return { blad: e instanceof Error ? e.message : String(e) }
  }
}

/** 16.12: treść załącznika maila (do liczenia oferty) — link jak przy otwieraniu, potem pobranie pliku. */
export async function pobierzZalacznik(mailId: string, nr: number): Promise<{ dane: ArrayBuffer } | { blad: string }> {
  const l = await linkZalacznika(mailId, nr)
  if ('blad' in l) return l
  try {
    const r = await fetch(l.url)
    if (!r.ok) return { blad: `pobieranie ${r.status}` }
    return { dane: await r.arrayBuffer() }
  } catch (e) {
    return { blad: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * Test połączenia. Z `skrzynkaId` brakujące dane i hasło biorą się z bazy/sejfu, więc test
 * zapisanej skrzynki nie wymaga hasła; puste pola pomijamy (undefined), żeby funkcja je dopełniła.
 */
export async function testPoczta(
  skrzynkaId: string | null,
  form: Pick<SkrzynkaForm, 'host' | 'port' | 'login' | 'folder_wyslane'>,
  haslo: string,
): Promise<CrmPocztaTest> {
  return invokeMailSent<CrmPocztaTest>({
    akcja: 'test_poczty',
    skrzynka_id: skrzynkaId ?? undefined,
    host: form.host.trim() || undefined,
    port: form.port || undefined,
    login: form.login.trim() || undefined,
    haslo: haslo || undefined,
    folder: form.folder_wyslane.trim() || undefined,
  })
}

/** Ręczne „Sprawdź teraz”: bez id wszystkie aktywne, z id jedna (także nieaktywna). Cron robi to co 5 min. */
export async function sprawdzSkrzynki(skrzynkaId?: string): Promise<CrmSprawdzenieSkrzynek> {
  return invokeMailSent<CrmSprawdzenieSkrzynek>({ akcja: 'sprawdz_skrzynki', skrzynka_id: skrzynkaId ?? undefined })
}

/**
 * Import ostatnich N maili z folderu Wysłane sprzed punktu startu jako próbek stylu handlowca
 * (brief pkt 23; superadmin). Bez dopasowania do zadań — tylko crm.maile kierunek wychodzacy.
 */
export async function wczytajHistorieWyslanych(skrzynkaId: string, ile = CRM_PROBKI_STYLU_ILE): Promise<CrmHistoriaWyslanych> {
  return invokeMailSent<CrmHistoriaWyslanych>({ akcja: 'historia_wyslanych', skrzynka_id: skrzynkaId, ile })
}

/**
 * Szkic odpowiedzi mailowej (brief pkt 23): Edge Function crm-szkic, synchronicznie (10–40 s).
 * Handlowiec = zalogowany użytkownik (z JWT). `rodzaj` domyślnie z zadania (dopytaj/follow_up,
 * inne → odpowiedz); `uwagi` = „co zmienić”. 400 `{error}` (np. klient bez e-maila) pokazujemy dosłownie.
 */
export async function generujSzkic(leadId: string, opts: { rodzaj?: string; uwagi?: string } = {}): Promise<Result<CrmSzkic | null>> {
  try {
    const body: Record<string, unknown> = { akcja: 'szkic', lead_id: leadId }
    if (opts.rodzaj) body.rodzaj = opts.rodzaj
    if (opts.uwagi?.trim()) body.uwagi = opts.uwagi.trim()
    const { data, error } = await supabase.functions.invoke<CrmSzkicOdp>(CRM_EDGE_SZKIC, { body })
    if (error) return { data: null, error: { kind: 'other', message: await fnErrorMessage(error, 'Funkcja crm-szkic nie odpowiada') } }
    if (!data?.ok || !data.szkic) return { data: null, error: { kind: 'other', message: data?.error || 'Funkcja crm-szkic nie zwróciła szkicu' } }
    return { data: data.szkic, error: null }
  } catch (e) {
    return { data: null, error: { kind: 'other', message: e instanceof Error ? e.message : 'Błąd generowania szkicu' } }
  }
}

/**
 * Mail oferty w stylu handlowca (brief pkt 30, #159): crm-szkic akcja mail_oferty, 10–40 s.
 * Handlowiec = zalogowany (JWT). Zapis do oferty tylko w statusie do_sprawdzenia; inaczej
 * zapisano=false i tekst tylko do skopiowania.
 */
export async function napiszMailOferty(ofertaId: string, uwagi?: string): Promise<Result<CrmMailOfertyOdp | null>> {
  try {
    const body: Record<string, unknown> = { akcja: 'mail_oferty', oferta_id: ofertaId }
    if (uwagi?.trim()) body.uwagi = uwagi.trim()
    const { data, error } = await supabase.functions.invoke<CrmMailOfertyOdp>(CRM_EDGE_SZKIC, { body })
    if (error) return { data: null, error: { kind: 'other', message: await fnErrorMessage(error, 'Funkcja crm-szkic nie odpowiada') } }
    if (!data?.ok || !data.mail) return { data: null, error: { kind: 'other', message: data?.error || 'Funkcja crm-szkic nie zwróciła maila' } }
    return { data, error: null }
  } catch (e) {
    return { data: null, error: { kind: 'other', message: e instanceof Error ? e.message : 'Błąd pisania maila' } }
  }
}

/** Użytkownicy z dostępem do CRM (do wyboru właściciela skrzynki osobistej — superadmin). */
export async function fetchCrmUserIds(): Promise<string[]> {
  const { data } = await crm().from('dostep').select('user_id')
  return ((data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id)
}

// ---- Maile (crm.maile, brief pkt 11) ----

const MAIL_LEAD_EMBED = 'lead:leady(id, nazwa, telefon, email, miejscowosc)'
const MAIL_LIST_COLS =
  'id, skrzynka_id, kierunek, od_adres, od_nazwa, do_adresy, temat, data, lead_id, oferta_id, typ, status_przetwarzania, podsumowanie, nastepna_akcja, zalaczniki, blad, proby, koszt_ai_usd, created_at'

export async function fetchMaile(opts: { kierunek?: 'przychodzacy' | 'wychodzacy' | null; limit?: number } = {}): Promise<Result<CrmMail[]>> {
  let q = crm().from('maile').select(`${MAIL_LIST_COLS}, ${MAIL_LEAD_EMBED}`)
  if (opts.kierunek) q = q.eq('kierunek', opts.kierunek)
  const { data, error } = await q.order('data', { ascending: false, nullsFirst: false }).limit(opts.limit ?? 300)
  return { data: (data ?? []) as unknown as CrmMail[], error: crmErrorFrom(error) }
}

// ---- Klienci → „Bez klienta” (zgłoszenie właściciela 28.11) ----

/**
 * Rozmowy i maile przychodzące z ostatnich `dni` dni przeanalizowane przez AI, które nie założyły klienta
 * (nowy kontakt „bez potencjału”, dostawca, spam, status…). Zwykłe selecty (RLS crm) — działa na obecnej bazie.
 */
export async function fetchBezKlienta(dni = 60): Promise<Result<{ rozmowy: CrmRozmowa[]; maile: CrmMail[] }>> {
  const od = new Date(Date.now() - dni * 86_400_000).toISOString()
  const [roz, mai] = await Promise.all([
    crm().from('rozmowy')
      .select('id, ringostat_call_id, lead_id, kierunek, odebrana, czas_s, ivr, typ, link_nagrania, transkrypcja, podsumowanie, data_rozmowy, created_at, status_przetwarzania, blad, kategoria, nastepna_akcja, analiza, oferta_id, numer_dzwoniacego, numer_docelowy, koszt_ai_usd')
      // 28.11: także nieodebrane przychodzące z nowych numerów (nie zakładają już klienta)
      .is('lead_id', null).gte('data_rozmowy', od)
      .or('status_przetwarzania.eq.przetworzona,and(status_przetwarzania.eq.bez_ai,odebrana.eq.false,kierunek.eq.przychodzaca)')
      .order('data_rozmowy', { ascending: false }).limit(300),
    crm().from('maile')
      .select(`${MAIL_LIST_COLS}, kanal, analiza`)
      .is('lead_id', null).eq('kierunek', 'przychodzacy').eq('status_przetwarzania', 'przetworzony').gte('data', od)
      .order('data', { ascending: false }).limit(400),
  ])
  return {
    data: { rozmowy: (roz.data ?? []) as unknown as CrmRozmowa[], maile: (mai.data ?? []) as unknown as CrmMail[] },
    error: crmErrorFrom(roz.error ?? mai.error),
  }
}

/**
 * „Utwórz klienta” z rozmowy / maila bez klienta: rpc crm.utworz_klienta_z_kontaktu (migracja 20261128060000) zakłada
 * klienta z numeru / adresu (albo znajduje istniejącego) i przypina kontakt. Przed migracją (PGRST202) — komunikat.
 */
export async function utworzKlientaZKontaktu(k: { rozmowaId?: string; mailId?: string }): Promise<Result<{ leadId: string; nowy: boolean } | null>> {
  const { data, error } = await crm().rpc('utworz_klienta_z_kontaktu', { p_rozmowa_id: k.rozmowaId ?? null, p_mail_id: k.mailId ?? null })
  if (error && error.code === 'PGRST202') return { data: null, error: { kind: 'other', message: 'Ta funkcja czeka jeszcze na aktualizację bazy CRM — spróbuj za chwilę.' } }
  if (error) return { data: null, error: error.code === '42501' ? { kind: 'no_access', message: 'Brak dostępu do CRM Po Drzwi.' } : { kind: 'other', message: error.message || 'Nie udało się utworzyć klienta' } }
  const d = (data ?? {}) as { lead_id?: string; nowy?: boolean }
  if (!d.lead_id) return { data: null, error: { kind: 'other', message: 'Serwer nie zwrócił klienta' } }
  return { data: { leadId: d.lead_id, nowy: !!d.nowy }, error: null }
}

export async function fetchMail(id: string): Promise<Result<CrmMail | null>> {
  const { data, error } = await crm().from('maile').select(`*, ${MAIL_LEAD_EMBED}`).eq('id', id).maybeSingle()
  return { data: (data ?? null) as unknown as CrmMail | null, error: crmErrorFrom(error) }
}

export async function fetchMaileLeada(leadId: string, opts: { zTrescia?: boolean } = {}): Promise<Result<CrmMail[]>> {
  // karta klienta v2: korespondencja jako wątek potrzebuje treści (ostatnie 60 maili klienta)
  const cols = opts.zTrescia ? `${MAIL_LIST_COLS}, tresc, tresc_ucieta, kanal` : MAIL_LIST_COLS
  let q = crm().from('maile').select(cols).eq('lead_id', leadId).order('data', { ascending: false, nullsFirst: false })
  if (opts.zTrescia) q = q.limit(60)
  const { data, error } = await q
  return { data: (data ?? []) as unknown as CrmMail[], error: crmErrorFrom(error) }
}

// ---- Walk-in: „Dodaj klienta” (brief pkt 13.1) ----

export type NowyKlientKanal = 'wizyta' | 'telefon' | 'mail' | 'social' | 'polecenie' | 'inne'

/** Opis zdarzenia „Nowy klient” wg źródła (historia klienta) */
export const NOWY_KLIENT_OPIS: Record<NowyKlientKanal, string> = {
  wizyta: 'Nowy klient z wizyty w salonie',
  telefon: 'Nowy klient z telefonu (inny numer niż Ringostat)',
  mail: 'Nowy klient z maila (inna skrzynka)',
  social: 'Nowy klient z Facebooka / Instagrama',
  polecenie: 'Nowy klient z polecenia',
  inne: 'Nowy klient dodany ręcznie',
}

export type NowyKlient = {
  /** kanał (leady.zrodlo): wizyta, Facebook / Instagram (#166), a od 27.11 też telefon spoza Ringostatu, mail z innej skrzynki, polecenie, inne */
  kanal: NowyKlientKanal
  /** na który nasz numer dzwonił / kto polecił / skąd dokładnie (leady.zrodlo_szczegol) */
  zrodlo_szczegol: string
  nazwa: string
  telefon: string
  email: string
  /** #166: profil / nick z Facebooka lub Instagrama — wystarczy zamiast telefonu i maila */
  profil_social: string
  miejscowosc: string
  notatka: string
  /** oddzwon | dopytaj | przygotuj_oferte | null */
  nastepna_akcja: string | null
  /** YYYY-MM-DD */
  nastepny_krok: string | null
  etykiety: string[]
  /** 27.11: NIP i dane firmy (opcjonalnie) */
  firma?: CrmFirmaPola
}

// ---- Firma klienta: NIP + dane z rejestru (27.11.2026) ----

/** Pola firmy na karcie klienta (crm.leady). nip jako wpisany; zapis normalizuje do 10 cyfr. */
export type CrmFirmaPola = {
  nip: string
  firma_nazwa: string
  firma_ulica: string
  firma_kod: string
  firma_miasto: string
  regon: string
  krs: string
  vat_status: string
  /** gus | mf | reczne | '' */
  firma_zrodlo: string
  firma_sprawdzono_at: string | null
}

export const FIRMA_PUSTA: CrmFirmaPola = { nip: '', firma_nazwa: '', firma_ulica: '', firma_kod: '', firma_miasto: '', regon: '', krs: '', vat_status: '', firma_zrodlo: '', firma_sprawdzono_at: null }

export function firmaZLeada(l: Pick<CrmLead, 'nip' | 'firma_nazwa' | 'firma_ulica' | 'firma_kod' | 'firma_miasto' | 'regon' | 'krs' | 'vat_status' | 'firma_zrodlo' | 'firma_sprawdzono_at'>): CrmFirmaPola {
  return {
    nip: l.nip ?? '', firma_nazwa: l.firma_nazwa ?? '', firma_ulica: l.firma_ulica ?? '', firma_kod: l.firma_kod ?? '', firma_miasto: l.firma_miasto ?? '',
    regon: l.regon ?? '', krs: l.krs ?? '', vat_status: l.vat_status ?? '', firma_zrodlo: l.firma_zrodlo ?? '', firma_sprawdzono_at: l.firma_sprawdzono_at ?? null,
  }
}

function firmaDoZapisu(f: CrmFirmaPola) {
  const t = (x: string) => x.trim() || null
  const nip = normalizujNip(f.nip) || null
  return {
    nip,
    firma_nazwa: t(f.firma_nazwa), firma_ulica: t(f.firma_ulica), firma_kod: t(f.firma_kod), firma_miasto: t(f.firma_miasto),
    regon: t(f.regon), krs: t(f.krs), vat_status: t(f.vat_status),
    firma_zrodlo: nip || t(f.firma_nazwa) ? (['gus', 'mf', 'reczne'].includes(f.firma_zrodlo) ? f.firma_zrodlo : 'reczne') : null,
    firma_sprawdzono_at: f.firma_sprawdzono_at,
  }
}

/** Odpowiedź funkcji crm-firma. */
export type CrmFirmaRejestr = {
  nip: string; nazwa: string; ulica: string | null; kod: string | null; miasto: string | null; adres: string | null
  regon: string | null; krs: string | null; status_vat: string | null; zrodlo: 'gus' | 'mf'; pobrano: string
}

/** Dane firmy po NIP z rejestru (GUS REGON, a bez klucza GUS — wykaz podatników VAT MF). */
export async function pobierzFirmeNip(nip: string): Promise<{ firma: CrmFirmaRejestr | null; error: string | null }> {
  if (!nipPoprawny(nip)) return { firma: null, error: 'NIP jest niepoprawny — 10 cyfr, sprawdź, czy nie ma literówki.' }
  try {
    const { data, error } = await supabase.functions.invoke<{ ok?: boolean; firma?: CrmFirmaRejestr; error?: string }>('crm-firma', { body: { nip: normalizujNip(nip) } })
    if (error) return { firma: null, error: await fnErrorMessage(error, 'Rejestr firm nie odpowiada — wpisz dane ręcznie') }
    if (!data?.firma) return { firma: null, error: data?.error ?? 'Nie znaleziono firmy' }
    return { firma: data.firma, error: null }
  } catch (e) {
    return { firma: null, error: e instanceof Error ? e.message : String(e) }
  }
}

/** Dane z rejestru → pola karty klienta. */
export function firmaZRejestru(r: CrmFirmaRejestr): CrmFirmaPola {
  return {
    nip: r.nip, firma_nazwa: r.nazwa ?? '', firma_ulica: r.ulica ?? '', firma_kod: r.kod ?? '', firma_miasto: r.miasto ?? '',
    regon: r.regon ?? '', krs: r.krs ?? '', vat_status: r.status_vat ?? '', firma_zrodlo: r.zrodlo, firma_sprawdzono_at: r.pobrano,
  }
}

/**
 * Lead ze zrodlo='wizyta' + zdarzenie lead_utworzony. Telefon normalizowany do +48… (UNIQUE
 * w leady); przy duplikacie zwracamy id istniejącego klienta, żeby UI mógł go otworzyć.
 */
export async function createLeadWizyta(k: NowyKlient, userId: string): Promise<{ id: string | null; error: CrmError | null; existingId?: string }> {
  const telefon = k.telefon.trim() ? normalizePlPhone(k.telefon) : null
  if (k.telefon.trim() && !telefon) return { id: null, error: { kind: 'other', message: 'Nieprawidłowy numer telefonu — wpisz 9 cyfr albo z prefiksem +48.' } }
  const email = k.email.trim().toLowerCase() || null
  const profil_social = k.profil_social.trim() || null
  // #166: z Facebooka/Instagrama klient często nie zostawia telefonu ani maila — wystarczy profil
  if (!telefon && !email && !profil_social) {
    return { id: null, error: { kind: 'other', message: k.kanal === 'social' ? 'Podaj profil (link albo @nazwa), telefon albo e-mail klienta.' : 'Podaj telefon albo e-mail klienta.' } }
  }
  if (k.firma && k.firma.nip.trim() && !nipPoprawny(k.firma.nip)) return { id: null, error: { kind: 'other', message: 'NIP jest niepoprawny — 10 cyfr, sprawdź, czy nie ma literówki.' } }
  const notatka = k.notatka.trim() || null
  const { data, error } = await crm()
    .from('leady')
    .insert({
      zrodlo: k.kanal,
      status: 'nowy',
      nazwa: k.nazwa.trim() || null,
      telefon,
      email,
      profil_social,
      zrodlo_szczegol: k.zrodlo_szczegol.trim() || null,
      miejscowosc: k.miejscowosc.trim() || null,
      podsumowanie: notatka,
      nastepna_akcja: k.nastepna_akcja,
      nastepny_krok: k.nastepna_akcja ? k.nastepny_krok : null,
      // 21.11: bez notatki „Zapytaj o decyzję” pokazywał podpowiedź „Oferta wysłana…”, a klient z salonu oferty nie dostał
      akcja_opis: k.nastepna_akcja ? notatka?.slice(0, 200) ?? (k.nastepna_akcja === 'follow_up' ? (k.kanal === 'social' ? 'Klient z Facebooka/Instagrama — zapytaj, czy się zdecydował.' : k.kanal === 'wizyta' ? 'Klient z salonu — zapytaj, czy się zdecydował.' : 'Zapytaj klienta, czy się zdecydował.') : null) : null,
      akcja_od: k.nastepna_akcja ? new Date().toISOString() : null,
      etykiety: k.etykiety,
      ...(k.firma && (k.firma.nip.trim() || k.firma.firma_nazwa.trim()) ? firmaDoZapisu(k.firma) : {}),
    })
    .select('id')
    .single()
  if (error || !data) {
    if (error?.code === '23505' && telefon) {
      const { data: ex } = await crm().from('leady').select('id').eq('telefon', telefon).maybeSingle()
      return { id: null, error: { kind: 'other', message: 'Klient z tym numerem telefonu już jest w CRM.' }, existingId: (ex as { id: string } | null)?.id }
    }
    return { id: null, error: crmErrorFrom(error) ?? { kind: 'other', message: 'Nie udało się zapisać klienta' } }
  }
  const id = (data as { id: string }).id
  await crm().from('zdarzenia').insert({
    lead_id: id,
    typ: 'lead_utworzony',
    opis: `${NOWY_KLIENT_OPIS[k.kanal]}${k.zrodlo_szczegol.trim() ? ` (${k.zrodlo_szczegol.trim()})` : ''}`,
    kto: userId,
    dane: { zrodlo: 'klik', kanal: k.kanal },
  })
  return { id, error: null }
}

// ---- Etykiety (crm.etykiety + crm.leady.etykiety, brief pkt 12) ----

export async function fetchEtykiety(): Promise<Result<CrmEtykieta[]>> {
  const { data, error } = await crm().from('etykiety').select('*').order('grupa').order('kolejnosc').order('nazwa')
  return { data: (data ?? []) as unknown as CrmEtykieta[], error: crmErrorFrom(error) }
}

/** Klik w badge: dodaje/zdejmuje; w grupie „jedna na grupę” podmienia. Zwraca nową tablicę slugów. */
export async function toggleEtykieta(leadId: string, slug: string): Promise<Result<string[]>> {
  const { data, error } = await crm().rpc('przelacz_etykiete', { p_lead_id: leadId, p_slug: slug })
  return { data: (data ?? []) as string[], error: crmErrorFrom(error) }
}

/** Superadmin: nowa etykieta w słowniku (RLS odrzuci innych). */
export async function addEtykieta(e: Pick<CrmEtykieta, 'slug' | 'nazwa' | 'grupa' | 'kolor' | 'jedna_na_grupe'> & { kolejnosc?: number }): Promise<CrmError | null> {
  const { error } = await crm().from('etykiety').insert({
    slug: e.slug,
    nazwa: e.nazwa,
    grupa: e.grupa,
    kolor: e.kolor,
    jedna_na_grupe: e.jedna_na_grupe,
    kolejnosc: e.kolejnosc ?? 100,
    aktywna: true,
  })
  return crmErrorFrom(error)
}

export async function setEtykietaAktywna(slug: string, aktywna: boolean): Promise<CrmError | null> {
  const { error } = await crm().from('etykiety').update({ aktywna }).eq('slug', slug)
  return crmErrorFrom(error)
}

// ---- Pomoc CRM (crm.pomoc, markdown) — czyta każdy z CRM, pisze superadmin (RLS) ----

export async function fetchPomoc(): Promise<Result<CrmPomocStrona[]>> {
  const { data, error } = await crm().from('pomoc').select('*').order('kolejnosc', { ascending: true, nullsFirst: false }).order('tytul')
  return { data: (data ?? []) as unknown as CrmPomocStrona[], error: crmErrorFrom(error) }
}

export async function savePomoc(slug: string, patch: { tytul: string; tresc_md: string }, userId: string): Promise<CrmError | null> {
  const { error } = await crm()
    .from('pomoc')
    .update({ tytul: patch.tytul.trim(), tresc_md: patch.tresc_md, updated_at: new Date().toISOString(), updated_by: userId })
    .eq('slug', slug)
  return crmErrorFrom(error)
}

export async function addPomoc(s: { slug: string; tytul: string; tresc_md: string; kolejnosc: number }, userId: string): Promise<CrmError | null> {
  const { error } = await crm().from('pomoc').insert({ ...s, tytul: s.tytul.trim(), updated_by: userId })
  return crmErrorFrom(error)
}

export async function deletePomoc(slug: string): Promise<CrmError | null> {
  const { error } = await crm().from('pomoc').delete().eq('slug', slug)
  return crmErrorFrom(error)
}

// ---- Oferta z notatki handlowca (brief pkt 15, klient z salonu) ----

/**
 * rpc crm.zlec_oferte_z_notatki: zapisuje notatkę do leady.podsumowanie (gdy podana), zleca analizę
 * i ofertę w tle (po ~15 s oferta `przelicz`, po ~30 s `do_sprawdzenia`). Przy ofercie już w `przelicz`
 * nic nie robi; przy `do_sprawdzenia` robi nową wersję. Wyjątek (np. „Brak notatki…”) wraca jako error.
 */
/** 08.12: sam zapis notatki „Czego chce” (leady.podsumowanie) — gdy ofertę z notatki liczy nowe liczenie (cennik), a nie crm-oferta. */
export async function zapiszNotatkeLeada(leadId: string, notatka: string, userId?: string | null): Promise<CrmError | null> {
  const tekst = notatka.trim()
  const { error } = await crm().from('leady').update({ podsumowanie: tekst || null }).eq('id', leadId)
  if (error) return crmErrorFrom(error)
  // 11.12 (Paczka 4, 3.17): kopia notatki w historii klienta — automat (rozmowy, maile) nadpisuje podsumowanie,
  // a notatka handlowca ma zostać. Zdarzenie to historia: błąd zapisu nie cofa zapisanej notatki.
  if (tekst) {
    const { error: zErr } = await crm().from('zdarzenia').insert({ lead_id: leadId, typ: 'notatka', opis: tekst, kto: userId ?? null, dane: { zrodlo: 'reczna' } })
    if (zErr) console.warn('[CRM] notatka: nie zapisano zdarzenia w historii:', zErr.message)
  }
  return null
}

export async function zlecOferteZNotatki(leadId: string, notatka: string | null): Promise<CrmError | null> {
  const n = notatka?.trim() || null
  const { error } = await crm().rpc('zlec_oferte_z_notatki', { p_lead_id: leadId, p_notatka: n })
  return crmErrorFrom(error)
}

// ---- Notatka głosowa (brief pkt 18): upload do Storage + rpc crm.zlec_oferte_z_nagrania ----

/**
 * Wgrywa nagranie do bucketu crm-nagrania (`${leadId}/${Date.now()}.webm`) i zleca transkrypcję + ofertę.
 * Po ~20 s transkrypcja ląduje w leady.podsumowanie (zdarzenie notatka_glosowa), dalej jak „Zleć ofertę”.
 */
export async function zlecOferteZNagrania(leadId: string, blob: Blob, contentType: string): Promise<CrmError | null> {
  const ext = contentType.includes('mp4') ? 'mp4' : contentType.includes('ogg') ? 'ogg' : 'webm'
  const sciezka = `${leadId}/${Date.now()}.${ext}`
  const up = await supabase.storage.from(CRM_NAGRANIE_BUCKET).upload(sciezka, blob, { contentType, upsert: false })
  if (up.error) return { kind: 'other', message: `Nie udało się wgrać nagrania: ${up.error.message}` }
  const { error } = await crm().rpc('zlec_oferte_z_nagrania', { p_lead_id: leadId, p_sciezka: sciezka })
  return crmErrorFrom(error)
}

// ---- Zasady domyślne ofert (crm.zasady, brief pkt 16) — czyta każdy z CRM, pisze superadmin ----

export async function fetchZasady(): Promise<Result<CrmZasada[]>> {
  const { data, error } = await crm().from('zasady').select('*').order('grupa').order('kolejnosc').order('created_at')
  return { data: (data ?? []) as unknown as CrmZasada[], error: crmErrorFrom(error) }
}

export async function addZasada(grupa: string, tresc: string, kolejnosc: number, userId: string): Promise<CrmError | null> {
  const { error } = await crm().from('zasady').insert({ grupa, tresc: tresc.trim(), kolejnosc, aktywna: true, updated_by: userId })
  return crmErrorFrom(error)
}

export async function updateZasada(id: string, patch: Partial<Pick<CrmZasada, 'tresc' | 'aktywna' | 'kolejnosc' | 'propozycja'>>, userId: string): Promise<CrmError | null> {
  const p: Record<string, unknown> = { ...patch, updated_by: userId, updated_at: new Date().toISOString() }
  if (typeof patch.tresc === 'string') p.tresc = patch.tresc.trim()
  const { error } = await crm().from('zasady').update(p).eq('id', id)
  return crmErrorFrom(error)
}

export async function deleteZasada(id: string): Promise<CrmError | null> {
  const { error } = await crm().from('zasady').delete().eq('id', id)
  return crmErrorFrom(error)
}

// ---- Duplikaty klientów (brief pkt 26) ----

/** Wszystkie pary możliwych duplikatów (widok crm.duplikaty), najpewniejsze pierwsze. */
export async function fetchDuplikaty(): Promise<Result<CrmDuplikat[]>> {
  const { data, error } = await crm().from('duplikaty').select('*').order('pewnosc', { ascending: false })
  return { data: (data ?? []) as unknown as CrmDuplikat[], error: crmErrorFrom(error) }
}
/** Możliwe duplikaty jednego klienta (rpc duplikaty_leada) — baner na karcie. */
export async function fetchDuplikatyLeada(leadId: string): Promise<Result<CrmDuplikatLeada[]>> {
  const { data, error } = await crm().rpc('duplikaty_leada', { p_lead: leadId })
  return { data: (data ?? []) as unknown as CrmDuplikatLeada[], error: crmErrorFrom(error) }
}
/** NIEODWRACALNE: źródło wchodzi w cel (rpc polacz_leady). Zwraca id celu; błąd = komunikat rpc po polsku. */
export async function polaczLeady(celId: string, zrodloId: string): Promise<Result<string | null>> {
  const { data, error } = await crm().rpc('polacz_leady', { p_cel: celId, p_zrodlo: zrodloId })
  if (error) return { data: null, error: crmErrorFrom(error) }
  return { data: (data as string | null) ?? celId, error: null }
}

// ---- Dni wolne (crm.dni_wolne, brief pkt 25) ----

/** Dni wolne od dziś (podpowiedź terminu i lista w Ustawieniach). `odDzis=false` = wszystkie (nie używamy). */
export async function fetchDniWolne(): Promise<Result<CrmDzienWolny[]>> {
  const dzis = new Date()
  const iso = `${dzis.getFullYear()}-${String(dzis.getMonth() + 1).padStart(2, '0')}-${String(dzis.getDate()).padStart(2, '0')}`
  const { data, error } = await crm().from('dni_wolne').select('*').gte('data', iso).order('data')
  return { data: (data ?? []) as unknown as CrmDzienWolny[], error: crmErrorFrom(error) }
}
/** Dzień firmowy (superadmin). Święta robi cron — aplikacja ich nie dodaje. */
export async function addDzienWolny(data: string, nazwa: string): Promise<CrmError | null> {
  const { error } = await crm().from('dni_wolne').insert({ data, nazwa: nazwa.trim() || null, rodzaj: 'firmowe' })
  return crmErrorFrom(error)
}
/** Usuwanie tylko dni firmowych (święto wróciłoby po cronie — guard także w UI). */
export async function deleteDzienWolny(data: string): Promise<CrmError | null> {
  const { error } = await crm().from('dni_wolne').delete().eq('data', data).eq('rodzaj', 'firmowe')
  return crmErrorFrom(error)
}

// ---- Ustawienia CRM (crm.ustawienia, brief pkt 16: alerty) ----

export async function fetchUstawienia(): Promise<Result<CrmUstawienie[]>> {
  const { data, error } = await crm().from('ustawienia').select('*').order('klucz')
  return { data: (data ?? []) as unknown as CrmUstawienie[], error: crmErrorFrom(error) }
}

/** Zapis kilku kluczy naraz (upsert po kluczu); opis zostaje z bazy. */
export async function saveUstawienia(values: Record<string, string>): Promise<CrmError | null> {
  const rows = Object.entries(values).map(([klucz, wartosc]) => ({ klucz, wartosc, updated_at: new Date().toISOString() }))
  const { error } = await crm().from('ustawienia').upsert(rows, { onConflict: 'klucz' })
  return crmErrorFrom(error)
}

/** „Wyślij mail próbny” (superadmin): crm-mail-sent wysyła alert testowy na alert_email przez alert_skrzynka_id. */
export async function testAlert(): Promise<CrmAlertTest> {
  return invokeMailSent<CrmAlertTest>({ akcja: 'test_alertu' })
}

// ---- Przegląd poprawek (widok crm.poprawki_ostatnie, 30 dni, brief pkt 17) ----

export async function fetchPoprawkiOstatnie(): Promise<Result<CrmPoprawkaRow[]>> {
  const { data, error } = await crm().from('poprawki_ostatnie').select('*').order('created_at', { ascending: false }).limit(500)
  return { data: (data ?? []) as unknown as CrmPoprawkaRow[], error: crmErrorFrom(error) }
}

/** „Analizuj ponownie”: status → 'nowy', trigger w bazie sam zleca analizę (tylko przychodzące). */
export async function retryMailAnaliza(id: string): Promise<CrmError | null> {
  const { error } = await crm().from('maile').update({ status_przetwarzania: 'nowy' }).eq('id', id)
  return crmErrorFrom(error)
}

// ---- Zamówienia ze sklepu (Baselinker → crm.zamowienia_sklep, #144/#153) ----

const ZAMOWIENIE_COLS =
  'bl_id, shop_order_id, status_id, potwierdzone, data_zlozenia, data_potwierdzenia, data_statusu, klient, firma, email, telefon, adres, kod, miasto, dostawa_metoda, dostawa_cena, paczka_nr, punkt_odbioru, platnosc_metoda, pobranie, oplacone, kwota, waluta, pozycje, uwagi_klienta, uwagi_sklepu, pola_dodatkowe, strona_klienta, lead_id, synced_at, paczki, reklamacyjne, reklamacja_id'
const PO_DRZWI_OR = 'company.ilike.%PO%DRZWI%,company.ilike.%PODRZWI%'

const kawalki = <T,>(xs: T[], n: number): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n))
  return out
}

export type CrmZamowieniaPanel = {
  zamowienia: ZamowienieSklep[]
  statusy: BlStatus[]
  powiazania: Powiazanie[]
  /** zlecenia KR spięte z zamówieniami + otwarte zlecenia Po Drzwi bez pary */
  zlecenia: Order[]
  reklamacje: ReklamacjaKr[]
  /** crm.ustawienia bl_* (token ustawiony, ostatni przebieg, błąd, nazwy pól dodatkowych) */
  ustawienia: Record<string, string>
}

export async function fetchZamowieniaPanel(): Promise<Result<CrmZamowieniaPanel>> {
  const pusty: CrmZamowieniaPanel = { zamowienia: [], statusy: [], powiazania: [], zlecenia: [], reklamacje: [], ustawienia: {} }
  const [zam, st, pow, ust, sieroty] = await Promise.all([
    fetchAllPages<ZamowienieSklep>((from, to) =>
      crm().from('zamowienia_sklep').select(ZAMOWIENIE_COLS).order('data_zlozenia', { ascending: false }).order('bl_id', { ascending: false }).range(from, to) as unknown as PromiseLike<{ data: ZamowienieSklep[] | null; error: { message: string; code?: string } | null }>),
    crm().from('bl_statusy').select('id, nazwa, nazwa_klient, kolor, kolejnosc').order('kolejnosc'),
    fetchAllPages<Powiazanie>((from, to) =>
      crm().from('v_zamowienia_sklep_zlecenia').select('bl_id, order_id, powiazanie').order('bl_id').order('order_id').range(from, to) as unknown as PromiseLike<{ data: Powiazanie[] | null; error: { message: string; code?: string } | null }>),
    crm().from('ustawienia').select('klucz, wartosc').like('klucz', 'bl_%'),
    supabase.from('orders').select('*').is('release_date', null).or(PO_DRZWI_OR).limit(1000),
  ])
  const err = zam.error ?? st.error ?? pow.error ?? ust.error ?? sieroty.error
  if (err) return { data: pusty, error: crmErrorFrom(err as { code?: string; message?: string }) }

  const blIds = new Set(zam.data.map((z) => Number(z.bl_id)))
  const powiazania = pow.data.filter((p) => blIds.has(Number(p.bl_id)))
  const mamy = new Map<number, Order>(((sieroty.data ?? []) as Order[]).map((o) => [Number(o.id), o]))
  const brakuje = [...new Set(powiazania.map((p) => Number(p.order_id)))].filter((id) => !mamy.has(id))
  for (const ids of kawalki(brakuje, 150)) {
    const { data, error } = await supabase.from('orders').select('*').in('id', ids)
    if (error) return { data: pusty, error: crmErrorFrom(error) }
    for (const o of (data ?? []) as Order[]) mamy.set(Number(o.id), o)
  }
  const reklamacje: ReklamacjaKr[] = []
  for (const ids of kawalki([...mamy.keys()], 150)) {
    const { data, error } = await supabase.from('complaints')
      .select('id, complaint_number, complaint_date, order_id, category, what_complained, reason, release_date').in('order_id', ids)
    if (error) return { data: pusty, error: crmErrorFrom(error) }
    reklamacje.push(...((data ?? []) as ReklamacjaKr[]))
  }
  const ustawienia: Record<string, string> = {}
  for (const r of (ust.data ?? []) as Array<{ klucz: string; wartosc: string | null }>) ustawienia[r.klucz] = r.wartosc ?? ''
  return {
    data: { zamowienia: zam.data, statusy: (st.data ?? []) as BlStatus[], powiazania, zlecenia: [...mamy.values()], reklamacje, ustawienia },
    error: null,
  }
}

/** „Odśwież z Baselinkera”: całość (bez numeru) albo jedno zamówienie. Funkcja działa w tle (pg_net) — wynik po chwili w tabeli. */
export async function odswiezZamowieniaBl(blId?: number): Promise<CrmError | null> {
  const { error } = await crm().rpc('odswiez_zamowienia_bl', { p_bl_id: blId ?? null })
  return crmErrorFrom(error)
}

/** Klient zamówienia w CRM: istniejący po telefonie / mailu albo nowy (wygrany). Zwraca id leada. */
export async function klientZamowieniaSklep(blId: number): Promise<Result<string | null>> {
  const { data, error } = await crm().rpc('klient_zamowienia_sklep', { p_bl_id: blId })
  return { data: typeof data === 'string' ? data : null, error: crmErrorFrom(error) }
}

/** Ręczne spięcie zlecenia KR z zamówieniem BL (albo cofnięcie odpięcia). */
export async function powiazZlecenie(blId: number, orderId: number): Promise<CrmError | null> {
  const { error } = await crm().from('zamowienia_sklep_zlecenia').upsert({ bl_id: blId, order_id: orderId, rodzaj: 'dodane', kiedy: new Date().toISOString() }, { onConflict: 'bl_id,order_id' })
  return crmErrorFrom(error)
}

/** Odpięcie: ręczne powiązanie znika, automatyczne (po numerze BL) dostaje wpis „odpiete”. */
export async function odepnijZlecenie(blId: number, orderId: number, powiazanie: Powiazanie['powiazanie']): Promise<CrmError | null> {
  const { error } = powiazanie === 'reczne'
    ? await crm().from('zamowienia_sklep_zlecenia').delete().eq('bl_id', blId).eq('order_id', orderId)
    : await crm().from('zamowienia_sklep_zlecenia').upsert({ bl_id: blId, order_id: orderId, rodzaj: 'odpiete', kiedy: new Date().toISOString() }, { onConflict: 'bl_id,order_id' })
  return crmErrorFrom(error)
}

/** Szukanie zlecenia KR Po Drzwi do ręcznego powiązania (numer zlecenia, numer klienta, nazwisko). */
export async function szukajZlecenPoDrzwi(fraza: string): Promise<Result<Order[]>> {
  const q = fraza.trim().replace(/[%,()]/g, ' ').trim()
  if (q.length < 2) return { data: [], error: null }
  const { data, error } = await supabase.from('orders').select('*')
    .or(`order_number.eq."${q}",client_order_number.ilike."%${q}%"`)
    // runda 10: firma w samym zapytaniu (drugie .or = AND) — wcześniej 60 najnowszych zleceń WSZYSTKICH firm,
    // a starsze zlecenie Po Drzwi przy częstym nazwisku wypadało poza limit (2,5% nie do znalezienia)
    .or(PO_DRZWI_OR)
    .order('id', { ascending: false }).limit(60)
  const poDrzwi = ((data ?? []) as Order[]).filter((o) => /PO\s*DRZWI|PODRZWI/i.test(o.company ?? '')).slice(0, 20)
  return { data: poDrzwi, error: crmErrorFrom(error) }
}

/** Ustawienia → Baselinker (tylko właściciel): token do sejfu (vault); pusty = usunięcie. Zapis od razu zleca synchronizację. */
export async function ustawTokenBl(token: string): Promise<CrmError | null> {
  const { error } = await crm().rpc('ustaw_token_bl', { p_token: token })
  return crmErrorFrom(error)
}

// ---- Reklamacje (01.12) — sprawy w crm.reklamacje; maile i rozmowy przypina baza ----

const REKLAMACJA_SELECT = '*, lead:leady(id, nazwa, email, telefon, miejscowosc, status)'

export async function fetchReklamacje(): Promise<Result<CrmReklamacja[]>> {
  const { data, error } = await crm().from('reklamacje').select(REKLAMACJA_SELECT).order('ostatnia_aktywnosc_at', { ascending: false }).limit(2000)
  return { data: (data ?? []) as unknown as CrmReklamacja[], error: crmErrorFrom(error) }
}

export async function fetchReklamacja(id: string): Promise<Result<CrmReklamacja | null>> {
  const { data, error } = await crm().from('reklamacje').select(REKLAMACJA_SELECT).eq('id', id).maybeSingle()
  return { data: (data ?? null) as unknown as CrmReklamacja | null, error: crmErrorFrom(error) }
}

export async function fetchReklamacjeLeada(leadId: string): Promise<Result<CrmReklamacja[]>> {
  const { data, error } = await crm().from('reklamacje').select('*').eq('lead_id', leadId).order('created_at', { ascending: false })
  return { data: (data ?? []) as unknown as CrmReklamacja[], error: crmErrorFrom(error) }
}

/** Liczba nowych (nikt się nie zajął) — plakietka na zakładce. */
export async function liczNoweReklamacje(): Promise<number> {
  const { count } = await crm().from('reklamacje').select('id', { count: 'exact', head: true }).eq('status', 'nowa')
  return count ?? 0
}

/** Maile (z treścią, do wątku) i rozmowy przypięte do reklamacji. */
export async function fetchKorespondencjaReklamacji(id: string): Promise<Result<{ maile: CrmMail[]; rozmowy: CrmRozmowa[] }>> {
  const [m, r] = await Promise.all([
    crm().from('maile').select(`${MAIL_LIST_COLS}, tresc, tresc_ucieta, kanal`).eq('reklamacja_id', id).order('data', { ascending: true, nullsFirst: false }),
    crm().from('rozmowy').select('*').eq('reklamacja_id', id).order('data_rozmowy', { ascending: true, nullsFirst: false }),
  ])
  return {
    data: { maile: (m.data ?? []) as unknown as CrmMail[], rozmowy: (r.data ?? []) as unknown as CrmRozmowa[] },
    error: crmErrorFrom(m.error ?? r.error),
  }
}

export type ReklamacjaZmiana = Partial<Pick<CrmReklamacja, 'status' | 'rodzaj' | 'wynik' | 'opis' | 'notatka' | 'nr_zamowienia' | 'termin'>>

/** Zapis zmian sprawy + wpis w historii klienta przy zmianie statusu. */
export async function zapiszReklamacje(r: CrmReklamacja, zmiana: ReklamacjaZmiana, userId: string | null): Promise<CrmError | null> {
  const { error } = await crm().from('reklamacje').update(zmiana).eq('id', r.id)
  if (error) return crmErrorFrom(error)
  if (r.lead_id && zmiana.status && zmiana.status !== r.status) {
    const st = REKLAMACJA_STATUS[zmiana.status]?.label ?? zmiana.status
    const wynik = zmiana.status === 'zamknieta' && zmiana.wynik ? ` (${REKLAMACJA_WYNIK[zmiana.wynik] ?? zmiana.wynik})` : ''
    await crm().from('zdarzenia').insert({
      lead_id: r.lead_id,
      typ: 'reklamacja',
      opis: `Reklamacja ${numerReklamacji(r)}: ${st}${wynik}${zmiana.notatka ? ` — ${zmiana.notatka.slice(0, 200)}` : ''}`,
      kto: userId,
      dane: { reklamacja_id: r.id, status: zmiana.status, poprzedni: r.status, wynik: zmiana.wynik ?? null },
    })
  }
  return null
}

/** „To reklamacja” z maila: do otwartej reklamacji klienta albo nowa (rpc crm.reklamacja_z_maila). */
export async function reklamacjaZMaila(mailId: string): Promise<Result<string | null>> {
  const { data, error } = await crm().rpc('reklamacja_z_maila', { p_mail: mailId })
  return { data: (data as string | null) ?? null, error: crmErrorFrom(error) }
}

/**
 * 01.12: przypięcie (albo zmiana) klienta reklamacji — np. zgłoszenie od przewoźnika bez dopasowanego klienta.
 * rpc crm.przypnij_klienta_reklamacji (migracja 20261201190000); baza bez migracji (PGRST202) → sam zapis lead_id.
 */
export async function przypnijKlientaReklamacji(r: CrmReklamacja, leadId: string, userId: string | null): Promise<CrmError | null> {
  const { error } = await crm().rpc('przypnij_klienta_reklamacji', { p_reklamacja: r.id, p_lead: leadId })
  if (!error) return null
  if (error.code !== 'PGRST202') return crmErrorFrom(error)
  const { error: e2 } = await crm().from('reklamacje').update({ lead_id: leadId }).eq('id', r.id)
  if (e2) return crmErrorFrom(e2)
  await crm().from('zdarzenia').insert({
    lead_id: leadId, typ: 'reklamacja', kto: userId,
    opis: `Reklamacja ${numerReklamacji(r)}${r.przewoznik ? ` (przewoźnik ${r.przewoznik})` : ''} przypięta do klienta`,
    dane: { reklamacja_id: r.id, poprzedni_lead: r.lead_id },
  })
  return null
}

/**
 * 01.12: NIEODWRACALNE — reklamacja `zrodloId` wchodzi w `celId` (maile, rozmowy, notatka; różni klienci też się łączą).
 * rpc crm.polacz_reklamacje (migracja 20261201190200).
 */
export async function polaczReklamacje(celId: string, zrodloId: string): Promise<CrmError | null> {
  const { error } = await crm().rpc('polacz_reklamacje', { p_cel: celId, p_zrodlo: zrodloId })
  if (!error) return null
  if (error.code === 'PGRST202') return { kind: 'other', message: 'Łączenie reklamacji czeka jeszcze na aktualizację bazy CRM.' }
  return crmErrorFrom(error)
}

export type KlientDoWyboru = { id: string; nazwa: string | null; email: string | null; telefon: string | null; miejscowosc: string | null; status: string | null }

/** Szukanie klienta po nazwie / e-mailu / telefonie (wybór klienta reklamacji). Najwyżej 12 wyników. */
export async function szukajKlientow(fraza: string): Promise<Result<KlientDoWyboru[]>> {
  // znaki, które psują filtr .or() PostgREST (przecinek, nawiasy, gwiazdka, procent, cudzysłów, backslash, dwukropek)
  const q = fraza.replace(/[,()*%"\\:]/g, ' ').trim()
  if (q.length < 2) return { data: [], error: null }
  const cyfry = q.replace(/\D/g, '')
  const warunki = [`nazwa.ilike.*${q}*`, `email.ilike.*${q}*`, `firma_nazwa.ilike.*${q}*`]
  if (cyfry.length >= 5) warunki.push(`telefon.ilike.*${cyfry.slice(-9)}*`)
  const { data, error } = await crm().from('leady').select('id, nazwa, email, telefon, miejscowosc, status').or(warunki.join(',')).order('updated_at', { ascending: false }).limit(12)
  return { data: (data ?? []) as unknown as KlientDoWyboru[], error: crmErrorFrom(error) }
}

/** Zamówienie sklepu przypięte do reklamacji (podpowiedź odbiorcy przesyłki, gdy reklamacja jest bez klienta). */
export async function fetchZamowienieReklamacji(blId: number): Promise<{ klient: string | null; shop_order_id: string | null; lead_id: string | null } | null> {
  const { data } = await crm().from('zamowienia_sklep').select('klient, shop_order_id, lead_id').eq('bl_id', blId).maybeSingle()
  return (data as { klient: string | null; shop_order_id: string | null; lead_id: string | null } | null) ?? null
}

/** 02.12: zamówienia reklamacyjne z Baselinkera dopięte do sprawy (pole „Reklamacja” = R-n), ze statusem BL. */
export type ZamowienieReklamacyjne = {
  bl_id: number; status_id: number | null; status: string | null; kolor: string | null; data_zlozenia: string | null; data_statusu: string | null
  pozycje: Array<{ nazwa: string; ilosc: number }>; paczka_nr: string | null; paczki: Array<{ nr: string | null; kurier: string | null; status: number; zwrot?: boolean }> | null
}
export async function fetchZamowieniaReklamacyjne(reklamacjaId: string): Promise<ZamowienieReklamacyjne[]> {
  const { data } = await crm().from('zamowienia_sklep').select('bl_id, status_id, data_zlozenia, data_statusu, pozycje, paczka_nr, paczki')
    .eq('reklamacja_id', reklamacjaId).order('data_zlozenia', { ascending: false })
  const lista = (data ?? []) as Array<Omit<ZamowienieReklamacyjne, 'status' | 'kolor'>>
  if (lista.length === 0) return []
  const ids = [...new Set(lista.map((z) => z.status_id).filter((x): x is number => x != null))]
  const { data: st } = ids.length ? await crm().from('bl_statusy').select('id, nazwa, kolor').in('id', ids) : { data: [] }
  const m = new Map(((st ?? []) as Array<{ id: number; nazwa: string; kolor: string | null }>).map((s) => [s.id, s]))
  return lista.map((z) => ({ ...z, status: z.status_id != null ? m.get(z.status_id)?.nazwa ?? null : null, kolor: z.status_id != null ? m.get(z.status_id)?.kolor ?? null : null }))
}

/** 02.12: zamówienie pierwotne do formularza „Utwórz zamówienie w BL” (dane klienta + pozycje z crm.zamowienia_sklep). */
export type ZamowieniePierwotne = {
  bl_id: number; klient: string | null; firma: string | null; email: string | null; telefon: string | null
  adres: string | null; kod: string | null; miasto: string | null; dostawa_metoda: string | null; data_zlozenia: string | null
  pozycje: Array<{ nazwa: string; atrybuty: string | null; sku: string | null; ilosc: number; order_product_id?: number | null }>
}
export async function fetchZamowieniePierwotne(blId: number): Promise<ZamowieniePierwotne | null> {
  const { data } = await crm().from('zamowienia_sklep')
    .select('bl_id, klient, firma, email, telefon, adres, kod, miasto, dostawa_metoda, data_zlozenia, pozycje').eq('bl_id', blId).maybeSingle()
  return (data as ZamowieniePierwotne | null) ?? null
}
export type PozycjaReklamacyjna = { nazwa: string; ilosc: number; order_product_id?: number | null; sku?: string | null; atrybuty?: string | null }
/** rpc crm.utworz_zamowienie_reklamacyjne — zlecenie; samo zamówienie zakłada w tle crm-bl-sync (addOrder). Zwraca id zlecenia. */
export async function utworzZamowienieReklamacyjne(reklamacjaId: string, zrodloBlId: number, pozycje: PozycjaReklamacyjna[], uwagi: string | null): Promise<Result<number | null>> {
  const { data, error } = await crm().rpc('utworz_zamowienie_reklamacyjne', { p_reklamacja: reklamacjaId, p_zrodlo: zrodloBlId, p_pozycje: pozycje, p_uwagi: uwagi })
  return { data: typeof data === 'number' ? data : data != null ? Number(data) : null, error: crmErrorFrom(error) }
}
export type ZlecenieZamowieniaRekl = { id: number; status: 'oczekuje' | 'w_toku' | 'utworzone' | 'blad'; bl_id: number | null; blad: string | null; created_at: string }
export async function fetchZleceniaZamowienRekl(reklamacjaId: string): Promise<ZlecenieZamowieniaRekl[]> {
  const { data } = await crm().from('reklamacje_zamowienia_bl').select('id, status, bl_id, blad, created_at')
    .eq('reklamacja_id', reklamacjaId).order('created_at', { ascending: false }).limit(5)
  return (data ?? []) as ZlecenieZamowieniaRekl[]
}

/** Ręczne zgłoszenie z karty klienta (rpc crm.nowa_reklamacja). */
export async function nowaReklamacja(leadId: string, opis: string, rodzaj: string | null, nr: string | null): Promise<Result<string | null>> {
  const { data, error } = await crm().rpc('nowa_reklamacja', { p_lead: leadId, p_opis: opis, p_rodzaj: rodzaj, p_nr: nr })
  return { data: (data as string | null) ?? null, error: crmErrorFrom(error) }
}
