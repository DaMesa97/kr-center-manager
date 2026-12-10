import { useSyncExternalStore } from 'react'

// Audyt UX (sesje ról, 09.12), etap 1 / #9 „błąd pobrania wygląda jak pusto”: nieudane wczytanie listy dawało toast
// na 10 s, a potem tabelę „Brak zamówień…” — ludzie myśleli, że nic nie ma. Teraz pobieranie zgłasza błąd tutaj
// (z funkcją ponowienia), a DataTable z `zrodlo` pokazuje błąd i „Spróbuj ponownie” zamiast pustej listy.
// Zwykły magazyn w module (bez Contextu), żeby hooki pobierające nie musiały niczego przekazywać w dół.

export type BladPobrania = { komunikat: string; ponow?: () => void; at: number }

let stan: Record<string, BladPobrania> = {}
const sluchacze = new Set<() => void>()
const powiadom = () => sluchacze.forEach((f) => f())

/** Wczytanie źródła się nie udało. `ponow` = co uruchomić po „Spróbuj ponownie”. */
export function zglosBladPobrania(zrodlo: string, komunikat: string, ponow?: () => void): void {
  stan = { ...stan, [zrodlo]: { komunikat, ponow, at: Date.now() } }
  powiadom()
}

/** Wczytanie źródła się udało — błąd znika. */
export function wyczyscBladPobrania(zrodlo: string): void {
  if (!(zrodlo in stan)) return
  const { [zrodlo]: _usuniety, ...reszta } = stan
  void _usuniety
  stan = reszta
  powiadom()
}

/** Wynik pobrania: błąd → zgłoś, brak błędu → wyczyść. */
export function oznaczPobranie(zrodlo: string, blad: { message?: string } | null | undefined, ponow?: () => void): void {
  if (blad) zglosBladPobrania(zrodlo, blad.message || 'nieznany błąd', ponow)
  else wyczyscBladPobrania(zrodlo)
}

function subskrybuj(f: () => void) {
  sluchacze.add(f)
  return () => { sluchacze.delete(f) }
}

/** Pierwszy błąd spośród podanych źródeł (albo null). */
export function bladZrodel(stanBledow: Record<string, BladPobrania>, zrodla: string | readonly string[] | undefined): BladPobrania | null {
  if (!zrodla) return null
  for (const z of typeof zrodla === 'string' ? [zrodla] : zrodla) {
    const b = stanBledow[z]
    if (b) return b
  }
  return null
}

export function useBladPobrania(zrodla: string | readonly string[] | undefined): BladPobrania | null {
  const s = useSyncExternalStore(subskrybuj, () => stan, () => stan)
  return bladZrodel(s, zrodla)
}

/** tylko do testów */
export function _resetBledowPobrania(): void {
  stan = {}
  powiadom()
}
