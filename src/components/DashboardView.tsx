import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import type { LeadTimeRule } from '../types'
import { summarizeDashboard, type DashboardRow, type DashboardSummary } from '../lib/dashboardCounts'
import { fetchAllPages } from '../lib/fetchPaged'
import { procent, statusExcela, statusImportuRo, statusWysylkiErp, type StatusSync } from '../lib/pulpitStatus'
import { getOrderProblem, orderProblemText, problemWiersz } from '../lib/orderProblem'
import { isExtraCancelled } from '../lib/orderCancelled'
import { isReleaseDateEmpty } from '../utils'

// Pulpit KR Center (28.11, makieta właściciela): bez ikon i kolorowych kafelków, bez spraw Po Drzwi i bez
// Technicznych. Układ: pasek czterech liczb → „Wymaga uwagi” (kolejki do decyzji) + synchronizacje
// → tabela kategorii z „po terminie”.

type Props = {
  currentUserFullName: string
  reviewCount: number
  /** zlecenia z erp_status = NIEPOMYŚLNY (RO w Optimie nie powstało) */
  erpErrorCount?: number
  /** synchronizacja wydań z Excela (#116): ile do decyzji, kiedy ostatnia, czy przeterminowana */
  excelSync?: { openCount: number; lastSyncAt: string | null; stale: boolean }
  alertsBadgeCount: number
  /** drugi argument = sekcja Weryfikacji, do której przewinąć (#115) */
  onNavigate: (tab: string, focus?: 'review' | 'excel' | 'erp' | 'duplicates') => void
  /** reguły terminów (order_lead_time_rules) — „Po terminie” dla całej firmy */
  leadTimeRules?: LeadTimeRule[]
  /** otwiera kartę zlecenia (problemy z hali) */
  onOpenOrder?: (orderId: number) => void
  /** 11.12 (Paczka 3): problem przy reklamacji → podzakładka Reklamacje kategorii, wiersz podświetlony */
  onOpenComplaint?: (kategoria: string, complaintId: number, orderId: number | null) => void
  /** 11.12 (Paczka 3, U48): kafel „Po terminie” → lista kategorii z szybkim filtrem „Po terminie” */
  onPoTerminie?: (tab: string) => void
}

/** Problem z hali na Pulpicie: zlecenie albo reklamacja */
type ProblemPulpitu = {
  klucz: string
  tekst: string
  dymek: string
  otworz: () => void
}

const KATEGORIE = [
  { key: 'STA', label: 'STA' },
  { key: 'Disting', label: 'Disting' },
  { key: 'ST', label: 'ST' },
  { key: 'Bastion', label: 'Bastion' },
  { key: 'DrzwiWewnetrzne', label: 'Drzwi wewnętrzne' },
  { key: 'Aluminium', label: 'Stolarka aluminiowa' },
] as const

const ORDERS_COUNT_HINT =
  'Zlecenia niewydane i nieanulowane, bez Technicznych. Titan (STA + ST + Bastion) i para Disting Plus (STA + Disting) liczą się jako jedno zlecenie. Tabela kategorii niżej liczy wiersze w zakładkach.'
const READY_HINT =
  'Zlecenia, w których wszystkie etapy produkcji są odhaczone (status „Gotowe” w zakładce Wysyłka). Para Disting Plus / zestaw Titan liczy się raz, gdy każda niewydana noga jest gotowa.'

const EMPTY_SUMMARY: DashboardSummary = {
  inProduction: 0, readyToShip: 0, technicalOpen: 0, technicalOverdue: 0, overdueTotal: 0, overdueByCategory: {}, overdueByStatCategory: {},
}

type StanRo = { last_run_at: string | null; last_result: { bledy?: unknown[] } | null } | null

type Kolejka = {
  id: string
  liczba: number
  nazwa: string
  opis: string
  akcja: string
  waga: 'pilne' | 'uwaga'
  idz: () => void
  /** problemy z hali — wiersz na zgłoszenie, klik otwiera zlecenie / reklamację */
  problemy?: ProblemPulpitu[]
}

const fmt = (n: number) => n.toLocaleString('pl-PL')

