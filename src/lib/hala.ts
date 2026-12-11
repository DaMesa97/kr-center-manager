// Ekran „Hala” dla kierownika (audyt UX etap 4, problem #13 „kierownik nie ma swojej hali”).
// Kolejki etapów jednej kategorii: ile gotowe / czeka / wstrzymane / z problemem,
// kto obsadza etap i jak stare jest najstarsze gotowe zlecenie. Liczone tą samą
// logiką co „Moje stanowisko” (buildTasks) — z „przypisaniem” do WSZYSTKICH etapów.
import {
  BASTION_STAGE_DEFS,
  BASTION_TITAN_STAGE_DEFS,
  STA_DISTING_STAGE_DEFS,
  ST_STAGE_DEFS,
  ST_TITAN_STAGE_DEFS,
} from '../constants'
import type { WorkerStage } from '../types'
import { getOrderProblem } from './orderProblem'
import type { MyTask } from './stationLogic'

export type HalaEtap = {
  /** klucz jak w worker_stages (ST Titan z prefiksem titan_) */
  stageKey: string
  header: string
  title: string
}

/** Kategorie z etapami odhaczanymi na zleceniu (aluminium ma etapy per sztuka — zostaje na stanowisku). */
export const HALA_KATEGORIE = ['STA', 'Disting', 'ST', 'Bastion'] as const
export type HalaKategoria = (typeof HALA_KATEGORIE)[number]

export function etapyKategorii(category: string): HalaEtap[] {
  const z = (defs: Array<{ key: string; header: string; title?: string }>, prefix = '', dopisek = '') =>
    defs.map((d) => ({ stageKey: prefix + d.key, header: d.header + dopisek, title: d.title ?? '' }))
  switch (category) {
    case 'STA':
    case 'Disting':
      return z(STA_DISTING_STAGE_DEFS)
    case 'ST':
      // Titan w ST robi tylko ościeżnicę (E1) — reszta jego etapów jest „nieaktywna w ST”
      return [...z(ST_STAGE_DEFS), ...z(ST_TITAN_STAGE_DEFS.slice(0, 1), 'titan_', ' Titan')]
    case 'Bastion':
      return [...z(BASTION_STAGE_DEFS), ...z(BASTION_TITAN_STAGE_DEFS, '', ' Titan')]
    default:
      return []
  }
}

/** „Przypisanie” kierownika do wszystkich etapów kategorii — wejście dla buildTasks. */
export function wszystkieEtapyJakoPrzypisania(category: string): WorkerStage[] {
  return etapyKategorii(category).map((e, i) => ({
    id: -1 - i,
    worker_id: '',
    category,
    stage_key: e.stageKey,
    created_at: '',
    created_by: null,
  }))
}

export type HalaKafel = HalaEtap & {
  gotowe: number
  czeka: number
  wstrzymane: number
  problem: number
  /** inicjały osób przypisanych do etapu */
  obsada: string[]
  /** wiek najstarszego GOTOWEGO zlecenia w dniach (od daty zlecenia); null = brak gotowych */
  najstarszeDni: number | null
}

const dniOd = (iso: string | null | undefined, teraz: Date): number | null => {
  const s = String(iso ?? '').trim()
  if (!s) return null
  const d = new Date(s.length === 10 ? `${s}T00:00:00` : s)
  if (Number.isNaN(d.getTime())) return null
  return Math.max(0, Math.floor((teraz.getTime() - d.getTime()) / 86_400_000))
}

/** Klucz zadania na liście Hali (zlecenie / reklamacja + etap). */
export const kluczZadania = (t: MyTask): string => `${t.isComplaint ? 'r' : 'z'}${t.isComplaint ? t.complaintId : t.order.id}-${t.stageKey}`

/**
 * 11.12 (Paczka 3, U21/U88): problem z hali liczy się tylko na PIERWSZYM niezrobionym etapie zlecenia
 * (kolejność etapów kategorii) — dotąd jedno zgłoszenie dawało „Problem 1” na każdym kafelku, gdzie zlecenie
 * czekało. Zwraca klucze zadań (kluczZadania), przy których pokazać i policzyć problem.
 */
