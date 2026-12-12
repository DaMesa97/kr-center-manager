// 12.12: Titan jako osobna kategoria Statystyk (nie w STA / ST / Bastion).
import { describe, expect, it } from 'vitest'
import { jestTitanem, statKategoria, TITAN } from '../lib/statKategoria'
import { summarizeDashboard, type DashboardRow } from '../lib/dashboardCounts'
import type { LeadTimeRule } from '../types'

describe('statKategoria — Titan osobno', () => {
  it('nogi zestawu (titan_group) i system Titana → „Titan”', () => {
    expect(statKategoria({ category: 'Bastion', extra_fields: { titan_group: 41887 }, system: 'GUARD RC3' })).toBe(TITAN)
    expect(statKategoria({ category: 'ST', extra_fields: { titan_group: '41887' } })).toBe(TITAN)
    expect(statKategoria({ category: 'STA', system: 'CORE', extra_fields: null })).toBe(TITAN)
    expect(statKategoria({ category: 'STA', system: 'GUARD RC3 EI 30' })).toBe(TITAN)
  })
  it('zwykłe zlecenia i inne kategorie bez zmian', () => {
    expect(statKategoria({ category: 'STA', system: 'STANDARD', extra_fields: {} })).toBe('STA')
    expect(statKategoria({ category: 'Disting', system: 'DISTING PLUS', extra_fields: { titan_group: 5 } })).toBe('Disting')
    expect(statKategoria({ category: 'Bastion', extra_fields: { titan_group: 0 } })).toBe('Bastion')
    expect(statKategoria({ category: 'ST', extra_fields: { titan_group: '' } })).toBe('ST')
    expect(jestTitanem({ category: 'DrzwiWewnetrzne', system: 'CORE' })).toBe(false)
  })
})

describe('Cała firma — po terminie per kategoria statystyk', () => {
  it('zestaw Titan po terminie liczy się raz, w „Titan”', () => {
    const reguly: LeadTimeRule[] = ['STA', 'ST', 'Bastion'].map((k, i) => ({
      id: i + 1, name: k, match_category: k, match_has_glass_extra: null, match_bastion_frame_type: null,
      warning_days: 1, overdue_days: 2, priority: 1, is_active: true,
    }))
    const wiersz = (id: number, category: string, titan_group: string | null, system = 'GUARD RC3'): DashboardRow => ({
      id, category, titan_group, system, linked_order_id: null, order_date: '2026-01-05', production_stages: null,
    })
    const rows = [wiersz(1, 'STA', '1'), wiersz(2, 'ST', '1'), wiersz(3, 'Bastion', '1'), wiersz(4, 'STA', null, 'STANDARD')]
    const s = summarizeDashboard(rows, reguly)
    // Pulpit (produkcja) bez zmian — każda noga w swoim dziale
    expect(s.overdueByCategory.STA).toBe(s.overdueByStatCategory.STA + 1)
    expect(s.overdueByStatCategory.Titan).toBe(1)
    expect(s.overdueByStatCategory.ST).toBeUndefined()
    expect(s.overdueByStatCategory.Bastion).toBeUndefined()
  })
})
