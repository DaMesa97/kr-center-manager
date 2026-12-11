// 11.12 (Paczka 4, U110/T5): podsumowanie „Pilne” na zaznaczonych zleceniach — liczy tylko zmiany zapisane
// w bazie (wcześniej toast mówił „Oznaczono 20”, choć część zapisów nie przeszła).

export function podsumowaniePilnych(
  pilne: boolean,
  udane: number,
  wszystkie: number,
  nieudaneNumery: string[] = [],
): { tekst: string; wariant: 'success' | 'error' } {
  const co = pilne ? 'PILNE' : 'Zdjęto PILNE'
  if (udane === wszystkie) return { tekst: `${co}: ${udane} z ${wszystkie}`, wariant: 'success' }
  const lista = nieudaneNumery.slice(0, 5).join(', ') + (nieudaneNumery.length > 5 ? '…' : '')
  return {
    tekst: `${co}: ${udane} z ${wszystkie}. Bez zmiany: ${lista || wszystkie - udane} — zostały zaznaczone`,
    wariant: 'error',
  }
}
