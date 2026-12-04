// Funkcja crm-oferta-sklep (osobna, bo crm-oferta-tabela z silnikiem sklepu nie mieściła się w jednym wdrożeniu przez konektor).
// Rodzaj „Sklep” nowego liczenia ofert (04.12.2026): rozpiska → produkty sklepu podrzwi.pl z opcjami Barn2 → tabela (krok 2 jak
// w pozostałych rodzajach) → przy PDF: koszyk ze skonfigurowanymi produktami, dopłata #48122 za to, czego nie ma w polach produktu,
// rabat % jednorazowym kuponem w koszyku. Silnik doboru i ceny ten sam co w starej ofercie sklepowej (../crm-oferta: kandydaci, prompt
// doboru, kalkulator Barn2, koszyk, kupon) — zaladujDane/grupyZKarty to KOPIA z crm-oferta/index.ts (tam nie są eksportowane;
// index.ts woła Deno.serve, więc nie da się go zaimportować). Zmieniasz tam = zmień tu.
// Zasady: bez montażu (sam towar + dostawa), VAT 23% (ceny sklepu są brutto 23%); cena pozycji = kalkulator sklepu, nie AI;
// pozycja bez produktu sklepu (dopisana w tabeli albo wiadomością) idzie do koszyka jako dopłata z jej kwotą brutto.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { claudeJson, type Zuzycie, type Dokument } from '../crm-oferta-pdf/ai.ts'
import { Dane, policz, opisOpcji, wybierzPoNazwach, bazaNazwy, num, pola as polaProduktu, type Produkt, type Grupa, type Wynik } from '../crm-oferta/kalkulator.ts'
import { utworzLink, utworzKupon, zastosujKupon, usunKuponJesliNieuzyty, type KluczWoo } from '../crm-oferta/koszyk.ts'
import { SCHEMA_DOBOR, SCHEMA_NAPRAWA, promptDoboru, promptNaprawy, kandydaci, SLOWNIK, DOPLATA_PID,
  type Analiza, type Dobor, type Naprawa } from '../crm-oferta/prompty.ts'
// Typy i przeliczPozycje jak w ../crm-oferta-tabela/logika.ts (kopia, żeby nie wysyłać logiki tabeli przy wdrożeniu) — zmieniasz tam = zmień tu.
export type SklepPozycji = { product_id: number; wybory: Record<string, string | number>; brutto_szt: number | null; doplata?: boolean }
export type PozycjaT = {
  lp: number; nazwa: string; opis: string; ilosc: number; jm: string; netto_szt: number; netto: number; brutto_szt_z_pliku: number | null
  zrodlo?: 'pdf' | 'wiadomosc' | 'recznie' | 'cennik' | 'sklep'; sklep?: SklepPozycji
}
function przeliczPozycje(p: PozycjaT): PozycjaT {
  const ilosc = Number(p.ilosc) > 0 ? Number(p.ilosc) : 1
  const z = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100
  const nettoSzt = z(Number(p.netto_szt) || 0)
  return { ...p, ilosc, netto_szt: nettoSzt, netto: z(nettoSzt * ilosc) }
}

export const VAT_SKLEPU = 1.23
const zaokr = (x: number) => Math.round(x * 100) / 100
const MAKS_POZYCJI = 12
/** Dostawa kurierem z oferty sklepowej (jak crm-oferta: poza koszykiem, kwota brutto). */
export const KURIER_BRUTTO = Number(Deno.env.get('CRM_KOSZT_KURIERA') ?? '300')

