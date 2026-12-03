// 03.12 (Tymek: „czasem robię łączone oferty — coś ze sklepu, coś według konfiguratora na podstawie PDF” → wariant 1:
// wszystko w jednym PDF). Pozycje ze sklepu podrzwi.pl dopisywane do oferty oficjalnej obok pozycji z konfiguratora.
// Wejście: oferty.sklep_tekst — po jednej pozycji w linii: link do produktu albo nazwa, ilość (np. „2 szt.”, „x2”),
// opcjonalnie cena („… 350 zł”). Dopasowanie do katalogu crm.produkty (sync WooCommerce): link → permalink (kod),
// reszta → AI wybiera #id z kandydatów; CENĘ wstawia kod z katalogu (brutto ze sklepu, 23% VAT → netto w ofercie),
// chyba że w linii podano cenę wprost. Niedopasowane → pozycja za 0 zł → „BRAK CEN” (handlowiec wpisuje cenę w poprawce).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { claudeJson, type Zuzycie } from './ai.ts'
import type { Pozycja } from './vat.ts'

type Produkt = { id: number; nazwa: string; cena: number | null; permalink: string | null }
type OdpSklep = { pozycje: { linia: number; produkt_id: number; ilosc: number; cena_brutto_z_linii: number; uwaga: string }[] }

const SCHEMA_SKLEP = {
  type: 'object',
  properties: {
    pozycje: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          linia: { type: 'integer', description: 'Numer linii z listy handlowca' },
          produkt_id: { type: 'integer', description: '#id produktu z kandydatów tej linii; 0, gdy żaden nie pasuje albo nie da się rozstrzygnąć' },
          ilosc: { type: 'number', description: 'Ilość z linii (domyślnie 1)' },
          cena_brutto_z_linii: { type: 'number', description: 'Cena za sztukę podana WPROST w linii przez handlowca (brutto, zł); 0, gdy linia nie podaje ceny' },
          uwaga: { type: 'string', description: 'Krótko, gdy dopasowanie niepewne (np. inny kolor/rozstaw niż w linii) albo brak produktu; inaczej pusty' },
        },
        required: ['linia', 'produkt_id', 'ilosc', 'cena_brutto_z_linii', 'uwaga'],
        additionalProperties: false,
      },
    },
  },
  required: ['pozycje'],
  additionalProperties: false,
} as const

