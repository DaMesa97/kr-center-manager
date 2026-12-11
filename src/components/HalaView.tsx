import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, ChevronDown, Hourglass, Pause, X } from 'lucide-react'
import { supabase } from '../supabaseClient'
import type { Order, ToastVariant, WorkerStage } from '../types'
import { fetchStationOrders } from '../lib/stationFetch'
import { buildTasks, defsForCategory, missingPrereqs, workersForStage, type MyTask } from '../lib/stationLogic'
import {
  HALA_KATEGORIE,
  etapyKategorii,
  kafleHali,
  kluczZadania,
  osobyDoObsady,
  wiekTekst,
  wszystkieEtapyJakoPrzypisania,
  zadaniaEtapu,
  zadaniaZProblemem,
} from '../lib/hala'
import { getOrderProblem, problemStatusText } from '../lib/orderProblem'
import { ackStationProblem, clearStationProblem, zapytajCoZrobiono, type ProblemTarget } from '../lib/stationProblemRpc'
import { isExtraCancelled } from '../lib/orderCancelled'
import { holdValue } from '../lib/stageSpecial'
import { ustawWartoscEtapu } from '../lib/etapZapis'
import { stationUndoMessage, undoStationTask } from '../lib/stationUndo'
import { appPrompt } from '../lib/appDialogs'
import { isReleaseDateEmpty, isRushOrderSequence, parseProductionStages } from '../utils'
import { etapZapisany, type StageCompleteResult, type StockReleaseRow } from '../hooks/useMyStation'
import StockShortageDialog from './StockShortageDialog'
import { HALA_STARE_DNI, odfiltrujStare } from '../lib/halaStare'
import Spinner from './Spinner'

type Profil = { id: string; initials: string | null; full_name: string | null; role: string | null }

type Props = {
  currentUser: { id: string; initials?: string | null } | null
  /** kategorie, które ten kierownik widzi (KD — tylko swoje) */
  kategorie: string[]
  /** przypisywanie ludzi do etapów (KP, admin, KD) */
  canAssign: boolean
  onStageComplete: (
    order: Order,
    stageKey: string,
    category: string,
    opts?: { force?: boolean; markInitials?: string; zrodlo?: string },
  ) => Promise<StageCompleteResult>
  onOpenOrder: (orderId: number) => void
  /** 11.12 (Paczka 3): problem przy reklamacji → podzakładka Reklamacje kategorii */
  onOpenComplaint?: (kategoria: string, complaintId: number, orderId: number | null) => void
  pushToast: (msg: string, variant: ToastVariant) => void
  /** 11.12 (U22/U89): licznik z App — zmiana = akcja na karcie zlecenia, wczytaj kolejki po cichu */
  odswiez?: number
  /** 11.12 (U22/U89): po akcji tutaj (odhacz za…, cofnij, wstrzymaj, problem) — karta tego zlecenia odświeża wiersz */
  onPoZmianie?: (orderId: number) => void
}

type Zakladka = 'kolejki' | 'obsada'
const KLUCZ_KAT = 'hala:kategoria'
const KLUCZ_STARE = 'hala:pokaz-stare'
const UNDO_MS = 5 * 60_000

const taskKey = kluczZadania

/** Reklamacja z problemem z hali (osobna lista nad kafelkami — reklamacje nie są w kolejkach Hali) */
type ReklamacjaZProblemem = {
  id: number
  complaint_number: string | null
  order_number: string | null
  order_id: number | null
  category: string
  release_date: string | null
  extra_fields: Order['extra_fields']
}

/** „E3 · frezowanie otworów w skrzydle”; bez dubla, gdy tytuł = skrót („CNC · CNC”) */
const nazwaKafla = (header: string, title: string): string => {
  const t = title.replace(/^ETAP [\d.]+ - /, '').trim()
  return !t || t.toLowerCase() === header.toLowerCase() ? header : `${header} · ${t}`
}

/**
 * Hala — kolejki i obsada (audyt UX etap 4, #13). Kierownik widzi wszystkie etapy
 * kategorii naraz, odhacza za pracownika (wybór osoby), wstrzymuje jednym kliknięciem,
 * przyjmuje problemy z hali i przypisuje ludzi do etapów w jednej tabeli.
 */