// ---------------------------------------------------------------- 1. rozpiska → dane do doboru (kształt Analiza z rozmowy)
const SCHEMA_ANALIZA = {
  type: 'object',
  properties: {
    kategoria: { type: 'string', enum: ['wewnetrzne', 'titan', 'bastion', 'zewnetrzne', 'inne'],
      description: 'wewnetrzne = drzwi wewnętrzne; titan / bastion = drzwi wejściowe do mieszkania tej linii; zewnetrzne = drzwi zewnętrzne do domu (Otto, Libre, Alu, Wood, Steel extra)' },
    potrzeba: { type: 'string', description: 'Co klient chce, 1–3 zdania, z modelami, rozmiarami, kierunkami i ilościami' },
    dane: {
      type: 'object',
      properties: {
        system: { type: 'string', description: 'Linia / system (np. Alu extra, Titan, Bastion Basic Plus); pusty gdy brak' },
        model: { type: 'string', description: 'Model / wzór / kolekcja (np. „Virello 02”, „Otto 49”, „G-01”); kilka — po przecinku' },
        wariant_panelu: { type: 'string', description: 'Noir Matt / Gold / inox — tylko drzwi zewnętrzne; pusty gdy brak' },
        kolor: { type: 'string' }, rozmiar: { type: 'string' }, kierunek: { type: 'string' },
        okucia: { type: 'string', description: 'Klamki, pochwyty, szyldy, wkładki' },
        oscieznica: { type: 'string', description: 'Rodzaj ościeżnicy i grubość muru / zakres' },
        ilosc: { type: 'string', description: 'Ile sztuk łącznie (np. „5”)' },
        inne: { type: 'string', description: 'Pozostałe parametry (przeszklenie, podcięcie, zamek WC…)' },
      },
      required: ['system', 'model', 'wariant_panelu', 'kolor', 'rozmiar', 'kierunek', 'okucia', 'oscieznica', 'ilosc', 'inne'],
      additionalProperties: false,
    },
    dostawa: { type: 'string', enum: ['kurier', 'odbior_osobisty', 'nie_podano'] },
    brakuje: { type: 'array', items: { type: 'string' }, description: 'Czego brakuje do doboru (np. „kierunek drzwi do łazienki”)' },
    streszczenie: { type: 'string', description: 'Jedno zdanie: co obejmuje oferta' },
  },
  required: ['kategoria', 'potrzeba', 'dane', 'dostawa', 'brakuje', 'streszczenie'],
  additionalProperties: false,
} as const
type AnalizaRozpiski = {
  kategoria: string; potrzeba: string; dane: Record<string, string>; dostawa: 'kurier' | 'odbior_osobisty' | 'nie_podano'; brakuje: string[]; streszczenie: string
}

export async function analizaRozpiski(rozpiska: string, dokumenty: Dokument[], lead: { nazwa?: string | null; email?: string | null; telefon?: string | null; miejscowosc?: string | null } | null,
  zuzycie: Zuzycie[]): Promise<{ analiza: Analiza; dostawa: AnalizaRozpiski['dostawa']; streszczenie: string }> {
  const system = 'Czytasz rozpiskę drzwi (mail klienta albo wiadomość handlowca), z której oferta powstanie z produktów sklepu podrzwi.pl. '
    + 'Wypisujesz dane potrzebne do wyszukania produktów w sklepie. Odpowiadasz wyłącznie JSON-em wg schematu. Przepisujesz to, co jest w rozpisce, '
    + 'nie zgadujesz; czego nie ma — puste pole (i do `brakuje`, jeśli od tego zależy produkt albo cena).\n\n' + SLOWNIK
  const r = await claudeJson<AnalizaRozpiski>(system, `Rozpiska:\n${rozpiska.slice(0, 30_000)}`, SCHEMA_ANALIZA, dokumenty.length ? 'high' : 'medium', 'sklep-analiza', dokumenty)
  zuzycie.push(r.zuzycie)
  const a = r.dane
  const analiza: Analiza = {
    typ: 'rozpiska', nazwa: lead?.nazwa ?? '', miejscowosc: lead?.miejscowosc ?? '', email: lead?.email ?? '', telefon: lead?.telefon ?? '',
    kategoria: a.kategoria, potrzeba: a.potrzeba, dane: { ...a.dane, dostawa: a.dostawa === 'nie_podano' ? '' : a.dostawa },
    brakuje: a.brakuje ?? [], ustalenia_z_rozmowy: [], podsumowanie: a.streszczenie, nastepna_akcja: 'przygotuj_oferte',
    // rozpiska handlowca ma pierwszeństwo przed analizą (prompt doboru tak traktuje poprawka_handlowca) i szuka linii/wzoru w prefiltrze
    // przy skanie tekstu nie ma — do prefiltra idzie to, co AI odczytało (potrzeba + model)
    poprawka_handlowca: [rozpiska.slice(0, 6000), dokumenty.length ? `${a.potrzeba} ${a.dane?.model ?? ''}` : ''].filter(Boolean).join('\n'),
  }
  return { analiza, dostawa: a.dostawa, streszczenie: a.streszczenie }
}

