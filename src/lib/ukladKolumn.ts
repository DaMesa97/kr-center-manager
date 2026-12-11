// Makieta „Wszystkie zlecenia”: przełącznik kolumn Biuro / Produkcja nad listą zleceń drzwi.
// Biuro — firma, numery, terminy, wydanie, uwagi (bez wymiarów, okuć i etapów).
// Produkcja — model, wymiary, okucia i etapy (bez numerów zamówień klienta, arkuszy i „wpisał”).
// Listy UKRYWAJĄ znane kolumny — nowa, nieznana kolumna zostaje widoczna w każdym układzie.
// Wybór zapamiętany na komputerze (localStorage), wspólny dla zakładek STA / Disting / ST / Bastion / Techniczne.
import { useCallback, useSyncExternalStore } from 'react'

export const UKLADY_KOLUMN = [
  { id: 'wszystko', label: 'Wszystkie', title: 'Wszystkie kolumny' },
  { id: 'biuro', label: 'Biuro', title: 'Firma, numery, terminy, wydanie i uwagi — bez wymiarów, okuć i etapów' },
  { id: 'produkcja', label: 'Produkcja', title: 'Model, wymiary, okucia i etapy — bez numerów klienta, arkuszy i „wpisał”' },
] as const
export type UkladKolumn = (typeof UKLADY_KOLUMN)[number]['id']

const UKRYTE_BIURO = new Set([
  'frame_color', 'threshold_color', 'width', 'direction', 'opening', 'height', 'glazing', 'decorative_panel',
  'intarsja', 'hardware', 'handle', 'electric_strike', 'okapnik', 'peephole', 'top_light', 'top_light_glazing',
  'side_panel_a', 'side_panel_b', 'side_panel_a_glazing', 'side_panel_b_glazing', 'extension', 'wentylacja',
  'frame_type', 'frame_range', 'threshold', 'side_panel_k', 'side_panel_p', 'top_panel', 'collection',
  'label_qty', 'label', 'osc_pack', 'osc_received', 'sequence', 'batch_no',
])

const UKRYTE_PRODUKCJA = new Set([
  'client_order_number', 'airtable_id', 'entered_by', 'order_date', 'info', 'sta_sheet', 'disting_sheet', 'st_sheet',
  'sta_ref', 'sales_changes', 'promo',
])

/** Czy kolumnę o tym kluczu chować w danym układzie (etapy mają klucze „stage-…”). */
export function ukrytaWUkladzie(uklad: UkladKolumn, key: string): boolean {
  if (uklad === 'biuro') return UKRYTE_BIURO.has(key) || key.startsWith('stage-')
  if (uklad === 'produkcja') return UKRYTE_PRODUKCJA.has(key)
  return false
}

const KLUCZ = 'zlecenia.uklad-kolumn'
const sluchacze = new Set<() => void>()

function czytaj(): UkladKolumn {
  try {
    const v = localStorage.getItem(KLUCZ)
    return UKLADY_KOLUMN.some((u) => u.id === v) ? (v as UkladKolumn) : 'wszystko'
  } catch {
    return 'wszystko'
  }
}

export function ustawUkladKolumn(u: UkladKolumn): void {
  try {
    localStorage.setItem(KLUCZ, u)
  } catch {
    /* tryb prywatny — wybór tylko do zamknięcia */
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

/** Bieżący układ kolumn (odświeża komponent po zmianie w pasku). */
export function useUkladKolumn(): UkladKolumn {
  return useSyncExternalStore(subskrybuj, czytaj, () => 'wszystko')
}

/** Dla DataTable (prop ukryjKolumne): stała funkcja dla bieżącego układu albo undefined przy „Wszystkie”. */
export function useUkryjKolumne(): ((key: string) => boolean) | undefined {
  const uklad = useUkladKolumn()
  const f = useCallback((key: string) => ukrytaWUkladzie(uklad, key), [uklad])
  return uklad === 'wszystko' ? undefined : f
}