const zaokr = (x: number) => Math.round(x * 100) / 100
const slug = (u: string): string | null => {
  const m = /podrzwi\.pl\/(?:produkt|product)\/([^/?#\s]+)/i.exec(u)
  return m ? decodeURIComponent(m[1]).toLowerCase() : null
}
const slowa = (t: string): string[] =>
  [...new Set(t.toLowerCase().replace(/https?:\S+/g, ' ').replace(/[^a-ząćęłńóśźż0-9]+/gi, ' ').split(' ').filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !['szt', 'kpl', 'komplet', 'sztuki', 'sztuk', 'oraz'].includes(w)))]

export async function pozycjeZeSklepu(db: SupabaseClient, tekst: string, zuzycie: Zuzycie[]): Promise<{ pozycje: Pozycja[]; uwagi: string[] }> {
  const linie = tekst.split(/\r?\n/).map((x) => x.trim()).filter((x) => x.length >= 3).slice(0, 40)
  if (!linie.length) return { pozycje: [], uwagi: [] }
  const uwagi: string[] = []

  // kandydaci per linia: link → permalink; reszta → produkty z największą liczbą wspólnych słów
  const kandydaci = new Map<number, Produkt[]>()
  for (const [i, l] of linie.entries()) {
    const s = slug(l)
    if (s) {
      const { data } = await db.from('produkty').select('id, nazwa, cena, permalink').ilike('permalink', `%/${s}/%`).limit(3)
      if (data?.length) { kandydaci.set(i + 1, data as Produkt[]); continue }
    }
    const idM = /#\s?(\d{3,7})\b/.exec(l)
    if (idM) {
      const { data } = await db.from('produkty').select('id, nazwa, cena, permalink').eq('id', Number(idM[1])).limit(1)
      if (data?.length) { kandydaci.set(i + 1, data as Produkt[]); continue }
    }
    const w = slowa(l).sort((a, b) => b.length - a.length).slice(0, 6)
    if (!w.length) { kandydaci.set(i + 1, []); continue }
    const { data } = await db.from('produkty').select('id, nazwa, cena, permalink').eq('status', 'publish')
      .or(w.map((x) => `nazwa.ilike.%${x.replace(/[,()]/g, '')}%`).join(',')).limit(400)
    const lista = ((data ?? []) as Produkt[])
      .map((p) => ({ p, n: w.filter((x) => p.nazwa.toLowerCase().includes(x)).length }))
      .sort((a, b) => b.n - a.n || a.p.nazwa.length - b.p.nazwa.length).slice(0, 15).map((x) => x.p)
    kandydaci.set(i + 1, lista)
  }

  const system = 'Dopasowujesz pozycje z listy handlowca do produktów sklepu podrzwi.pl. Odpowiadasz wyłącznie JSON-em wg schematu. '
    + 'Dla KAŻDEJ linii zwróć jeden wpis. Wybierasz tylko #id z kandydatów TEJ linii; gdy linia to link i ma jednego kandydata — to on. '
    + 'Gdy żaden kandydat nie pasuje (inny model, kolor, rozstaw, wymiar) albo pasuje kilka o różnych cenach, a linia nie rozstrzyga — produkt_id 0 i uwaga, czego brakuje. '
    + 'NIE podajesz cen z katalogu (wstawi je program); cena_brutto_z_linii tylko, gdy handlowiec wpisał cenę w linii. Ilość z linii („2 szt.”, „x2”, „2 kpl”), domyślnie 1.'
  const user = linie.map((l, i) => {
    const k = kandydaci.get(i + 1) ?? []
    return `LINIA ${i + 1}: ${l}\nKANDYDACI:\n${k.length ? k.map((p) => `  #${p.id} ${p.nazwa} — ${p.cena ?? '?'} zł`).join('\n') : '  (brak)'}`
  }).join('\n\n')
  const r = await claudeJson<OdpSklep>(system, user, SCHEMA_SKLEP, 'medium', 'sklep')
  zuzycie.push(r.zuzycie)

  const pozycje: Pozycja[] = []
  for (const [i, l] of linie.entries()) {
    const nr = i + 1
    const odp = r.dane.pozycje.find((x) => x.linia === nr)
    const ilosc = odp && Number(odp.ilosc) > 0 ? Number(odp.ilosc) : 1
    const prod = odp?.produkt_id ? (kandydaci.get(nr) ?? []).find((p) => p.id === odp.produkt_id) : undefined
    const zLinii = odp && Number(odp.cena_brutto_z_linii) > 0 ? Number(odp.cena_brutto_z_linii) : 0
    const brutto = zLinii || (prod?.cena != null ? Number(prod.cena) : 0)
    const nettoSzt = brutto ? zaokr(brutto / 1.23) : 0
    const nazwa = prod?.nazwa ?? l.replace(/https?:\S+/g, '').trim() ?? `Pozycja ze sklepu ${nr}`
    pozycje.push({
      lp: 0, nazwa: nazwa || `Pozycja ze sklepu ${nr}`, opis: 'ze sklepu podrzwi.pl', ilosc, jm: 'szt.',
      netto_szt: nettoSzt, netto: zaokr(nettoSzt * ilosc), brutto_szt_z_pliku: null,
    })
    if (!prod && !zLinii) uwagi.push(`Ze sklepu: nie znalazłem produktu dla „${l.slice(0, 120)}”${odp?.uwaga ? ` (${odp.uwaga})` : ''} — wpisz cenę w poprawce albo podaj link do produktu.`)
    else if (zLinii && prod?.cena != null && Math.abs(Number(prod.cena) - zLinii) > 0.5) uwagi.push(`Ze sklepu: „${prod.nazwa.slice(0, 80)}” — przyjęto cenę z Twojej linii ${zLinii} zł brutto (w sklepie ${prod.cena} zł).`)
    else if (odp?.uwaga) uwagi.push(`Ze sklepu: „${(prod?.nazwa ?? l).slice(0, 80)}” — ${odp.uwaga}`)
  }
  return { pozycje, uwagi }
}
