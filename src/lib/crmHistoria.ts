// Historia klienta w CRM (28.11, makieta „Historia klienta — propozycja”): jedno zdarzenie = jeden wiersz.
// Wpisy systemu, które dotyczą konkretnej rozmowy albo maila (dane.rozmowa_id / dane.mail_id — analiza, cena
// orientacyjna, „oferta zlecona”, „mail wykryty w poczcie”, „zadanie zrobione”, drugi wpis nieodebranej…), nie są
// osobnymi wierszami: doklejamy je do tej rozmowy / maila jako plakietki i listę „szczegóły techniczne”.
// Najważniejsze wydarzenia (nowy klient, oferta wysłana, zamówił…) są wyróżnione.
import type { CrmMail, CrmRozmowa, CrmZdarzenie } from '../types/crm'
import { zdarzenieLabel } from '../types/crm'
import { czyObrazekStopki } from './crmZalaczniki'
import { zadanieCzasownik } from './crmZadania'
import { ileOdm } from '../utils/odmiana'

export type RodzajWpisu =
  | 'rozmowa_przych'
  | 'rozmowa_wych'
  | 'nieodebrana'
  | 'mail_od_nas'
  | 'mail_od_klienta'
  | 'kamien'
  | 'blad'
  | 'zdarzenie'

export type Plakietka = { tekst: string; ton: 'cena' | 'oferta' | 'zwykla' }
export type Doklejony = { at: string; typ: string; opis: string }

export type WpisHistorii = {
  key: string
  at: string
  rodzaj: RodzajWpisu
  /** etykieta: „Rozmowa od klienta”, „Oferta wysłana”… */
  typ: string
  /** obok etykiety: czas rozmowy, adres, kto kliknął */
  meta: string
  opis: string
  plakietki: Plakietka[]
  /** wpisy systemu doklejone do tego wiersza (widoczne po „pokaż szczegóły techniczne”) */
  doklejone: Doklejony[]
  /** sam wiersz jest techniczny (analiza bez rozmowy, przeliczenie, błąd…) — schowany bez „szczegółów” */
  techniczny: boolean
  /** do „Rozmowy” / „Maile” w pasku liczników */
  kanal: 'rozmowa' | 'mail' | null
  mailId?: string
  ofertaId?: string
  plikPdf?: string
  /** typ zdarzenia, z którego powstał samodzielny wiersz (do sklejania przygotowania oferty) */
  zrodloTyp?: string
  /** kliknął człowiek (zdarzenie z `kto`) */
  reczny?: boolean
  /** ile ręcznych zleceń / poprawek sklejono w wierszu „Oferta przygotowywana” */
  sklejone?: number
}

/** Najważniejsze wydarzenia — wyróżnione na liście i w pasku na górze. */
const KAMIENIE = new Set([
  'lead_utworzony',
  'wyslano',
  'zaakceptowano',
  'wygrany',
  'przegrany',
  'przegrany_automatycznie',
  'przywrocony',
  'nowe_zamowienie',
  'dokument',
  'umowa_odstapienie',
])

/** Bez rozmowy / maila, do którego można je dokleić — i tak techniczne. */
const TECHNICZNE = new Set([
  'analiza',
  'przeliczono',
  'poprawka',
  'szkic',
  'brak_kandydatow',
  'blad',
  'rozmowa_pominieta',
  'oferta_nazwa',
  'porzadek',
  'dopasowano',
  'zadanie_zmienione',
])

const KAMIEN_LABEL: Record<string, string> = {
  lead_utworzony: 'Nowy klient',
  wyslano: 'Oferta wysłana',
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)

export const fmtCzasRozmowy = (s: number | null | undefined): string => {
  if (s == null) return ''
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

const kwotaZl = (v: unknown): string | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/\s/g, '').replace(',', '.')) : NaN
  if (!Number.isFinite(n) || n <= 0) return null
  // pl-PL w toLocaleString nie grupuje liczb 4-cyfrowych („7860”), a w pasku chcemy „7 860”
  return `~${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} zł`
}

/** Podsumowanie maila wychodzącego bywa samym szumem z dopasowania („Mail do klienta z bazy (…)”). */
function podsumowanieMailaOdNas(p: string | null): string | null {
  if (!p) return null
  if (/^Mail do klienta z bazy\b/i.test(p) || /^Historia wysłanych\b/i.test(p) || /: adres spoza bazy\.?$/i.test(p)) return null
  return p
}

