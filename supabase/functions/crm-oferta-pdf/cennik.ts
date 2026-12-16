// Wycena z cennika producenta (27.11.2026, „wariant 2”): pozycje bez ceny (np. wklejony sam opis „5× Verona 02 black 80…”)
// dostają cenę z crm.cennik_pozycje (ulotka KR Center, import ze skilla wycena-drzwi). AI tylko WSKAZUJE wiersz cennika i ilość —
// kwotę wstawia kod z tabeli. Czego nie da się jednoznacznie dopasować, zostaje za 0 zł i blokuje PDF („BRAK CEN”).
// Reguły ze skilla (reguly.md): ościeżnica po okleinie i przedziale muru — na granicy wyższy przedział; klamka i każdy szyld osobno;
// osłonki 6 szt. na komplet; „na zamówienie” = 4–6 tygodni; dopłaty procentowe (bez kwoty) — nie liczymy, tylko uwaga.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { claudeJson, type Zuzycie } from './ai.ts'
import { zaokr, type Pozycja } from './vat.ts'

export type WierszCennika = {
  id: number; kategoria: string; symbol: string; okleina: string | null; kolor: string | null; dostepnosc: string | null; wariant: string | null
  szerokosci: string | null; mur_od_mm: number | null; mur_do_mm: number | null; netto: number | null; strona: number | null; uwaga: string | null
  do_sprawdzenia?: boolean | null
}
type Zrodlo = { id: number; producent: string; nazwa: string; grupa?: string | null; rodzaj_drzwi?: string | null; reguly?: string | null }

const SCHEMA_CENNIK = {
  type: 'object',
  properties: {
    pozycje: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          lp: { type: 'integer', description: 'lp pozycji oferty, której dotyczy' },
          wiersze: {
            type: 'array',
            description: 'Wiersze cennika, które składają się na tę pozycję (zwykle jeden; np. „zamek WC z podcięciem” = skrzydło w wariancie WC + dopłata za podcięcie). Pusta lista = nie da się jednoznacznie dopasować.',
            items: {
              type: 'object',
              properties: { id: { type: 'integer' }, ilosc: { type: 'number', description: 'ilość w jednostce wiersza cennika (np. osłonki: sztuki — 5 kompletów = 30 szt.)' } },
              required: ['id', 'ilosc'], additionalProperties: false,
            },
          },
          brakuje: { type: 'string', description: 'Gdy wiersze puste: czego brakuje do jednoznacznego dopasowania (np. „okleina: TOP Decor czy PRO Line?”); inaczej pusty' },
          w_cenie_lp: { type: 'integer', description: 'Gdy ta pozycja jest już wliczona w cenę wiersza innej pozycji (np. ościeżnica w komplecie Bastion: skrzydło + ościeżnica + próg) — lp tamtej pozycji, wiersze puste; inaczej 0' },
        },
        required: ['lp', 'wiersze', 'brakuje', 'w_cenie_lp'], additionalProperties: false,
      },
    },
  },
  required: ['pozycje'], additionalProperties: false,
} as const
type OdpCennik = { pozycje: { lp: number; wiersze: { id: number; ilosc: number }[]; brakuje: string; w_cenie_lp?: number }[] }

const etykieta = (w: WierszCennika): string =>
  w.kategoria === 'skrzydlo' ? [w.symbol, w.kolor || w.okleina].filter(Boolean).join(', ')
    : w.kategoria === 'oscieznica' ? `${w.symbol} ${w.okleina ?? ''}${w.mur_od_mm ? ` (mur ${w.mur_od_mm}–${w.mur_do_mm} mm)` : ''}`.trim()
    : w.kategoria === 'okucie' ? [w.symbol, w.kolor, w.wariant].filter(Boolean).join(', ')
    : w.symbol