// ---------------------------------------------------------------- 2. dobór produktów i opcji + cena z kalkulatora
export type PozycjaDobrana = { product_id: number; ilosc: number; wybory: Record<string, string | number>; opis: string; wynik: Wynik }
export type WynikDoboru =
  | { ok: true; pozycje: PozycjaDobrana[]; dobor: Dobor; uwagi: string[] }
  | { ok: false; powod: string; pytania: string[] }

const zWyborow = (w: { pole: string; wybor: string }[] | undefined): Record<string, string | number> => {
  const out: Record<string, string | number> = {}
  for (const x of w ?? []) {
    const baza = bazaNazwy(String(x.pole ?? ''))
    if (!baza) continue
    let k = baza
    for (let n = 2; k in out; n++) k = `${baza} #${n}`
    out[k] = x.wybor
  }
  return out
}

export async function zaladujListe(db: SupabaseClient) {
  const { data, error } = await db.from('produkty').select('id, nazwa, cena, kategorie_nazwy, permalink').eq('status', 'publish').ilike('nazwa', '%drzwi%').limit(5000)
  if (error) throw new Error('Katalog sklepu: ' + error.message)
  const lista = ((data ?? []) as { id: number; nazwa: string; cena: number | null; kategorie_nazwy: string[] | null; permalink: string | null }[])
    .filter((p) => !(p.kategorie_nazwy ?? []).includes('Konfigurator'))
  if (!lista.length) throw new Error('Katalog sklepu w CRM jest pusty — uruchom import katalogu')
  return lista
}

export async function zaladujZasadyDoboru(db: SupabaseClient): Promise<string[]> {
  const { data } = await db.from('zasady').select('grupa, tresc').eq('aktywna', true).eq('grupa', 'dobor').order('kolejnosc').order('created_at')
  return (data ?? []).map((z: { tresc: string | null }) => String(z.tresc ?? '').trim()).filter(Boolean)
}

