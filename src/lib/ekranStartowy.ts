// Audyt UX, etap 3 (11.12.2026): start według roli + własny ekran startowy.
// Sesje ról: handlowiec i biuro lądowały w STA, magazyn w STA zamiast w stanach,
// nikt nie mógł sam wybrać, od czego zaczyna dzień.

const KLUCZ = 'ekran-startowy:'

/** Zakładki, których nie da się ustawić jako startowe (skrót do podzakładki, nie ekran). */
// 11.12 (Paczka 4, U11): CRM może być startowy — handlowiec zaczyna dzień w CRM
const NIE_NA_START = new Set(['Szkło'])

const ROLE_STANOWISKA = new Set(['worker', 'pracownik_produkcji', 'magazynier'])

/** Czy dla tej roli domyślny start zależy od przypisanych etapów (worker_stages). */
export function startZalezyOdStanowiska(role: string | null | undefined): boolean {
  return ROLE_STANOWISKA.has(String(role ?? ''))
}

/**
 * Domyślny ekran startowy dla roli. null = pierwsza widoczna zakładka (lista zleceń).
 * @param maStanowisko czy pracownik ma przypisane etapy (worker_stages)
 */
export function domyslnyStart(role: string | null | undefined, maStanowisko: boolean): string | null {
  const r = String(role ?? '')
  if (r === 'kierownik_magazynu') return 'Stany'
  if (r === 'magazynier') return maStanowisko ? 'Moje stanowisko' : 'Stany'
  if (r === 'pracownik_produkcji' || r === 'worker') return maStanowisko ? 'Moje stanowisko' : null
  // 11.12 (Paczka 4, U11): obsługa klienta z dostępem do CRM zaczyna w CRM; bez dostępu CRM nie jest
  // widoczny i wybierzStart bierze pierwszą listę zleceń
  if (r === 'obsluga_klienta') return 'CRM'
  if (r === 'sprzedawca' || r === '') return null
  // admin, kierownicy, stary „manager”
  return 'Pulpit'
}

export function moznaUstawicNaStart(tab: string): boolean {
  return !NIE_NA_START.has(tab)
}

const NIE_LISTA = new Set(['Pulpit', 'Moje stanowisko'])

/** Wybór ekranu: własny (jeśli wciąż widoczny) → domyślny roli → pierwsza lista zleceń. */
export function wybierzStart(zapisany: string | null, domyslny: string | null, widoczne: readonly string[]): string | null {
  if (zapisany && moznaUstawicNaStart(zapisany) && widoczne.includes(zapisany)) return zapisany
  if (domyslny && widoczne.includes(domyslny)) return domyslny
  return widoczne.find((t) => !NIE_LISTA.has(t)) ?? widoczne[0] ?? null
}

export function czytajZapisanyStart(userId: string | null | undefined): string | null {
  if (!userId) return null
  try {
    return localStorage.getItem(KLUCZ + userId)
  } catch {
    return null
  }
}

/** null = wróć do domyślnego dla roli */
export function zapiszStart(userId: string, tab: string | null): void {
  try {
    if (tab) localStorage.setItem(KLUCZ + userId, tab)
    else localStorage.removeItem(KLUCZ + userId)
  } catch {
    /* brak localStorage — trudno */
  }
}
