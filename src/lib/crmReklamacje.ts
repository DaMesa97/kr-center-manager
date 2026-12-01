// CRM → Reklamacje (01.12, Tymek: „osobna zakładka, gdzie będziemy z maili wyławiać reklamacje i tam to wszystko trzymać”).
// Sprawa = crm.reklamacje; maile i rozmowy przypina baza (trigger maile_do_reklamacji / rozmowy_do_reklamacji).

export type ReklamacjaStatus = 'nowa' | 'w_toku' | 'czeka_klient' | 'czeka_dostawca' | 'zamknieta'
export type ReklamacjaRodzaj = 'uszkodzenie' | 'brak' | 'wada' | 'montaz' | 'transport' | 'inne'
export type ReklamacjaWynik = 'uznana' | 'odrzucona' | 'czesciowo'

export type CrmReklamacja = {
  id: string
  numer: number
  lead_id: string | null
  status: ReklamacjaStatus
  rodzaj: ReklamacjaRodzaj
  wynik: ReklamacjaWynik | null
  opis: string | null
  notatka: string | null
  nr_zamowienia: string | null
  bl_id: number | null
  /** 01.12: zgłoszenie od przewoźnika (SUUS…); bez klienta = do przypisania. Brak kolumny przed migracją 20261201190000. */
  przewoznik?: string | null
  nr_przesylki?: string | null
  termin: string | null
  /** mail | telefon | reczna */
  zrodlo: string
  ostatnia_aktywnosc_at: string
  zamknieta_at: string | null
  zamknieta_kto: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  lead?: { id: string; nazwa: string | null; email: string | null; telefon: string | null; miejscowosc: string | null; status: string | null } | null
}

export const REKLAMACJA_STATUS: Record<ReklamacjaStatus, { label: string; cls: string; hint: string }> = {
  nowa: { label: 'Nowa', cls: 'crm-status--todo', hint: 'Nikt się jeszcze nie zajął' },
  w_toku: { label: 'W toku', cls: 'crm-status--working', hint: 'Ktoś się zajmuje — ustal, co dalej' },
  czeka_klient: { label: 'Czeka na klienta', cls: 'crm-status--muted', hint: 'Poprosiliśmy klienta o zdjęcia / dane; jego odpowiedź przestawi na „W toku”' },
  czeka_dostawca: { label: 'Czeka na dostawcę / przewoźnika', cls: 'crm-status--muted', hint: 'Zgłoszone do producenta albo przewoźnika' },
  zamknieta: { label: 'Zamknięta', cls: 'crm-status--won', hint: 'Sprawa załatwiona' },
}
export const REKLAMACJA_STATUSY: ReklamacjaStatus[] = ['nowa', 'w_toku', 'czeka_klient', 'czeka_dostawca', 'zamknieta']

export const REKLAMACJA_RODZAJ: Record<ReklamacjaRodzaj, string> = {
  uszkodzenie: 'Uszkodzenie',
  brak: 'Brak elementu',
  wada: 'Wada produktu',
  montaz: 'Montaż',
  transport: 'Transport (przewoźnik)',
  inne: 'Inne',
}

export const REKLAMACJA_WYNIK: Record<ReklamacjaWynik, string> = {
  uznana: 'Uznana',
  czesciowo: 'Uznana częściowo',
  odrzucona: 'Odrzucona',
}

export const numerReklamacji = (r: Pick<CrmReklamacja, 'numer'>): string => `R-${r.numer}`

export type ReklamacjaFiltr = 'otwarte' | 'reakcja' | ReklamacjaStatus | 'wszystkie'

const dzisIso = (d: Date): string => d.toLocaleDateString('sv-SE')

/**
 * Wymaga reakcji: nowa, od przewoźnika bez klienta (do przypisania), w toku bez ruchu od 2 dni albo minął termin (także przy „czeka…”: termin = kiedy się przypomnieć).
 * Zamknięte nigdy.
 */
export function wymagaReakcji(
  r: Pick<CrmReklamacja, 'status' | 'termin' | 'ostatnia_aktywnosc_at' | 'updated_at'> & Partial<Pick<CrmReklamacja, 'lead_id' | 'przewoznik'>>,
  teraz: Date = new Date(),
): boolean {
  if (r.status === 'zamknieta') return false
  if (r.status === 'nowa') return true
  if (r.przewoznik && !r.lead_id) return true   // od przewoźnika, klient do przypisania
  if (r.termin && r.termin <= dzisIso(teraz)) return true
  if (r.status === 'w_toku') {
    const ostatnio = Math.max(Date.parse(r.ostatnia_aktywnosc_at) || 0, Date.parse(r.updated_at) || 0)
    return teraz.getTime() - ostatnio > 2 * 24 * 3600_000
  }
  return false
}