/** Dobór jak w crm-oferta (świeża oferta): kandydaci (kod) → AI z 3 spisami pól → druga runda, gdy wybrało spoza → naprawa braków → cena (kod). */
export async function doborSklepu(db: SupabaseClient, analiza: Analiza, zuzycie: Zuzycie[], lista?: Awaited<ReturnType<typeof zaladujListe>>): Promise<WynikDoboru> {
  const produkty = lista ?? await zaladujListe(db)
  const kand = kandydaci(produkty, analiza)
  if (!kand.length) return { ok: false, powod: 'W rozpisce nie ma linii ani modelu drzwi, po których system szuka w sklepie.', pytania: [] }
  const kandIds = new Set(kand.map((k) => k.id))
  const zasady = await zaladujZasadyDoboru(db)
  const top3 = kand.slice(0, 3).map((k) => k.id)
  const dane3 = await zaladujDane(db, top3)
  const pr = promptDoboru(analiza, kand, top3.map((id) => opisOpcji(dane3, id)).join('\n\n'), zasady)
  const r = await claudeJson<Dobor>(pr.system, pr.user, SCHEMA_DOBOR, 'high', 'sklep-dobor')
  zuzycie.push(r.zuzycie)
  let dobor = r.dane
  if (dobor.pasuje === false) return { ok: false, powod: (dobor.uzasadnienie || 'żaden produkt ze sklepu nie odpowiada rozpisce').slice(0, 600), pytania: (dobor.pytania ?? []).slice(0, 5) }
  const wybrane = [...new Set([dobor.product_id, ...(dobor.pozycje ?? []).map((p) => p.product_id)].filter((x) => typeof x === 'number'))]
  if (wybrane.some((id) => !top3.includes(id)) && wybrane.every((id) => kandIds.has(id)) && wybrane.length <= MAKS_POZYCJI) {
    const daneW = await zaladujDane(db, wybrane)
    const pr2 = promptDoboru(analiza, kand, wybrane.map((id) => opisOpcji(daneW, id)).join('\n\n'), zasady)
    const r2 = await claudeJson<Dobor>(pr2.system, pr2.user + '\n\nDRUGA RUNDA: powyższe spisy pól dotyczą produktów, które wybrałeś w pierwszej rundzie '
      + '(wtedy części z nich nie widziałeś). Podaj wybory każdej pozycji DOKŁADNIE wg spisu jej produktu — nazwy pól różnią się między produktami.',
      SCHEMA_DOBOR, 'high', 'sklep-dobor2')
    zuzycie.push(r2.zuzycie)
    if (r2.dane.pasuje !== false) dobor = r2.dane
  }
  const lp = (dobor.pozycje ?? []).filter((p) => p && typeof p.product_id === 'number').slice(0, MAKS_POZYCJI)
  const poz: Omit<PozycjaDobrana, 'wynik'>[] = lp.length
    ? lp.map((p) => ({ product_id: p.product_id, ilosc: Math.max(1, Math.round(p.ilosc || 1)), wybory: zWyborow(p.wybory), opis: p.opis ?? '' }))
    : [{ product_id: dobor.product_id, ilosc: 1, wybory: zWyborow(dobor.wybory), opis: '' }]
  for (const p of poz) if (!kandIds.has(p.product_id)) throw new Error(`AI wybrało produkt spoza kandydatów: #${p.product_id}`)

  const dane = await zaladujDane(db, [...new Set(poz.map((p) => p.product_id))])
  const uwagi: string[] = [...dane.katalogUwagi]
  const licz = () => poz.map((p) => {
    const w = wybierzPoNazwach(dane, p.product_id, p.wybory)
    return { w: policz(dane, p.product_id, w.wybory, p.ilosc), nieznane: w.nieznane }
  })
  let wyn = licz()
  // naprawa (jak crm-oferta 27.11): braki wymaganych pól albo wybory spoza spisu — sklep takiej pozycji nie przyjmie
  const naprawiane = wyn.map((x, i) => ({ i, braki: [...x.w.brakujace.map((b) => `brak wymaganego pola „${b}”`), ...x.nieznane.map((n) => `wybór spoza spisu pól: ${n}`)] })).filter((x) => x.braki.length)
  if (naprawiane.length) {
    try {
      const pn = promptNaprawy(analiza, naprawiane.map(({ i, braki }) => ({ lp: i + 1, product_id: poz[i].product_id, opis: poz[i].opis, wybory: poz[i].wybory, braki, spis: opisOpcji(dane, poz[i].product_id) })), '')
      const rn = await claudeJson<Naprawa>(pn.system, pn.user, SCHEMA_NAPRAWA, 'high', 'sklep-naprawa')
      zuzycie.push(rn.zuzycie)
      for (const np of rn.dane.pozycje ?? []) {
        const p = poz[np.lp - 1]
        if (!p || !naprawiane.some((x) => x.i === np.lp - 1) || !np.wybory?.length) continue
        p.wybory = zWyborow(np.wybory)
        if (np.uwaga?.trim()) uwagi.push(`Poz. ${np.lp}: ${np.uwaga.trim()}`)
      }
      wyn = licz()
    } catch (e) {
      console.error('sklep naprawa:', e instanceof Error ? e.message : String(e))
    }
  }
  wyn.forEach((x, i) => {
    const pref = poz.length > 1 ? `Poz. ${i + 1}: ` : ''
    uwagi.push(...x.nieznane.map((n) => `${pref}nie dopasowano wyboru „${n}” — pole zostało na domyślnym`))
    uwagi.push(...x.w.brakujace.map((b) => `${pref}brak wymaganego pola sklepu: ${b} — sklep nie przyjmie tej pozycji do koszyka`))
    uwagi.push(...x.w.uwagi.map((u) => pref + u))
  })
  uwagi.push(...(dobor.zalozenia ?? []))
  return { ok: true, pozycje: poz.map((p, i) => ({ ...p, wynik: wyn[i].w })), dobor, uwagi }
}

