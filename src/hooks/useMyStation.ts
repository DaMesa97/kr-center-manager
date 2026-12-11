import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import { mirrorStageKey } from '../lib/stageMirror'
import { markLocalStageWrite } from '../lib/stageWrites'
import { clearStageLocally, stationUndoMessage, undoStationTask } from '../lib/stationUndo'
import { ALL_STATION_CATEGORIES, fetchAluPositionsByOrder, fetchStationOrders } from '../lib/stationFetch'
import { applyAluPositionStages, mergeAluPositionEvent } from '../lib/aluStation'
import { aluSztukaKomunikat } from '../lib/alu'
import { aluDoneSeen, aluMarkErrorText, appPinPrompt, rpcMarkAluStageSigned, rpcUndoAluStage } from '../lib/aluStageRpc'
import { ALU_CATEGORY } from '../constants'
import { releaseErrorText, releaseFailureMessage } from '../lib/stockReleaseFailure'
import { reportStockReleaseFailure } from '../lib/stockReleaseFailureRpc'
import { extraFieldsPoZapisie, parseProductionStages } from '../utils'
import type { AluPosition, AluPositionStages, Complaint, CurrentUser, Order, Profile, WorkerStage } from '../types'
import type { ToastVariant } from '../types'
import {
  mergeStationOrderEvent,
  stationEventNeedsRefetch,
  type MyTask,
} from '../lib/stationLogic'
import { isExtraCancelled } from '../lib/orderCancelled'
import { isStageDone, isStageHold } from '../lib/stageSpecial'
import { oznaczPobranie } from '../lib/bledyPobrania'

type UseMyStationParams = {
  pushToast: (msg: string, variant: ToastVariant) => void
  currentUser: CurrentUser | null
}

export type StockReleaseRow = {
  r_component_id: number
  r_component_name: string
  r_component_code: string
  r_quantity: number
  r_warehouse_code: string
  r_status: 'released' | 'insufficient'
  r_shortage: number
}

export type StageCompleteResult =
  | { status: 'ok' }
  /** 11.12 (Paczka 4, U111): etap zapisany, ale zdjęcie z magazynu nie poszło (wpis w Weryfikacji) */
  | { status: 'ok_magazyn_blad'; blad: string }
  | { status: 'error' }
  /** 12.12: ktoś odhaczył / wstrzymał ten etap w międzyczasie — nic nie zapisano, to nie błąd */
  | { status: 'juz_zrobione'; wartosc: string }
  | { status: 'shortage'; shortages: StockReleaseRow[] }

/** Etap jest zapisany (także gdy magazyn trzeba sprawdzić). */
export function etapZapisany(r: StageCompleteResult): boolean {
  return r.status === 'ok' || r.status === 'ok_magazyn_blad'
}