/** Etykieta wpisu doklejonego (w „szczegółach technicznych”). */
function etykietaDoklejonego(z: CrmZdarzenie, rodzic: 'rozmowa' | 'mail'): string {
  if (z.typ === 'analiza') return rodzic === 'mail' ? 'Analiza maila' : 'Analiza rozmowy'
  if (z.typ === 'mail_wyslany') return 'Mail wykryty w poczcie'
  if (z.typ === 'wartosc_wstepna') return 'Cena orientacyjna'
  if (z.typ === 'nieodebrana' || z.typ === 'rozmowa') return 'Wpis rozmowy z Ringostatu'
  return zdarzenieLabel(z.typ, z.dane)
}

/**
 * Składa historię: rozmowy, maile i zdarzenia → wiersze od najnowszego.
 * `names`: id profilu → imię (kto kliknął).
 */
export function zbudujHistorie(
  zdarzenia: CrmZdarzenie[],
  rozmowy: CrmRozmowa[],
  maile: CrmMail[],
  names: Map<string, string>,
): WpisHistorii[] {
  const wpisy: WpisHistorii[] = []
  const poRozmowie = new Map<string, WpisHistorii>()
  const poMailu = new Map<string, WpisHistorii>()
  const poMessageId = new Map<string, WpisHistorii>()

  for (const r of rozmowy) {
    const nieodebrana = r.odebrana === false
    const wych = r.kierunek === 'wychodzaca'
    const w: WpisHistorii = {
      key: `r${r.id}`,
      at: r.data_rozmowy ?? r.created_at,
      rodzaj: nieodebrana ? 'nieodebrana' : wych ? 'rozmowa_wych' : 'rozmowa_przych',
      typ: nieodebrana ? (wych ? 'Nieodebrana (dzwoniliśmy)' : 'Nieodebrana') : wych ? 'Rozmowa od nas' : 'Rozmowa od klienta',
      meta: nieodebrana ? (wych ? '' : 'klient dzwonił') : fmtCzasRozmowy(r.czas_s),
      opis: r.podsumowanie ?? (r.status_przetwarzania === 'blad' && r.blad ? `Błąd: ${r.blad}` : ''),
      plakietki: [],
      doklejone: [],
      techniczny: false,
      kanal: 'rozmowa',
      ofertaId: r.oferta_id ?? undefined,
    }
    wpisy.push(w)
    poRozmowie.set(r.id, w)
  }

  for (const m of maile) {
    const odNas = m.kierunek === 'wychodzacy'
    const temat = m.temat ? `„${m.temat}”` : ''
    const pods = odNas ? podsumowanieMailaOdNas(m.podsumowanie) : m.podsumowanie
    const pliki = (m.zalaczniki ?? []).filter((z) => !czyObrazekStopki(z)).length
    const w: WpisHistorii = {
      key: `m${m.id}`,
      at: m.data ?? m.created_at,
      rodzaj: odNas ? 'mail_od_nas' : 'mail_od_klienta',
      typ: odNas ? 'Mail od nas' : m.kanal === 'formularz' ? 'Formularz ze strony' : 'Mail od klienta',
      meta: odNas ? ((m.do_adresy ?? []).length ? `do ${(m.do_adresy ?? []).join(', ')}` : '') : m.od_nazwa || m.od_adres || '',
      opis: [temat, pods].filter(Boolean).join(' — '),
      plakietki: pliki > 0 ? [{ tekst: ileOdm(pliki, 'załącznik', 'załączniki', 'załączników'), ton: 'zwykla' }] : [],
      doklejone: [],
      techniczny: false,
      kanal: 'mail',
      mailId: m.id,
    }
    wpisy.push(w)
    poMailu.set(m.id, w)
    if (m.message_id) poMessageId.set(m.message_id, w)
  }

  for (const z of zdarzenia) {
    const d = z.dane ?? {}
    const rodzicR = str(d.rozmowa_id) ? poRozmowie.get(d.rozmowa_id as string) : undefined
    const rodzicM = !rodzicR
      ? (str(d.mail_id) ? poMailu.get(d.mail_id as string) : undefined) ?? (str(d.message_id) ? poMessageId.get(d.message_id as string) : undefined)
      : undefined
    const rodzic = rodzicR ?? rodzicM

    if (rodzic) {
      rodzic.doklejone.push({ at: z.created_at, typ: etykietaDoklejonego(z, rodzicR ? 'rozmowa' : 'mail'), opis: z.opis ?? '' })
      if (z.typ === 'wartosc_wstepna') {
        const k = kwotaZl(d.kwota)
        if (k) rodzic.plakietki.push({ tekst: `cena orientacyjna ${k}`, ton: 'cena' })
      } else if (z.typ === 'oferta_zlecona') {
        rodzic.plakietki.push({ tekst: /czeka na akceptację/i.test(z.opis ?? '') ? 'oferta czeka na akceptację' : 'oferta zlecona', ton: 'oferta' })
        if (z.oferta_id) rodzic.ofertaId = z.oferta_id
      } else if (z.typ === 'zadanie_zrobione') {
        const co = zadanieCzasownik(str(d.akcja))
        rodzic.plakietki.push({ tekst: co ? `zamknięte zadanie: ${co}` : 'zamknięte zadanie', ton: 'zwykla' })
      } else if (z.typ === 'follow_up_zaplanowany') {
        rodzic.plakietki.push({ tekst: 'zaplanowano „Zapytaj o decyzję”', ton: 'zwykla' })
      } else if (z.typ === 'wyslano' || KAMIENIE.has(z.typ)) {
        // mail z ofertą = najważniejsze wydarzenie
        rodzic.rodzaj = 'kamien'
        rodzic.typ = z.typ === 'wyslano' ? 'Oferta wysłana' : zdarzenieLabel(z.typ, z.dane)
        if (z.oferta_id) rodzic.ofertaId = z.oferta_id
      }
      continue
    }

    // bez rozmowy / maila na liście — samodzielny wiersz
    const kamien = KAMIENIE.has(z.typ)
    const notatka = z.typ === 'analiza' && d.zrodlo === 'notatka'
    const kto = z.kto ? names.get(z.kto) ?? '' : ''
    const plik = z.typ === 'dokument' ? str(d.plik_pdf) : null
    let rodzaj: RodzajWpisu = kamien ? 'kamien' : 'zdarzenie'
    let typ = kamien && KAMIEN_LABEL[z.typ] ? KAMIEN_LABEL[z.typ] : zdarzenieLabel(z.typ, z.dane)
    let kanal: WpisHistorii['kanal'] = null
    if (z.typ === 'blad') rodzaj = 'blad'
    if (z.typ === 'nieodebrana') {
      rodzaj = 'nieodebrana'
      kanal = 'rozmowa'
    }
    if (z.typ === 'rozmowa') kanal = 'rozmowa'
    if (z.typ === 'mail_wyslany' && d.zrodlo === 'imap') {
      rodzaj = 'mail_od_nas'
      typ = 'Mail od nas'
      kanal = 'mail'
    }
    if (z.typ === 'wartosc_wstepna') {
      const k = kwotaZl(d.kwota)
      typ = 'Cena orientacyjna'
      if (k) {
        wpisy.push({ key: `z${z.id}`, at: z.created_at, rodzaj, typ, meta: '', opis: '', plakietki: [{ tekst: k, ton: 'cena' }], doklejone: [], techniczny: false, kanal })
        continue
      }
    }
    if (notatka) typ = 'Notatka handlowca'
    const opisZd = notatka ? (z.opis ?? '').replace(/^notatka handlowca,\s*[a-ząćęłńóśźż_]+:\s*/i, '') : z.opis ?? ''
    wpisy.push({
      key: `z${z.id}`,
      at: z.created_at,
      rodzaj,
      typ,
      meta: kto,
      // 11.12 (Paczka 4): opis taki sam jak etykieta (np. zmiana statusu umowy) — bez powtórzenia
      opis: opisZd.trim() === typ.trim() ? '' : opisZd,
      plakietki: [],
      doklejone: [],
      techniczny: !notatka && TECHNICZNE.has(z.typ),
      kanal,
      ofertaId: z.oferta_id ?? undefined,
      plikPdf: plik ?? undefined,
      zrodloTyp: z.typ,
      reczny: !!z.kto,
    })
  }

  return sklejPrzygotowanieOferty(wpisy.sort((a, b) => b.at.localeCompare(a.at)))
}

