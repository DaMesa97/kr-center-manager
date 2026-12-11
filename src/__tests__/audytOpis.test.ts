import { describe, expect, it } from 'vitest'
import type { AuditLogRow } from '../types'
import { datyOkresu, obiektWpisu, okresZDat, opisWpisu, plakietkiFiltrow, zlecenieWpisu, zmienionePola } from '../lib/audytOpis'

const wpis = (p: Partial<AuditLogRow>): AuditLogRow => ({
  id: 1,
  table_name: 'orders',
  record_id: '14486',
  operation: 'UPDATE',
  user_id: 'u1',
  user_email: null,
  old_data: null,
  new_data: null,
  changed_fields: null,
  created_at: '2026-12-11T10:00:00Z',
  ...p,
})

describe('Audyt: opis wpisu po ludzku (etap 6)', () => {
  it('zlecenie: numer, firma i zmienione pola po polsku, bez updated_at', () => {
    const r = wpis({ new_data: { order_number: '4405', company: 'PO DRZWI' }, changed_fields: ['release_date', 'updated_at', 'production_stages'] })
    expect(opisWpisu(r)).toBe('Zlecenie 4405 (PO DRZWI): data wydania, etapy')
    expect(zlecenieWpisu(r)).toBe(14486)
  })

  it('długa lista pól skracana, inne tabele opisane po swojemu', () => {
    expect(zmienionePola(['model', 'company', 'width', 'height', 'direction', 'opening'])).toBe('model, firma, szerokość, wysokość i 2 więcej')
    expect(obiektWpisu(wpis({ table_name: 'complaints', new_data: { complaint_number: 'R/12', company: 'KAMAX' } }))).toBe('Reklamacja R/12 (KAMAX)')
    expect(obiektWpisu(wpis({ table_name: 'warehouse_components', new_data: { name: 'Szyba 12 LUSTRO' } }))).toBe('Komponent Szyba 12 LUSTRO')
    expect(obiektWpisu(wpis({ table_name: 'nieznana', record_id: '7' }))).toBe('nieznana #7')
  })

  it('„Otwórz zlecenie”: zlecenie (nie usunięte) albo order_id z danych', () => {
    expect(zlecenieWpisu(wpis({ operation: 'DELETE' }))).toBeNull()
    expect(zlecenieWpisu(wpis({ table_name: 'stock_reservations', record_id: null, new_data: { order_id: 15402 } }))).toBe(15402)
    expect(zlecenieWpisu(wpis({ table_name: 'warehouse_stock', record_id: '9', new_data: { component_id: 3 } }))).toBeNull()
  })

  it('okresy: dziś, 7 i 30 dni włącznie z dzisiejszym; rozpoznanie okresu z dat', () => {
    const pt = new Date(2026, 11, 11)
    expect(datyOkresu('dzis', pt)).toEqual({ dateFrom: '2026-12-11', dateTo: '2026-12-11' })
    expect(datyOkresu('7', pt)).toEqual({ dateFrom: '2026-12-05', dateTo: '2026-12-11' })
    expect(datyOkresu('30', pt)).toEqual({ dateFrom: '2026-11-12', dateTo: '2026-12-11' })
    expect(datyOkresu('zakres', pt)).toBeNull()
    expect(okresZDat({}, pt)).toBe('wszystko')
    expect(okresZDat({ dateFrom: '2026-12-05', dateTo: '2026-12-11' }, pt)).toBe('7')
    expect(okresZDat({ dateFrom: '2026-12-01' }, pt)).toBe('zakres')
  })

  it('plakietki aktywnych filtrów', () => {
    const pt = new Date(2026, 11, 11)
    const p = plakietkiFiltrow(
      { table: 'orders', operation: 'UPDATE', userId: 'u1', searchQuery: '4405', dateFrom: '2026-12-05', dateTo: '2026-12-11', showSystem: true },
      () => 'Tymek (TW)',
      pt,
    )
    expect(p.map((x) => x.tekst)).toEqual([
      'Dotyczy: Zlecenia',
      'Co: Zmiana',
      'Kto: Tymek (TW)',
      'Szukaj: „4405”',
      'Okres: 7 dni',
      'Z wpisami systemowymi',
    ])
    expect(plakietkiFiltrow({ dateFrom: '2026-12-01' }, () => '', pt)[0].tekst).toBe('Okres: 01.12 – …')
    expect(plakietkiFiltrow({}, () => '', pt)).toEqual([])
  })
})
