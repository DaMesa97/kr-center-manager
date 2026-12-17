import { describe, expect, it } from 'vitest'
import { partWarehouseId, type AssignmentRow } from '../lib/recipeWarehouse'

const rows: AssignmentRow[] = [
  { category: 'Disting', system: null, part: 'hardware', warehouse_id: 2 },
  { category: 'Disting', system: 'DISTING PLUS', part: 'hardware', warehouse_id: 1 },
  { category: 'Disting', system: null, part: 'frame', warehouse_id: 2 },
  { category: 'Disting', system: 'DISTING PLUS', part: 'frame', warehouse_id: 2 },
]

describe('partWarehouseId (#176)', () => {
  it('system z kryterium: wiersz z systemem, inaczej bez systemu', () => {
    expect(partWarehouseId(rows, 'Disting', 'hardware', ['DISTING'])).toBe(2)
    expect(partWarehouseId(rows, 'Disting', 'hardware', ['DISTING PLUS'])).toBe(1)
  })
  it('różne magazyny dla wybranych systemów → brak nazwy', () => {
    expect(partWarehouseId(rows, 'Disting', 'hardware', ['DISTING', 'DISTING PLUS'])).toBeNull()
  })
  it('bez kryterium systemu: nazwa tylko, gdy każdy system daje ten sam magazyn', () => {
    expect(partWarehouseId(rows, 'Disting', 'hardware', [])).toBeNull()
    expect(partWarehouseId(rows, 'Disting', 'frame', [])).toBe(2)
  })
  it('brak przypisania części → null', () => {
    expect(partWarehouseId(rows, 'Disting', 'prog', ['DISTING'])).toBeNull()
    expect(partWarehouseId(rows, 'ST', 'hardware', [])).toBeNull()
  })
})