function linia(w: WierszCennika): string {
  return [
    `#${w.id}`, w.kategoria, w.symbol,
    w.okleina ? `okleina: ${w.okleina}` : '', w.kolor ? `kolor: ${w.kolor}` : '', w.dostepnosc ? `dostępność/dotyczy: ${w.dostepnosc}` : '',
    w.wariant ? `wariant: ${w.wariant}` : '', w.szerokosci ? `szerokości: ${w.szerokosci}` : '',
    w.mur_od_mm ? `mur ${w.mur_od_mm}-${w.mur_do_mm} mm` : '', w.netto != null ? `netto ${w.netto}` : 'netto BRAK (dopłata procentowa)',
    w.uwaga ? `uwaga: ${w.uwaga}` : '',
  ].filter(Boolean).join(' | ')
}

/** 05.12: reguły producenta wpisane przy cenniku w Ustawieniach (crm.cennik_zrodla.reguly) — dopisek do instrukcji dla AI. */
function regulyProducenta(zrodla: Zrodlo[]): string {
  const r = [...new Set(zrodla.map((z) => String(z.reguly ?? '').trim()).filter(Boolean))]
  if (!r.length) return ''
  return `\n\nREGUŁY PRODUCENTA (z cennika; gdy kłócą się z zasadami wyżej — wygrywają te):\n${r.join('\n').slice(0, 8000)}`
}

const bezOgonkow = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')

/** Producent oferty → czy mamy jego cennik. Stary przepływ: tylko KR Center; nowe liczenie (04.12) także DRE (`zDre`).
 *  05.12: `lista` = producenci z cennikiem w użyciu (crm.cennik_zrodla stan 'gotowy', np. Erkado wgrane z Ustawień) — nowe liczenie. */
export function producentZCennikiem(producent: string | null | undefined, zDre = false, lista?: string[] | null): string | null {
  const p = String(producent ?? '').trim()
  const kr = !lista || lista.includes('KR Center') ? 'KR Center' : null
  if (!p) return kr
  if (/^kr\b|kr[\s-]?center|bastion/i.test(p)) return kr
  if (lista) {
    const m = ` ${bezOgonkow(p).replace(/[^a-z0-9]+/g, ' ')} `
    return lista.find((x) => bezOgonkow(x) === bezOgonkow(p))
      ?? lista.find((x) => m.includes(` ${bezOgonkow(x).replace(/[^a-z0-9]+/g, ' ').trim()} `))
      ?? null
  }
  if (zDre && /\bdre\b/i.test(p)) return 'DRE'
  return null
}

/** 05.12: producenci, których cennik jest w użyciu w nowym liczeniu (stan 'gotowy'). */
export async function producenciZCennikiem(db: SupabaseClient): Promise<string[]> {
  const { data } = await db.from('cennik_zrodla').select('producent').eq('stan', 'gotowy')
  return [...new Set(((data ?? []) as { producent: string }[]).map((x) => x.producent))]
}

/** 04.12 (nowe liczenie): wszystkie źródła producenta w użyciu — 05.12: stan 'gotowy' (bez wgrywanych i archiwalnych edycji),
 *  nie tylko `aktywny` (= to, co bierze stary crm-oferta-pdf). `rodzaj` (05.12) zawęża po crm.cennik_zrodla.rodzaj_drzwi
 *  (null = wszystkie drzwi), `grupy` po nazwie grupy (stare); `producenci` = lista z producenciZCennikiem (Erkado itd.).
 *  06.12: `zrodla` = cenniki wybrane przez handlowca (crm.cennik_zrodla.id) — wygrywają z `rodzaj`; gdy żaden nie jest
 *  już w użyciu (np. zastąpiony nową edycją), dobór wraca do automatycznego. */
export type OpcjeCennika = {
  wszystkieZrodla?: boolean; grupy?: string[] | null; zDre?: boolean; rodzaj?: 'wewnetrzne' | 'zewnetrzne' | null; producenci?: string[] | null
  zrodla?: number[] | null
}

