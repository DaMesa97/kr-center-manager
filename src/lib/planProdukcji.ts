// =====================================================================
// Plan produkcji (11.12.2026, makieta „Planer produkcji”, decyzje właściciela).
// Kierownik produkcji układa plan tygodnia: każdy dzień = zlecenia, które mają być GOTOWE
// tego dnia. Czyste reguły bez React: daty tygodnia, zaległe „z dnia”, podpowiedź szkicu,
// stan zlecenia (gotowe / w produkcji · etap), plan stanowiska.
// Tabele: plan_produkcji, plan_produkcji_tydzien (migracja 20261211230000_plan_produkcji.sql).
// Testy: __tests__/planProdukcji.test.ts
// =====================================================================
import type { LeadTimeRule, Order } from '../types'
import { countCompletedStages, getOrderDeadline, isReleaseDateEmpty } from '../utils'
import { isExtraCancelled } from './orderCancelled'
import { etapyPartnera } from './stationLogic'
import { titanGroupId } from './titanGroup'
import { findCompanyInfo, isPersonalPickup, type CompanyShippingInfo } from './companyMatch'
import { czyDzienRoboczy, dodajDniRobocze, przerwyKalendarza, type PrzerwaFirmy } from './kalendarzRoboczy'
import { dzienTrasy, minusDniRobocze, planTrasy } from './planTrasy'
import { ROUTE_OF_PROD, deskDayOf, type DeskDay } from './logisticsDesk'

/** Kategorie planowane (etapy na hali) — te same co Hala */
export const PLAN_KATEGORIE = ['STA', 'Disting', 'ST', 'Bastion'] as const

export type PlanWpis = {
  order_id: number
  /** dzień, na który zlecenie ma być gotowe (RRRR-MM-DD) */
  dzien: string
  pozycja: number
  /** dopisane po zatwierdzeniu tygodnia */
  dopisane: boolean
  /** dzień planu, z którego przeniesiono zaległe zlecenie (plakietka „Z PT 11.12”) */
  przeniesione_z: string | null
  /** tylko widok: dzień w bazie stał się wolny, wpis pokazany na najbliższym roboczym (naDniRobocze) */
  zDniaWolnego?: boolean
}

/** Zatwierdzenie tygodnia — OSOBNO dla każdej kategorii (każdą planuje inna osoba, ustalenia 11.12). */
export type PlanTydzien = { poniedzialek: string; kategoria: string; zatwierdzony_at: string | null; zatwierdzil: string | null }
/** Klucz mapy tygodni: poniedziałek + kategoria */
export const kluczTygodnia = (poniedzialek: string, kategoria: string): string => `${poniedzialek}|${kategoria}`

/**
 * Najświeższe zatwierdzenie tygodnia spośród kategorii (stanowisko pracuje często w kilku) — null, gdy żadna
 * z tych kategorii nie ma zatwierdzonego tygodnia.
 */
export function zatwierdzenieTygodnia(
  tygodnie: ReadonlyMap<string, PlanTydzien>,
  poniedzialek: string,
  kategorie: Iterable<string>,
): string | null {
  let best: string | null = null
  for (const k of kategorie) {
    const t = tygodnie.get(kluczTygodnia(poniedzialek, k))
    if (t?.zatwierdzony_at && (!best || t.zatwierdzony_at > best)) best = t.zatwierdzony_at
  }
  return best
}

// ── daty ─────────────────────────────────────────────────────────────
export const isoDnia = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function zIso(s: string): Date {
  return new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)))
}

export function dodajDni(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
}

/** Poniedziałek tygodnia daty (weekend → poprzedni poniedziałek). */
export function poniedzialekTygodnia(d: Date): Date {
  const dow = d.getDay()
  return dodajDni(d, dow === 0 ? -6 : 1 - dow)
}

/** Dni robocze tygodnia (pn–pt bez świąt i przerw firmy) jako RRRR-MM-DD. */
export function dniTygodnia(poniedzialek: Date, przerwy: PrzerwaFirmy[] = przerwyKalendarza()): string[] {
  const out: string[] = []
  for (let i = 0; i < 5; i++) {
    const d = dodajDni(poniedzialek, i)
    if (czyDzienRoboczy(d, przerwy)) out.push(isoDnia(d))
  }
  return out
}

/** Dzień odniesienia planu: dziś, a w dzień wolny — najbliższy dzień roboczy. */
/**
 * Ile dni wstecz czytamy plan (niegotowe zaległe). Było 42 — samo przestoje 21.12–11.01 zjadało połowę
 * i zlecenie zaplanowane > 6 tyg. temu wypadało z zaległych, a wracało do „Do zaplanowania” (zwiad 11.12).
 */