export function useMyStation({ pushToast, currentUser }: UseMyStationParams) {
  const [myStationOrders, setMyStationOrders] = useState<Order[]>([])
  const [myStationComplaints, setMyStationComplaints] = useState<Complaint[]>([])
  // Aluminium: pozycje otwartych zleceń alu (etapy per pozycja/sztuka) — klucz = order_id
  const [aluPositionsByOrder, setAluPositionsByOrder] = useState<Record<number, AluPosition[]>>({})
  const [myStationLoading, setMyStationLoading] = useState(false)
  const [workerStagesForCurrent, setWorkerStagesForCurrent] = useState<WorkerStage[]>([])
  // Kafelki "kto zrobił": wszystkie przypisania etapów + profile (stanowisko
  // to często jeden komputer i kilka osób — patrz workersForTask)
  const [allWorkerStages, setAllWorkerStages] = useState<WorkerStage[]>([])
  const [stationProfiles, setStationProfiles] = useState<
    Array<{ id: string; initials: string | null; full_name: string | null }>
  >([])
  const [workerStagesModal, setWorkerStagesModal] = useState<{
    open: boolean
    worker: Profile | null
  }>({ open: false, worker: null })

  const fetchMyWorkerStages = useCallback(async () => {
    const currentUserId = currentUser?.id
    if (!currentUserId) return
    const { data, error } = await supabase
      .from('worker_stages')
      .select('*')
      .eq('worker_id', currentUserId)
    if (error) {
      console.error(error)
      return
    }
    setWorkerStagesForCurrent((data ?? []) as WorkerStage[])
  }, [currentUser?.id])

  // Kategorie, z których zalogowany ma zadania — realtime decyduje po nich,
  // czy zmienione zlecenie dotyczy tego stanowiska
  const scopeRef = useRef<Set<string>>(new Set())
  const ordersRef = useRef<Order[]>([])
  useEffect(() => {
    ordersRef.current = myStationOrders
  }, [myStationOrders])
  const userIdRef = useRef(currentUser?.id)
  userIdRef.current = currentUser?.id

  // „Spróbuj ponownie” w tabeli stanowiska (rejestr błędów pobierania) — pełne wczytanie zadań
  const ponowStanowisko = useRef<() => void>(() => {})
  const fetchStationComplaints = useCallback(async () => {
    // Reklamacje jako zadania stanowisk — otwarte (nieanulowane, niezrealizowane)
    const { data, error } = await supabase.from('complaints').select('*').is('release_date', null)
    // 11.12 (TOP 9): błąd wczytania = komunikat w tabeli, nie „Brak zadań”
    oznaczPobranie('stanowisko.reklamacje', error, () => ponowStanowisko.current())
    if (error) {
      console.error('station complaints fetch:', error)
      return
    }
    setMyStationComplaints(
      ((data ?? []) as Complaint[]).filter((c) => {
        const extra = (c as { extra_fields?: Record<string, unknown> | null }).extra_fields
        return !isExtraCancelled(extra)
      }),
    )
  }, [])

  const fetchMyStationOrders = useCallback(async (opts?: { silent?: boolean }) => {
    // silent = ciche odświeżenie (realtime/online) — bez zwijania tabeli spinnerem
    if (!opts?.silent) setMyStationLoading(true)
    const userId = userIdRef.current

    // Przypisania etapów wszystkich pracowników i profile (kafelki "kto zrobił")
    const [allWsRes, profilesRes] = await Promise.all([
      supabase.from('worker_stages').select('*'),
      supabase.from('profiles').select('id, initials, full_name'),
    ])
    if (!profilesRes.error) {
      setStationProfiles(
        (profilesRes.data ?? []) as Array<{ id: string; initials: string | null; full_name: string | null }>,
      )
    }
    // Tylko kategorie, w których zalogowany ma etapy — wcześniej każde
    // stanowisko ciągnęło WSZYSTKIE otwarte zlecenia (~5,8 tys. wierszy)
    // przy każdej zmianie dowolnego zlecenia. null = nie wiadomo (błąd) → wszystko.
    let categories: string[] | null = null
    if (!allWsRes.error) {
      const allWs = (allWsRes.data ?? []) as WorkerStage[]
      setAllWorkerStages(allWs)
      if (userId) {
        const mine = allWs.filter((ws) => ws.worker_id === userId)
        setWorkerStagesForCurrent(mine)
        categories = [...new Set(mine.map((ws) => ws.category))]
      }
    }
    if (!userId) categories = []
    scopeRef.current = new Set(categories ?? ALL_STATION_CATEGORIES)

    const { data: stationOrders, error: fetchError } = await fetchStationOrders(categories)
    oznaczPobranie('stanowisko.zadania', fetchError, () => ponowStanowisko.current())
    if (fetchError) {
      setMyStationLoading(false)
      pushToast(`Błąd: ${fetchError.message}`, 'error')
      return
    }
    setMyStationOrders(stationOrders)
    // Aluminium: etapy żyją na POZYCJACH zlecenia — dociągnij je dla otwartych zleceń alu
    if (scopeRef.current.has(ALU_CATEGORY)) {
      const aluIds = stationOrders.filter((o) => o.category === ALU_CATEGORY && o.id != null).map((o) => o.id as number)
      const { data: byOrder, error: aluError } = await fetchAluPositionsByOrder(aluIds)
      if (aluError) pushToast(`Nie wczytano pozycji aluminium: ${aluError.message}`, 'error')
      setAluPositionsByOrder(byOrder)
    } else {
      setAluPositionsByOrder({})
    }
    await fetchStationComplaints()
    // Spinner schodzi dopiero po KOMPLECIE (zamówienia + reklamacje + kafelki) —
    // wcześniej klik "Zrobione" w oknie race'a widział pustą listę osób
    setMyStationLoading(false)
    // currentUser?.id w deps: po wczytaniu profilu zakładka pobiera się od nowa
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushToast, fetchStationComplaints, currentUser?.id])
  ponowStanowisko.current = () => void fetchMyStationOrders()

  /**
   * Zdarzenie realtime z tabeli orders — scalane lokalnie zamiast pełnego
   * refetchu. Zwraca true, gdy potrzebny jest pełny refetch (nowe zlecenie
   * łączone, którego partnera nie mamy).
   */
  const applyStationOrderEvent = useCallback(
    (eventType: string, row: Partial<Order> | null, oldRow: { id?: number } | null): boolean => {
      const ev = { eventType, row, oldRow }
      const needsFull =
        stationEventNeedsRefetch(ordersRef.current, ev, scopeRef.current) ||
        // nowe zlecenie alu — pozycje trzeba dociągnąć (realtime pozycji
        // ignoruje zlecenia, których nie ma jeszcze w mapie)
        (eventType === 'INSERT' && row?.category === ALU_CATEGORY && scopeRef.current.has(ALU_CATEGORY))
      setMyStationOrders((prev) => mergeStationOrderEvent(prev, ev, scopeRef.current))
      return needsFull
    },
    [],
  )

  const handleStageComplete = useCallback(
    async (
      order: Order,
      stageKey: string,
      category: string,
      /** zrodlo (11.12, Paczka 4): skąd zapis — trafia do zgłoszenia „magazyn do sprawdzenia” */
      opts?: { force?: boolean; markInitials?: string; cicho?: boolean; zrodlo?: string },
    ): Promise<StageCompleteResult> => {
      const actualKey = stageKey.startsWith('titan_') ? stageKey.replace('titan_', '') : stageKey

      // Zwiad 11.12: ten sam etap otwarty na dwóch komputerach — drugi klik nadpisywał inicjały pierwszego
      // (statystyki dla złej osoby) i drugi raz zdejmował z magazynu. Sprawdzamy stan w bazie przed zapisem.
      const { data: swiezy, error: swiezyErr } = await supabase.from('orders').select('production_stages').eq('id', order.id!).maybeSingle()
      if (!swiezyErr && swiezy) {
        const juz = parseProductionStages((swiezy as { production_stages: unknown }).production_stages as Order['production_stages'], category)[actualKey]
        if (isStageDone(juz) || isStageHold(juz)) {
          if (!opts?.cicho)
            pushToast(
              isStageHold(juz) ? 'Ten etap ktoś właśnie wstrzymał — nie odhaczono' : `Ten etap jest już odhaczony (${juz}) — ktoś zrobił to przed chwilą`,
              'info',
            )
          setMyStationOrders((prev) =>
            prev.map((o) =>
              o.id === order.id ? { ...o, production_stages: { ...parseProductionStages(o.production_stages, category), [actualKey]: String(juz) } } : o,
            ),
          )
          return { status: 'juz_zrobione', wartosc: String(juz) }
        }
      }

      // NAJPIERW fizyczne wydanie z magazynu (WZ) dla rezerwacji tego etapu.
      // Braki → zwracamy listę (UI pokaże dialog z "Wydaj mimo braku").
      // Błąd RPC NIE blokuje oznaczenia — produkcja jest ważniejsza niż magazyn.
      let releasedCount = 0
      let forcedCount = 0
      // D41: błąd zdjęcia → po zapisie etapu wpis do Weryfikacji + „etap zapisany, magazyn do sprawdzenia”
      let releaseFailed: string | null = null
      try {
        const { data, error: relError } = await supabase.rpc('release_stock_for_stage', {
          p_order_id: order.id!,
          p_stage_key: actualKey,
          p_force: opts?.force === true,
        })
        if (relError) {
          console.error('release_stock_for_stage error:', relError)
          releaseFailed = releaseErrorText(relError)
        } else {
          const rows = (data ?? []) as StockReleaseRow[]
          const shortages = rows.filter((r) => r.r_status === 'insufficient')
          if (shortages.length > 0) {
            return { status: 'shortage', shortages }
          }
          releasedCount = rows.filter((r) => r.r_status === 'released').length
          forcedCount = rows.filter((r) => r.r_status === 'released' && r.r_shortage > 0).length
        }
      } catch (err) {
        console.error('release_stock_for_stage error:', err)
        releaseFailed = releaseErrorText(err)
      }

      // Zapisujemy INICJAŁY pracownika (spójnie z resztą apki), nie 'T'.
      // markInitials = osoba wybrana kafelkiem (wspólny komputer stanowiska);
      // bez wyboru — inicjały zalogowanego. RPC dokleja JEDEN klucz po
      // stronie bazy (jsonb ||) — zapis całego obiektu kasował etapy innych.
      const mark = (opts?.markInitials ?? currentUser?.initials ?? '').trim() || 'T'
      markLocalStageWrite(order.id, actualKey)
      const { error } = await supabase.rpc('update_order_stage', {
        p_order_id: order.id!,
        p_stage_key: actualKey,
        p_stage_value: mark,
      })

      if (error) {
        pushToast(`Błąd: ${error.message}`, 'error')
        return { status: 'error' }
      }

      // Mirror u partnera (Disting Plus / Titan) — tabela zamówień robi to samo
      const mirrorKey = mirrorStageKey(order.category, actualKey)
      if (mirrorKey && order.linked_order_id != null) {
        markLocalStageWrite(order.linked_order_id, mirrorKey)
        const { error: mErr } = await supabase.rpc('update_order_stage', {
          p_order_id: order.linked_order_id,
          p_stage_key: mirrorKey,
          p_stage_value: mark,
        })
        if (mErr) pushToast(`Błąd synchronizacji etapu powiązanego: ${mErr.message}`, 'error')
      }

      setMyStationOrders((prev) =>
        prev.map((o) => {
          if (o.id === order.id) {
            const current = parseProductionStages(o.production_stages, category)
            return { ...o, production_stages: { ...current, [actualKey]: mark } }
          }
          if (mirrorKey && o.id === order.linked_order_id) {
            const current = parseProductionStages(o.production_stages, o.category)
            return { ...o, production_stages: { ...current, [mirrorKey]: mark } }
          }
          return o
        }),
      )

      const who = ` · ${mark}`
      if (releaseFailed) {
        const zgloszone = await reportStockReleaseFailure({
          orderId: order.id!,
          kind: 'etap',
          stageKey: actualKey,
          error: releaseFailed,
          source: opts?.zrodlo ?? 'komputer: moje stanowisko',
        })
        // akcja masowa: jedno podsumowanie robi wywołujący (status ok_magazyn_blad)
        if (!opts?.cicho) pushToast(`${order.order_number}${who}: ${releaseFailureMessage(zgloszone, 'etap', releaseFailed)}`, 'error')
        return { status: 'ok_magazyn_blad', blad: releaseFailed }
      } else if (opts?.cicho) {
        // etap 5: odhaczanie wielu zleceń naraz — jedno podsumowanie robi wywołujący
      } else if (forcedCount > 0) {
        pushToast(`Zapisano: ${order.order_number}${who}. Uwaga: ${forcedCount} części brakowało w magazynie — kierownik ma to w historii.`, 'info')
      } else if (releasedCount > 0) {
        pushToast(`Zapisano: ${order.order_number}${who} (z magazynu zeszło ${releasedCount} poz.)`, 'success')
      } else {
        pushToast(`Zapisano: ${order.order_number}${who}`, 'success')
      }
      return { status: 'ok' }
    },
    [pushToast, currentUser?.initials],
  )

  // Oznaczenie etapu REKLAMACJI ze stanowiska: update_complaint_stage (jeden
  // klucz) + mirror pary Disting Plus. Bez magazynu — komponenty napraw
  // rozlicza kierownik (Zniszczenia / ręczne WZ).
  const handleComplaintStageComplete = useCallback(
    async (task: MyTask, markInitials?: string): Promise<StageCompleteResult> => {
      const complaintId = task.complaintId
      if (complaintId == null) return { status: 'error' }
      const mark = (markInitials ?? currentUser?.initials ?? '').trim() || 'T'

      const { error } = await supabase.rpc('update_complaint_stage', {
        p_complaint_id: complaintId,
        p_stage_key: task.actualStageKey,
        p_stage_value: mark,
      })
      if (error) {
        pushToast(`Błąd: ${error.message}`, 'error')
        return { status: 'error' }
      }

      const mirrorKey = mirrorStageKey(task.category, task.actualStageKey)
      if (mirrorKey && task.linkedComplaintId != null) {
        const { error: mErr } = await supabase.rpc('update_complaint_stage', {
          p_complaint_id: task.linkedComplaintId,
          p_stage_key: mirrorKey,
          p_stage_value: mark,
        })
        if (mErr) {
          console.error('complaint mirror stage error:', mErr)
          // runda 6: błąd tylko w konsoli — druga reklamacja pary widziała etap jako niezrobiony
          pushToast(`Etap zapisany, ale para Disting Plus nie jest zsynchronizowana (${mErr.message}) — oznacz go też na drugiej reklamacji`, 'error')
        }
      }

      setMyStationComplaints((prev) =>
        prev.map((c) => {
          if (c.id === complaintId) {
            const cur = parseProductionStages(c.production_stages, task.category)
            return { ...c, production_stages: { ...cur, [task.actualStageKey]: mark } }
          }
          if (mirrorKey && c.id === task.linkedComplaintId) {
            const cur = parseProductionStages(c.production_stages, c.category)
            return { ...c, production_stages: { ...cur, [mirrorKey]: mark } }
          }
          return c
        }),
      )
      pushToast('Etap reklamacji oznaczony jako zrobiony', 'success')
      return { status: 'ok' }
    },
    [pushToast, currentUser?.initials],
  )

  // 09.12 (sesje ról): „⚠ Problem” z Mojego stanowiska. Przy zadaniu z reklamacji flaga
  // trafia na REKLAMACJĘ (wcześniej szła do orders z id reklamacji = inne zlecenie).
  // set_station_problem: security definer, zmienia tylko klucz problem — hala nie ma UPDATE na orders.
  const handleStationProblem = useCallback(
    async (task: MyTask, reason: string | null): Promise<void> => {
      const isComplaint = !!task.isComplaint && task.complaintId != null
      const id = isComplaint ? task.complaintId : task.order.id
      if (id == null) {
        pushToast('Brak identyfikatora pozycji', 'error')
        return
      }
      const label = isComplaint ? `reklamacji ${task.complaintNumber ?? ''}`.trim() : `zlecenia ${task.order.order_number}`
      const problem = reason && reason.trim()
        ? { reason: reason.trim(), at: new Date().toISOString(), by: (currentUser?.initials ?? '').trim() || (currentUser?.full_name ?? '') }
        : null
      const { data: zBazy, error } = await supabase.rpc('set_station_problem', {
        p_target: isComplaint ? 'complaint' : 'order',
        p_id: id,
        p_problem: problem,
      })
      if (error) {
        pushToast(`Nie zapisano flagi problemu: ${error.message}`, 'error')
        return
      }
      if (isComplaint) {
        setMyStationComplaints((prev) =>
          prev.map((c) => (c.id !== id ? c : { ...c, extra_fields: extraFieldsPoZapisie((c as { extra_fields?: unknown }).extra_fields as Order['extra_fields'], zBazy, { problem }) as Complaint['extra_fields'] })),
        )
      } else {
        setMyStationOrders((prev) =>
          prev.map((o) => (o.id !== id ? o : { ...o, extra_fields: extraFieldsPoZapisie(o.extra_fields, zBazy, { problem }) as Order['extra_fields'] })),
        )
      }
      pushToast(problem ? `Zgłoszono problem ${label} — kierownik dostał powiadomienie` : `Zdjęto flagę problemu z ${label}`, 'success')
    },
    [pushToast, currentUser?.initials, currentUser?.full_name],
  )

  // „Cofnij” tuż po pomyłce na stanowisku — wspólna logika z mobile (lib/stationUndo)
  // ── Aluminium: jedno kliknięcie = jedna sztuka (RPC pilnuje przepływu sztukowego) ──
  const applyAluPositionEvent = useCallback(
    (eventType: string, row: Partial<AluPosition> | null, oldRow: { id?: number; order_id?: number } | null) => {
      setAluPositionsByOrder((prev) => mergeAluPositionEvent(prev, eventType, row, oldRow))
    },
    [],
  )

  const handleAluStageClick = useCallback(
    async (task: MyTask, markInitials?: string): Promise<boolean> => {
      const info = task.alu
      if (!info) return false
      const mark = (markInitials ?? currentUser?.initials ?? '').trim() || 'T'
      const livePos = (aluPositionsByOrder[task.order.id ?? -1] ?? []).find((p) => p.id === info.positionId)
      const { data, error } = await rpcMarkAluStageSigned(
        info.positionId,
        task.stageKey,
        mark,
        livePos ? aluDoneSeen(livePos.production_stages, task.stageKey) : info.done,
        appPinPrompt,
      )
      if (error) {
        pushToast(aluMarkErrorText(error), 'error')
        return false
      }
      const stages = (data ?? {}) as AluPositionStages
      setAluPositionsByOrder((prev) => applyAluPositionStages(prev, info.positionId, stages))
      // D51: licznik sztuk z wyniku bazy (jak telefon), nie min(ilość, zrobione + 1)
      pushToast(aluSztukaKomunikat(task.stageHeader, info.posNo, info.quantity, stages, task.stageKey), 'success')
      return true
    },
    [pushToast, currentUser?.initials, aluPositionsByOrder],
  )

  const handleAluStageUndo = useCallback(
    async (task: MyTask): Promise<boolean> => {
      const info = task.alu
      if (!info) return false
      const livePos = (aluPositionsByOrder[task.order.id ?? -1] ?? []).find((p) => p.id === info.positionId)
      const { data, error } = await rpcUndoAluStage(
        info.positionId,
        task.stageKey,
        livePos ? aluDoneSeen(livePos.production_stages, task.stageKey) : null,
      )
      if (error) {
        pushToast(`Nie cofnięto sztuki: ${error.message}`, 'error')
        return false
      }
      setAluPositionsByOrder((prev) => applyAluPositionStages(prev, info.positionId, (data ?? {}) as AluPositionStages))
      pushToast(`Cofnięto sztukę: ${task.stageHeader}, pozycja ${info.posNo}`, 'success')
      return true
    },
    [pushToast, aluPositionsByOrder],
  )

  const handleStageUndo = useCallback(
    async (task: MyTask): Promise<boolean> => {
      if (task.alu) return handleAluStageUndo(task)
      const res = await undoStationTask(task)
      if (!res.ok) {
        pushToast(`Nie cofnięto etapu: ${res.error}`, 'error')
        return false
      }
      const parse = (st: unknown, cat: string | null | undefined) => parseProductionStages(st, cat ?? task.category)
      if (task.isComplaint) {
        setMyStationComplaints((prev) =>
          clearStageLocally(prev, task.complaintId, task.actualStageKey, task.linkedComplaintId, res.mirrorKey, parse),
        )
      } else {
        setMyStationOrders((prev) =>
          clearStageLocally(prev, task.order.id, task.actualStageKey, task.order.linked_order_id, res.mirrorKey, parse),
        )
      }
      pushToast(stationUndoMessage(res, task.isComplaint === true), res.mirrorError ? 'error' : 'success')
      return true
    },
    [pushToast, handleAluStageUndo],
  )

  return {
    handleStageUndo,
    aluPositionsByOrder,
    applyAluPositionEvent,
    handleAluStageClick,
    myStationOrders,
    setMyStationOrders,
    myStationComplaints,
    setMyStationComplaints,
    handleComplaintStageComplete,
    handleStationProblem,
    allWorkerStages,
    stationProfiles,
    myStationLoading,
    setMyStationLoading,
    workerStagesForCurrent,
    setWorkerStagesForCurrent,
    workerStagesModal,
    setWorkerStagesModal,
    fetchMyWorkerStages,
    fetchMyStationOrders,
    fetchStationComplaints,
    applyStationOrderEvent,
    handleStageComplete,
  }
}
