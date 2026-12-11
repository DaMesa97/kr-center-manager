// Przerwy w pracy firmy (app_config.przerwy_firmy) — pobranie raz na sesję, odświeżane po zapisie
// w Ustawieniach → Terminy realizacji i przy otwarciu karty, gdy cache ma ponad 10 minut.
// Czytać może każdy zalogowany, zapisuje administrator (RLS).
// 11.12 (U44): wczytana lista trafia też do kalendarza dni roboczych (lib/kalendarzRoboczy) — Termin
// liczy bez świąt i przerw jak Plan. 11.12 (T4): błąd odczytu to stan błędu (nie „brak przerw”),
// a zapis zmienia ŚWIEŻO pobraną listę (dwóch administratorów nie kasuje sobie nawzajem wpisów).
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { supabase } from '../supabaseClient'
import {
  PRZERWY_KLUCZ,
  parsePrzerwy,
  subskrybujKalendarz,
  ustawPrzerwyKalendarza,
  wersjaKalendarza,
  type PrzerwaFirmy,
} from '../lib/kalendarzRoboczy'

const WAZNOSC_MS = 10 * 60 * 1000
const PUSTO: PrzerwaFirmy[] = []

let cache: PrzerwaFirmy[] | null = null
let cacheAt = 0
let bladOdczytu: string | null = null
let pending: Promise<void> | null = null
const sluchacze = new Set<() => void>()
const powiadom = () => {
  for (const l of sluchacze) l()
}

async function pobierzZBazy(): Promise<{ lista: PrzerwaFirmy[]; blad: null } | { lista: null; blad: string }> {
  const { data, error } = await supabase.from('app_config').select('value').eq('key', PRZERWY_KLUCZ).maybeSingle()
  if (error) return { lista: null, blad: error.message }
  return { lista: parsePrzerwy((data as { value?: string } | null)?.value), blad: null }
}

function ustawCache(lista: PrzerwaFirmy[]) {
  cache = lista
  cacheAt = Date.now()
  bladOdczytu = null
  ustawPrzerwyKalendarza(lista)
}

/** Wczytanie (gdy brak cache, cache starszy niż 10 min albo wymuszone). */
function wczytaj(wymus = false): Promise<void> {
  if (!wymus && cache && Date.now() - cacheAt < WAZNOSC_MS) return Promise.resolve()
  if (!pending) {
    pending = (async () => {
      const r = await pobierzZBazy()
      if (r.blad !== null) {
        bladOdczytu = r.blad
      } else {
        ustawCache(r.lista)
      }
      powiadom()
    })().finally(() => {
      pending = null
    })
  }
  return pending
}

/**
 * Zmiana listy przerw (administrator): najpierw świeży odczyt z bazy, zmiana na nim, potem zapis.
 * Zwraca błąd albo null.
 */
export async function zmienPrzerwyFirmy(zmiana: (swieza: PrzerwaFirmy[]) => PrzerwaFirmy[]): Promise<string | null> {
  const r = await pobierzZBazy()
  if (r.blad !== null) return `nie udało się wczytać aktualnej listy przerw (${r.blad})`
  const nowa = parsePrzerwy(JSON.stringify(zmiana(r.lista)))
  const { error } = await supabase
    .from('app_config')
    .upsert({ key: PRZERWY_KLUCZ, value: JSON.stringify(nowa), updated_at: new Date().toISOString() })
  if (error) return error.message
  ustawCache(nowa)
  powiadom()
  return null
}

export type PrzerwyFirmyStan = {
  przerwy: PrzerwaFirmy[]
  /** błąd odczytu — lista może być niepełna; zmiany zablokowane */
  blad: string | null
  wczytane: boolean
  odswiez: () => void
}

/** Pełny stan (Ustawienia): lista, błąd odczytu, ponowne wczytanie. */
export function usePrzerwyFirmyStan(): PrzerwyFirmyStan {
  const [, setTik] = useState(0)
  useEffect(() => {
    const l = () => setTik((n) => n + 1)
    sluchacze.add(l)
    void wczytaj()
    return () => {
      sluchacze.delete(l)
    }
  }, [])
  const odswiez = useCallback(() => {
    void wczytaj(true)
  }, [])
  return { przerwy: cache ?? PUSTO, blad: bladOdczytu, wczytane: cache !== null, odswiez }
}

/** Sama lista (karta zlecenia, Plan). Przy montowaniu odświeża cache starszy niż 10 min. */
export function usePrzerwyFirmy(): PrzerwaFirmy[] {
  return usePrzerwyFirmyStan().przerwy
}

/**
 * Wersja kalendarza dni roboczych (rośnie po wczytaniu / zmianie przerw). App woła raz z id zalogowanego —
 * to uruchamia wczytanie przerw po zalogowaniu, żeby Termin na listach liczył się bez przerw firmy.
 */
export function useWersjaKalendarza(zalogowany: string | null): number {
  useEffect(() => {
    // po zalogowaniu (także innego konta) — świeży odczyt; przed zalogowaniem baza i tak nie odda przerw
    if (zalogowany) void wczytaj(true)
  }, [zalogowany])
  return useSyncExternalStore(subskrybujKalendarz, wersjaKalendarza)
}
