// WZ reklamacyjny do zlecenia drzwi wewnętrznych z Optimy (29.11, Tymek): wybór pozycji zlecenia, powód reklamacji
// (kategoria do statystyk), dokument dla klienta z logo KR Center i statystyki reklamacji. Czysta logika (testy).
import type { InternalDoorItem } from '../types'

export const POWODY_WZR: Record<string, string> = {
  uszkodzenie_transport: 'Uszkodzenie w transporcie',
  wada_produkcyjna: 'Wada produkcyjna / jakościowa',
  zly_wymiar: 'Zły wymiar lub kierunek',
  blad_zamowienia: 'Błąd w zamówieniu (model, kolor, wyposażenie)',
  brak_elementu: 'Brak elementu w dostawie',
  inne: 'Inne',
}

const RODZAJ: Record<string, string> = {
  door_wing: 'Skrzydła',
  door_frame: 'Ościeżnice',
  door_handle: 'Klamki',
  door_hinge_cover: 'Osłonki zawiasów',
  door_accessory: 'Akcesoria',
}
export const rodzajLabel = (k: string | null | undefined): string => RODZAJ[String(k ?? '')] ?? 'Inne'

export type PozycjaDoWzr = {
  component_id: number
  nazwa: string
  kod: string | null
  /** suma sztuk tej kartoteki w zleceniu (górny limit na WZ) */
  zamowione: number
  jm: string
  /** false = kartoteka „na zamówienie” (is_stocked = false): pozycja trafia na dokument bez zdejmowania stanu */
  naStanie: boolean
  rodzaj: string
}

/** Pozycje zlecenia, które mogą trafić na WZ reklamacyjny: tylko powiązane z kartoteką, zsumowane po kartotece. */
export function pozycjeDoWzr(items: InternalDoorItem[]): PozycjaDoWzr[] {
  const m = new Map<number, PozycjaDoWzr>()
  for (const it of items) {
    if (it.component_id == null) continue
    const ilosc = Number(it.quantity) || 0
    const p = m.get(it.component_id)
    if (p) {
      p.zamowione += ilosc
      continue
    }
    m.set(it.component_id, {
      component_id: it.component_id,
      nazwa: (it.optima_name || it.component_name || `Kartoteka #${it.component_id}`).trim(),
      kod: it.optima_code ?? null,
      zamowione: ilosc,
      jm: (it.unit || 'szt.').trim(),
      naStanie: it.component_is_stocked !== false,
      rodzaj: String(it.item_type || it.component_category || ''),
    })
  }
  return [...m.values()]
}

/** Pozycje zlecenia bez powiązania z kartoteką — nie da się ich wpisać na WZ, dopóki ktoś nie powiąże kodu Optimy. */
export const niepowiazane = (items: InternalDoorItem[]): number => items.filter((it) => it.component_id == null).length

/** Domyślny magazyn WZ: zlecenie MR Profil → MR_WEW, pozostałe → Magazyn 1 (WEW1). */
export function domyslnyMagazyn(magazyny: Array<{ id: number; code: string }>, zlecenieMr: boolean): number | null {
  const kod = zlecenieMr ? 'MR_WEW' : 'WEW1'
  return magazyny.find((w) => w.code === kod)?.id ?? magazyny[0]?.id ?? null
}

// ---------------------------------------------------------------------------------- statystyki

export type WzrStatPozycja = {
  component_id: number
  quantity: number
  nazwa: string | null
  door_model: string | null
  door_color: string | null
  product_category: string | null
}
export type WzrStatRow = {
  id: number
  numer: string
  created_at: string
  anulowany_at: string | null
  firma: string | null
  powod_kategoria: string | null
  order_id: number | null
  /** data wydania zlecenia (do „ile dni po wydaniu klient reklamuje”) */
  order_release_date: string | null
  pozycje: WzrStatPozycja[]
}

export type Rank = { klucz: string; n: number; szt: number }

const rank = (m: Map<string, Rank>, limit?: number) =>
  [...m.values()].sort((a, b) => b.szt - a.szt || b.n - a.n || a.klucz.localeCompare(b.klucz, 'pl')).slice(0, limit ?? Infinity)

