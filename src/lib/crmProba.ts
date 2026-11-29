// Tryb próbny ofert bez obsługi (28.11, Tymek: „jakby się udało, żeby CRM sam ofertował to, co mamy na sklepie”).
// crm-oferta przy pierwszym policzeniu zapisuje, czy wysłałby ofertę sam; widok crm.v_oferty_proba dokłada, czy handlowiec
// wysłał ją bez poprawek. Tu: podsumowanie per rodzaj drzwi — ile razy system miał rację, ile się pomylił, czemu się wstrzymał.

export type ProbaRow = {
  id: string
  kategoria: string
  od_reki: boolean
  wyslalbym: boolean
  powody: string[] | null
  wyslana: boolean
  poprawek: number
  bez_zmian: boolean
  w_toku: boolean
}

export type ProbaGrupa = {
  klucz: string
  policzone: number
  /** system: „wysłałbym sam” */
  wyslalbym: number
  /** „wysłałbym” i handlowiec wysłał bez poprawek = system miał rację */
  trafione: number
  /** „wysłałbym”, a handlowiec poprawiał = pomyłka, której automat by nie zauważył */
  pomylki: number
  /** „wysłałbym”, decyzja handlowca jeszcze nie zapadła */
  czeka: number
  /** system się wstrzymał, a handlowiec wysłał bez poprawek = za ostrożny */
  zaOstrozny: number
  /** trafione / (trafione + pomyłki), null gdy nie ma jeszcze rozstrzygnięć */
  trafnosc: number | null
}

/** Klucz grupy: rodzaj drzwi, drzwi wewnętrzne „od ręki” osobno (od nich zaczniemy automat). */
export function kluczGrupy(r: Pick<ProbaRow, 'kategoria' | 'od_reki'>): string {
  const k = (r.kategoria || 'nieznana').toLowerCase()
  return k === 'wewnetrzne' && r.od_reki ? 'wewnetrzne_od_reki' : k
}

/** Powód bez szczegółów do zliczania („do sprawdzenia: „Dostawa…”” → „do sprawdzenia”). */
export function rodzajPowodu(p: string): string {
  const t = p.trim()
  if (/^do sprawdzenia/i.test(t)) return 'lista „sprawdź tylko to” niepusta'
  if (/^kwota .* powyżej limitu/i.test(t)) return 'kwota powyżej limitu'
  return t
}

function grupa(klucz: string, rows: ProbaRow[]): ProbaGrupa {
  const w = rows.filter((r) => r.wyslalbym)
  const trafione = w.filter((r) => r.bez_zmian).length
  const pomylki = w.filter((r) => r.poprawek > 0).length
  return {
    klucz,
    policzone: rows.length,
    wyslalbym: w.length,
    trafione,
    pomylki,
    czeka: w.filter((r) => r.w_toku && r.poprawek === 0).length,
    zaOstrozny: rows.filter((r) => !r.wyslalbym && r.bez_zmian).length,
    trafnosc: trafione + pomylki > 0 ? Math.round((trafione / (trafione + pomylki)) * 100) : null,
  }
}

export function podsumujProbe(rows: ProbaRow[]): { razem: ProbaGrupa; grupy: ProbaGrupa[]; powody: Array<{ powod: string; n: number }> } {
  const wg = new Map<string, ProbaRow[]>()
  for (const r of rows) {
    const k = kluczGrupy(r)
    wg.set(k, [...(wg.get(k) ?? []), r])
  }
  const grupy = [...wg.entries()].map(([k, rs]) => grupa(k, rs)).sort((a, b) => b.policzone - a.policzone || a.klucz.localeCompare(b.klucz))
  const licz = new Map<string, number>()
  for (const r of rows) {
    if (r.wyslalbym) continue
    for (const p of new Set((r.powody ?? []).map(rodzajPowodu))) licz.set(p, (licz.get(p) ?? 0) + 1)
  }
  const powody = [...licz.entries()].map(([powod, n]) => ({ powod, n })).sort((a, b) => b.n - a.n || a.powod.localeCompare(b.powod))
  return { razem: grupa('razem', rows), grupy, powody }
}