export default function HalaView({ currentUser, kategorie, canAssign, onStageComplete, onOpenOrder, onOpenComplaint, pushToast, odswiez = 0, onPoZmianie }: Props) {
  const dostepne = useMemo(() => HALA_KATEGORIE.filter((k) => kategorie.includes(k)), [kategorie])
  const [zakladka, setZakladka] = useState<Zakladka>('kolejki')
  const [kat, setKat] = useState<string>(() => {
    try {
      return localStorage.getItem(KLUCZ_KAT) ?? 'STA'
    } catch {
      return 'STA'
    }
  })
  const katAktywna = dostepne.includes(kat as (typeof HALA_KATEGORIE)[number]) ? kat : (dostepne[0] ?? '')
  const wybierzKat = (k: string) => {
    setKat(k)
    setEtap(null)
    try {
      localStorage.setItem(KLUCZ_KAT, k)
    } catch {
      /* ignore */
    }
  }

  const [orders, setOrders] = useState<Order[]>([])
  const [reklamacje, setReklamacje] = useState<ReklamacjaZProblemem[]>([])
  const [przypisania, setPrzypisania] = useState<WorkerStage[]>([])
  const [profile, setProfile] = useState<Profil[]>([])
  const [loading, setLoading] = useState(false)
  const [blad, setBlad] = useState<string | null>(null)
  const [stanZ, setStanZ] = useState<Date | null>(null)
  const nrLadowania = useRef(0)

  const wczytaj = useCallback(
    async (cicho = false) => {
      if (!katAktywna) return
      const nr = ++nrLadowania.current
      if (!cicho) setLoading(true)
      const [zl, ws, pr, rk] = await Promise.all([
        fetchStationOrders([katAktywna]),
        supabase.from('worker_stages').select('*'),
        supabase.from('profiles').select('id, initials, full_name, role'),
        // 11.12 (Paczka 3, T3): problemy z hali przy reklamacjach tej kategorii
        supabase
          .from('complaints')
          .select('id, complaint_number, order_number, order_id, category, release_date, extra_fields')
          .eq('category', katAktywna)
          .not('extra_fields->problem->>reason', 'is', null)
          .limit(200),
      ])
      if (nr !== nrLadowania.current) return
      const err = zl.error?.message ?? ws.error?.message ?? pr.error?.message ?? null
      setBlad(err)
      if (!zl.error) setOrders(zl.data)
      if (!ws.error) setPrzypisania((ws.data ?? []) as WorkerStage[])
      if (!pr.error) setProfile((pr.data ?? []) as Profil[])
      if (!rk.error) {
        setReklamacje(
          ((rk.data ?? []) as ReklamacjaZProblemem[]).filter(
            (c) => isReleaseDateEmpty(c.release_date) && !isExtraCancelled(c.extra_fields) && getOrderProblem(c) != null,
          ),
        )
      }
      setStanZ(new Date())
      setLoading(false)
    },
    [katAktywna],
  )

  useEffect(() => {
    void wczytaj()
    // co minutę po cichu — hala zmienia się cały dzień
    const t = setInterval(() => void wczytaj(true), 60_000)
    return () => clearInterval(t)
  }, [wczytaj])

  // akcja na karcie zlecenia (App podbija licznik) → po cichu wczytaj jeszcze raz
  const odswiezPoprzednie = useRef(odswiez)
  useEffect(() => {
    if (odswiezPoprzednie.current === odswiez) return
    odswiezPoprzednie.current = odswiez
    void wczytaj(true)
  }, [odswiez, wczytaj])

  // 12.12: stare zlecenia bez żadnego etapu (dane z Excela) domyślnie schowane — przełącznik zapamiętuje komputer
  const [pokazStare, setPokazStareStan] = useState<boolean>(() => {
    try {
      return localStorage.getItem(KLUCZ_STARE) === '1'
    } catch {
      return false
    }
  })
  const setPokazStare = (v: boolean) => {
    setPokazStareStan(v)
    try {
      localStorage.setItem(KLUCZ_STARE, v ? '1' : '0')
    } catch {
      /* ignore */
    }
  }
  const { widoczne: zleceniaHali, stare: ileStarych } = useMemo(
    () => odfiltrujStare(orders, pokazStare, stanZ ?? new Date()),
    [orders, pokazStare, stanZ],
  )
  const tasks = useMemo(
    () => (katAktywna ? buildTasks(zleceniaHali, wszystkieEtapyJakoPrzypisania(katAktywna)) : []),
    [zleceniaHali, katAktywna],
  )
  const kafle = useMemo(() => kafleHali(katAktywna, tasks, przypisania, profile), [katAktywna, tasks, przypisania, profile])

  const [etap, setEtap] = useState<string | null>(null)
  // domyślnie etap z największą liczbą gotowych
  const etapAktywny = useMemo(() => {
    if (etap && kafle.some((k) => k.stageKey === etap)) return etap
    const best = [...kafle].sort((a, b) => b.gotowe - a.gotowe || b.problem - a.problem)[0]
    return best?.stageKey ?? null
  }, [etap, kafle])
  const kafelAktywny = kafle.find((k) => k.stageKey === etapAktywny) ?? null

  const [pokazCzekajace, setPokazCzekajace] = useState(false)
  const lista = useMemo(
    () => (etapAktywny ? zadaniaEtapu(tasks, katAktywna, etapAktywny) : []),
    [tasks, katAktywna, etapAktywny],
  )
  // 11.12 (Paczka 3, U21/U88): problem tylko na pierwszym niezrobionym etapie zlecenia; taki wiersz zawsze widać
  const zProblemem = useMemo(() => zadaniaZProblemem(katAktywna, tasks), [katAktywna, tasks])
  const zawszeWidoczne = (t: MyTask) => t.readyToWork || t.holdReason != null || zProblemem.has(taskKey(t))
  const czekajace = lista.filter((t) => !zawszeWidoczne(t)).length
  const widoczne = pokazCzekajace ? lista : lista.filter(zawszeWidoczne)

  const [otwarte, setOtwarte] = useState<string | null>(null)
  const [zapis, setZapis] = useState<string | null>(null)
  const [ostatnie, setOstatnie] = useState<{ task: MyTask; kto: string } | null>(null)
  useEffect(() => {
    if (!ostatnie) return
    const t = setTimeout(() => setOstatnie(null), UNDO_MS)
    return () => clearTimeout(t)
  }, [ostatnie])
  const [braki, setBraki] = useState<{ task: MyTask; kto: string; rows: StockReleaseRow[] } | null>(null)

  const mojeInicjaly = String(currentUser?.initials ?? '').trim()

  const odhacz = async (task: MyTask, kto: string, force = false) => {
    setZapis(taskKey(task))
    try {
      const res = await onStageComplete(task.order, task.stageKey, task.category, { markInitials: kto, force, zrodlo: 'komputer: hala' })
      setOtwarte(null)
      if (res.status === 'shortage') {
        setBraki({ task, kto, rows: res.shortages })
        return
      }
      if (etapZapisany(res)) setOstatnie({ task, kto })
      await wczytaj(true)
      if (task.order.id != null) onPoZmianie?.(task.order.id)
    } finally {
      setZapis(null)
    }
  }

  // zwiad 11.12: dwuklik „Cofnij” wysyłał revert dwa razy
  const [cofanie, setCofanie] = useState(false)
  const cofnij = async () => {
    if (!ostatnie || cofanie) return
    setCofanie(true)
    const res = await undoStationTask(ostatnie.task).finally(() => setCofanie(false))
    if (!res.ok) {
      pushToast(`Nie cofnięto etapu: ${res.error}`, 'error')
      return
    }
    pushToast(stationUndoMessage(res, false), res.mirrorError ? 'error' : 'success')
    const cofnieteId = ostatnie.task.order.id
    setOstatnie(null)
    await wczytaj(true)
    if (cofnieteId != null) onPoZmianie?.(cofnieteId)
  }

  const ustawWstrzymanie = async (task: MyTask, wartosc: string) => {
    const id = task.order.id
    if (id == null) return
    setZapis(taskKey(task))
    try {
      const { error, mirrorError } = await ustawWartoscEtapu(task.order, task.actualStageKey, wartosc)
      if (error) {
        pushToast(`Nie zapisano: ${error}`, 'error')
        return
      }
      if (mirrorError) pushToast(`Zlecenie powiązane nie zostało zsynchronizowane: ${mirrorError}`, 'error')
      pushToast(
        wartosc
          ? `Wstrzymano ${task.stageHeader} w zleceniu ${task.order.order_number} — hala zobaczy powód`
          : `Zdjęto wstrzymanie ${task.stageHeader} w zleceniu ${task.order.order_number}`,
        'success',
      )
      await wczytaj(true)
      onPoZmianie?.(id)
    } finally {
      setZapis(null)
    }
  }

  const wstrzymaj = async (task: MyTask) => {
    const powod = await appPrompt('Powód wstrzymania — zobaczy go hala przy zleceniu (można zostawić puste):', {
      title: `Wstrzymaj ${task.stageHeader} w zleceniu ${task.order.order_number}`,
      confirmLabel: 'Wstrzymaj',
    })
    if (powod === null) return
    await ustawWstrzymanie(task, holdValue(powod))
  }

  // „Przyjąłem” / „Załatwione” — zlecenie z kolejki albo reklamacja z listy nad kafelkami
  const problemAkcja = async (cel: ProblemTarget, id: number, nr: string, klucz: string, powod: string, co: 'ack' | 'clear') => {
    let coZrobiono: string | undefined
    if (co === 'clear') {
      // 11.12 (Paczka 3, U26/U89/U112): „Co zrobiono” — do historii problemu i powiadomienia zgłaszającego
      const odp = await zapytajCoZrobiono(nr, powod)
      if (odp === null) return
      coZrobiono = odp
    }
    setZapis(klucz)
    try {
      const { error } = co === 'ack' ? await ackStationProblem(cel, id) : await clearStationProblem(cel, id, coZrobiono)
      if (error) {
        pushToast(`Nie zapisano: ${error}`, 'error')
        return
      }
      pushToast(
        co === 'ack' ? 'Przyjęto problem — zgłaszający to zobaczy' : 'Problem zdjęty — zgłaszający dostał powiadomienie',
        'success',
      )
      await wczytaj(true)
      if (cel === 'order') onPoZmianie?.(id)
    } finally {
      setZapis(null)
    }
  }
  const problemZlecenia = (task: MyTask, co: 'ack' | 'clear') => {
    if (task.order.id == null) return
    void problemAkcja('order', task.order.id, `zlecenie ${task.order.order_number ?? ''}`, taskKey(task), getOrderProblem(task.order)?.reason ?? 'problem', co)
  }

  // ── Obsada ─────────────────────────────────────────────────────────
  const osoby = useMemo(() => osobyDoObsady(profile, przypisania), [profile, przypisania])
  const etapy = useMemo(() => etapyKategorii(katAktywna), [katAktywna])
  const [obsadaZapis, setObsadaZapis] = useState<string | null>(null)
  const [szukajOsoby, setSzukajOsoby] = useState('')
  const osobyWidoczne = osoby.filter((o) =>
    `${o.fullName} ${o.initials}`.toLowerCase().includes(szukajOsoby.trim().toLowerCase()),
  )
  const bezInicjalow = osoby.filter((o) => !o.initials).length

  const przelaczObsade = async (osoba: { id: string; initials: string; fullName: string }, stageKey: string, header: string, ma: boolean) => {
    const k = `${osoba.id}|${stageKey}`
    setObsadaZapis(k)
    try {
      const { error } = ma
        ? await supabase.from('worker_stages').delete().eq('worker_id', osoba.id).eq('category', katAktywna).eq('stage_key', stageKey)
        : await supabase.from('worker_stages').insert({ worker_id: osoba.id, category: katAktywna, stage_key: stageKey })
      if (error) {
        pushToast(`Nie zapisano obsady: ${error.message}`, 'error')
        return
      }
      const kto = osoba.initials || osoba.fullName
      pushToast(ma ? `${kto} nie ma już ${katAktywna} ${header}` : `${kto} dostał(a) ${katAktywna} ${header}`, 'success')
      const { data } = await supabase.from('worker_stages').select('*')
      if (data) setPrzypisania(data as WorkerStage[])
    } finally {
      setObsadaZapis(null)
    }
  }

  if (dostepne.length === 0) {
    return <div className="hala-view hala-pusto">Nie masz przypisanych kategorii z etapami produkcji.</div>
  }

  return (
    <div className="hala-view">
      <div className="hala-gora">
        <div role="tablist" aria-label="Hala — widok" className="hala-zakladki">
          {(
            [
              ['kolejki', 'Kolejki'],
              ['obsada', 'Obsada stanowisk'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={zakladka === id}
              className={`hala-zakladka ${zakladka === id ? 'hala-zakladka--on' : ''}`}
              onClick={() => setZakladka(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="hala-kategorie" role="group" aria-label="Kategoria">
          {dostepne.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={k === katAktywna}
              className={`hala-chip ${k === katAktywna ? 'hala-chip--on' : ''}`}
              onClick={() => wybierzKat(k)}
            >
              {k}
            </button>
          ))}
        </div>
        <span className="hala-stan">
          {ileStarych > 0 && !pokazStare ? (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              title={`Zlecenia zamówione ponad ${HALA_STARE_DNI} dni temu, w których nie odhaczono żadnego etapu (bez problemu i wstrzymania)`}
              onClick={() => setPokazStare(true)}
            >
              Ukryto stare: {ileStarych} · Pokaż
            </button>
          ) : ileStarych > 0 ? (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPokazStare(false)}>
              Schowaj stare ({ileStarych})
            </button>
          ) : null}
          {stanZ ? `Stan z ${stanZ.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}` : ''}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => void wczytaj()} disabled={loading}>
            Odśwież
          </button>
        </span>
      </div>

      {blad && (
        <div className="hala-blad" role="alert">
          Nie udało się wczytać hali: {blad}{' '}
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => void wczytaj()}>
            Spróbuj ponownie
          </button>
        </div>
      )}

      {ostatnie && (
        <div className="station-undo-bar" role="status">
          <span>
            Zapisano <strong>{ostatnie.task.order.order_number}</strong> · {ostatnie.task.stageHeader} · <strong>{ostatnie.kto}</strong>
          </span>
          <button type="button" className="btn btn-sm btn-secondary" disabled={cofanie} onClick={() => void cofnij()}>
            {cofanie ? 'Cofam…' : 'Cofnij'}
          </button>
        </div>
      )}

      {loading && orders.length === 0 ? (
        <Spinner center label="Wczytuję halę…" />
      ) : zakladka === 'kolejki' ? (
        <>
          {reklamacje.length > 0 && (
            <section className="hala-lista hala-reklamacje" aria-label="Problemy z hali przy reklamacjach">
              <div className="hala-lista-naglowek">
                <b>
                  {katAktywna} · reklamacje z problemem ({reklamacje.length})
                </b>
              </div>
              {reklamacje.map((c) => {
                const p = getOrderProblem(c)
                if (!p) return null
                const klucz = `rp${c.id}`
                const zajety = zapis === klucz
                return (
                  <div key={c.id} className="hala-wiersz hala-wiersz--problem">
                    <div className="hala-wiersz-opis">
                      <button
                        type="button"
                        className="hala-nr"
                        title="Otwórz reklamację"
                        onClick={() => onOpenComplaint?.(c.category, c.id, c.order_id)}
                        disabled={!onOpenComplaint}
                      >
                        {c.complaint_number ?? c.id}
                      </button>
                      {c.order_number && <span className="hala-wiersz-tekst">zlecenie {c.order_number}</span>}
                      <span className="hala-stan-tekst hala-stan-tekst--problem">
                        <AlertTriangle size={14} aria-hidden="true" /> {p.reason}
                        {p.by ? ` — ${p.by}` : ''} · {problemStatusText(p)}
                      </span>
                    </div>
                    <div className="hala-wiersz-akcje">
                      {!p.seenAt && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={zajety}
                          onClick={() => void problemAkcja('complaint', c.id, `reklamacja ${c.complaint_number ?? ''}`, klucz, p.reason, 'ack')}
                        >
                          Przyjąłem
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        disabled={zajety}
                        onClick={() => void problemAkcja('complaint', c.id, `reklamacja ${c.complaint_number ?? ''}`, klucz, p.reason, 'clear')}
                      >
                        Załatwione
                      </button>
                    </div>
                  </div>
                )
              })}
            </section>
          )}

          <div className="hala-kafle">
            {kafle.map((k) => (
              <button
                key={k.stageKey}
                type="button"
                className={`hala-kafel ${k.stageKey === etapAktywny ? 'hala-kafel--on' : ''}`}
                aria-pressed={k.stageKey === etapAktywny}
                onClick={() => {
                  setEtap(k.stageKey)
                  setOtwarte(null)
                }}
              >
                <b>{nazwaKafla(k.header, k.title)}</b>
                <span className="hala-kafel-liczby">
                  <span className="hala-pill hala-pill--gotowe">Gotowe {k.gotowe}</span>
                  <span className="hala-pill">Czeka {k.czeka}</span>
                  {k.wstrzymane > 0 && <span className="hala-pill hala-pill--stop">Wstrzymane {k.wstrzymane}</span>}
                  {k.problem > 0 && <span className="hala-pill hala-pill--stop">Problem {k.problem}</span>}
                </span>
                <span className={`hala-kafel-obsada ${k.obsada.length === 0 && k.gotowe > 0 ? 'hala-kafel-obsada--brak' : ''}`}>
                  obsada: {k.obsada.length ? k.obsada.join(', ') : 'nikt'} · najstarsze: {wiekTekst(k.najstarszeDni)}
                </span>
              </button>
            ))}
          </div>

          {kafelAktywny && (
            <section className="hala-lista">
              <div className="hala-lista-naglowek">
                <b>
                  {katAktywna} · {kafelAktywny.header} — gotowe do pracy, wstrzymane i z problemem
                </b>
                {czekajace > 0 && (
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => setPokazCzekajace((v) => !v)}>
                    {pokazCzekajace ? 'Ukryj czekające' : `Pokaż czekające (${czekajace})`}
                  </button>
                )}
              </div>
              {widoczne.length === 0 ? (
                <div className="hala-pusto">
                  Na tym etapie nie ma nic gotowego ani wstrzymanego{czekajace > 0 ? ` (czeka na wcześniejsze etapy: ${czekajace})` : ''}.
                </div>
              ) : (
                widoczne.map((t) => {
                  const k = taskKey(t)
                  const p = getOrderProblem(t.order)
                  const ludzie = workersForStage(t.category, [t.stageKey, t.actualStageKey], przypisania, profile)
                  const zajety = zapis === k
                  const czekaNa =
                    !t.readyToWork && t.holdReason == null
                      ? missingPrereqs(
                          t.category,
                          t.actualStageKey,
                          parseProductionStages(t.order.production_stages, t.category),
                          defsForCategory(t.order, t.category), // Titan w Bastionie: etapy tit_*
                        )
                      : []
                  return (
                    <div key={k} className={`hala-wiersz ${p ? 'hala-wiersz--problem' : ''}`}>
                      <div className="hala-wiersz-opis">
                        <button type="button" className="hala-nr" onClick={() => t.order.id != null && onOpenOrder(t.order.id)} title="Otwórz kartę zlecenia">
                          {t.order.order_number}
                        </button>
                        {isRushOrderSequence(t.order.sequence) && <span className="hala-pill hala-pill--pilne">PILNE</span>}
                        <span className="hala-wiersz-tekst">
                          {[t.order.company, String(t.order.client_order_number ?? '').trim() ? `nr klienta: ${String(t.order.client_order_number).trim()}` : '', t.order.model, t.order.quantity ? `${t.order.quantity} szt.` : ''].filter((x) => String(x ?? '').trim()).join(' · ')}
                        </span>
                        {t.holdReason != null && (
                          <span className="hala-stan-tekst hala-stan-tekst--stop"><Pause size={14} aria-hidden="true" /> Wstrzymane{t.holdReason ? `: ${t.holdReason}` : ''}</span>
                        )}
                        {czekaNa.length > 0 && <span className="hala-stan-tekst"><Hourglass size={14} aria-hidden="true" /> Czeka na {czekaNa.join(' i ')}</span>}
                        {p && (
                          <span className="hala-stan-tekst hala-stan-tekst--problem">
                            <AlertTriangle size={14} aria-hidden="true" /> {p.reason}
                            {p.by ? ` — ${p.by}` : ''} · {problemStatusText(p)}
                          </span>
                        )}
                      </div>
                      <div className="hala-wiersz-akcje">
                        {t.readyToWork &&
                          (otwarte === k ? (
                            <span className="hala-kto" role="group" aria-label="Kto zrobił?">
                              <span className="hala-kto-pytanie">Kto zrobił?</span>
                              {ludzie.map((w) => (
                                <button key={w.id} type="button" className="btn btn-sm btn-secondary" disabled={zajety} title={w.fullName} onClick={() => void odhacz(t, w.initials)}>
                                  {w.initials}
                                </button>
                              ))}
                              {mojeInicjaly && !ludzie.some((w) => w.initials === mojeInicjaly) && (
                                <button type="button" className="btn btn-sm btn-secondary" disabled={zajety} onClick={() => void odhacz(t, mojeInicjaly)}>
                                  Ja ({mojeInicjaly})
                                </button>
                              )}
                              <button type="button" className="btn btn-sm btn-ghost" aria-label="Zamknij" onClick={() => setOtwarte(null)}>
                                <X size={16} />
                              </button>
                            </span>
                          ) : (
                            <button type="button" className="btn btn-sm btn-primary" disabled={zajety} onClick={() => setOtwarte(k)}>
                              <Check size={16} aria-hidden="true" /> Zrobione za… <ChevronDown size={14} aria-hidden="true" />
                            </button>
                          ))}
                        {t.holdReason != null ? (
                          <button type="button" className="btn btn-sm btn-secondary" disabled={zajety} onClick={() => void ustawWstrzymanie(t, '')}>
                            Zdejmij wstrzymanie
                          </button>
                        ) : (
                          <button type="button" className="btn btn-sm hala-btn-stop" disabled={zajety} onClick={() => void wstrzymaj(t)}>
                            Wstrzymaj
                          </button>
                        )}
                        {p && !p.seenAt && (
                          <button type="button" className="btn btn-sm btn-primary" disabled={zajety} onClick={() => problemZlecenia(t, 'ack')}>
                            Przyjąłem
                          </button>
                        )}
                        {p && (
                          <button type="button" className="btn btn-sm btn-secondary" disabled={zajety} onClick={() => problemZlecenia(t, 'clear')}>
                            Załatwione
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </section>
          )}
        </>
      ) : (
        <section className="hala-obsada">
          <div className="hala-obsada-gora">
            <input
              type="search"
              className="search-input"
              placeholder="Szukaj osoby"
              aria-label="Szukaj osoby"
              value={szukajOsoby}
              onChange={(e) => setSzukajOsoby(e.target.value)}
            />
            <span>Kategoria: {katAktywna}</span>
            {bezInicjalow > 0 && (
              <span className="hala-ostrzezenie">
                {bezInicjalow === 1 ? '1 konto bez inicjałów' : `${bezInicjalow} kont bez inicjałów`} — tych osób nie da się wybrać przy odhaczaniu (uzupełnij w Użytkownikach)
              </span>
            )}
            {!canAssign && <span className="hala-ostrzezenie">Podgląd — przypisywać etapy może kierownik produkcji</span>}
          </div>
          <div className="hala-obsada-tabela">
            <table>
              <thead>
                <tr>
                  <th>Pracownik</th>
                  {etapy.map((e) => (
                    <th key={e.stageKey} title={e.title}>
                      {e.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {osobyWidoczne.map((o) => (
                  <tr key={o.id}>
                    <td>
                      {o.fullName || '—'}
                      {o.initials ? ` (${o.initials})` : ' — brak inicjałów'}
                    </td>
                    {etapy.map((e) => {
                      const ma = przypisania.some((p) => p.worker_id === o.id && p.category === katAktywna && p.stage_key === e.stageKey)
                      return (
                        <td key={e.stageKey}>
                          <input
                            type="checkbox"
                            checked={ma}
                            disabled={!canAssign || obsadaZapis != null}
                            aria-label={`${o.fullName || o.initials} — ${katAktywna} ${e.header}`}
                            onChange={() => void przelaczObsade(o, e.stageKey, e.header, ma)}
                          />
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {braki && (
        <StockShortageDialog
          stageHeader={braki.task.stageHeader}
          stageTitle={braki.task.stageTitle}
          orderNumber={String(braki.task.order.order_number ?? '')}
          shortages={braki.rows}
          isManager
          onForce={() => {
            const { task, kto } = braki
            setBraki(null)
            void odhacz(task, kto, true)
          }}
          onCancel={() => setBraki(null)}
        />
      )}
    </div>
  )
}