/** Zdarzenia przygotowania jednej oferty (zlecenie, odpowiedzi na pytania, poprawki, przeliczenia). */
const PRZYGOTOWANIE_OFERTY = new Set(['oferta_zlecona', 'poprawka', 'przeliczono', 'brak_kandydatow', 'szkic'])

/**
 * 28.11 (Tymek: „te oferty zlecone do przeliczenia 3 razy — to ciągle jedna i ta sama oferta”): kolejne zlecenia,
 * poprawki i przeliczenia TEJ SAMEJ oferty, jedno po drugim, to jeden wiersz „Oferta przygotowywana · N poprawek”
 * (najnowszy opis na wierzchu, reszta w szczegółach technicznych).
 */
function sklejPrzygotowanieOferty(wpisy: WpisHistorii[]): WpisHistorii[] {
  const pasuje = (x: WpisHistorii | undefined): x is WpisHistorii => !!x && !!x.ofertaId && !!x.zrodloTyp && PRZYGOTOWANIE_OFERTY.has(x.zrodloTyp)
  const out: WpisHistorii[] = []
  for (const w of wpisy) {
    const ost = out[out.length - 1]
    if (!pasuje(w) || !pasuje(ost) || ost.ofertaId !== w.ofertaId) {
      out.push(w)
      continue
    }
    if (ost.sklejone === undefined) {
      // pierwsze sklejenie: wiersz staje się zbiorczy, jego własny wpis idzie do szczegółów
      ost.doklejone.unshift({ at: ost.at, typ: ost.typ, opis: ost.opis })
      ost.sklejone = ost.reczny ? 1 : 0
      ost.typ = 'Oferta przygotowywana'
      ost.rodzaj = 'zdarzenie'
    }
    // na wierzchu najnowszy RĘCZNY wpis (zlecenie, odpowiedzi, poprawka), nie przeliczenie systemu
    if (ost.techniczny && !w.techniczny) {
      ost.opis = w.opis
      ost.meta = w.meta
    }
    ost.techniczny = ost.techniczny && w.techniczny
    ost.doklejone.push({ at: w.at, typ: w.typ, opis: w.opis })
    if (w.reczny) ost.sklejone += 1
    if (!ost.meta && w.meta) ost.meta = w.meta
    ost.plakietki = ost.sklejone > 1 ? [{ tekst: ileOdm(ost.sklejone, 'poprawka', 'poprawki', 'poprawek'), ton: 'zwykla' }] : []
  }
  return out
}