/** Najważniejsze wybory w jednej linii (do opisu pozycji w tabeli i PDF). Pola typu „Dopłata”/teksty techniczne pomijamy. */
export function opisWyborow(wybory: Record<string, string | number>, opis: string): string {
  const w = Object.entries(wybory).filter(([k, v]) => String(v).trim() && !/dopłata|powód/i.test(k)).map(([k, v]) => `${bazaNazwy(k)}: ${v}`).join('; ')
  return [opis, w].filter(Boolean).join(' · ')
}

/** Dobrana pozycja → wiersz tabeli. Netto = brutto sklepu / 1,23 (ceny sklepu są z VAT 23%). */
export function wierszZeSklepu(p: PozycjaDobrana, lp: number): PozycjaT {
  const brutto = p.wynik.razem_szt
  const sklep: SklepPozycji = { product_id: p.product_id, wybory: p.wybory, brutto_szt: brutto }
  return przeliczPozycje({
    lp, nazwa: p.wynik.nazwa, opis: opisWyborow(p.wybory, p.opis), ilosc: p.ilosc, jm: 'szt.',
    netto_szt: zaokr(brutto / VAT_SKLEPU), netto: 0, brutto_szt_z_pliku: brutto, zrodlo: 'sklep', sklep,
  })
}

/** Dopłata ręczna z rozpiski (kwota brutto łącznie) → wiersz tabeli. */
export function wierszDoplaty(kwotaBrutto: number, powod: string, lp: number): PozycjaT {
  return przeliczPozycje({
    lp, nazwa: `Dopłata: ${powod || 'ustalona z klientem'}`, opis: '', ilosc: 1, jm: 'szt.', netto_szt: zaokr(kwotaBrutto / VAT_SKLEPU), netto: 0,
    brutto_szt_z_pliku: kwotaBrutto, zrodlo: 'wiadomosc', sklep: { product_id: DOPLATA_PID, wybory: { 'Dopłata': kwotaBrutto }, brutto_szt: kwotaBrutto, doplata: true },
  })
}

// ---------------------------------------------------------------- 3. koszyk + kupon (przy generowaniu PDF)
export type WynikKoszykaOferty = {
  link: string | null; wazny_do: Date | null; zgodny: boolean | null; suma_koszyka: number | null
  kupon: { kod: string; procent: number; kwota: number } | null; sprawdz: string[]
}

/**
 * Koszyk z wierszy tabeli: produkt sklepu z jego wyborami; każdy inny wiersz (dopisany ręcznie, zmieniony wiadomością bez produktu,
 * dopłata) = produkt „Dopłata” #48122 z kwotą brutto wiersza i powodem = nazwa. Ilość produktu sklepu z tabeli; jego cena zawsze
 * z kalkulatora sklepu (rozjazd z tabelą → „sprawdź”). Rabat % (rabat.na = towar) → jednorazowy kupon PD-… naliczony w koszyku.
 */
