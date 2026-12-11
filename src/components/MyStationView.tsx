import { useEffect, useMemo, useState } from 'react'
import type { AluPosition, Complaint, LeadTimeRule, Order, WorkerStage } from '../types'
import { getOrderDeadline, parseProductionStages } from '../utils'
import { ALU_STAGE_KEYS, aluDetailFields, aluTaskKey, buildAluTasks } from '../lib/aluStation'
import { aluStageDone } from '../lib/alu'
import { ALU_STAGE_DEFS } from '../constants'
import {
  buildComplaintTasks,
  buildTasks,
  complaintFixFields,
  fieldsForStage,
  isTaskShownByDefault,
  missingPrereqs,
  pozycjaWPlanie,
  sortTasks,
  UNDO_MS,
  workersForTask,
  zadaniePilne,
  defsForCategory,
  type MyTask,
  type StationWorker,
} from '../lib/stationLogic'
import { etapZapisany, type StageCompleteResult, type StockReleaseRow } from '../hooks/useMyStation'
import StageWorkerConfirmDialog from './StageWorkerConfirmDialog'
import { appConfirm } from '../lib/appDialogs'
import { getOrderProblem, mozeZdjacProblem, orderProblemText, problemStatusText } from '../lib/orderProblem'
import ProblemDialog from './ProblemDialog'
import StockShortageDialog from './StockShortageDialog'
import DamageReportModal from './DamageReportModal'
import Spinner from './Spinner'
import SheetNumberBadge from './SheetNumberBadge'
import DataTable, { type DataTableColumn } from './DataTable'
import type { ToastVariant } from '../types'
import { usePlanProdukcji } from '../hooks/usePlanProdukcji'
import { OKNO_ZALEGLYCH_DNI, dodajDni, dzisRoboczy, etykietaDnia, isoDnia, krotkoMale, planStanowiska, poniedzialekTygodnia, zIso, zatwierdzenieTygodnia, zlecenieGotowe } from '../lib/planProdukcji'

/** Wiersz tabeli stanowiska: nagłówek sekcji etapu albo zadanie */
type StationRow =
  | { kind: 'header'; key: string; label: string; count: number; ready: number; sekcja?: 'plan' | 'poza' }
  | { kind: 'task'; task: MyTask }

type Props = {
  currentUserId: string
  orders: Order[]
  complaints: Complaint[]
  workerStages: WorkerStage[]
  /** Przypisania WSZYSTKICH pracowników + profile — kafelki "kto zrobił" */
  allWorkerStages: WorkerStage[]
  stationProfiles: Array<{ id: string; initials: string | null; full_name: string | null }>
  onStageComplete: (
    order: Order,
    stageKey: string,
    category: string,
    opts?: { force?: boolean; markInitials?: string },
  ) => Promise<StageCompleteResult>
  onComplaintStageComplete: (task: MyTask, markInitials?: string) => Promise<StageCompleteResult>
  /** Aluminium: pozycje otwartych zleceń alu (etapy per pozycja/sztuka) */
  aluPositionsByOrder: Record<number, AluPosition[]>
  /** Aluminium: jedno kliknięcie = jedna sztuka pozycji na etapie */
  onAluStageClick: (task: MyTask, markInitials?: string) => Promise<boolean>
  /** „Cofnij” tuż po oznaczeniu (pomyłka) — etap + zwrot wydanego towaru */
  onStageUndo: (task: MyTask) => Promise<boolean>
  /** #87 (Mariusz): hala zgłasza problem ze zleceniem (brak materiału…); reason null = zdejmij */
  onProblemToggle?: (task: MyTask, reason: string | null) => void | Promise<void>
  /** 09.12 (sesje ról, hala): druk etykiety / DoP zlecenia prosto ze stanowiska */
  onPrintOrder?: (order: Order) => void
  loading: boolean
  pushToast: (msg: string, variant: ToastVariant) => void
  /** zgłaszanie zniszczeń tylko dla kierownika (wyprowadza towar ze stanu) */
  isManager: boolean
  /** „Zalogowany: Jan K. (JK)" — wspólny komputer; pusty = nie pokazuj */
  currentUserLabel?: string
  /** „Zmień osobę" = wyloguj (ekran logowania ma już pusty login) */
  onSwitchUser?: () => void
  /** reguły terminów — kolejność zadań spoza planu produkcji (wg terminu) */
  leadTimeRules?: LeadTimeRule[]
}