const DZIEN_TYG = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota']
const DZIEN_KROTKO = ['nd', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob']
const pad2 = (n: number) => String(n).padStart(2, '0')
const kluczDnia = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

/** „Dziś · sobota 28.11”, „Wczoraj · piątek 27.11”, „Czwartek 26.11”, inny rok: „Czwartek 26.11.2025”. */
export function etykietaDnia(iso: string, teraz: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Bez daty'
  const data = `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}${d.getFullYear() !== teraz.getFullYear() ? `.${d.getFullYear()}` : ''}`
  const dzien = DZIEN_TYG[d.getDay()]
  const wczoraj = new Date(teraz.getFullYear(), teraz.getMonth(), teraz.getDate() - 1)
  if (kluczDnia(d) === kluczDnia(teraz)) return `Dziś · ${dzien} ${data}`
  if (kluczDnia(d) === kluczDnia(wczoraj)) return `Wczoraj · ${dzien} ${data}`
  return `${dzien.charAt(0).toUpperCase()}${dzien.slice(1)} ${data}`
}

/** „hh:mm” w czasie lokalnym. */
export function godzina(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** Wiersze (już od najnowszego) pogrupowane po dniach. */
export function grupujPoDniach(wpisy: WpisHistorii[], teraz: Date = new Date()): Array<{ dzien: string; wpisy: WpisHistorii[] }> {
  const out: Array<{ dzien: string; wpisy: WpisHistorii[] }> = []
  for (const w of wpisy) {
    const dzien = etykietaDnia(w.at, teraz)
    const ost = out[out.length - 1]
    if (ost && ost.dzien === dzien) ost.wpisy.push(w)
    else out.push({ dzien, wpisy: [w] })
  }
  return out
}

/** Pasek „najważniejsze” nad historią: najważniejsze wydarzenia od najstarszego (ostatnie 4) + ostatni kontakt. */
export function najwazniejsze(wpisy: WpisHistorii[], teraz: Date = new Date()): Array<{ tekst: string; kiedy: string; ton: 'kamien' | 'kontakt' | 'nieodebrana' }> {
  const krotkoDzien = (iso: string) => {
    const e = etykietaDnia(iso, teraz)
    return e.startsWith('Dziś') ? `dziś ${godzina(iso)}` : e.startsWith('Wczoraj') ? `wczoraj ${godzina(iso)}` : `${DZIEN_KROTKO[new Date(iso).getDay()]} ${e.split(' ').pop()}`
  }
  const kamienie = wpisy.filter((w) => w.rodzaj === 'kamien').slice(0, 4).reverse()
  const out: Array<{ tekst: string; kiedy: string; ton: 'kamien' | 'kontakt' | 'nieodebrana' }> = kamienie.map((w) => ({ tekst: w.typ, kiedy: krotkoDzien(w.at), ton: 'kamien' }))
  const kontakt = wpisy.find((w) => w.kanal !== null && !w.techniczny)
  if (kontakt) {
    const nieodebrana = kontakt.rodzaj === 'nieodebrana'
    out.push({ tekst: 'Ostatni kontakt', kiedy: `${krotkoDzien(kontakt.at)} · ${nieodebrana ? 'nieodebrana' : kontakt.typ.toLowerCase()}`, ton: nieodebrana ? 'nieodebrana' : 'kontakt' })
  }
  return out
}
