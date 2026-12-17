// #176: magazyn pobrania pozycji receptury — podpowiedź „wg części (…)” w edytorze receptur.

export type AssignmentRow = { category: string; system: string | null; part: string; warehouse_id: number }

/**
 * Magazyn części wg warehouse_assignment, tak jak resolve_warehouse_for_part w bazie:
 * najpierw wiersz z systemem zlecenia, potem wiersz bez systemu.
 * `systems` = wartości kryterium „System” receptury; puste = receptura łapie każdy system,
 * więc liczą się wszystkie systemy z przypisań tej części. Wynik tylko wtedy, gdy wszystkie dają ten sam magazyn.
 */
export function partWarehouseId(
  rows: AssignmentRow[],
  category: string,
  part: string,
  systems: string[],
): number | null {
  const forPart = rows.filter((r) => r.category === category && r.part === part)
  const resolve = (sys: string | null): number | null =>
    (sys != null ? forPart.find((r) => r.system === sys)?.warehouse_id : undefined) ??
    forPart.find((r) => r.system == null)?.warehouse_id ??
    null
  const candidates: Array<string | null> =
    systems.length > 0 ? systems : [null, ...forPart.filter((r) => r.system != null).map((r) => r.system)]
  const ids = new Set(candidates.map(resolve))
  if (ids.size !== 1) return null
  return [...ids][0]
}
