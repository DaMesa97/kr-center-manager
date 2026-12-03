// 03.12 (Tymek: „dodajmy osobę odpowiedzialną za leada”): opiekun klienta (crm.leady.opiekun).
// Filtr „Moje” = moje + bez opiekuna (nieprzypisani są widoczni dla wszystkich, żeby nikt ich nie zgubił).

export type UzytkownikCrm = { id: string; nazwa: string }
/** 'moje' | 'wszyscy' | 'bez' | id użytkownika */
export type OpiekunFiltr = string

export function pasujeOpiekun(opiekun: string | null | undefined, filtr: OpiekunFiltr, ja: string | null | undefined): boolean {
  if (!filtr || filtr === 'wszyscy') return true
  if (filtr === 'bez') return !opiekun
  if (filtr === 'moje') return !ja || !opiekun || opiekun === ja
  return opiekun === filtr
}

/** Imię (pierwsze słowo nazwy) do krótkiego podpisu przy zadaniu; null, gdy brak opiekuna albo nieznany. */
export function imieOpiekuna(lista: UzytkownikCrm[], id: string | null | undefined): string | null {
  if (!id) return null
  const u = lista.find((x) => x.id === id)
  return u ? (u.nazwa.trim().split(/\s+/)[0] || u.nazwa) : null
}

const KLUCZ = 'crm.opiekun.filtr.'
export function zapamietanyFiltr(ekran: string, domyslny: OpiekunFiltr): OpiekunFiltr {
  try { return localStorage.getItem(KLUCZ + ekran) || domyslny } catch { return domyslny }
}
export function zapamietajFiltr(ekran: string, f: OpiekunFiltr): void {
  try { localStorage.setItem(KLUCZ + ekran, f) } catch { /* bez pamięci */ }
}
