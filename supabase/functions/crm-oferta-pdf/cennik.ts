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
}
type Zrodlo = { id: number; producent: string; nazwa: string }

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
        },
        required: ['lp', 'wiersze', 'brakuje'], additionalProperties: false,
      },
    },
  },
  required: ['pozycje'], additionalProperties: false,
} as const
type OdpCennik = { pozycje: { lp: number; wiersze: { id: number; ilosc: number }[]; brakuje: string }[] }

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

/** Producent oferty → czy mamy jego cennik. Stary przepływ: tylko KR Center; nowe liczenie (04.12) także DRE (`zDre`). */
export function producentZCennikiem(producent: string | null | undefined, zDre = false): string | null {
  const p = String(producent ?? '').trim()
  if (!p) return 'KR Center'
  if (/^kr\b|kr[\s-]?center|bastion/i.test(p)) return 'KR Center'
  if (zDre && /\bdre\b/i.test(p)) return 'DRE'
  return null
}

/** 04.12 (nowe liczenie): wszystkie źródła producenta, nie tylko aktywne (aktywne = to, co bierze stary crm-oferta-pdf);
 *  `grupy` zawęża źródła (np. KR: wewnetrzne / zewnetrzne-* / bastion), żeby nie wysyłać AI zbędnych wierszy; DRE w nowym liczeniu. */
export type OpcjeCennika = { wszystkieZrodla?: boolean; grupy?: string[] | null; zDre?: boolean }

export async function wycenaZCennika(
  db: SupabaseClient, pozycje: Pozycja[], producent: string | null, kontekst: string, czyBezCeny: (p: Pozycja) => boolean, zuzycie: Zuzycie[],
  opcje: OpcjeCennika = {},
): Promise<{ pozycje: Pozycja[]; uwagi: string[]; wycenione: number; skad?: number[] }> {
  const prod = producentZCennikiem(producent, opcje.zDre)
  const doWyceny = pozycje.filter(czyBezCeny)
  if (!prod || !doWyceny.length) return { pozycje, uwagi: [], wycenione: 0 }
  let zq = db.from('cennik_zrodla').select('id, producent, nazwa, grupa').eq('producent', prod)
  if (!opcje.wszystkieZrodla) zq = zq.eq('aktywny', true)
  const { data: zr } = await zq
  let zrodla = (zr ?? []) as (Zrodlo & { grupa?: string | null })[]
  if (opcje.grupy?.length) {
    const w = zrodla.filter((z) => opcje.grupy!.includes(String(z.grupa ?? '')))
    if (w.length) zrodla = w
  }
  if (!zrodla.length) return { pozycje, uwagi: [], wycenione: 0 }
  const { data: wd } = await db.from('cennik_pozycje')
    .select('id, kategoria, symbol, okleina, kolor, dostepnosc, wariant, szerokosci, mur_od_mm, mur_do_mm, netto, strona, uwaga')
    .in('zrodlo_id', zrodla.map((z) => z.id)).order('kategoria').order('symbol').limit(3000)
  // wiersze DRE z nieczytelnym opisem (śmieci z nagłówków PDF przy imporcie) nie idą do dopasowania
  const wiersze = ((wd ?? []) as WierszCennika[]).filter((w) => !/DO SPRAWDZENIA/i.test(w.uwaga ?? ''))
    .map((w) => ({ ...w, netto: w.netto == null ? null : Number(w.netto) }))
  if (!wiersze.length) return { pozycje, uwagi: [], wycenione: 0 }
  const poId = new Map(wiersze.map((w) => [w.id, w]))

  const system = `Dobierasz pozycje oferty drzwi do wierszy cennika producenta ${prod} (${zrodla.map((z) => z.nazwa).join(', ')}). `
    + 'Odpowiadasz wyłącznie JSON-em wg schematu. NIE podajesz cen — tylko numery wierszy (#id) i ilości; cenę wstawi program. ZASADY: '
    + '(1) skrzydło: dopasuj model + okleinę + kolor; jeśli kolor/okleina nie są podane, a pasuje kilka wierszy z RÓŻNĄ ceną — nie zgaduj, zostaw puste wiersze i wpisz w `brakuje`, czego brakuje; gdy wszystkie pasujące mają tę samą cenę, weź wiersz „od ręki”; '
    + 'wariant zamka (na klucz / WC) wynika z opisu (WC, łazienka = WC); '
    + `(2) ościeżnica: wariant po okleinie${prod === 'KR Center' ? ' (TOP Decor / PRO Line; kolor czarny = TOP Decor, kaszmir/dąb PRO = PRO Line)' : ' (ta sama okleina/kolor co skrzydło, gdy rozpiska nie mówi inaczej)'} i opasce/kącie; zakres regulacji: gdy pozycja podaje zakres ościeżnicy wprost (np. „OR 10–14 cm” = 100–140 mm), weź ten symbol; gdy podaje grubość MURU — weź przedział, w którym mur się mieści z zapasem, a na granicy dwóch przedziałów ZAWSZE wyższy; `
    + '(3) klamka i każdy szyld (klucz / WC / WB) to osobne wiersze; marka + element + kolor; '
    + '(4) osłonki na zawiasy liczone w sztukach: 1 komplet = 6 szt. (5 kpl = 30 szt.); '
    + '(5) pozycja może składać się z kilku wierszy (np. „zamek WC z podcięciem wentylacyjnym” przy skrzydle = dopłata za podcięcie z opcji, jeśli skrzydło jest osobną pozycją), ilość w jednostce wiersza; '
    + '(6) wiersz z „netto BRAK” (dopłata procentowa) — nie wybieraj, opisz w `brakuje`; '
    + '(7) nie wymyślaj wierszy, których nie ma na liście; lp musi być z listy pozycji do wyceny.'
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
  for (const p of pozycje) {
    const d = czyBezCeny(p) ? decyzje.get(p.lp) : undefined
    const ok = (d?.wiersze ?? []).map((x) => ({ w: poId.get(Number(x.id)), ilosc: Number(x.ilosc) > 0 ? Number(x.ilosc) : p.ilosc })).filter((x) => x.w && x.w.netto != null && x.w.netto > 0) as { w: WierszCennika; ilosc: number }[]
    if (!d || !ok.length) {
      if (d?.brakuje?.trim()) uwagi.push(`Cennik ${prod}: „${p.nazwa}” — ${d.brakuje.trim()}`)
      out.push(p)
      skad.push(p.lp)
      continue
    }
    wycenione++
    ok.forEach(({ w, ilosc }, i) => {
      if (w.strona) strony.add(w.strona)
      const naZam = /zamow/i.test(w.dostepnosc ?? '') && w.kategoria === 'skrzydlo'
      const dopisek = `wg cennika ${prod}: ${etykieta(w)}${w.strona ? `, str. ${w.strona}` : ''}${naZam ? ' · na zamówienie 4–6 tygodni' : ''}`
      const nazwa = ok.length === 1 || i === 0 ? p.nazwa : etykieta(w)
      const opis = ok.length === 1 || i === 0 ? [p.opis, dopisek].filter(Boolean).join('; ') : dopisek
      const jm = w.kategoria === 'opcja' && /oslonk/i.test(w.symbol) ? 'szt.' : (ok.length === 1 ? p.jm : 'szt.')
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
