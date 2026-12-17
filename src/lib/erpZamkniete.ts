// #175 (Tymek 16.12): błąd ERP (Optima) zamknięty przez kierownika z powodem — „rozwiązane poza systemem”.
// Ślad w tabeli erp_bledy_zamkniete (migracja 20261217110000), zapis przez rpc zamknij_blad_erp.
// Zlecenie i jego erp_* zostają bez zmian; zamknięcie dotyczy błędu z danym erp_updated_at —
// nowy błąd z Make (nowszy erp_updated_at) wraca na listę. Czysta logika — test w erpZamkniete.test.ts.

export type ErpZamkniecie = { order_id: number; erp_updated_at: string | null }

const czas = (v: string | null | undefined): number | null => {
  if (!v) return null
  const t = new Date(v).getTime()
  return Number.isNaN(t) ? null : t
}

/** Czy zamknięcie obejmuje bieżący błąd zlecenia (zamknięty ten sam albo nowszy błąd). */
export function bladZamkniety(erpUpdatedAt: string | null | undefined, zamkniecia: ErpZamkniecie[]): boolean {
  const teraz = czas(erpUpdatedAt)
  return zamkniecia.some((z) => {
    const zt = czas(z.erp_updated_at)
    if (teraz == null) return true
    return zt != null && zt >= teraz
  })
}

/** Lista błędów bez zamkniętych. */
export function bezZamknietychBledow<T extends { id: number; erp_updated_at: string | null }>(rows: T[], zamkniecia: ErpZamkniecie[]): T[] {
  if (!zamkniecia.length) return rows
  const wg = new Map<number, ErpZamkniecie[]>()
  for (const z of zamkniecia) wg.set(z.order_id, [...(wg.get(z.order_id) ?? []), z])
  return rows.filter((r) => !bladZamkniety(r.erp_updated_at, wg.get(r.id) ?? []))
}