export default function DashboardView({
  currentUserFullName,
  reviewCount,
  erpErrorCount = 0,
  excelSync,
  alertsBadgeCount,
  onNavigate,
  leadTimeRules = [],
  onOpenOrder,
  onOpenComplaint,
  onPoTerminie,
}: Props) {
  const [loading, setLoading] = useState(true)
  const [wiersze, setWiersze] = useState<Record<string, number>>({})
  const [summary, setSummary] = useState<DashboardSummary>(EMPTY_SUMMARY)
  /** testy 27.11 (runda 3): błąd pobierania pokazywał „0 aktywnych zleceń” albo liczbę częściową */
  const [blad, setBlad] = useState<string | null>(null)
  const [wczytano, setWczytano] = useState<Date | null>(null)
  /** undefined = jeszcze nie wczytane (nie pokazujemy wiersza), null = brak danych / błąd odczytu */
  const [stanRo, setStanRo] = useState<StanRo | undefined>(undefined)
  /** audyt UX, etap 3: Pulpit widzi problemy zgłoszone z hali (extra_fields.problem) */
  const [problemyZlecen, setProblemyZlecen] = useState<{ id: number; nr: string; extra: unknown }[]>([])
  const [problemyReklamacji, setProblemyReklamacji] = useState<
    { id: number; nr: string; kategoria: string; orderId: number | null; extra: unknown }[]
  >([])

  // 29.11: reguły terminów dochodzą po pierwszym ładowaniu — starsze ładowanie (bez reguł) kończyło się czasem
  // później i nadpisywało „Po terminie” zerami. Wynik zapisuje tylko najnowsze ładowanie.
  const ladowanieNr = useRef(0)
  const load = useCallback(async (cicho = false) => {
    const nr = ++ladowanieNr.current
    if (!cicho) setLoading(true)
    try {
      const [{ data: active, error }, ro, rekl] = await Promise.all([
        // Jedno zapytanie (porcjami po 1000) o aktywne wiersze — tylko kolumny potrzebne do liczenia
        fetchAllPages<DashboardRow>((from, to) =>
          supabase
            .from('orders')
            .select('id, order_number, problem:extra_fields->problem, category, linked_order_id, titan_group:extra_fields->>titan_group, order_date, system, production_stages, alu_progress:extra_fields->alu->progress, top_light, side_panel, side_panel_a, side_panel_b, bastion_frame_type')
            .is('release_date', null)
            .or('extra_fields->>cancelled.is.null,extra_fields->>cancelled.eq.false')
            .order('id', { ascending: true })
            .range(from, to)
            .overrideTypes<DashboardRow[], { merge: false }>(),
        ),
        supabase.from('optima_ro_sync_state').select('last_run_at, last_result').eq('baza', 'KR').maybeSingle(),
        // 11.12 (Paczka 3, T3): problemy z hali zgłoszone przy reklamacjach
        supabase
          .from('complaints')
          .select('id, complaint_number, category, order_id, release_date, extra_fields')
          .not('extra_fields->problem->>reason', 'is', null)
          .limit(200),
      ])
      if (nr !== ladowanieNr.current) return
      if (error) console.error('[Pulpit]', error)
      setBlad(error ? (error as { message?: string }).message ?? String(error) : null)
      const naKategorie: Record<string, number> = {}
      for (const o of active) naKategorie[o.category] = (naKategorie[o.category] ?? 0) + 1
      setWiersze(naKategorie)
      setProblemyZlecen(
        (active as unknown as { id: number; order_number: string | null; problem: unknown }[])
          .filter((o) => getOrderProblem({ extra_fields: { problem: o.problem } } as never) != null)
          .map((o) => ({ id: o.id, nr: String(o.order_number ?? o.id), extra: { problem: o.problem } })),
      )
      if (!rekl.error) {
        setProblemyReklamacji(
          ((rekl.data ?? []) as { id: number; complaint_number: string | null; category: string | null; order_id: number | null; release_date: string | null; extra_fields: unknown }[])
            .filter((c) => isReleaseDateEmpty(c.release_date) && !isExtraCancelled(c.extra_fields as Record<string, unknown> | null))
            .map((c) => ({ id: c.id, nr: String(c.complaint_number ?? c.id), kategoria: String(c.category ?? ''), orderId: c.order_id ?? null, extra: c.extra_fields })),
        )
      }
      setSummary(summarizeDashboard(active, leadTimeRules))
      setStanRo(ro.error ? null : ((ro.data as StanRo) ?? null))
      setWczytano(new Date())
    } finally {
      if (nr === ladowanieNr.current) setLoading(false)
    }
  }, [leadTimeRules])

  useEffect(() => { void load() }, [load])
  // 11.12 (Paczka 3, U52): Pulpit wisi otwarty cały dzień — po cichu co minutę i po powrocie do okna
  useEffect(() => {
    const t = window.setInterval(() => void load(true), 60_000)
    const onVis = () => { if (document.visibilityState === 'visible') void load(true) }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [load])

  // 11.12 (Paczka 3, U23/U47): wiersz „nr · powód · czeka / przyjął XY” zamiast samego numeru z dymkiem
  const problemy = useMemo<ProblemPulpitu[]>(() => {
    const out: ProblemPulpitu[] = []
    for (const z of problemyZlecen) {
      const p = getOrderProblem({ extra_fields: z.extra } as never)
      if (!p) continue
      out.push({ klucz: `z${z.id}`, tekst: problemWiersz(z.nr, p), dymek: orderProblemText(p), otworz: () => onOpenOrder?.(z.id) })
    }
    for (const r of problemyReklamacji) {
      const p = getOrderProblem({ extra_fields: r.extra } as never)
      if (!p) continue
      out.push({
        klucz: `r${r.id}`,
        tekst: problemWiersz(`reklamacja ${r.nr}`, p),
        dymek: orderProblemText(p),
        otworz: () => onOpenComplaint?.(r.kategoria, r.id, r.orderId),
      })
    }
    return out
  }, [problemyZlecen, problemyReklamacji, onOpenOrder, onOpenComplaint])

  const poTerminieKat = useMemo(
    () => KATEGORIE.map((k) => ({ ...k, n: summary.overdueByCategory[k.key] ?? 0 })).filter((k) => k.n > 0).sort((a, b) => b.n - a.n),
    [summary],
  )
  const najwiecejPoTerminie = poTerminieKat[0]
  const maRegulyTerminow = leadTimeRules.length > 0

  const poTerminie = (tab: string) => (onPoTerminie ? onPoTerminie(tab) : onNavigate(tab))
  const kolejki: Kolejka[] = [
    {
      id: 'hala', liczba: problemy.length, waga: 'pilne', nazwa: 'Problemy z hali',
      opis: problemy.length ? 'Pracownik zgłosił problem — kliknij wiersz, aby otworzyć zlecenie albo reklamację' : 'Nikt z hali nie zgłosił problemu',
      akcja: '', idz: () => {},
      problemy,
    },
    {
      id: 'weryfikacja', liczba: reviewCount, waga: 'uwaga', nazwa: 'Weryfikacja zleceń',
      opis: 'Zlecenia z bota i Excela czekające na sprawdzenie przez kierownika',
      akcja: 'Otwórz Weryfikację', idz: () => onNavigate('Weryfikacja', 'review'),
    },
    {
      id: 'stany', liczba: alertsBadgeCount, waga: 'pilne', nazwa: 'Stany poniżej progu',
      opis: 'Komponenty poniżej minimum — propozycje zamówień w Zamawianiu',
      akcja: 'Otwórz Zamawianie', idz: () => onNavigate('Zamawianie'),
    },
    ...(excelSync ? [{
      id: 'excel', liczba: excelSync.openCount, waga: 'uwaga' as const, nazwa: 'Excel — do wyjaśnienia',
      opis: 'Wiersze z arkuszy bez jednoznacznego dopasowania do zlecenia',
      akcja: 'Pokaż wiersze', idz: () => onNavigate('Weryfikacja', 'excel'),
    }] : []),
    {
      id: 'erp', liczba: erpErrorCount, waga: 'pilne', nazwa: 'Błędy wysyłki do Optimy',
      opis: 'Zamówienia z konfiguratora, dla których nie powstało RO — popraw i ponów',
      akcja: 'Pokaż błędy', idz: () => onNavigate('Weryfikacja', 'erp'),
    },
    ...(maRegulyTerminow ? [{
      id: 'termin', liczba: summary.overdueTotal, waga: 'pilne' as const, nazwa: 'Zlecenia po terminie',
      opis: poTerminieKat.length ? poTerminieKat.slice(0, 3).map((k) => `${k.label} ${fmt(k.n)}`).join(' · ') : 'Wszystkie zlecenia w terminie',
      akcja: najwiecejPoTerminie ? `Otwórz ${najwiecejPoTerminie.label}` : '',
      idz: () => { if (najwiecejPoTerminie) poTerminie(najwiecejPoTerminie.key) },
    }] : []),
  ]

  const synchronizacje: StatusSync[] = [
    statusExcela(excelSync),
    ...(stanRo === undefined ? [] : [statusImportuRo(stanRo)]),
    statusWysylkiErp(erpErrorCount),
  ]

  const pctPoTerminie = procent(summary.overdueTotal, summary.inProduction)
  const dzis = new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const imie = currentUserFullName.split(' ')[0]
  const liczba = (n: number) => (loading ? '…' : fmt(n))

  return (
    <div className="pulpit">
      <div className="pulpit-naglowek">
        <div>
          <h1 className="pulpit-tytul">Stan produkcji</h1>
          <p className="pulpit-podtytul">
            {dzis.charAt(0).toUpperCase() + dzis.slice(1)}
            {wczytano && ` · dane z ${wczytano.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`}
            {imie && ` · ${imie}`}
          </p>
        </div>
        <button type="button" className="pulpit-przycisk" onClick={() => void load()} disabled={loading}>
          {loading ? 'Wczytuję…' : 'Odśwież'}
        </button>
      </div>

      {blad && (
        <div className="pulpit-blad" role="alert">
          Nie udało się wczytać przeglądu ({blad}) — liczby mogą być niepełne. Kliknij Odśwież.
        </div>
      )}

      <section className="pulpit-pasek" aria-label="Podsumowanie">
        <div className="pulpit-pasek-pole" title={ORDERS_COUNT_HINT}>
          <div className="pulpit-etykieta">W produkcji</div>
          <div className="pulpit-duza">{liczba(summary.inProduction)}</div>
          <div className="pulpit-opis">zleceń aktywnych</div>
        </div>
        {maRegulyTerminow && (
          <button
            type="button"
            className="pulpit-pasek-pole"
            onClick={() => najwiecejPoTerminie && poTerminie(najwiecejPoTerminie.key)}
            title={najwiecejPoTerminie ? `Otwiera ${najwiecejPoTerminie.label} z filtrem „Po terminie”` : undefined}
          >
            <div className="pulpit-etykieta">Po terminie</div>
            <div className={`pulpit-duza ${summary.overdueTotal > 0 ? 'pulpit-czerwony' : ''}`}>{liczba(summary.overdueTotal)}</div>
            <div className="pulpit-opis">{loading || pctPoTerminie == null ? '—' : `${pctPoTerminie}% zleceń w produkcji`}</div>
          </button>
        )}
        <button type="button" className="pulpit-pasek-pole" onClick={() => onNavigate('Wysyłka')} title={READY_HINT}>
          <div className="pulpit-etykieta">Do wysłania</div>
          <div className="pulpit-duza">{liczba(summary.readyToShip)}</div>
          <div className="pulpit-opis">wszystkie etapy odhaczone</div>
        </button>
        <button type="button" className="pulpit-pasek-pole" onClick={() => onNavigate('Zamawianie')}>
          <div className="pulpit-etykieta">Stany poniżej progu</div>
          <div className={`pulpit-duza ${alertsBadgeCount > 0 ? 'pulpit-czerwony' : ''}`}>{fmt(alertsBadgeCount)}</div>
          <div className="pulpit-opis">komponentów do zamówienia</div>
        </button>
      </section>

      <div className="pulpit-kolumny">
        <section className="pulpit-panel pulpit-panel--szeroki" aria-labelledby="pulpit-uwaga">
          <div className="pulpit-panel-naglowek">
            <h2 id="pulpit-uwaga">Wymaga uwagi</h2>
          </div>
          {kolejki.map((k) => (
            <div key={k.id} className="pulpit-kolejka">
              <div className={`pulpit-kolejka-liczba ${k.liczba === 0 ? 'pulpit-szary' : k.waga === 'pilne' ? 'pulpit-czerwony' : 'pulpit-bursztyn'}`}>
                {k.id === 'termin' ? liczba(k.liczba) : fmt(k.liczba)}
              </div>
              <div className="pulpit-kolejka-tekst">
                <div className="pulpit-kolejka-nazwa">{k.nazwa}</div>
                <div className="pulpit-opis">{k.opis}</div>
                {k.problemy && k.problemy.length > 0 && (
                  <div className="pulpit-problemy">
                    {k.problemy.slice(0, 8).map((z) => (
                      <button key={z.klucz} type="button" className="pulpit-problem" onClick={z.otworz} title={z.dymek}>
                        ⚠ {z.tekst}
                      </button>
                    ))}
                    {k.problemy.length > 8 && <span className="pulpit-opis">i {k.problemy.length - 8} więcej</span>}
                  </div>
                )}
              </div>
              {k.akcja && k.liczba > 0 ? (
                <button type="button" className="pulpit-link" onClick={k.idz}>{k.akcja}</button>
              ) : k.problemy && k.liczba > 0 ? (
                <span />
              ) : (
                <span className="pulpit-opis">brak</span>
              )}
            </div>
          ))}
        </section>

        <section className="pulpit-panel pulpit-panel--waski" aria-labelledby="pulpit-sync">
          <div className="pulpit-panel-naglowek">
            <h2 id="pulpit-sync">Synchronizacje</h2>
          </div>
          {synchronizacje.map((s) => (
            <div key={s.nazwa} className="pulpit-sync">
              <div className="pulpit-sync-nazwa">{s.nazwa}</div>
              <div className={`pulpit-status ${s.ok ? 'pulpit-zielony' : 'pulpit-czerwony'}`}>{s.ok ? 'Działa' : 'Błąd'}</div>
              <div className="pulpit-opis">{s.opis}</div>
              <div className="pulpit-opis pulpit-prawo">{s.kiedy}</div>
            </div>
          ))}
          <p className="pulpit-przypis">Błąd = ostatnia próba się nie udała albo dawno nie było udanej.</p>
        </section>
      </div>

      <section className="pulpit-panel" aria-labelledby="pulpit-kat">
        <div className="pulpit-panel-naglowek">
          <h2 id="pulpit-kat">Zlecenia w toku według kategorii</h2>
          <span className="pulpit-opis">kliknij kategorię, aby otworzyć listę</span>
        </div>
        <div className="pulpit-tabela-ramka">
          <table className="pulpit-tabela">
            <thead>
              <tr>
                <th scope="col">Kategoria</th>
                <th scope="col" className="pulpit-prawo">W toku</th>
                {maRegulyTerminow && <th scope="col" className="pulpit-prawo">Po terminie</th>}
                {maRegulyTerminow && <th scope="col" className="pulpit-prawo">Udział po terminie</th>}
              </tr>
            </thead>
            <tbody>
              {KATEGORIE.map((k) => {
                const n = wiersze[k.key] ?? 0
                const po = summary.overdueByCategory[k.key] ?? 0
                const pct = procent(po, n)
                return (
                  <tr key={k.key}>
                    <th scope="row">
                      <button type="button" className="pulpit-link pulpit-link--ciemny" onClick={() => onNavigate(k.key)}>{k.label}</button>
                    </th>
                    <td className="pulpit-prawo pulpit-pogrubione">{liczba(n)}</td>
                    {maRegulyTerminow && (
                      <td className={`pulpit-prawo ${pct != null && pct >= 50 ? 'pulpit-czerwony pulpit-pogrubione' : ''}`}>{liczba(po)}</td>
                    )}
                    {maRegulyTerminow && <td className="pulpit-prawo pulpit-szary">{loading || pct == null ? '—' : `${pct}%`}</td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
