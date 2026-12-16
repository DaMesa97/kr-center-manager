// Załączniki maili jako wejście nowej oferty (16.12.2026): przy zaznaczonym mailu z historii klienta jego załączniki idą do liczenia.
// PDF i obrazy — jako pliki oferty (AI czyta je jak skan rozpiski); arkusze (xlsx/xls/ods/csv) — zamienione tu na tekst, bo funkcja
// crm-oferta-tabela nieznany typ pliku czyta jak UTF-8 (z xlsx wychodziły śmieci). Reszta (docx, heic…) jest pomijana z komunikatem.
import * as XLSX from 'xlsx'
import { czyObrazekStopki } from './crmZalaczniki'

type Zal = { nazwa?: string; typ?: string; rozmiar?: number }
export type RodzajZalacznika = 'plik' | 'arkusz' | 'pomin'

const TYPY_PLIKOW: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' }

/** MIME pliku, który przyjmuje liczenie oferty (PDF / JPG / PNG / WEBP / GIF), albo null. */
export function typPlikuOferty(z: Zal): string | null {
  const ext = (z.nazwa ?? '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''
  if (TYPY_PLIKOW[ext]) return TYPY_PLIKOW[ext]
  const t = (z.typ ?? '').toLowerCase()
  return Object.values(TYPY_PLIKOW).includes(t) ? t : null
}

/** Co zrobić z załącznikiem: plik oferty, arkusz → tekst, albo pominąć (obrazki ze stopki, nieobsługiwane typy). */
export function rodzajZalacznika(z: Zal): RodzajZalacznika {
  if (czyObrazekStopki(z)) return 'pomin'
  const n = (z.nazwa ?? '').toLowerCase()
  const t = (z.typ ?? '').toLowerCase()
  if (/\.(xlsx|xlsm|xls|ods|csv)$/.test(n) || /spreadsheet|ms-excel|text\/csv/.test(t)) return 'arkusz'
  return typPlikuOferty(z) ? 'plik' : 'pomin'
}

/** Arkusz (xlsx/xls/ods/csv) → tekst: każdy niepusty arkusz jako CSV ze średnikami, razem najwyżej `maks` znaków. */
export function arkuszNaTekst(dane: ArrayBuffer, maks = 30_000): string {
  const wb = XLSX.read(dane, { type: 'array' })
  const czesci: string[] = []
  for (const nazwa of wb.SheetNames) {
    const csv = XLSX.utils.sheet_to_csv(wb.Sheets[nazwa], { FS: ';', blankrows: false }).split('\n').filter((w) => w.replace(/;/g, '').trim()).join('\n')
    if (csv.trim()) czesci.push(wb.SheetNames.length > 1 ? `Arkusz „${nazwa}”:\n${csv}` : csv)
  }
  const t = czesci.join('\n\n')
  return t.length > maks ? `${t.slice(0, maks)}\n(… arkusz ucięty: limit ${maks} znaków)` : t
}