export const OKNO_ZALEGLYCH_DNI = 120

export function dzisRoboczy(dzis: Date, przerwy: PrzerwaFirmy[] = przerwyKalendarza()): string {
  let d = new Date(dzis.getFullYear(), dzis.getMonth(), dzis.getDate())
  for (let i = 0; i < 60 && !czyDzienRoboczy(d, przerwy); i++) d = dodajDni(d, 1)
  return isoDnia(d)
}

const DNI_KROTKO = ['ND', 'PN', 'WT', 'ŚR', 'CZW', 'PT', 'SB']
const DNI_PELNE = ['Niedziela', 'Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota']
const ddmm = (d: Date) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`

/** „PN” */
export const skrotDnia = (iso: string): string => DNI_KROTKO[zIso(iso).getDay()]
/** „PN 14.12” */
export const etykietaDnia = (iso: string): string => `${skrotDnia(iso)} ${ddmm(zIso(iso))}`
/** „Poniedziałek 14.12” */
export const pelnaNazwaDnia = (iso: string): string => `${DNI_PELNE[zIso(iso).getDay()]} ${ddmm(zIso(iso))}`
/** „pn 14.12” */
export const krotkoMale = (iso: string): string => etykietaDnia(iso).toLowerCase()
/** „14–18.12.2026” (dni tygodnia; różne miesiące: „28.12–01.01.2027”) */
export function zakresTygodnia(dni: string[]): string {
  if (dni.length === 0) return ''
  const a = zIso(dni[0])
  const b = zIso(dni[dni.length - 1])
  if (a.getMonth() === b.getMonth()) return `${a.getDate()}–${ddmm(b)}.${b.getFullYear()}`
  return `${ddmm(a)}–${ddmm(b)}.${b.getFullYear()}`
}

/** Dzień trasy dla dnia produkcji: dwa dni robocze później (pn → śr, czw → pn). */
export function dzienTrasyDlaProdukcji(dzien: string): string {
  return isoDnia(dodajDniRobocze(zIso(dzien), 2))
}

/** Dzień produkcji (PONIEDZIAŁEK…) dla daty — do mapowania na trasę biurka logistyki. */
export function dzienTygodniaBiurka(iso: string): DeskDay {
  return deskDayOf(zIso(iso))
}

/** Data dnia tygodnia (PONIEDZIAŁEK…) w tygodniu podanej daty. */
export function dataDniaWTygodniu(dzien: DeskDay, dzis: Date): string {
  const nr: Record<DeskDay, number> = { PONIEDZIAŁEK: 0, WTOREK: 1, ŚRODA: 2, CZWARTEK: 3, PIĄTEK: 4 }
  const dow = dzis.getDay()
  // weekend: biurko pokazuje już następny tydzień (deskDayOf → PONIEDZIAŁEK)
  const pn = dow === 0 || dow === 6 ? poniedzialekTygodnia(dodajDni(dzis, 2)) : poniedzialekTygodnia(dzis)
  return isoDnia(dodajDni(pn, nr[dzien]))
}

// ── stan zlecenia ────────────────────────────────────────────────────
export type PostepZlecenia = {
  /** wszystkie etapy zrobione albo wydane (anulowane też — nie ma już czego robić) */
  gotowe: boolean
  wydane: boolean
  zrobione: number
  razem: number
  /** pierwszy niezrobiony etap: „E4” */
  dalej: string | null
  /** „E4 okuwanie i szklenie skrzydła” */
  dalejOpis: string | null
}

/** zlecenia — znane zlecenia (partner Disting Plus / Titan rozpoznawany po nich); bez listy reguła ostrożna */
export function postepZlecenia(o: Order, zlecenia?: Map<number, Order>): PostepZlecenia {
  const wydane = !isReleaseDateEmpty(o.release_date)
  // zwiad 11.12: etapy robione na nodze partnera (Titan: E1/E2.1/E4 STA robią ST i Bastion; Disting Plus)
  // nie liczą się do gotowości TEJ nogi — inaczej zlecenie Titan wisiało w planie jako zaległe do wydania
  const st = countCompletedStages(o)
  const blok = etapyPartnera(o, zlecenia)
  const etapy = st.stages.filter((s) => !blok.has(s.key))
  // aluminium: postęp bez listy etapów (z triggera) — liczby wprost
  const zrobione = st.stages.length ? etapy.filter((s) => s.done).length : st.completed
  const razem = st.stages.length ? etapy.length : st.total
  const nast = etapy.find((s) => !s.done) ?? null
  const tytul = nast ? nast.title.replace(/^ETAP [\d.]+ - /, '').trim() : ''
  const etapyZrobione = razem > 0 && zrobione >= razem
  return {
    gotowe: wydane || etapyZrobione || isExtraCancelled(o.extra_fields),
    wydane,
    zrobione,
    razem,
    dalej: nast ? nast.header : null,
    dalejOpis: nast ? (tytul && tytul.toLowerCase() !== nast.header.toLowerCase() ? `${nast.header} ${tytul}` : nast.header) : null,
  }
}

export const zlecenieGotowe = (o: Order, zlecenia?: Map<number, Order>): boolean => postepZlecenia(o, zlecenia).gotowe

/** Stan dla logistyki: NA MAGAZYNIE (wydane) / GOTOWE / W PRODUKCJI · E4 / null (bez etapów) */
export function stanProdukcji(o: Order): { tekst: string; ok: boolean } | null {
  const p = postepZlecenia(o)
  if (p.wydane) return { tekst: 'NA MAGAZYNIE', ok: true }
  if (p.razem === 0) return null
  if (p.gotowe) return { tekst: 'GOTOWE', ok: true }
  return { tekst: `W PRODUKCJI${p.dalej ? ` · ${p.dalej}` : ''}`, ok: false }
}

// ── plan dnia ────────────────────────────────────────────────────────
export type WierszPlanu = {
  wpis: PlanWpis
  /** numer na liście dnia (zaległe na górze) */
  lp: number
  /** zaległe z wcześniejszego dnia planu (pokazane na górze dzisiejszego) */
  zalegle: boolean
  /** dzień do plakietki „Z PT 11.12” (zaległe albo przeniesione) */
  zDnia: string | null
}

const poKolejnosci = (a: PlanWpis, b: PlanWpis) =>
  a.dzien.localeCompare(b.dzien) || a.pozycja - b.pozycja || a.order_id - b.order_id

/**
 * Lista dnia: w dniu odniesienia (dziś roboczy) na górze to, co nie zdążyło z wcześniejszych dni
 * planu (zlecenie niegotowe), potem plan dnia wg pozycji.
 * @param gotowe czy zlecenie jest już gotowe (wszystkie etapy / wydane)
 */
export function planDnia(wpisy: PlanWpis[], dzien: string, dzis: string, gotowe: (orderId: number) => boolean): WierszPlanu[] {
  const zalegle = dzien === dzis ? wpisy.filter((w) => w.dzien < dzis && !gotowe(w.order_id)).sort(poKolejnosci) : []
  const dnia = wpisy.filter((w) => w.dzien === dzien).sort(poKolejnosci)
  return [
    ...zalegle.map((w, i) => ({ wpis: w, lp: i + 1, zalegle: true, zDnia: w.dzien })),
    ...dnia.map((w, i) => ({ wpis: w, lp: zalegle.length + i + 1, zalegle: false, zDnia: w.przeniesione_z })),
  ]
}

/**
 * Zwiad 11.12: wpis na dzień, który PÓŹNIEJ stał się wolny (święto, przerwa firmy dopisana po ułożeniu planu), znikał —
 * takiego dnia nie ma w tygodniu planu. Pokazujemy go na najbliższym dniu roboczym z plakietką „Z …” (po wpisach
 * tamtego dnia). Tylko widok: zapis przy pierwszej zmianie (▲▼, przeniesienie). Dni przeszłe obsługują zaległe.
 */
export function naDniRobocze(wpisy: PlanWpis[], dzis: string, przerwy: PrzerwaFirmy[] = przerwyKalendarza()): PlanWpis[] {
  let zmiana = false
  const out = wpisy.map((w) => {
    if (w.dzien < dzis) return w
    const d = zIso(w.dzien)
    if (czyDzienRoboczy(d, przerwy)) return w
    let n = d
    for (let i = 0; i < 90; i++) {
      n = dodajDni(n, 1)
      if (czyDzienRoboczy(n, przerwy)) break
    }
    zmiana = true
    return { ...w, dzien: isoDnia(n), pozycja: w.pozycja + 1000, przeniesione_z: w.przeniesione_z ?? w.dzien, zDniaWolnego: true }
  })
  return zmiana ? out : wpisy
}

/**
 * Partnerzy zleceń w planie (Disting Plus: STA ↔ Disting; Titan: STA / ST / Bastion z jednej titan_group), jednym
 * przejściem. Każdą kategorię planuje kto inny (ustalenia 11.12) — plakietka mówi, gdzie w planie jest druga część.
 */
export function indeksPartnerow(zlecenia: ReadonlyMap<number, Order>): Map<number, Order[]> {
  const grupy = new Map<string, number[]>()
  const pary = new Map<number, Set<number>>()
  const dodaj = (a: number, b: number) => {
    if (a === b) return
    if (!pary.has(a)) pary.set(a, new Set())
    pary.get(a)!.add(b)
  }
  for (const [id, o] of zlecenia) {
    if (o.linked_order_id != null && zlecenia.has(o.linked_order_id)) {
      dodaj(id, o.linked_order_id)
      dodaj(o.linked_order_id, id)
    }
    const g = titanGroupId(o) // D51: tylko dodatnia liczba całkowita — śmieci nie sklejają zleceń w „grupę”
    if (g != null) {
      const k = String(g)
      if (!grupy.has(k)) grupy.set(k, [])
      grupy.get(k)!.push(id)
    }
  }
  for (const ids of grupy.values()) for (const a of ids) for (const b of ids) dodaj(a, b)
  const out = new Map<number, Order[]>()
  for (const [id, set] of pary) {
    const lista = [...set].map((x) => zlecenia.get(x)!).filter((x) => x && !isExtraCancelled(x.extra_fields))
    if (lista.length) out.set(id, lista)
  }
  return out
}

/** Tekst plakietki pary: „STA 1234 · pt 19.12” / „· bez planu” / „· wydane”. */
export function opisPartnerow(partnerzy: Order[], dzienWPlanie: ReadonlyMap<number, string>): string | null {
  if (!partnerzy.length) return null
  return partnerzy
    .map((p) => {
      const d = p.id != null ? dzienWPlanie.get(p.id) : undefined
      const stan = !isReleaseDateEmpty(p.release_date) ? 'wydane' : d ? krotkoMale(d) : 'bez planu'
      return `${p.category} ${p.order_number ?? p.id} · ${stan}`
    })
    .join(', ')
}

/** Nowa kolejność listy dnia po ▲ (kierunek −1) / ▼ (+1); null = nie da się ruszyć. */
export function przestaw(ids: number[], orderId: number, kierunek: -1 | 1): number[] | null {
  const i = ids.indexOf(orderId)
  const j = i + kierunek
  if (i < 0 || j < 0 || j >= ids.length) return null
  const out = ids.slice()
  out[i] = ids[j]
  out[j] = ids[i]
  return out
}

/**
 * #179 (17.12): przeciągnięcie wiersza na inny wiersz tego samego dnia.
 * Zwraca nową kolejność: `orderId` ląduje przed (`po` = false) albo za (`po` = true) `celId`.
 * `orderId` spoza listy (kandydat z „Do zaplanowania”) jest wstawiany — lista rośnie o 1.
 * null = nic do zmiany (ten sam wiersz albo cel spoza listy).
 */
export function wstawPrzy(ids: number[], orderId: number, celId: number, po: boolean): number[] | null {
  if (orderId === celId) return null
  if (!ids.includes(celId)) return null
  const bez = ids.filter((id) => id !== orderId)
  const i = bez.indexOf(celId)
  const out = bez.slice()
  out.splice(po ? i + 1 : i, 0, orderId)
  if (out.length === ids.length && out.every((id, k) => id === ids[k])) return null
  return out
}

// ── kandydaci i podpowiedź szkicu ────────────────────────────────────
export type InfoZlecenia = {
  order: Order
  /** pierwszy dzień „po terminie” (reguły terminów) */
  termin: string | null
  poTerminie: boolean
  /** dzień trasy klienta (z firmy albo z dnia produkcji zlecenia) */
  trasa: DeskDay | null
  /** do kiedy ma być gotowe, żeby zdążyć na trasę przed terminem (trasa − 2 dni robocze) */
  gotoweDo: string | null
}

export function infoZlecenia(
  order: Order,
  rules: LeadTimeRule[],
  firmy: Map<string, CompanyShippingInfo>,
  dzis: Date,
  przerwy: PrzerwaFirmy[] = przerwyKalendarza(),
): InfoZlecenia {
  const { overdueFrom } = getOrderDeadline(order, rules)
  const dzisIso = isoDnia(dzis)
  const termin = overdueFrom ? isoDnia(overdueFrom) : null
  const trasa = isPersonalPickup(order) ? null : dzienTrasy(findCompanyInfo(firmy, order.company)?.route_day, order.production_day)
  let gotoweDo: string | null = null
  if (overdueFrom && trasa) {
    gotoweDo = isoDnia(planTrasy(overdueFrom, trasa, dzis, przerwy).gotoweDo)
  } else if (overdueFrom) {
    // bez trasy (odbiór osobisty, firma bez dnia trasy): dzień roboczy przed terminem, nie wcześniej niż dziś
    const g = isoDnia(minusDniRobocze(overdueFrom, 1, przerwy))
    gotoweDo = g < dzisIso ? dzisRoboczy(dzis, przerwy) : g
  }
  return { order, termin, poTerminie: termin != null && termin <= dzisIso, trasa, gotoweDo }
}

/**
 * Podpowiedź na dzień produkcji (12.12, uwagi właściciela: „trasa środa to produkcja poniedziałek, a mam 0” oraz
 * „jak nie mamy roboty, to nie czekamy specjalnie na kolejny tydzień, tylko realizujemy szybciej”):
 * WSZYSTKIE niezaplanowane zlecenia klientów, których trasa jedzie z produkcji tego dnia (pn → śr, wt → czw,
 * śr → pt, czw → pn, pt → wt) — bez względu na to, jak daleki jest termin; kolejność jak lista (najpilniejsze
 * pierwsze). Bez trasy (odbiór osobisty, firma bez dnia trasy): gdy gotowe-do wypada w ciągu tygodnia.
 */
export function podpowiedzDnia(dzien: string, kandydaci: InfoZlecenia[]): InfoZlecenia[] {
  const zaTydzien = isoDnia(dodajDni(zIso(dzien), 7))
  return kandydaci.filter((k) => (k.trasa ? trasaPasujeDoDnia(dzien, k.trasa) : k.gotoweDo != null && k.gotoweDo < zaTydzien))
}

/** Z podpowiedzi: te, które NIE mogą czekać do tego samego dnia za tydzień (reszta = „na zapas”, gdy jest moc). */
export function pilneZPodpowiedzi(dzien: string, podpowiedz: InfoZlecenia[]): number {
  const zaTydzien = isoDnia(dodajDni(zIso(dzien), 7))
  return podpowiedz.filter((k) => k.gotoweDo != null && k.gotoweDo < zaTydzien).length
}

/** Trasa tego dnia produkcji pasuje do trasy klienta (pn → ŚRODA). */
export function trasaPasujeDoDnia(dzien: string, trasa: DeskDay | null): boolean {
  if (!trasa) return false
  const d = zIso(dzien).getDay()
  if (d < 1 || d > 5) return false
  return ROUTE_OF_PROD[dzienTygodniaBiurka(dzien)] === trasa
}

/** Kolejność „Do zaplanowania”: wg terminu (bez terminu na końcu), potem numer. */
export function sortujKandydatow(lista: InfoZlecenia[]): InfoZlecenia[] {
  return lista.slice().sort(
    (a, b) =>
      (a.termin ?? '9999').localeCompare(b.termin ?? '9999') ||
      String(a.order.order_number).localeCompare(String(b.order.order_number), 'pl', { numeric: true }),
  )
}

// ── plan na stanowisku i biurku ──────────────────────────────────────
export type PlanStanowiska = {
  /** order_id → numer na liście dnia (zaległe na górze) */
  pozycja: Map<number, number>
  razem: number
  /** order_id → dzień do plakietki */
  zDnia: Map<number, string>
}

/**
 * Plan na dziś dla stanowiska; null = planu nie ma → zachowanie jak dotąd.
 * `moje` = zlecenia, w których ten pracownik ma niezrobiony etap — plan z innych kategorii / etapów
 * nie może chować jego kolejki („PLAN DNIA · 0” i wszystko w zwiniętym POZA PLANEM, zwiad 11.12).
 */
export function planStanowiska(
  wpisy: PlanWpis[],
  dzis: string,
  gotowe: (orderId: number) => boolean,
  moje?: ReadonlySet<number>,
): PlanStanowiska | null {
  const lista = planDnia(moje ? wpisy.filter((w) => moje.has(w.order_id)) : wpisy, dzis, dzis, gotowe)
  if (lista.length === 0) return null
  const pozycja = new Map<number, number>()
  const zDnia = new Map<number, string>()
  for (const w of lista) {
    pozycja.set(w.wpis.order_id, w.lp)
    if (w.zDnia) zDnia.set(w.wpis.order_id, w.zDnia)
  }
  return { pozycja, razem: lista.length, zDnia }
}

/** Kafel biurka: ile z planu dnia jest gotowe. Nieznane zlecenie (np. wydane dawno) = gotowe. */
export function gotoweZPlanu(wiersze: WierszPlanu[], zlecenia: Map<number, Order>): { gotowe: number; razem: number } {
  let gotowe = 0
  for (const w of wiersze) {
    const o = zlecenia.get(w.wpis.order_id)
    if (!o || zlecenieGotowe(o, zlecenia)) gotowe++
  }
  return { gotowe, razem: wiersze.length }
}
