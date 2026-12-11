// Makieta Statystyk: wspólny okres dla zakładek liczonych w miesiącach (Firmy, Czas realizacji, Konfigurator,
// Drzwi wewnętrzne, Reklamacje WZ). Wybór w jednej zakładce przechodzi na pozostałe — każda bierze najbliższy
// okres, jaki obsługuje (np. 3 mies. → 6 mies. w Konfiguratorze). 0 = cała historia (tylko tam, gdzie jest).
// „Cała firma” i „Produktywność” mają okresy dzienne (dziś / tydzień / miesiąc) i zostają osobno.
import { useCallback, useSyncExternalStore } from 'react'

const KLUCZ = 'stats.wspolny-okres-mies'
const sluchacze = new Set<() => void>()

/** Najbliższa obsługiwana opcja (remis → dłuższy okres); 0 = cała historia, gdy widok ją ma, inaczej najdłuższy. */
export function najblizszyOkres(miesiace: number, opcje: readonly number[]): number {
  const dodatnie = opcje.filter((o) => o > 0)
  if (miesiace <= 0) return opcje.includes(0) ? 0 : Math.max(...dodatnie)
  let best = dodatnie[0]
  for (const o of dodatnie) {
    const d = Math.abs(o - miesiace)
    const db = Math.abs(best - miesiace)
    if (d < db || (d === db && o > best)) best = o
  }
  return best
}

function czytajSurowy(): string | null {
  try {
    return localStorage.getItem(KLUCZ)
  } catch {
    return null
  }
}

export function ustawWspolnyOkres(miesiace: number): void {
  try {
    localStorage.setItem(KLUCZ, String(miesiace))
  } catch {
    /* tryb prywatny */
  }
  sluchacze.forEach((f) => f())
}

function subskrybuj(f: () => void) {
  sluchacze.add(f)
  const zInnegoOkna = (e: StorageEvent) => {
    if (e.key === KLUCZ) f()
  }
  window.addEventListener('storage', zInnegoOkna)
  return () => {
    sluchacze.delete(f)
    window.removeEventListener('storage', zInnegoOkna)
  }
}

/**
 * Okres (w miesiącach) wspólny dla zakładek Statystyk, dopasowany do opcji widoku.
 * Bez zapisanego wyboru — domyślny widoku (stary klucz widoku, jeśli był, podaje wołający jako domyślny).
 */
export function useWspolnyOkres(opcje: readonly number[], domyslny: number): [number, (m: number) => void] {
  const surowy = useSyncExternalStore(subskrybuj, czytajSurowy, () => null)
  const n = surowy == null || surowy === '' ? NaN : Number(surowy)
  const wartosc = Number.isFinite(n) ? najblizszyOkres(n, opcje) : domyslny
  const ustaw = useCallback((m: number) => ustawWspolnyOkres(m), [])
  return [wartosc, ustaw]
}
