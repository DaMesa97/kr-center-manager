import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import { arkuszNaTekst, rodzajZalacznika, typPlikuOferty } from '../lib/crmZalacznikiOferty'

describe('załączniki maili jako wejście oferty (16.12)', () => {
  it('PDF i zdjęcia → plik, arkusze → tekst, stopka i inne → pomiń', () => {
    expect(rodzajZalacznika({ nazwa: 'rozpiska.pdf', rozmiar: 200_000 })).toBe('plik')
    expect(rodzajZalacznika({ nazwa: 'IMG_2031.JPG', typ: 'image/jpeg', rozmiar: 2_000_000 })).toBe('plik')
    expect(rodzajZalacznika({ nazwa: 'zestawienie.xlsx' })).toBe('arkusz')
    expect(rodzajZalacznika({ nazwa: 'lista.csv', typ: 'text/csv' })).toBe('arkusz')
    expect(rodzajZalacznika({ nazwa: 'image001.png', typ: 'image/png', rozmiar: 4000 })).toBe('pomin')
    expect(rodzajZalacznika({ nazwa: 'umowa.docx' })).toBe('pomin')
    expect(typPlikuOferty({ nazwa: 'a.jpeg' })).toBe('image/jpeg')
    expect(typPlikuOferty({ nazwa: 'bez-rozszerzenia', typ: 'application/pdf' })).toBe('application/pdf')
  })
  it('xlsx → CSV ze średnikami, wszystkie niepuste arkusze', () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Pomieszczenie', 'Szer.', 'Kierunek'], ['Łazienka', 80, 'prawe'], ['Pokój', 90, 'lewe']]), 'Drzwi')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([]), 'Pusty')
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
    const t = arkuszNaTekst(buf)
    expect(t).toContain('Pomieszczenie;Szer.;Kierunek')
    expect(t).toContain('Łazienka;80;prawe')
    expect(t).toContain('Arkusz „Drzwi”')
    expect(t).not.toContain('Pusty')
    expect(arkuszNaTekst(buf, 20)).toContain('arkusz ucięty')
  })
})