export function zadaniaZProblemem(category: string, tasks: MyTask[]): Set<string> {
  const kolejnosc = new Map(etapyKategorii(category).map((e, i) => [e.stageKey, i]))
  const pierwsze = new Map<string, MyTask>()
  for (const t of tasks) {
    if (t.category !== category || getOrderProblem(t.order) == null) continue
    const poz = `${t.isComplaint ? 'r' : 'z'}${t.isComplaint ? t.complaintId : t.order.id}`
    const ten = kolejnosc.get(t.stageKey) ?? Number.MAX_SAFE_INTEGER
    const dotad = pierwsze.get(poz)
    if (!dotad || ten < (kolejnosc.get(dotad.stageKey) ?? Number.MAX_SAFE_INTEGER)) pierwsze.set(poz, t)
  }
  return new Set([...pierwsze.values()].map(kluczZadania))
}

export function kafleHali(
  category: string,
  tasks: MyTask[],
  przypisania: WorkerStage[],
  profile: Array<{ id: string; initials?: string | null }>,
  teraz: Date = new Date(),
): HalaKafel[] {
  const inicjaly = new Map(profile.map((p) => [p.id, String(p.initials ?? '').trim()]))
  const zProblemem = zadaniaZProblemem(category, tasks)
  return etapyKategorii(category).map((e) => {
    const mine = tasks.filter((t) => t.category === category && t.stageKey === e.stageKey)
    const gotowe = mine.filter((t) => t.readyToWork)
    const wieki = gotowe.map((t) => dniOd(t.order.order_date, teraz)).filter((n): n is number => n != null)
    const obsada = [
      ...new Set(
        przypisania
          .filter((p) => p.category === category && p.stage_key === e.stageKey)
          .map((p) => inicjaly.get(p.worker_id) ?? '')
          .filter(Boolean),
      ),
    ].sort((a, b) => a.localeCompare(b, 'pl'))
    return {
      ...e,
      gotowe: gotowe.length,
      wstrzymane: mine.filter((t) => t.holdReason != null).length,
      czeka: mine.filter((t) => !t.readyToWork && t.holdReason == null).length,
      problem: mine.filter((t) => zProblemem.has(kluczZadania(t))).length,
      obsada,
      najstarszeDni: wieki.length ? Math.max(...wieki) : null,
    }
  })
}

/** „dziś” / „1 dzień” / „3 dni” */
export function wiekTekst(dni: number | null): string {
  if (dni == null) return '—'
  if (dni === 0) return 'dziś'
  return dni === 1 ? '1 dzień' : `${dni} dni`
}

/** Kolejność na liście etapu: gotowe → wstrzymane → czekające (w grupach jak na stanowisku). */
export function zadaniaEtapu(tasks: MyTask[], category: string, stageKey: string): MyTask[] {
  const rank = (t: MyTask) => (t.readyToWork ? 0 : t.holdReason != null ? 1 : 2)
  return tasks
    .filter((t) => t.category === category && t.stageKey === stageKey)
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
    .map((x) => x.t)
}

export type ObsadaOsoba = { id: string; initials: string; fullName: string }

/** Kogo pokazać w tabeli obsady: pracownicy produkcji i magazynu + każdy, kto ma już etap. */
export function osobyDoObsady(
  profile: Array<{ id: string; initials?: string | null; full_name?: string | null; role?: string | null }>,
  przypisania: WorkerStage[],
): ObsadaOsoba[] {
  const maEtap = new Set(przypisania.map((p) => p.worker_id))
  return profile
    .filter((p) => maEtap.has(p.id) || ['pracownik_produkcji', 'worker', 'magazynier'].includes(String(p.role ?? '')))
    .map((p) => ({ id: p.id, initials: String(p.initials ?? '').trim(), fullName: String(p.full_name ?? '').trim() }))
    .sort((a, b) => (a.fullName || a.initials).localeCompare(b.fullName || b.initials, 'pl'))
}
