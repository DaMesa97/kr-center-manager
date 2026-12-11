import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import MyStationView from '../components/MyStationView'
import type { Order, WorkerStage } from '../types'

const zl = (id: number, extra: Record<string, unknown> = {}): Order =>
  ({
    id,
    order_number: `${id}/11`,
    category: 'STA',
    company: 'Drzwi-Max',
    model: 'Classic 80 L',
    quantity: 1,
    production_stages: {},
    order_date: '2026-12-08',
    sequence: '',
    notes: 'klamka czarna',
    extra_fields: extra,
    linked_order_id: null,
    release_date: null,
  }) as unknown as Order

const ws: WorkerStage = { id: 1, worker_id: 'u1', category: 'STA', stage_key: 'e3', created_at: '', created_by: null }

const render = (orders: Order[]) =>
  renderToStaticMarkup(
    createElement(MyStationView, {
      currentUserId: "u1",
      orders: orders,
      complaints: [],
      workerStages: [ws],
      allWorkerStages: [ws],
      stationProfiles: [{ id: 'u1', initials: 'JK', full_name: 'Jan K' }],
      onStageComplete: async () => ({ status: 'ok' as const }),
      onComplaintStageComplete: async () => ({ status: 'ok' as const }),
      aluPositionsByOrder: {},
      onAluStageClick: async () => true,
      onStageUndo: async () => true,
      onProblemToggle: () => undefined,
      onPrintOrder: () => undefined,
      loading: false,
      pushToast: () => undefined,
      isManager: false,
    }),
  )

describe('Moje stanowisko — karta NASTĘPNE (audyt UX etap 4)', () => {
  it('pokazuje pierwsze gotowe zadanie z dużymi przyciskami', () => {
    const html = render([zl(231)])
    expect(html).toContain('station-next-card')
    expect(html).toContain('231/11')
    expect(html).toContain('✓ Oznacz E3 jako zrobione')
    expect(html).toContain('Etykieta / DoP')
    expect(html).toContain('Zgłoś problem')
    expect(html).toContain('klamka czarna')
  })

  it('przy zgłoszonym problemie pokazuje status zamiast przycisku', () => {
    const html = render([zl(231, { problem: { reason: 'Brak szyby', at: '', by: 'JK' } })])
    expect(html).toContain('Zgłoszono: Brak szyby — JK · czeka na kierownika')
    expect(html).not.toContain('⚠ Zgłoś problem')
  })

  it('pola etapu na karcie: najważniejsze od razu, reszta pod „więcej”', () => {
    const html = render([
      zl(231, {}),
    ].map((o) => ({ ...o, wing_color: 'Antracyt', direction: 'Lewe', width: 90, height: 200, glazing: 'Satyna', hardware: 'Hoppe', handle: 'Pochwyt 80' }) as unknown as Order))
    expect(html).toContain('station-next-card__pola')
    expect(html).toContain('Kolor skrzydła')
    expect(html).toContain('Antracyt')
    expect(html).toContain('więcej (')
  })

  it('bez gotowych zadań nie ma karty', () => {
    const html = render([])
    expect(html).not.toContain('station-next-card')
  })
})
