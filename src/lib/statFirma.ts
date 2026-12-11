// Audyt UX etap 6 (12.12, makieta Statystyki): zakładka „Cała firma” — jeden okres dla kafli i tabeli
// kategorii. Liczby okresu liczy baza (stat_firma_okres), „po terminie” to stan na teraz (jak Pulpit).

export const OKRESY = [
  { id: 'dzis', label: 'Dziś' },
  { id: 'wczoraj', label: 'Wczoraj' },
  { id: 'tydz', label: 'Ten tydzień' },
  { id: 'mies', label: 'Ten miesiąc' },
  { id: 'poprz', label: 'Poprzedni miesiąc' },
  { id: 'zakres', label: 'Zakres…' },
] as const

export type OkresId = (typeof OKRESY)[number]['id']
export const czyOkres = (v: unknown): v is OkresId => OKRESY.some((o) => o.id === v)

export const isoDnia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Zakres dat okresu (oba dni włącznie). „Ten tydzień” = od poniedziałku do dziś, „Ten miesiąc” = od 1. do dziś. */
export function zakresOkresu(okres: OkresId, dzis = new Date(), wlasny?: { od: string; do: string }): { od: string; do: string } {
  const d = new Date(dzis.getFullYear(), dzis.getMonth(), dzis.getDate())
  switch (okres) {
    case 'dzis':
      return { od: isoDnia(d), do: isoDnia(d) }
    case 'wczoraj': {
      const w = new Date(d)
      w.setDate(w.getDate() - 1)
      return { od: isoDnia(w), do: isoDnia(w) }
    }
    case 'tydz': {
      const pn = new Date(d)
      pn.setDate(pn.getDate() - ((pn.getDay() + 6) % 7))
      return { od: isoDnia(pn), do: isoDnia(d) }
    }
    case 'mies':
      return { od: isoDnia(new Date(d.getFullYear(), d.getMonth(), 1)), do: isoDnia(d) }
    case 'poprz':
      return {
        od: isoDnia(new Date(d.getFullYear(), d.getMonth() - 1, 1)),
        do: isoDnia(new Date(d.getFullYear(), d.getMonth(), 0)),
      }
    case 'zakres': {
      const od = wlasny?.od || isoDnia(new Date(d.getFullYear(), d.getMonth(), 1))
      const doDnia = wlasny?.do || isoDnia(d)
      return od <= doDnia ? { od, do: doDnia } : { od: doDnia, do: od }
    }
  }
}

export type WierszOkresu = {
  kategoria: string
  przyjete: number
  przyjete_szt: number
  wydane: number
  wydane_szt: number
  wydane_szac: number
  czas_suma: number
  czas_n: number
  reklamacje: number
}

const liczba = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)

export function parsujOkres(raw: unknown): WierszOkresu[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof (r as Record<string, unknown>).kategoria === 'string')
    .map((r) => ({
      kategoria: String(r.kategoria),
      przyjete: liczba(r.przyjete),
      przyjete_szt: liczba(r.przyjete_szt),
      wydane: liczba(r.wydane),
      wydane_szt: liczba(r.wydane_szt),
      wydane_szac: liczba(r.wydane_szac),
      czas_suma: liczba(r.czas_suma),
      czas_n: liczba(r.czas_n),
      reklamacje: liczba(r.reklamacje),
    }))
}

/** Kolejność wierszy jak w menu; nieznane kategorie na końcu. */
export const KOLEJNOSC_KATEGORII = ['STA', 'Disting', 'ST', 'Techniczne', 'Bastion', 'DrzwiWewnetrzne', 'Aluminium']

export type WierszTabeli = WierszOkresu & { poTerminie: number }

export function zlozTabele(wiersze: WierszOkresu[], poTerminie: Record<string, number>): { kategorie: WierszTabeli[]; suma: WierszTabeli } {
  const mapa = new Map(wiersze.map((w) => [w.kategoria, w]))
  const klucze = new Set([...wiersze.map((w) => w.kategoria), ...Object.keys(poTerminie).filter((k) => (poTerminie[k] ?? 0) > 0)])
  const pusty = (k: string): WierszOkresu => ({ kategoria: k, przyjete: 0, przyjete_szt: 0, wydane: 0, wydane_szt: 0, wydane_szac: 0, czas_suma: 0, czas_n: 0, reklamacje: 0 })
  const kategorie = [...klucze]
    .sort((a, b) => {
      const ia = KOLEJNOSC_KATEGORII.indexOf(a)
      const ib = KOLEJNOSC_KATEGORII.indexOf(b)
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'pl')
    })
    .map((k) => ({ ...(mapa.get(k) ?? pusty(k)), poTerminie: poTerminie[k] ?? 0 }))
    // wiersz bez żadnej liczby nic nie mówi
    .filter((w) => w.przyjete || w.wydane || w.wydane_szac || w.reklamacje || w.poTerminie)
  const suma = kategorie.reduce<WierszTabeli>(
    (acc, w) => ({
      ...acc,
      przyjete: acc.przyjete + w.przyjete,
      przyjete_szt: acc.przyjete_szt + w.przyjete_szt,
      wydane: acc.wydane + w.wydane,
      wydane_szt: acc.wydane_szt + w.wydane_szt,
      wydane_szac: acc.wydane_szac + w.wydane_szac,
      czas_suma: acc.czas_suma + w.czas_suma,
      czas_n: acc.czas_n + w.czas_n,
      reklamacje: acc.reklamacje + w.reklamacje,
      poTerminie: acc.poTerminie + w.poTerminie,
    }),
    { ...pusty('Cała firma'), poTerminie: 0 },
  )
  return { kategorie, suma }
}

/** Średni czas realizacji: „9,4 dnia” / „1 dzień” / „—”. */
export function fmtCzas(suma: number, n: number): string {
  if (!n) return '—'
  const v = Math.round((suma / n) * 10) / 10
  if (v === 1) return '1 dzień'
  if (v % 1 === 0) return `${v} dni`
  return `${v.toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} dnia`
}