export async function wycenaZCennika(
  db: SupabaseClient, pozycje: Pozycja[], producent: string | null, kontekst: string, czyBezCeny: (p: Pozycja) => boolean, zuzycie: Zuzycie[],
  opcje: OpcjeCennika = {},
): Promise<{ pozycje: Pozycja[]; uwagi: string[]; wycenione: number; skad?: number[] }> {
  const prod = producentZCennikiem(producent, opcje.zDre, opcje.producenci)
  const doWyceny = pozycje.filter(czyBezCeny)
  if (!prod || !doWyceny.length) return { pozycje, uwagi: [], wycenione: 0 }
  const nowe = !!opcje.wszystkieZrodla
  const zq = db.from('cennik_zrodla').select(nowe ? 'id, producent, nazwa, grupa, rodzaj_drzwi, reguly' : 'id, producent, nazwa, grupa').eq('producent', prod)
  const { data: zr } = await (nowe ? zq.eq('stan', 'gotowy') : zq.eq('aktywny', true))
  let zrodla = (zr ?? []) as unknown as Zrodlo[]
  const wybrane = nowe && opcje.zrodla?.length ? zrodla.filter((z) => opcje.zrodla!.includes(Number(z.id))) : []
  if (wybrane.length) {
    zrodla = wybrane
  } else if (opcje.rodzaj) {
    // 16.12: Bastion / Titan wyceniane z katalogu Bastion bez względu na to, jak AI rozpiski nazwało rodzaj drzwi
    const bastion = doWyceny.some((p) => /bastion|titan/i.test(`${p.nazwa} ${p.opis ?? ''}`))
    const w = zrodla.filter((z) => !z.rodzaj_drzwi || z.rodzaj_drzwi === opcje.rodzaj || (bastion && String(z.grupa ?? '') === 'bastion'))
    if (w.length) zrodla = w
  } else if (opcje.grupy?.length) {
    const w = zrodla.filter((z) => opcje.grupy!.includes(String(z.grupa ?? '')))
    if (w.length) zrodla = w
  }
  if (!zrodla.length) return { pozycje, uwagi: [], wycenione: 0 }
  const { data: wd } = await db.from('cennik_pozycje')
    .select(`id, kategoria, symbol, okleina, kolor, dostepnosc, wariant, szerokosci, mur_od_mm, mur_do_mm, netto, strona, uwaga${nowe ? ', do_sprawdzenia' : ''}`)
    .in('zrodlo_id', zrodla.map((z) => z.id)).order('kategoria').order('symbol').limit(4000)
  // wiersze z nieczytelnym opisem (śmieci z nagłówków PDF przy imporcie) nie idą do dopasowania; nowe liczenie: flaga
  // do_sprawdzenia (05.12, zdejmuje się ją w podglądzie cennika), stary przepływ: dopisek w uwadze
  const wiersze = ((wd ?? []) as unknown as WierszCennika[]).filter((w) => nowe ? !w.do_sprawdzenia : !/DO SPRAWDZENIA/i.test(w.uwaga ?? ''))
    .map((w) => ({ ...w, netto: w.netto == null ? null : Number(w.netto) }))
  if (!wiersze.length) return { pozycje, uwagi: [], wycenione: 0 }
  const poId = new Map(wiersze.map((w) => [w.id, w]))

  const system = `Dobierasz pozycje oferty drzwi do wierszy cennika producenta ${prod} (${zrodla.map((z) => z.nazwa).join(', ')}). `
    + 'Odpowiadasz wyłącznie JSON-em wg schematu. NIE podajesz cen — tylko numery wierszy (#id) i ilości; cenę wstawi program. ZASADY: '
    + '(1) skrzydło: dopasuj model + okleinę + kolor; jeśli kolor/okleina nie są podane, a pasuje kilka wierszy z RÓŻNĄ ceną — nie zgaduj, zostaw puste wiersze i wpisz w `brakuje`, czego brakuje; gdy wszystkie pasujące mają tę samą cenę, weź wiersz „od ręki”; '
    + 'wariant zamka (na klucz / WC) wynika z opisu (WC, łazienka = WC); '
    + `(2) ościeżnica: wariant po okleinie${prod === 'KR Center' ? ' (TOP Decor / PRO Line; kolor czarny = TOP Decor, kaszmir/dąb PRO = PRO Line)' : ' (ta sama okleina/kolor co skrzydło, gdy rozpiska nie mówi inaczej)'} i opasce/kącie; zakres regulacji: gdy pozycja podaje zakres ościeżnicy wprost (np. „OR 10–14 cm” = 100–140 mm), weź ten symbol; gdy podaje grubość MURU — weź przedział, w którym mur się mieści z zapasem, a na granicy dwóch przedziałów ZAWSZE wyższy; `
    + '(3) klamka i każdy szyld (klucz / WC / WB) to osobne wiersze; marka + element + kolor; '
    + '(4) osłonki na zawiasy: gdy uwaga wiersza mówi „za komplet” — 1 komplet na drzwi; osłonki z ulotki drzwi wewnętrznych KR Center (cena za sztukę) — 1 komplet = 6 szt. (5 kpl = 30 szt.); w pozostałych przypadkach ilość w jednostce wiersza; '
    + '(5) pozycja może składać się z kilku wierszy (np. „zamek WC z podcięciem wentylacyjnym” przy skrzydle = dopłata za podcięcie z opcji, jeśli skrzydło jest osobną pozycją; albo 7 kompletów, z czego 5 z ościeżnicą regulowaną i 2 ze stałą = dwa wiersze kompletu z ilościami 5 i 2), ilość w jednostce wiersza; '
    + '(6) wiersz z „netto BRAK” (dopłata procentowa) — nie wybieraj, opisz w `brakuje`; '
    + '(7) nie wymyślaj wierszy, których nie ma na liście; lp musi być z listy pozycji do wyceny; '
    + '(8) gdy cena wiersza obejmuje element, który w ofercie jest osobną pozycją (np. komplet skrzydło + ościeżnica, a rozpiska ma osobno „Ościeżnica regulowana”) — przy wyborze wiersza dla pozycji głównej uwzględnij dane z tej osobnej pozycji (typ ościeżnicy), a osobnej pozycji daj puste wiersze i w_cenie_lp = lp pozycji głównej; w pozostałych przypadkach w_cenie_lp = 0.'
    + regulyProducenta(zrodla)
  const user = `POZYCJE OFERTY DO WYCENY (bez ceny):\n${doWyceny.map((p) => `lp ${p.lp}: ${p.nazwa}${p.opis ? ` — ${p.opis}` : ''} | ilość ${p.ilosc} ${p.jm}`).join('\n')}`
    + `\n\nKONTEKST (konfiguracja, poprawka, notatka — np. grubość muru, kolor):\n${kontekst.slice(0, 6000) || '(brak)'}`
    + `\n\nCENNIK (${wiersze.length} wierszy):\n${wiersze.map(linia).join('\n')}`
  const r = await claudeJson<OdpCennik>(system, user, SCHEMA_CENNIK, 'high', 'cennik')
  zuzycie.push(r.zuzycie)

  const decyzje = new Map(r.dane.pozycje.map((d) => [d.lp, d]))
  const out: Pozycja[] = []
  const uwagi: string[] = []
  const strony = new Set<number>()
  /** 04.12: dla każdego wiersza wyniku lp pozycji wejściowej, z której powstał (nowe liczenie: zmiana wiadomością) */
  const skad: number[] = []
  let wycenione = 0
  // 16.12 (Tymek): komplet okuć z dopiskiem „za 1 zł w zestawie” przy drzwiach z ulotki (PROMO / „okucia … za 1 zl”) idzie za 1 zł netto
  const ZA_1_ZL = /za 1 z[lł]/i
  const wybraneWiersze = r.dane.pozycje.flatMap((d) => (d.wiersze ?? []).map((x) => poId.get(Number(x.id)))).filter(Boolean) as WierszCennika[]
  const drzwiZUlotki = wybraneWiersze.some((w) => /^drzwi/.test(w.kategoria ?? '') && (ZA_1_ZL.test(w.uwaga ?? '') || /PROMO/.test(w.symbol ?? '')))
    || pozycje.some((p) => /PROMO/.test(p.opis ?? '')) || /PROMO/.test(kontekst)
  for (const p of pozycje) {
    const d = czyBezCeny(p) ? decyzje.get(p.lp) : undefined
    // 08.12: pozycja wliczona w komplet innej (ościeżnica Bastion) — zostaje za 0 zł z dopiskiem „w cenie”, nie blokuje PDF
    const glowna = d && !(d.wiersze ?? []).length && Number(d.w_cenie_lp) > 0 && Number(d.w_cenie_lp) !== p.lp
      ? pozycje.find((x) => x.lp === Number(d.w_cenie_lp) && (decyzje.get(x.lp)?.wiersze ?? []).length) : undefined
    if (glowna) {
      wycenione++
      out.push({ ...p, opis: [p.opis, `w cenie kompletu: ${glowna.nazwa}`].filter(Boolean).join('; '), netto_szt: 0, netto: 0 })
      skad.push(p.lp)
      continue
    }
    const ok = (d?.wiersze ?? []).map((x) => ({ w: poId.get(Number(x.id)), ilosc: Number(x.ilosc) > 0 ? Number(x.ilosc) : p.ilosc })).filter((x) => x.w && x.w.netto != null && x.w.netto > 0) as { w: WierszCennika; ilosc: number }[]
    if (!d || !ok.length) {
      if (d?.brakuje?.trim()) uwagi.push(`Cennik ${prod}: „${p.nazwa}” — ${d.brakuje.trim()}`)
      out.push(p)
      skad.push(p.lp)
      continue
    }
    wycenione++
    ok.forEach(({ w: w0, ilosc }, i) => {
      const za1 = drzwiZUlotki && w0.kategoria === 'okucie' && ZA_1_ZL.test(w0.uwaga ?? '') && (w0.netto as number) > 1
      const w: WierszCennika = za1 ? { ...w0, netto: 1 } : w0
      if (w.strona) strony.add(w.strona)
      const naZam = /zamow/i.test(w.dostepnosc ?? '') && w.kategoria === 'skrzydlo'
      const dopisek = `wg cennika ${prod}: ${etykieta(w)}${w.strona ? `, str. ${w.strona}` : ''}${naZam ? ' · na zamówienie 4–6 tygodni' : ''}${za1 ? ' · w zestawie z drzwiami z ulotki za 1 zł' : ''}`
      const nazwa = ok.length === 1 || i === 0 ? p.nazwa : etykieta(w)
      const opis = ok.length === 1 || i === 0 ? [p.opis, dopisek].filter(Boolean).join('; ') : dopisek
      const jm = prod === 'KR Center' && w.kategoria === 'opcja' && /oslonk/i.test(w.symbol) && !/za komplet/i.test(w.uwaga ?? '') ? 'szt.'
        : /oslonk/i.test(w.symbol) && /za komplet/i.test(w.uwaga ?? '') ? 'kpl.' : (ok.length === 1 || i === 0 ? p.jm : 'szt.')
      out.push({ lp: 0, nazwa, opis, ilosc, jm, netto_szt: w.netto as number, netto: zaokr((w.netto as number) * ilosc), brutto_szt_z_pliku: null })
      skad.push(p.lp)
    })
  }
  out.forEach((p, i) => { p.lp = i + 1 })
  if (wycenione) {
    uwagi.unshift(`Ceny ${wycenione} ${wycenione === 1 ? 'pozycji' : 'pozycji'} z cennika ${prod} (${zrodla.map((z) => z.nazwa).join(', ')}${strony.size ? `, str. ${[...strony].sort((a, b) => a - b).join(', ')}` : ''}) — sprawdź dobór wariantu (okleina, zamek, przedział ościeżnicy).`)
  }
  return { pozycje: out, uwagi, wycenione, skad }
}