export async function koszykOferty(db: SupabaseClient, pozycje: PozycjaT[], a: {
  ofertaId: string; wersja: number; rabatProcent: number; staryKupon: string | null; bezLinku?: boolean
}): Promise<WynikKoszykaOferty> {
  const sprawdz: string[] = []
  type Linia = { pid: number; wybory: Record<string, string | number>; ilosc: number; oczekiwane: number; opis: string; bruttoSzt?: number }
  const linie: Linia[] = []
  for (const p of pozycje) {
    if (p.sklep && !p.sklep.doplata && p.sklep.product_id !== DOPLATA_PID) {
      linie.push({ pid: p.sklep.product_id, wybory: { ...p.sklep.wybory }, ilosc: Math.max(1, Math.round(Number(p.ilosc) || 1)), oczekiwane: 0, opis: p.nazwa, bruttoSzt: p.sklep.brutto_szt ?? undefined })
      if (Number(p.ilosc) !== Math.round(Number(p.ilosc))) sprawdz.push(`„${p.nazwa}”: ilość ${p.ilosc} zaokrąglona w koszyku do ${Math.round(Number(p.ilosc))}.`)
    } else {
      const kwota = zaokr(Number(p.netto) * VAT_SKLEPU)
      if (!(kwota > 0)) { if (Number(p.netto) < 0) sprawdz.push(`„${p.nazwa}” (${kwota.toFixed(2)} zł) — kwot ujemnych sklep nie przyjmie; rabat wpisz w procentach.`); continue }
      const powod = p.sklep?.doplata ? p.nazwa.replace(/^Dopłata:\s*/i, '') : `${p.nazwa}${p.opis ? ` (${p.opis})` : ''}${Number(p.ilosc) !== 1 ? ` × ${p.ilosc}` : ''}`
      linie.push({ pid: DOPLATA_PID, wybory: { 'Dopłata': kwota }, ilosc: 1, oczekiwane: kwota, opis: powod.slice(0, 200) })
      if (!p.sklep?.doplata) sprawdz.push(`„${p.nazwa}” nie jest produktem sklepu — w koszyku jako dopłata ${kwota.toFixed(2)} zł brutto.`)
    }
  }
  if (!linie.some((x) => x.pid !== DOPLATA_PID)) sprawdz.push('W koszyku nie ma żadnego produktu sklepu, tylko dopłaty.')
  if (a.bezLinku || !linie.length) return { link: null, wazny_do: null, zgodny: null, suma_koszyka: null, kupon: null, sprawdz }

  const dane = await zaladujDane(db, [...new Set(linie.map((x) => x.pid))])
  const polePowodu = linie.some((x) => x.pid === DOPLATA_PID) && polaProduktu(dane, DOPLATA_PID).some(({ o }) => o.name.trim().toLowerCase() === 'powód dopłaty')
  let suma = 0
  const doKoszyka = linie.map((x) => {
    if (x.pid === DOPLATA_PID && polePowodu) x.wybory['Powód dopłaty'] = x.opis
    const w = wybierzPoNazwach(dane, x.pid, x.wybory)
    const wynik = policz(dane, x.pid, w.wybory, x.ilosc)
    suma += wynik.razem
    // cena sklepu na dziś vs cena z odczytu (za sztukę — dopłaty jednorazowe przy kilku sztukach liczą się raz)
    if (x.pid !== DOPLATA_PID && x.bruttoSzt != null && Math.abs(wynik.razem_szt - x.bruttoSzt) > 0.5)
      sprawdz.push(`„${x.opis}”: cena w sklepie zmieniła się od odczytu (${x.bruttoSzt.toFixed(2)} → ${wynik.razem_szt.toFixed(2)} zł brutto/szt.) — koszyk ma cenę sklepu; przepisz rozpiskę od nowa.`)
    if (wynik.brakujace.length) sprawdz.push(`„${x.opis}”: brak wymaganego pola sklepu (${wynik.brakujace.join(', ')}) — koszyk może tej pozycji nie przyjąć.`)
    return { pid: x.pid, wybory: w.wybory, ilosc: x.ilosc }
  })
  suma = zaokr(suma)
  if (polePowodu === false && linie.some((x) => x.pid === DOPLATA_PID)) sprawdz.push('Koszyk sklepu pokazuje przy dopłacie samą kwotę („Dopłata”), powód jest tylko w ofercie i w mailu.')

  let link: string | null = null, waznyDo: Date | null = null, zgodny: boolean | null = null, sumaKoszyka: number | null = null
  let sesja: { token: string | null; nonce: string | null } | null = null
  try {
    const k = await utworzLink(dane, doKoszyka)
    link = k.link; waznyDo = k.wazny_do; sumaKoszyka = k.suma_koszyka
    sesja = { token: k.token, nonce: k.nonce }
    zgodny = Math.abs(k.suma_koszyka - suma) < 0.005
    if (!zgodny) sprawdz.unshift(`Koszyk sklepu policzył ${k.suma_koszyka.toFixed(2)} zł, kalkulator ${suma.toFixed(2)} zł. Nie wysyłaj bez wyjaśnienia różnicy.`)
    if (k.bledy.length) sprawdz.unshift('Sklep zgłosił: ' + k.bledy.join('; '))
  } catch (e) {
    sprawdz.unshift('Nie udało się utworzyć linku do koszyka: ' + (e instanceof Error ? e.message : String(e)))
  }

  let kupon: WynikKoszykaOferty['kupon'] = null
  let klucz: KluczWoo | null = null
  if (a.rabatProcent > 0 || a.staryKupon) {
    const { data: kw } = await db.rpc('klucz_woo')
    const kk = kw as { key?: string; secret?: string } | null
    klucz = kk?.key && kk?.secret ? { key: kk.key, secret: kk.secret } : null
  }
  if (a.rabatProcent > 0) {
    if (!klucz) sprawdz.push(`Rabat ${a.rabatProcent}% nie jest w koszyku — brak klucza WooCommerce w sejfie.`)
    else if (!link || !sesja?.token) sprawdz.push(`Rabat ${a.rabatProcent}% nie jest w koszyku — nie ma koszyka.`)
    else {
      let kod: string | null = null
      try {
        kod = (await utworzKupon(klucz, { procent: a.rabatProcent, wazny_do: waznyDo ?? new Date(Date.now() + 14 * 86_400_000), opis: `CRM Po Drzwi: oferta ${a.ofertaId} v${a.wersja} (nowe liczenie)` })).kod
        const s = await zastosujKupon(sesja, kod)
        kupon = { kod, procent: a.rabatProcent, kwota: s.rabat }
        const oczek = zaokr(suma * a.rabatProcent / 100)
        if (Math.abs(s.rabat - oczek) > 0.01 * Math.max(1, s.linii) + 0.005) {
          zgodny = false
          sprawdz.unshift(`Kupon ${kod}: koszyk odjął ${s.rabat.toFixed(2)} zł, a ${a.rabatProcent}% od ${suma.toFixed(2)} zł to ${oczek.toFixed(2)} zł. Nie wysyłaj bez wyjaśnienia różnicy.`)
        }
      } catch (e) {
        const usun = kod ? await usunKuponJesliNieuzyty(klucz, kod).catch((x) => String(x)) : null
        sprawdz.push(`Rabat ${a.rabatProcent}% NIE jest w koszyku: ${e instanceof Error ? e.message : String(e)}${usun ? ` (kupon ${kod}: ${usun})` : ''}.`)
      }
    }
  }
  if (a.staryKupon && klucz && a.staryKupon.toUpperCase() !== kupon?.kod) {
    const b = await usunKuponJesliNieuzyty(klucz, a.staryKupon).catch((x) => String(x))
    if (b) console.error(`stary kupon ${a.staryKupon}:`, b)
  }
  if (kupon) sprawdz.push(`Rabat ${kupon.procent}% naliczony w koszyku kuponem ${kupon.kod} (−${kupon.kwota.toFixed(2)} zł, jednorazowy, ważny do wygaśnięcia linku).`)
  return { link, wazny_do: waznyDo, zgodny, suma_koszyka: sumaKoszyka, kupon, sprawdz }
}

