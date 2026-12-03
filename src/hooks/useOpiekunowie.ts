// 03.12: lista osób z dostępem do CRM (rpc crm.uzytkownicy_crm) — do wyboru opiekuna i podpisów; pobierana raz na sesję.
import { useEffect, useState } from 'react'
import { fetchUzytkownicyCrm } from './useCrm'
import type { UzytkownikCrm } from '../lib/crmOpiekun'

let cache: UzytkownikCrm[] | null = null
let wToku: Promise<UzytkownikCrm[]> | null = null

export function useOpiekunowie(): UzytkownikCrm[] {
  const [lista, setLista] = useState<UzytkownikCrm[]>(cache ?? [])
  useEffect(() => {
    if (cache) return
    let zywy = true
    wToku ??= fetchUzytkownicyCrm().then((r) => { cache = r.data; return r.data }).finally(() => { wToku = null })
    void wToku.then((l) => { if (zywy) setLista(l) })
    return () => { zywy = false }
  }, [])
  return lista
}
