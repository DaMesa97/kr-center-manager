// 12.12 (Tymek): Titan jako osobna kategoria w Statystykach — „TITAN się powiela między STA, ST i Bastion”.
// Zestaw Titan = trzy zlecenia (skrzydło STA, ST, Bastion) z tym samym extra_fields.titan_group. W Statystykach liczy się
// RAZ, w kategorii „Titan” (rekordem zestawu jest zlecenie Bastion — isLinkedSecondary odrzuca nogi STA i ST),
// i nie pokazuje się w STA, ST ani Bastionie. Titan bez grupy (system CORE / GUARD RC2 / GUARD RC3) też idzie do „Titan”.
// To samo w bazie: public.stat_kategoria / widok stat_zlecenia_v (migracja 20261212200000). Produkcja (hala, Pulpit,
// plan) bez zmian — tam Titan dalej jest w swoich działach.
import { isTitanSystem } from '../utils'
import { titanGroupValue } from './titanGroup'

export const TITAN = 'Titan'

const KATEGORIE_TITANA = new Set(['STA', 'ST', 'Bastion'])

type Rekord = { category?: unknown; system?: unknown; extra_fields?: unknown }

/** Zlecenie (albo reklamacja) należy do Titana: STA / ST / Bastion z grupą Titan albo systemem Titana. */
export function jestTitanem(o: Rekord): boolean {
  if (!KATEGORIE_TITANA.has(String(o.category ?? ''))) return false
  const ef = o.extra_fields
  const grupa = typeof ef === 'object' && ef !== null && !Array.isArray(ef) ? titanGroupValue((ef as Record<string, unknown>).titan_group) : null
  return grupa != null || isTitanSystem(o.system == null ? null : String(o.system))
}

/** Kategoria w Statystykach: „Titan” dla zestawów Titan, inaczej kategoria zlecenia. */
export function statKategoria(o: Rekord): string {
  if (jestTitanem(o)) return TITAN
  return String(o.category ?? '')
}