/** Kwota wpisana w polu „Dopłata” (tekst z AI bywa „2 450 zł”). */
export const kwotaDoplaty = (v: unknown) => zaokr(num(String(v ?? '').replace(/\s|zł/gi, '')))

// ---------------------------------------------------------------- KOPIA z crm-oferta/index.ts (zaladujDane, grupyZKarty) — zmieniasz tam = zmień tu
/** Ładuje z bazy produkty i grupy opcji potrzebne do policzenia podanych produktów (+ produkty dodatkowe z opcji typu product). */
export async function zaladujDane(db: SupabaseClient, pids: number[]): Promise<Dane> {
  const { data: prod, error: eP } = await db.from('produkty').select('id, nazwa, status, cena, permalink, kategorie').in('id', pids)
  if (eP) throw new Error('Cennik produkty: ' + eP.message)
  const produkty = (prod ?? []) as Produkt[]
  if (produkty.length !== pids.length) throw new Error(`Brak w katalogu sklepu produktów: ${pids.filter((p) => !produkty.some((x) => x.id === p)).join(', ')}`)
  const kategorie = [...new Set(produkty.flatMap((p) => p.kategorie ?? []))]
  const [{ data: gr, error: eG }, kartyR] = await Promise.all([
    db.from('grupy_opcji').select('*').eq('visibility', 'specific').or(`products.ov.{${pids.join(',')}},categories.ov.{${kategorie.join(',') || 0}}`),
    Promise.all(produkty.map((p) => grupyZKarty(p))),
  ])
  if (eG) throw new Error('Cennik grupy: ' + eG.message)
  const karty: (Map<number, number[]> | null)[] = kartyR
  const grupy = (gr ?? []) as Grupa[]
  const uwagi: string[] = []
  const znane = new Set(grupy.map((g) => g.id))
  const brak = [...new Set(karty.flatMap((k) => (k ? [...k.keys()] : [])))].filter((id) => !znane.has(id))
  if (brak.length) {
    const { data: dg } = await db.from('grupy_opcji').select('*').in('id', brak)
    grupy.push(...((dg ?? []) as Grupa[]))
  }
  const poId = new Map(grupy.map((g) => [g.id, g]))
  produkty.forEach((p, i) => {
    const k = karty[i]
    if (!k) return
    for (const [gid, opcje] of k) {
      const g = poId.get(gid)
      if (!g) { uwagi.push(`Katalog CRM jest nieaktualny: sklep pokazuje przy #${p.id} grupę opcji #${gid}, której CRM nie zna — cena i koszyk mogą się nie zgadzać; odśwież katalog sklepu.`); continue }
      const wKatalogu = new Set((g.options ?? []).map((o) => o.id))
      const nowe = opcje.filter((o) => !wKatalogu.has(o))
      if (nowe.length) uwagi.push(`Katalog CRM jest nieaktualny: w grupie „${g.nazwa}” (#${p.id}) sklep ma pola, których CRM nie zna (${nowe.join(', ')}) — odśwież katalog sklepu.`)
    }
  })
  const dodatkowe = new Set<number>()
  for (const g of grupy) for (const o of g.options ?? []) for (const m of o.manual_products ?? []) if (m) dodatkowe.add(m)
  for (const x of Object.values({ 76: [42716, 43519] })) for (const m of x) dodatkowe.add(m)
  for (const p of pids) dodatkowe.delete(p)
  if (dodatkowe.size) {
    const { data: dod } = await db.from('produkty').select('id, nazwa, status, cena, permalink, kategorie').in('id', [...dodatkowe])
    produkty.push(...((dod ?? []) as Produkt[]))
  }
  const dane = new Dane(produkty, grupy)
  produkty.forEach((p, i) => { const k = karty[i]; if (k) dane.ustawGrupyZKarty(p.id, new Set(k.keys())) })
  dane.katalogUwagi = uwagi
  return dane
}

const kartyCache = new Map<number, { t: number; grupy: Map<number, number[]> | null }>()
async function grupyZKarty(p: Produkt): Promise<Map<number, number[]> | null> {
  if (!p.permalink) return null
  const c = kartyCache.get(p.id)
  if (c && Date.now() - c.t < 10 * 60_000) return c.grupy
  let grupy: Map<number, number[]> | null = null
  try {
    const r = await fetch(p.permalink, { headers: { 'User-Agent': 'Mozilla/5.0 (PoDrzwi oferty)' }, signal: AbortSignal.timeout(15_000) })
    if (r.ok) {
      const h = await r.text()
      const m = new Map<number, number[]>()
      for (const x of h.matchAll(/data-group-id="(\d+)"(?: data-option-id="(\d+)")?/g)) {
        const gid = Number(x[1])
        if (!m.has(gid)) m.set(gid, [])
        if (x[2] && !m.get(gid)!.includes(Number(x[2]))) m.get(gid)!.push(Number(x[2]))
      }
      grupy = m.size ? m : null
    }
  } catch (e) {
    console.error(`karta #${p.id}:`, e instanceof Error ? e.message : String(e))
  }
  kartyCache.set(p.id, { t: Date.now(), grupy })
  return grupy
}