export default function MyStationView({
  currentUserId,
  orders,
  complaints,
  workerStages,
  allWorkerStages,
  stationProfiles,
  onStageComplete,
  onComplaintStageComplete,
  aluPositionsByOrder,
  onAluStageClick,
  onStageUndo,
  onProblemToggle,
  onPrintOrder,
  loading,
  pushToast,
  isManager,
  currentUserLabel,
  onSwitchUser,
  leadTimeRules,
}: Props) {
  const [confirmTask, setConfirmTask] = useState<MyTask | null>(null)
  const [confirmSaving, setConfirmSaving] = useState(false)
  const [damageTask, setDamageTask] = useState<MyTask | null>(null)
  // 11.12 (etap 4): zgłoszenie problemu — okno z dużymi przyciskami powodów
  const [problemTask, setProblemTask] = useState<MyTask | null>(null)
  const [shortageDialog, setShortageDialog] = useState<{
    task: MyTask
    shortages: StockReleaseRow[]
    markInitials?: string
  } | null>(null)
  // Ostatnio wybrana osoba na tym komputerze — podświetlona podpowiedź
  const [lastWorkerId, setLastWorkerId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('stationLastWorkerId')
    } catch {
      return null
    }
  })
  const rememberWorker = (w: StationWorker | null) => {
    if (!w) return
    setLastWorkerId(w.id)
    try {
      localStorage.setItem('stationLastWorkerId', w.id)
    } catch {
      /* prywatny tryb — trudno */
    }
  }
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  // karta NASTĘPNE: klucz zadania z rozwiniętymi wszystkimi polami („więcej”)
  const [nastepneWiecej, setNastepneWiecej] = useState<string | null>(null)
  // Ostatnio oznaczone zadanie — pasek „Cofnij” przez UNDO_MS (pomyłka w hali)
  const [lastDone, setLastDone] = useState<{ task: MyTask; initials?: string } | null>(null)
  const [undoing, setUndoing] = useState(false)
  useEffect(() => {
    if (!lastDone) return
    const t = setTimeout(() => setLastDone(null), UNDO_MS)
    return () => clearTimeout(t)
  }, [lastDone])
  // 11.12: Plan produkcji — gdy na dziś jest plan, kolejność = kolejność planu (zaległe na górze),
  // reszta gotowych w zwiniętej sekcji POZA PLANEM (wg terminu). Bez planu — jak dotąd.
  const dzisPlanu = dzisRoboczy(new Date())
  const planDane = usePlanProdukcji({ od: isoDnia(dodajDni(zIso(dzisPlanu), -OKNO_ZALEGLYCH_DNI)), do: dzisPlanu, tylkoOtwarte: true })
  const zadaniaZlecen = useMemo(() => buildTasks(orders, workerStages), [orders, workerStages])
  const plan = useMemo(() => {
    const byId = new Map<number, Order>()
    for (const o of orders) if (o.id != null) byId.set(o.id, o)
    // tylko zlecenia z zadaniem tego pracownika — plan innej kategorii nie chowa jego kolejki
    const moje = new Set(zadaniaZlecen.map((t) => t.order.id).filter((id): id is number => id != null))
    return planStanowiska(
      planDane.wpisy,
      dzisPlanu,
      (id) => {
        const o = byId.get(id) ?? planDane.zlecenia.get(id)
        return o ? zlecenieGotowe(o, byId) : true
      },
      moje,
    )
  }, [orders, zadaniaZlecen, planDane.wpisy, planDane.zlecenia, dzisPlanu])
  // zatwierdzenie tygodnia per kategoria — bierzemy kategorie zleceń z planu tego stanowiska
  const planZatwierdzonyAt = useMemo(() => {
    if (!plan) return null
    const kat = new Set<string>()
    for (const t of zadaniaZlecen) if (t.order.id != null && plan.pozycja.has(t.order.id)) kat.add(String(t.order.category ?? ''))
    return zatwierdzenieTygodnia(planDane.tygodnie, isoDnia(poniedzialekTygodnia(zIso(dzisPlanu))), kat)
  }, [plan, zadaniaZlecen, planDane.tygodnie, dzisPlanu])
  const terminOf = useMemo(() => {
    if (!leadTimeRules) return undefined
    const cache = new Map<string, string | null>()
    return (o: Order) => {
      // reklamacja i zlecenie mogą mieć to samo id — osobne klucze
      const id = `${(o as { complaint_number?: unknown }).complaint_number != null ? 'r' : 'z'}${o.id ?? -1}`
      if (!cache.has(id)) {
        const d = getOrderDeadline(o, leadTimeRules).overdueFrom
        cache.set(id, d ? isoDnia(d) : null)
      }
      return cache.get(id) ?? null
    }
  }, [leadTimeRules])
  const tasks = useMemo(
    () => [
      ...sortTasks([...zadaniaZlecen, ...buildComplaintTasks(complaints, workerStages)], plan, terminOf),
      // aluminium osobno: własna kolejność (termin → zlecenie → pozycja → etap)
      ...buildAluTasks(orders, aluPositionsByOrder, workerStages),
    ],
    [orders, zadaniaZlecen, complaints, workerStages, aluPositionsByOrder, plan, terminOf],
  )
  const [pokazPoza, setPokazPoza] = useState<boolean>(() => {
    try {
      return localStorage.getItem('stationPozaPlanem') === '1'
    } catch {
      return false
    }
  })
  const przelaczPoza = () => {
    const next = !pokazPoza
    setPokazPoza(next)
    try {
      localStorage.setItem('stationPozaPlanem', next ? '1' : '0')
    } catch {
      /* ignore */
    }
  }
  const readyCount = tasks.filter((t) => t.readyToWork).length
  const waitingCount = tasks.length - readyCount

  // Czekające na wcześniejszy etap domyślnie schowane (wybór zapamiętany na komputerze)
  const [showWaiting, setShowWaiting] = useState<boolean>(() => {
    try {
      return localStorage.getItem('stationShowWaiting') === '1'
    } catch {
      return false
    }
  })
  const toggleShowWaiting = () => {
    const next = !showWaiting
    setShowWaiting(next)
    try {
      localStorage.setItem('stationShowWaiting', next ? '1' : '0')
    } catch {
      /* ignore */
    }
  }
  // #86: szukajka po numerze zlecenia / firmie / modelu / numerze klienta
  const [search, setSearch] = useState('')
  const shownTasks = useMemo(() => {
    const base = showWaiting ? tasks : tasks.filter((t) => isTaskShownByDefault(t, plan))
    const q = search.trim().toLowerCase()
    if (!q) return base
    return base.filter((t) => {
      const o = t.order
      const hay = [o.order_number, o.company, o.model, o.client_order_number, t.complaintNumber]
        .map((v) => String(v ?? '').toLowerCase())
        .join(' | ')
      return hay.includes(q)
    })
  }, [tasks, showWaiting, search, plan])
  // ukryte = czekające schowane przełącznikiem (szukajka tego nie zmienia)
  const hiddenCount = showWaiting ? 0 : tasks.length - tasks.filter((t) => isTaskShownByDefault(t, plan)).length

  // ── Grupowanie po etapie ──────────────────────────────────────────
  // Kto ma kilka etapów (np. składa skrzydła E3 i pakuje E5), widział je
  // wymieszane jedno pod drugim — prosta droga do oznaczenia złego etapu.
  // Sekcje per etap + chipy filtra (wybór zapamiętany na tym komputerze).
  const groups = useMemo(() => {
    const catOrder = ['STA', 'Disting', 'ST', 'Techniczne', 'Bastion', 'DrzwiWewnetrzne', 'Aluminium']
    const multiCat = new Set(shownTasks.map((t) => t.category)).size > 1
    const map = new Map<string, { label: string; category: string; header: string; tasks: MyTask[] }>()
    for (const t of shownTasks) {
      const key = `${t.category}|${t.stageKey}`
      const g = map.get(key) ?? {
        label: `${multiCat ? `${t.category} · ` : ''}${t.stageHeader} — ${t.stageTitle}`,
        category: t.category,
        header: t.stageHeader,
        tasks: [],
      }
      g.tasks.push(t)
      map.set(key, g)
    }
    return Array.from(map.entries())
      .map(([key, g]) => ({ key, ...g }))
      .sort(
        (a, b) =>
          catOrder.indexOf(a.category) - catOrder.indexOf(b.category) ||
          a.header.localeCompare(b.header, 'pl', { numeric: true }),
      )
  }, [shownTasks])

  const [stageFilter, setStageFilter] = useState<string>(() => {
    try {
      return localStorage.getItem('stationStageFilter') ?? 'all'
    } catch {
      return 'all'
    }
  })
  const setStageFilterPersist = (v: string) => {
    setStageFilter(v)
    try {
      localStorage.setItem('stationStageFilter', v)
    } catch {
      /* ignore */
    }
  }
  const activeFilter = stageFilter !== 'all' && groups.some((g) => g.key === stageFilter) ? stageFilter : 'all'

  // zadania po filtrze etapu, w kolejności kolejki (z planem: plan → poza planem)
  const widoczneZadania = useMemo(
    () => (activeFilter === 'all' ? shownTasks : shownTasks.filter((t) => `${t.category}|${t.stageKey}` === activeFilter)),
    [shownTasks, activeFilter],
  )

  // 11.12 (etap 4, makieta „Moje stanowisko”): pierwsze gotowe zadanie jako duża karta nad listą
  const nastepne = useMemo<MyTask | null>(() => {
    if (plan) return widoczneZadania.find((t) => t.readyToWork) ?? null
    const visible = activeFilter === 'all' ? groups : groups.filter((g) => g.key === activeFilter)
    const ready = visible.flatMap((g) => g.tasks.filter((t) => t.readyToWork))
    return sortTasks(ready, null, terminOf)[0] ?? null
  }, [groups, activeFilter, plan, widoczneZadania, terminOf])

  const nextKeys = useMemo(() => {
    const out = new Set<string>()
    if (plan) {
      if (nastepne) out.add(taskKey(nastepne))
      return out
    }
    const visible = activeFilter === 'all' ? groups : groups.filter((g) => g.key === activeFilter)
    for (const g of visible) {
      const first = g.tasks.find((t) => t.readyToWork)
      if (first) out.add(taskKey(first))
    }
    return out
  }, [groups, activeFilter, plan, nastepne])

  const rows = useMemo<StationRow[]>(() => {
    if (plan) {
      // PLAN DNIA (kolejność planu) i zwinięta POZA PLANEM (gotowe spoza planu, wg terminu)
      const wPlanie = widoczneZadania.filter((t) => pozycjaWPlanie(t, plan) != null)
      const poza = widoczneZadania.filter((t) => pozycjaWPlanie(t, plan) == null)
      const zatw = planZatwierdzonyAt ? new Date(planZatwierdzonyAt) : null
      const zatwTxt = zatw
        ? ` · zatwierdzony ${isoDnia(zatw) === dzisPlanu ? '' : `${krotkoMale(isoDnia(zatw))} `}${zatw.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`
        : ''
      const out: StationRow[] = [
        {
          kind: 'header',
          key: 'plan',
          sekcja: 'plan',
          label: `PLAN DNIA · ${etykietaDnia(dzisPlanu)}${zatwTxt}`,
          count: wPlanie.length,
          ready: wPlanie.filter((t) => t.readyToWork).length,
        },
        ...wPlanie.map((task): StationRow => ({ kind: 'task', task })),
      ]
      if (poza.length > 0) {
        out.push({ kind: 'header', key: 'poza', sekcja: 'poza', label: 'POZA PLANEM', count: poza.length, ready: poza.filter((t) => t.readyToWork).length })
        if (pokazPoza || search.trim()) out.push(...poza.map((task): StationRow => ({ kind: 'task', task })))
      }
      return out
    }
    const visible = activeFilter === 'all' ? groups : groups.filter((g) => g.key === activeFilter)
    const out: StationRow[] = []
    for (const g of visible) {
      // nagłówek sekcji tylko gdy jest co rozdzielać
      if (activeFilter === 'all' && groups.length > 1) {
        out.push({
          kind: 'header',
          key: g.key,
          label: g.label,
          count: g.tasks.length,
          ready: g.tasks.filter((t) => t.readyToWork).length,
        })
      }
      for (const t of g.tasks) out.push({ kind: 'task', task: t })
    }
    return out
  }, [groups, activeFilter, plan, widoczneZadania, planZatwierdzonyAt, dzisPlanu, pokazPoza, search])

  const columns = useMemo<DataTableColumn<MyTask>[]>(
    () => [
      ...(plan
        ? [
            {
              key: 'plan',
              label: 'PLAN',
              render: (task: MyTask) => {
                const poz = pozycjaWPlanie(task, plan)
                return <span className={poz != null ? 'plan-lp' : 'plan-lp plan-lp--poza'}>{poz ?? '—'}</span>
              },
            },
          ]
        : []),
      {
        // numer + firma w jednej komórce — tabela mieści się bez przewijania w bok
        key: 'nr',
        label: 'ZLECENIE',
        sortValue: (task) => task.order.order_number,
        render: (task) => (
          <>
            <div className="my-station-cell-main">
              <span className="my-station-expand-icon">{expandedKey === taskKey(task) ? '▾' : '▸'}</span>{' '}
              {task.order.order_number}
              <SheetNumberBadge order={task.order} />
              {nextKeys.has(taskKey(task)) && (
                <span className="my-station-next-badge" title="Pierwsze gotowe zadanie w kolejce">
                  NASTĘPNE
                </span>
              )}
              {plan?.zDnia.has(task.order.id ?? -1) && pozycjaWPlanie(task, plan) != null && (
                <span className="ldesk-badge plan-z-dnia">Z {etykietaDnia(plan.zDnia.get(task.order.id!)!)}</span>
              )}
              {task.isComplaint && (
                <span
                  className="bot-badge bot-badge--review bot-badge--table"
                  title={`Zadanie z reklamacji ${task.complaintNumber ?? ''}`}
                >
                  REKLAMACJA
                </span>
              )}
            </div>
            <div className="my-station-cell-sub">
              {task.order.company}
              {String(task.order.client_order_number ?? '').trim() && (
                <span className="my-station-client-nr" title="Numer zamówienia klienta">
                  {' · '}nr klienta: <b>{String(task.order.client_order_number).trim()}</b>
                </span>
              )}
              {task.isComplaint && task.complaintNumber ? ` · ${task.complaintNumber}` : ''}
            </div>
          </>
        ),
      },
      {
        key: 'product',
        label: 'PRODUKT',
        sortValue: (task) => task.order.model,
        render: (task) =>
          task.alu ? (
            <>
              <div className="my-station-cell-main">
                poz. {task.alu.posNo} · {task.alu.position.description || task.alu.position.system}
              </div>
              <div className="my-station-cell-sub">
                {task.alu.position.system} · {task.alu.done}/{task.alu.quantity} szt. z tym etapem
              </div>
            </>
          ) : (
            <>
              <div className="my-station-cell-main">{task.order.model}</div>
              <div className="my-station-cell-sub">
                {task.category} · {task.order.quantity} szt.
              </div>
            </>
          ),
      },
      {
        key: 'stage',
        label: 'ETAP',
        render: (task) => (
          <>
            <div>
              <strong>{task.stageHeader}</strong> — {task.stageTitle}
            </div>
            {/* 3.21: przyciski w drugim wierszu, min. 44 px, odstęp 8 px */}
            <div className="my-station-etap-akcje">
            {task.readyToWork ? (
              <button
                type="button"
                className="btn btn-success my-station-done-btn"
                onClick={(e) => {
                  e.stopPropagation()
                  setConfirmTask(task)
                }}
              >
                {/* #89: „Zrobione" wyglądało jak status — przycisk mówi, który etap oznacza */}
                {oznaczLabel(task)}
              </button>
            ) : (
              // Szary nieaktywny przycisk nic nie tłumaczył („kliknąłem i nie działa") —
              // zamiast niego napis, NA CO zadanie czeka
              <span
                className={task.holdReason != null ? 'my-station-waiting-text my-station-hold-text' : 'my-station-waiting-text'}
                title={task.holdReason != null ? 'Kierownik wstrzymał ten etap — nie rób go, aż zdejmie wstrzymanie' : 'Najpierw musi być zrobiony wcześniejszy etap'}
              >
                {(() => {
                  if (task.holdReason != null) return `⏸ Wstrzymane${task.holdReason ? `: ${task.holdReason}` : ''}`
                  // Aluminium: etap per sztuka — pokaż, ILE sztuk poprzedniego etapu brakuje
                  if (task.alu) {
                    const idx = ALU_STAGE_KEYS.indexOf(task.actualStageKey)
                    const prev = idx > 0 ? ALU_STAGE_DEFS[idx - 1] : null
                    if (prev) {
                      const d = aluStageDone(task.alu.position.production_stages, prev.key, task.alu.quantity)
                      return `⏳ Czeka na ${prev.header} (${d}/${task.alu.quantity} szt.)`
                    }
                  }
                  const miss = task.alu || task.isComplaint
                    ? []
                    : missingPrereqs(
                        task.category,
                        task.actualStageKey,
                        parseProductionStages(task.order.production_stages, task.category),
                        defsForCategory(task.order, task.category), // Titan w Bastionie: etapy tit_*
                      )
                  return miss.length > 0 ? `⏳ Czeka na ${miss.join(' i ')}` : '⏳ Czeka na poprzedni etap'
                })()}
              </span>
            )}
            {isManager && !task.isComplaint && !task.alu && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                title="Zgłoś zniszczony komponent (drugi gatunek) — zdejmie z magazynu sztuki wzięte na poprawkę"
                aria-label="Zgłoś zniszczony komponent"
                onClick={(e) => {
                  e.stopPropagation()
                  setDamageTask(task)
                }}
              >
                ⚠️
              </button>
            )}
            {onPrintOrder && !task.isComplaint && !task.alu && (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                title="Drukuj etykietę / deklarację DoP tego zlecenia"
                aria-label={`Drukuj etykietę / DoP zlecenia ${task.order.order_number}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onPrintOrder(task.order)
                }}
              >
                🖨️ Etykieta / DoP
              </button>
            )}
            {onProblemToggle && !task.alu && !getOrderProblem(task.order) && (
              <button
                type="button"
                className="btn btn-sm btn-ghost my-station-problem-btn"
                title="Zgłoś problem ze zleceniem (brak materiału, uszkodzony element, niejasny rysunek) — kierownik zobaczy pomarańczowy wiersz z powodem"
                onClick={(e) => {
                  e.stopPropagation()
                  setProblemTask(task)
                }}
              >
                ⚠ Problem
              </button>
            )}
            </div>
            {onProblemToggle && !task.alu && (() => {
              // #87 (Mariusz): hala sama oznacza problem (brak materiału, uszkodzony
              // element) — kierownik zobaczy pomarańczowy wiersz z powodem w tabeli.
              const p = getOrderProblem(task.order)
              return p ? (
                <div className="my-station-problem-text" title={orderProblemText(p)}>
                  ⚠ Problem: {p.reason}
                  <span className="my-station-problem-status"> — {problemStatusText(p)}</span>
                  {/* 11.12 (T2/3.6): zdejmuje kierownik albo ten, kto zgłosił (baza sprawdza to samo) */}
                  {mozeZdjacProblem(p, currentUserId, isManager) && (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost my-station-problem-btn"
                      title={isManager ? `Zgłosił(a): ${p.by || '—'}. Klik zdejmuje flagę, gdy sprawa załatwiona.` : 'Odwołaj swoje zgłoszenie — kierownik dostanie powiadomienie'}
                      onClick={(e) => {
                        e.stopPropagation()
                        void (async () => {
                          const co = task.isComplaint ? `reklamacji ${task.complaintNumber ?? ''}` : `zlecenia ${task.order.order_number}`
                          const pytanie = isManager ? `Zdjąć flagę problemu z ${co}?\n„${p.reason}"` : `Odwołać zgłoszenie problemu z ${co}?\n„${p.reason}"\n\nKierownik dostanie powiadomienie, że zgłoszenie odwołano.`
                          if (await appConfirm(pytanie, { confirmLabel: isManager ? 'Tak, zdejmij' : 'Tak, odwołaj' })) {
                            await onProblemToggle(task, null)
                          }
                        })()
                      }}
                    >
                      {isManager ? 'załatwione' : 'odwołaj'}
                    </button>
                  )}
                </div>
              ) : null
            })()}
          </>
        ),
      },
      {
        key: 'status',
        label: 'STATUS',
        sortValue: (task) => (task.readyToWork ? 0 : 1),
        render: (task) =>
          task.readyToWork ? (
            <span className="my-station-ready-badge">Gotowe do pracy</span>
          ) : (
            <span className="my-station-waiting-badge">Czeka na poprzednie</span>
          ),
      },
      { key: 'notes', label: 'UWAGI', tdClassName: 'my-station-notes', render: (task) => task.order.notes || '—' },
    ],
    [expandedKey, isManager, nextKeys, currentUserId, plan],
  )

  // Kolumny na wierszach sekcyjnych — BEZ sortValue: kolejka jest jedna
  // (gotowe→pilne→data), a klik w nagłówek po cichu ją przestawiał
  const rowColumns = useMemo<DataTableColumn<StationRow>[]>(
    () =>
      columns.map((c) => ({
        key: c.key,
        label: c.label,
        tdClassName: typeof c.tdClassName === 'string' ? c.tdClassName : undefined,
        render: (r: StationRow, i: number) => (r.kind === 'task' ? c.render(r.task, i) : null),
      })),
    [columns],
  )

  return (
    <div className="my-station-view">
      {currentUserLabel && (
        <div className="station-who-bar" role="status">
          <span>
            Zalogowany: <strong>{currentUserLabel}</strong>
          </span>
          {onSwitchUser && (
            <button type="button" className="btn btn-sm btn-secondary" onClick={onSwitchUser} title="Wyloguje tę osobę i pokaże ekran logowania">
              To nie ja — zmień osobę
            </button>
          )}
        </div>
      )}
      <div className="my-station-meta">
        <input
          type="search"
          className="search-input my-station-search"
          placeholder="Szukaj: nr zlecenia, firma, model…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Szukaj zadania"
        />
        <div>
          Do zrobienia: <strong>{tasks.length}</strong>
        </div>
        <div>
          Gotowe do pracy: <strong>{readyCount}</strong>
        </div>
        <div>
          Czeka: <strong>{waitingCount}</strong>
        </div>
        {(hiddenCount > 0 || showWaiting) && waitingCount > 0 && (
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={toggleShowWaiting}
            title="Zadania czekające na wcześniejszy etap"
          >
            {showWaiting ? 'Ukryj czekające' : `⏳ Pokaż czekające (${hiddenCount})`}
          </button>
        )}
      </div>

      {lastDone && (
        <div className="station-undo-bar" role="status">
          <span>
            Oznaczono: <strong>{lastDone.task.stageHeader}</strong>
            {lastDone.task.isComplaint ? ' reklamacji ' : ' zlecenia '}
            <strong>{lastDone.task.isComplaint ? lastDone.task.complaintNumber : lastDone.task.order.order_number}</strong>
            {lastDone.initials ? ` (${lastDone.initials})` : ''}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            disabled={undoing}
            onClick={() => {
              const run = async () => {
                setUndoing(true)
                try {
                  if (await onStageUndo(lastDone.task)) setLastDone(null)
                } finally {
                  setUndoing(false)
                }
              }
              void run()
            }}
          >
            {undoing ? 'Cofam…' : 'Cofnij'}
          </button>
        </div>
      )}

      {groups.length > 1 && (
        <div className="station-stage-chips">
          <button
            type="button"
            className={`station-stage-chip ${activeFilter === 'all' ? 'station-stage-chip--active' : ''}`}
            onClick={() => setStageFilterPersist('all')}
          >
            Wszystkie ({shownTasks.length})
          </button>
          {groups.map((g) => (
            <button
              key={g.key}
              type="button"
              className={`station-stage-chip ${activeFilter === g.key ? 'station-stage-chip--active' : ''}`}
              onClick={() => setStageFilterPersist(g.key)}
            >
              {g.label} ({g.tasks.length})
            </button>
          ))}
        </div>
      )}

      {nastepne && !search.trim() && (() => {
        const t = nastepne
        const p = t.alu ? null : getOrderProblem(t.order)
        const notes = String(t.order.notes ?? '').trim()
        // U32/U95: najważniejsze pola etapu od razu na karcie (reklamacja: co poprawić — na górze)
        const pola = (t.alu
          ? aluDetailFields(t.alu.position, t.order, t.stageKey)
          : [...(t.isComplaint ? complaintFixFields(t.order) : []), ...fieldsForStage(t.order, t.category, t.actualStageKey)]
        ).filter((f) => f.label !== 'Uwagi')
        const wiecej = nastepneWiecej === taskKey(t)
        const polaWidoczne = wiecej ? pola : pola.slice(0, NASTEPNE_POLA)
        return (
          <article className="station-next-card" aria-label="Następne zadanie">
            <div className="station-next-card__top">
              <span className="station-next-card__badge">NASTĘPNE</span>
              <b className="station-next-card__nr">{t.isComplaint ? t.complaintNumber : t.order.order_number}</b>
              {pozycjaWPlanie(t, plan) != null && plan && (
                <span className="plan-chip">PLAN {pozycjaWPlanie(t, plan)} / {plan.razem}</span>
              )}
              {zadaniePilne(t, plan) && <span className="station-next-card__pilne">PILNE</span>}
              {t.isComplaint && <span className="station-next-card__rekl">REKLAMACJA · zlecenie {t.order.order_number}</span>}
              <span className="station-next-card__opis">
                {[t.category, t.order.company, String(t.order.client_order_number ?? '').trim() ? `nr klienta: ${String(t.order.client_order_number).trim()}` : '', t.alu ? `poz. ${t.alu.posNo} · ${t.alu.position.description || t.alu.position.system}` : t.order.model]
                  .filter((x) => String(x ?? '').trim())
                  .join(' · ')}
              </span>
            </div>
            <b className="station-next-card__etap">
              {t.stageHeader} · {t.stageTitle}
            </b>
            {notes && (
              <div className="station-next-card__uwagi">
                <b>Uwagi:</b> {notes}
              </div>
            )}
            {pola.length > 0 && (
              <div className="my-station-details station-next-card__pola">
                {polaWidoczne.map((f) => (
                  <div key={f.label} className="my-station-detail-item">
                    <span className="my-station-detail-label">{f.label}</span>
                    <span className="my-station-detail-value">{f.value}</span>
                  </div>
                ))}
                {pola.length > NASTEPNE_POLA && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost station-next-card__wiecej"
                    onClick={() => setNastepneWiecej(wiecej ? null : taskKey(t))}
                  >
                    {wiecej ? 'mniej' : `więcej (${pola.length - NASTEPNE_POLA})`}
                  </button>
                )}
              </div>
            )}
            <div className="station-next-card__akcje">
              <button type="button" className="station-big-btn station-big-btn--done" onClick={() => setConfirmTask(t)}>
                {oznaczLabel(t)}
              </button>
              {onPrintOrder && !t.isComplaint && !t.alu && (
                <button type="button" className="station-big-btn" onClick={() => onPrintOrder(t.order)}>
                  🖨️ Etykieta / DoP
                </button>
              )}
              {onProblemToggle && !t.alu && !p && (
                <button type="button" className="station-big-btn station-big-btn--problem" onClick={() => setProblemTask(t)}>
                  ⚠ Zgłoś problem
                </button>
              )}
            </div>
            {p && (
              <div className="station-next-card__problem" role="status">
                Zgłoszono: {p.reason}
                {p.by ? ` — ${p.by}` : ''} · {problemStatusText(p)}
              </div>
            )}
          </article>
        )
      })()}

      <DataTable
        rows={rows}
        rowKey={(r) => (r.kind === 'header' ? `h-${r.key}` : taskKey(r.task))}
        columns={rowColumns}
        className="my-station-table"
        wrapperClassName="orders-table-wrapper"
        zrodlo={['stanowisko.zadania', 'stanowisko.reklamacje']}
        loading={loading}
        loadingText={<Spinner center label="Ładowanie…" />}
        emptyText={
          hiddenCount > 0 ? (
            <>
              Nic gotowego do pracy (czekające na wcześniejsze etapy: {hiddenCount}).{' '}
              <button type="button" className="btn btn-sm btn-secondary" onClick={toggleShowWaiting}>
                Pokaż czekające
              </button>
            </>
          ) : (
            'Brak zadań dla przypisanych etapów.'
          )
        }
        renderRow={(r) => {
          if (r.kind !== 'header') return undefined
          if (r.sekcja) {
            return (
              <tr className="my-station-group-row">
                <td colSpan={rowColumns.length} className="plan-grupa">
                  <div className="plan-grupa-tresc">
                    <span className="my-station-group-label">{r.label}</span>
                    <span className="my-station-group-counts">
                      gotowe {r.ready} / {r.count}
                    </span>
                    {r.sekcja === 'poza' && !search.trim() && (
                      <button type="button" className="btn btn-sm btn-secondary" onClick={przelaczPoza}>
                        {pokazPoza ? 'Ukryj' : `Pokaż (${r.count})`}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            )
          }
          return (
            <tr className="my-station-group-row">
              <td colSpan={rowColumns.length}>
                <span className="my-station-group-label">{r.label}</span>
                <span className="my-station-group-counts">
                  gotowe {r.ready} / {r.count}
                </span>
              </td>
            </tr>
          )
        }}
        rowClassName={(r) =>
          r.kind === 'task'
            ? `my-station-row ${zadaniePilne(r.task, plan) ? 'orders-table-row--priority' : ''}`
            : undefined
        }
        onRowClick={(r) => {
          if (r.kind !== 'task') return
          const key = taskKey(r.task)
          setExpandedKey(expandedKey === key ? null : key)
        }}
        renderAfterRow={(r) => {
          if (r.kind !== 'task') return null
          const task = r.task
          if (expandedKey !== taskKey(task)) return null
          const details = task.alu
            ? aluDetailFields(task.alu.position, task.order, task.stageKey)
            : [...(task.isComplaint ? complaintFixFields(task.order) : []), ...fieldsForStage(task.order, task.category, task.actualStageKey)]
          return (
            <tr className="my-station-details-row">
              <td colSpan={rowColumns.length}>
                <div className="my-station-details">
                  {details.length === 0 ? (
                    <span className="my-station-details-empty">Brak dodatkowych szczegółów dla tego etapu.</span>
                  ) : (
                    details.map((f) => (
                      <div key={f.label} className="my-station-detail-item">
                        <span className="my-station-detail-label">{f.label}</span>
                        <span className="my-station-detail-value">{f.value}</span>
                      </div>
                    ))
                  )}
                </div>
              </td>
            </tr>
          )
        }}
      />

      {confirmTask && (
        <StageWorkerConfirmDialog
          title="Oznaczyć etap jako zrobiony?"
          message={
            confirmTask.alu
              ? `Zlecenie ${confirmTask.order.order_number}, pozycja ${confirmTask.alu.posNo} (${confirmTask.alu.position.description}) — ${confirmTask.stageTitle}: sztuka ${Math.min(confirmTask.alu.done + 1, confirmTask.alu.quantity)} z ${confirmTask.alu.quantity}`
              : confirmTask.isComplaint
                ? `REKLAMACJA ${confirmTask.complaintNumber ?? ''} (zlecenie ${confirmTask.order.order_number}), etap: ${confirmTask.stageHeader} — ${confirmTask.stageTitle}`
                : `Zamówienie nr ${confirmTask.order.order_number}, etap: ${confirmTask.stageHeader} — ${confirmTask.stageTitle}`
          }
          details={
            confirmTask.alu
              ? undefined
              : [
                  confirmTask.order.company,
                  confirmTask.order.model,
                  [confirmTask.order.width, confirmTask.order.height].filter(Boolean).join('×'),
                  confirmTask.order.quantity ? `${confirmTask.order.quantity} szt.` : '',
                ]
                  .filter((x) => String(x ?? '').trim())
                  .join(' · ')
          }
          facts={
            confirmTask.alu
              ? undefined
              : [
                  [
                    confirmTask.isComplaint
                      ? { label: 'Reklamacja', value: `${confirmTask.complaintNumber ?? ''} (zlecenie ${confirmTask.order.order_number})` }
                      : { label: 'Zlecenie nr', value: String(confirmTask.order.order_number ?? '') },
                    { label: 'Etap', value: `${confirmTask.stageHeader} — ${confirmTask.stageTitle}` },
                  ],
                  [
                    { label: 'Klient', value: String(confirmTask.order.company ?? '') },
                    ...(String(confirmTask.order.client_order_number ?? '').trim()
                      ? [{ label: 'Nr zam. klienta', value: String(confirmTask.order.client_order_number).trim() }]
                      : []),
                    {
                      label: 'Produkt',
                      value: [
                        confirmTask.order.model,
                        [confirmTask.order.width, confirmTask.order.height].filter(Boolean).join('×'),
                        confirmTask.order.quantity ? `${confirmTask.order.quantity} szt.` : '',
                      ]
                        .filter((x) => String(x ?? '').trim())
                        .join(' · '),
                    },
                  ],
                  // 09.12: przy reklamacji w oknie też widać, co było do poprawy
                  ...(confirmTask.isComplaint
                    ? [complaintFixFields(confirmTask.order).map((f) => ({ label: f.label, value: f.value }))].filter((r) => r.length > 0)
                    : []),
                ]
          }
          workers={workersForTask(confirmTask, allWorkerStages, stationProfiles)}
          lastWorkerId={lastWorkerId}
          saving={confirmSaving}
          onConfirm={(worker) => {
            if (confirmSaving) return
            const run = async () => {
              if (!confirmTask) return
              const task = confirmTask
              setConfirmSaving(true)
              try {
                rememberWorker(worker)
                const markInitials = worker?.initials
                const result: StageCompleteResult = task.alu
                  ? (await onAluStageClick(task, markInitials)) ? { status: 'ok' } : { status: 'error' }
                  : task.isComplaint
                    ? await onComplaintStageComplete(task, markInitials)
                    : await onStageComplete(task.order, task.stageKey, task.category, { markInitials })
                setConfirmTask(null)
                if (result.status === 'shortage') {
                  setShortageDialog({ task, shortages: result.shortages, markInitials })
                } else if (etapZapisany(result)) {
                  setLastDone({ task, initials: markInitials })
                }
              } finally {
                setConfirmSaving(false)
              }
            }
            void run()
          }}
          onCancel={() => {
            if (!confirmSaving) setConfirmTask(null)
          }}
        />
      )}

      {problemTask && onProblemToggle && (
        <ProblemDialog
          title={
            problemTask.isComplaint
              ? `reklamacja ${problemTask.complaintNumber ?? ''} · ${problemTask.stageHeader}`
              : `zlecenie ${problemTask.order.order_number} · ${problemTask.stageHeader}`
          }
          onCancel={() => setProblemTask(null)}
          onPick={(reason) => {
            const task = problemTask
            setProblemTask(null)
            void onProblemToggle(task, reason)
          }}
        />
      )}

      <DamageReportModal
        open={damageTask !== null}
        onClose={() => setDamageTask(null)}
        pushToast={pushToast}
        orderId={damageTask?.order.id ?? null}
        orderNumber={String(damageTask?.order.order_number ?? '') || null}
        stageKey={damageTask ? damageTask.actualStageKey : null}
        stageLabel={damageTask ? `${damageTask.stageHeader} — ${damageTask.stageTitle}` : null}
      />

      {shortageDialog && (
        <StockShortageDialog
          stageHeader={shortageDialog.task.stageHeader}
          stageTitle={shortageDialog.task.stageTitle}
          orderNumber={String(shortageDialog.task.order.order_number ?? '')}
          shortages={shortageDialog.shortages}
          isManager={isManager}
          onForce={() => {
            const run = async () => {
              if (!shortageDialog) return
              const { task, markInitials } = shortageDialog
              const res = await onStageComplete(task.order, task.stageKey, task.category, { force: true, markInitials })
              setShortageDialog(null)
              if (etapZapisany(res)) setLastDone({ task, initials: markInitials })
            }
            void run()
          }}
          onCancel={() => setShortageDialog(null)}
        />
      )}
    </div>
  )
}

/** karta NASTĘPNE: tyle pól widać bez „więcej” */
const NASTEPNE_POLA = 6

/** Tekst zielonego przycisku — mówi, KTÓRY etap oznacza (#89) */
const oznaczLabel = (task: MyTask): string =>
  task.alu
    ? `✓ Sztuka ${Math.min(task.alu.done + 1, task.alu.quantity)}/${task.alu.quantity}`
    : `✓ Oznacz ${task.stageHeader} jako zrobione`

// Prefiks dla reklamacji — mają własną numerację id i mogłyby kolidować z zamówieniami
const taskKey = (task: MyTask) =>
  task.alu ? aluTaskKey(task) :
  `${task.isComplaint ? 'r' : ''}${task.order.id ?? task.order.order_number}-${task.stageKey}`