function dodaj(m: Map<string, Rank>, klucz: string, szt: number, liczDokument = true) {
  const r = m.get(klucz) ?? { klucz, n: 0, szt: 0 }
  if (liczDokument) r.n += 1
  r.szt += szt
  m.set(klucz, r)
}

const kluczMiesiaca = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Statystyki WZ reklamacyjnych drzwi wewnętrznych (anulowane pomijamy). `zlecenWOkresie` = liczba zleceń drzwi wewn. w tym okresie (do %). */
export function statystykiReklamacji(rows: WzrStatRow[], zlecenWOkresie: number | null) {
  const aktywne = rows.filter((r) => !r.anulowany_at)
  const wgPowodu = new Map<string, Rank>()
  const wgModelu = new Map<string, Rank>()
  const wgKoloru = new Map<string, Rank>()
  const wgRodzaju = new Map<string, Rank>()
  const wgKlienta = new Map<string, Rank>()
  const wgMiesiaca = new Map<string, Rank>()
  const wgPozycji = new Map<string, Rank>()
  const zlecenia = new Set<number>()
  const dni: number[] = []
  let sztuk = 0
  for (const r of aktywne) {
    const szt = r.pozycje.reduce((s, p) => s + (Number(p.quantity) || 0), 0)
    sztuk += szt
    if (r.order_id != null) zlecenia.add(r.order_id)
    dodaj(wgPowodu, r.powod_kategoria || 'inne', szt)
    dodaj(wgKlienta, (r.firma || 'bez nazwy').trim(), szt)
    dodaj(wgMiesiaca, kluczMiesiaca(r.created_at), szt)
    if (r.order_release_date) {
      const d = Math.round((new Date(r.created_at).getTime() - new Date(r.order_release_date).getTime()) / 86_400_000)
      if (Number.isFinite(d) && d >= 0) dni.push(d)
    }
    // model / kolor / rodzaj / pozycja: liczymy dokument raz na wartość (n), sztuki z każdej pozycji
    const widziane = { m: new Set<string>(), k: new Set<string>(), r: new Set<string>(), p: new Set<string>() }
    for (const p of r.pozycje) {
      const q = Number(p.quantity) || 0
      const model = (p.door_model || '').trim() || 'bez modelu'
      const kolor = (p.door_color || '').trim() || 'bez koloru'
      const rodzaj = rodzajLabel(p.product_category)
      const nazwa = (p.nazwa || '').trim() || `#${p.component_id}`
      dodaj(wgModelu, model, q, !widziane.m.has(model)); widziane.m.add(model)
      dodaj(wgKoloru, kolor, q, !widziane.k.has(kolor)); widziane.k.add(kolor)
      dodaj(wgRodzaju, rodzaj, q, !widziane.r.has(rodzaj)); widziane.r.add(rodzaj)
      dodaj(wgPozycji, nazwa, q, !widziane.p.has(nazwa)); widziane.p.add(nazwa)
    }
  }
  dni.sort((a, b) => a - b)
  const mediana = dni.length ? (dni.length % 2 ? dni[(dni.length - 1) / 2] : Math.round((dni[dni.length / 2 - 1] + dni[dni.length / 2]) / 2)) : null
  return {
    liczba: aktywne.length,
    anulowane: rows.length - aktywne.length,
    sztuk,
    zlecen: zlecenia.size,
    procentZlecen: zlecenWOkresie && zlecenWOkresie > 0 ? Math.round((zlecenia.size / zlecenWOkresie) * 1000) / 10 : null,
    dniMediana: mediana,
    wgPowodu: rank(wgPowodu),
    wgModelu: rank(wgModelu, 10),
    wgKoloru: rank(wgKoloru, 10),
    wgRodzaju: rank(wgRodzaju),
    wgKlienta: rank(wgKlienta, 10),
    wgMiesiaca: [...wgMiesiaca.values()].sort((a, b) => a.klucz.localeCompare(b.klucz)),
    topPozycje: rank(wgPozycji, 10),
  }
}
