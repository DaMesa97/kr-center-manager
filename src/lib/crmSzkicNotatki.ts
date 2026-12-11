// 11.12 (Paczka 4, U13/U79): niezapisana notatka „Czego chce” na karcie klienta CRM przeżywa wyjście
// z karty (inny ekran, zamknięcie programu) — szkic w localStorage, klucz = id klienta (lead.id).

const KLUCZ = 'crm-notatka-szkic:'

export function czytajSzkicNotatki(leadId: string): string | null {
  try {
    return localStorage.getItem(KLUCZ + leadId)
  } catch {
    return null
  }
}

export function zapiszSzkicNotatki(leadId: string, tekst: string): void {
  try {
    localStorage.setItem(KLUCZ + leadId, tekst)
  } catch {
    /* brak localStorage — trudno */
  }
}

export function usunSzkicNotatki(leadId: string): void {
  try {
    localStorage.removeItem(KLUCZ + leadId)
  } catch {
    /* brak localStorage — trudno */
  }
}

/** Szkic wart przywrócenia: jest i różni się od notatki zapisanej w bazie. */
export function szkicDoPrzywrocenia(szkic: string | null, zapisana: string | null | undefined): string | null {
  if (szkic == null) return null
  if (szkic.trim() === String(zapisana ?? '').trim()) return null
  return szkic
}
