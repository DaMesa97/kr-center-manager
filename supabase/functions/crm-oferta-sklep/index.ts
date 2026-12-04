// crm-oferta-sklep: silnik rodzaju „Sklep (rozpiska)” nowego liczenia ofert (04.12.2026), wołany TYLKO przez crm-oferta-tabela.
// Osobna funkcja, bo crm-oferta-tabela razem z silnikiem sklepu (../crm-oferta) była za duża na jedno wdrożenie przez konektor.
// Autoryzacja: nagłówek x-internal-key = crm.klucz_wewnetrzny() (verify_jwt wyłączone, jak crm-bl-sync).
// Odpowiedź idzie strumieniem (spacje co 10 s, na końcu JSON), żeby dłuższy dobór (kilka wywołań AI) nie skończył się 504 po 150 s
// bezczynności połączenia. Błąd = { error, zuzycie } w treści (status 200 jest wysłany od razu).
//
// Wejścia (POST JSON):
//   { akcja: 'dobierz', rozpiska, dokumenty?, lead? } – rozpiska → produkty sklepu z opcjami → wiersze tabeli (ceny z kalkulatora sklepu)
//       → { ok: true, streszczenie, dostawa, brakuje, pozycje, doplaty, uwagi, domyslne, poza_wycena, rabat_procent, zuzycie }
//       | { ok: false, powod, pytania, streszczenie, zuzycie }
//   { akcja: 'koszyk', pozycje, ofertaId, wersja, rabatProcent, staryKupon, bezLinku } – koszyk w sklepie + kupon PD- → WynikKoszykaOferty
//       (wazny_do jako tekst ISO). TWORZY prawdziwy koszyk i kupon w sklepie.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import type { Zuzycie, Dokument } from '../crm-oferta-pdf/ai.ts'
import type { PozycjaT } from '../crm-oferta-tabela/logika.ts'
import { analizaRozpiski, doborSklepu, wierszZeSklepu, wierszDoplaty, kwotaDoplaty, koszykOferty } from './sklep.ts'

const JSON_H = { 'Content-Type': 'application/json' }
const odp = (status: number, dane: unknown) => new Response(JSON.stringify(dane), { status, headers: JSON_H })
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
let kluczWewnetrzny: string | null = null

function wStrumieniu(praca: (zuzycie: Zuzycie[]) => Promise<unknown>): Response {
  const enc = new TextEncoder()
  const zuzycie: Zuzycie[] = []
  const stream = new ReadableStream({
    async start(c) {
      const t = setInterval(() => c.enqueue(enc.encode(' ')), 10_000)
      try {
        c.enqueue(enc.encode(JSON.stringify(await praca(zuzycie))))
      } catch (e) {
        c.enqueue(enc.encode(JSON.stringify({ error: e instanceof Error ? e.message : String(e), zuzycie })))
      } finally {
        clearInterval(t)
        c.close()
      }
    },
  })
  return new Response(stream, { status: 200, headers: JSON_H })
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return odp(405, { error: 'Tylko POST' })
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: 'crm' } })
  const wew = req.headers.get('x-internal-key')
  if (!kluczWewnetrzny) {
    const { data } = await db.rpc('klucz_wewnetrzny')
    kluczWewnetrzny = typeof data === 'string' ? data : null
  }
  if (!wew || !kluczWewnetrzny || wew !== kluczWewnetrzny) return odp(401, { error: 'Brak uprawnień' })
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return odp(400, { error: 'Oczekiwano JSON' }) }

  if (body.akcja === 'dobierz') {
    const rozpiska = String(body.rozpiska ?? '')
    if (rozpiska.trim().length < 3) return odp(400, { error: 'Brak rozpiski' })
    const dokumenty = (Array.isArray(body.dokumenty) ? body.dokumenty : []) as Dokument[]
    const lead = (body.lead && typeof body.lead === 'object' ? body.lead : null) as Parameters<typeof analizaRozpiski>[2]
    return wStrumieniu(async (zuzycie) => {
      const an = await analizaRozpiski(rozpiska, dokumenty, lead, zuzycie)
      const d = await doborSklepu(db, an.analiza, zuzycie)
      if (!d.ok) return { ok: false, powod: d.powod, pytania: d.pytania, streszczenie: an.streszczenie, zuzycie }
      const pozycje = d.pozycje.map((p, i) => wierszZeSklepu(p, i + 1))
      const doplaty: PozycjaT[] = []
      for (const dp of d.dobor.doplaty ?? []) {
        const k = kwotaDoplaty(dp.kwota)
        if (k > 0) doplaty.push(wierszDoplaty(k, String(dp.powod ?? '').trim(), pozycje.length + doplaty.length + 1))
      }
      return {
        ok: true, streszczenie: an.streszczenie, dostawa: an.dostawa, brakuje: an.analiza.brakuje ?? [], pozycje, doplaty, uwagi: d.uwagi,
        domyslne: d.dobor.domyslne ?? [], poza_wycena: d.dobor.poza_wycena?.trim() ?? '', rabat_procent: Number(d.dobor.rabat_procent) || 0, zuzycie,
      }
    })
  }
  if (body.akcja === 'koszyk') {
    const pozycje = (Array.isArray(body.pozycje) ? body.pozycje : []) as PozycjaT[]
    return wStrumieniu(async () => {
      const k = await koszykOferty(db, pozycje, {
        ofertaId: String(body.ofertaId ?? ''), wersja: Number(body.wersja) || 1, rabatProcent: Number(body.rabatProcent) || 0,
        staryKupon: typeof body.staryKupon === 'string' ? body.staryKupon : null, bezLinku: body.bezLinku === true,
      })
      return { ...k, wazny_do: k.wazny_do?.toISOString() ?? null }
    })
  }
  return odp(400, { error: 'Nieznana akcja' })
})
