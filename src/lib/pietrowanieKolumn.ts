// Piętrowanie kolumn DataTable „na miarę ekranu” — czysta decyzja (bez DOM), żeby dało się ją przetestować.
// DataTable mierzy tabelę i woła krokPietrowania przy każdym renderze / zmianie szerokości kontenera.
//
// #172 (1.12, Komponenty → historia „Karton 2095 z otworem” → React #185 „Maximum update depth exceeded”):
// suma szerokości nagłówków bywa mniejsza niż scrollWidth tabeli (ramki, padding, szeroka treść komórek).
// Po pierwszym spiętrowaniu gałąź „rozłóż” liczyła, że bez chowania się zmieści, rozkładała tabelę,
// ta znów się nie mieściła — i tak w kółko. Próg `noUnstackBelow` jest teraz ustawiany przy KAŻDYM
// chowaniu, a rozkładanie rusza dopiero, gdy kontener urośnie o ponad 24 px.

export type StanPietrowania = {
  /** schowane kolumny (klucze), w kolejności chowania */
  stacked: string[]
  /** szerokości kolumn zmierzone przy rozłożonej tabeli */
  widths: Map<string, number> | null
  /** poniżej tej szerokości kontenera nie próbujemy rozkładać */
  noUnstackBelow: number
}

export type PomiarTabeli = {
  /** szerokość kontenera */
  avail: number
  /** pełna szerokość tabeli */
  scrollWidth: number
  /** szerokości nagłówków kolumn (wołane tylko przy rozłożonej tabeli) */
  zmierzKolumny: () => Map<string, number>
}

/** Ile kolumn (od początku listy) trzeba schować, żeby zejść z `total` do `avail`. */
export function wybierzDoSchowania(stackable: string[], widths: Map<string, number> | null, total: number, avail: number): string[] {
  const out: string[] = []
  let w = total
  for (const k of stackable) {
    if (w <= avail + 2) break
    out.push(k)
    w -= widths?.get(k) ?? 0
  }
  return out
}

/** Następny stan piętrowania; zwraca TEN SAM obiekt, gdy nic się nie zmienia (wtedy DataTable nie ustawia stanu). */
export function krokPietrowania(stan: StanPietrowania, stackable: string[], p: PomiarTabeli): StanPietrowania {
  const { avail, scrollWidth } = p
  const overflow = scrollWidth > avail + 2
  if (stan.stacked.length === 0) {
    if (!overflow) return stan
    // tabela rozłożona i za szeroka — teraz pomiar kolumn jest wiarygodny
    const widths = p.zmierzKolumny()
    const next = wybierzDoSchowania(stackable, widths, scrollWidth, avail)
    if (!next.length) return { ...stan, widths }
    return { stacked: next, widths, noUnstackBelow: avail }
  }
  if (overflow) {
    const next = stackable.find((k) => !stan.stacked.includes(k))
    if (!next) return stan
    return { ...stan, stacked: [...stan.stacked, next], noUnstackBelow: avail }
  }
  // mieści się — po poszerzeniu okna spróbuj rozłożyć część kolumn
  const widths = stan.widths
  if (!widths || avail <= stan.noUnstackBelow + 24) return stan
  let total = 0
  for (const v of widths.values()) total += v
  const target = wybierzDoSchowania(stackable, widths, total, avail)
  if (target.length < stan.stacked.length) return { ...stan, stacked: target }
  return stan
}