export function pasujeReklamacja(r: CrmReklamacja, f: ReklamacjaFiltr, teraz: Date = new Date()): boolean {
  switch (f) {
    case 'wszystkie': return true
    case 'otwarte': return r.status !== 'zamknieta'
    case 'reakcja': return wymagaReakcji(r, teraz)
    default: return r.status === f
  }
}

/** Dni od zgłoszenia (do zamknięcia albo do dziś). */
export function dniReklamacji(r: Pick<CrmReklamacja, 'created_at' | 'zamknieta_at'>, teraz: Date = new Date()): number {
  const od = Date.parse(r.created_at)
  const doK = r.zamknieta_at ? Date.parse(r.zamknieta_at) : teraz.getTime()
  if (!Number.isFinite(od) || !Number.isFinite(doK)) return 0
  return Math.max(0, Math.floor((doK - od) / (24 * 3600_000)))
}

/** Reklamacja od przewoźnika, której nie udało się przypiąć do klienta przesyłki — trzeba wskazać klienta ręcznie. */
export function doPrzypisania(r: Pick<CrmReklamacja, 'lead_id' | 'przewoznik'>): boolean {
  return !r.lead_id && !!r.przewoznik
}

export function klientReklamacji(r: CrmReklamacja): string {
  const k = r.lead?.nazwa || r.lead?.email || r.lead?.telefon
  if (k) return k
  if (doPrzypisania(r)) return `Przewoźnik ${r.przewoznik} — klient do przypisania`
  return '—'
}

/** Szukanie: klient, mail, telefon, numer R-, numer zamówienia, opis. */
export function szukajReklamacji(r: CrmReklamacja, q: string): boolean {
  const n = q.trim().toLowerCase()
  if (!n) return true
  const hay = [numerReklamacji(r), r.nr_zamowienia, r.bl_id, r.nr_przesylki, r.przewoznik, r.opis, r.notatka, r.lead?.nazwa, r.lead?.email, r.lead?.telefon, r.lead?.miejscowosc]
    .filter((x) => x != null && x !== '')
    .join(' ')
    .toLowerCase()
  return hay.includes(n) || hay.replace(/\s/g, '').includes(n.replace(/\s/g, ''))
}

/** Ostatnie słowo nazwy klienta (zwykle nazwisko), małymi literami i bez ogonków; null, gdy krótsze niż 3 znaki. */
function nazwisko(n: string | null | undefined): string | null {
  const slowa = String(n ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
    .toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w))
  return slowa.length ? slowa[slowa.length - 1] : null
}
const cyfry = (s: string | null | undefined): string => String(s ?? '').replace(/\D/g, '')

/**
 * 01.12 (właściciel: R-7 i R-2 to była ta sama sprawa): podpowiedź do „Połącz z inną reklamacją” — otwarte reklamacje,
 * które wyglądają na tę samą sprawę. Tylko podpowiedź: łączy człowiek (nazwisko i numer mogą się powtórzyć).
 * Kolejność: ta sama przesyłka / zamówienie, ten sam klient, numer zamówienia w opisie, to samo nazwisko.
 */
export function podobneReklamacje(r: CrmReklamacja, lista: CrmReklamacja[]): Array<{ r: CrmReklamacja; powod: string }> {
  const out: Array<{ r: CrmReklamacja; powod: string; waga: number }> = []
  const nrR = cyfry(r.nr_zamowienia)
  const nazR = nazwisko(r.lead?.nazwa)
  for (const x of lista) {
    if (x.id === r.id || x.status === 'zamknieta') continue
    const nrX = cyfry(x.nr_zamowienia)
    let powod: string | null = null
    let waga = 0
    if (r.nr_przesylki && x.nr_przesylki && r.nr_przesylki === x.nr_przesylki) { powod = 'ta sama przesyłka'; waga = 5 }
    else if ((nrR.length >= 4 && nrR === nrX) || (r.bl_id != null && r.bl_id === x.bl_id)) { powod = 'ten sam numer zamówienia'; waga = 5 }
    else if (r.lead_id && r.lead_id === x.lead_id) { powod = 'ten sam klient'; waga = 4 }
    else if ((nrR.length >= 5 && cyfry(x.opis).includes(nrR)) || (nrX.length >= 5 && cyfry(r.opis).includes(nrX))) { powod = 'numer zamówienia w opisie'; waga = 3 }
    else if (nazR && nazR === nazwisko(x.lead?.nazwa)) { powod = 'to samo nazwisko'; waga = 2 }
    if (powod) out.push({ r: x, powod, waga })
  }
  return out.sort((a, b) => b.waga - a.waga || Date.parse(b.r.ostatnia_aktywnosc_at) - Date.parse(a.r.ostatnia_aktywnosc_at)).map(({ r: x, powod }) => ({ r: x, powod }))
}
