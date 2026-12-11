import { describe, expect, it } from 'vitest'
import type { Order, WorkerStage } from '../types'
import { buildTasks } from '../lib/stationLogic'
import { etapyKategorii, kafleHali, osobyDoObsady, wiekTekst, wszystkieEtapyJakoPrzypisania, zadaniaEtapu } from '../lib/hala'
import { getOrderProblem, problemStatusText } from '../lib/orderProblem'

const zl = (id: number, stages: Record<string, string>, extra: Record<string, unknown> = {}, order_date = '2026-12-08'): Order =>
  ({
    id,
    order_number: `${id}/12`,
    category: 'STA',
    production_stages: stages,
    order_date,
    sequence: '',
    extra_fields: extra,
    linked_order_id: null,
    release_date: null,
  }) as unknown as Order

const ws = (worker_id: string, stage_key: string, category = 'STA'): WorkerStage => ({
  id: 1,
  worker_id,
  category,
  stage_key,
  created_at: '',
  created_by: null,
})

describe('Hala — kolejki etapów (audyt UX etap 4)', () => {
  it('etapy kategorii: ST ma Titana z prefiksem, Bastion ma etapy Titana', () => {
    expect(etapyKategorii('STA').map((e) => e.stageKey)).toEqual(['e1', 'e2_1', 'e2_2', 'e3', 'e4', 'e5'])
    expect(etapyKategorii('ST').some((e) => e.stageKey === 'titan_e1')).toBe(true)
    expect(etapyKategorii('Bastion').some((e) => e.stageKey === 'tit_pak')).toBe(true)
    expect(etapyKategorii('Aluminium')).toEqual([])
  })

  it('kafle liczą gotowe, czekające, wstrzymane, problem i obsadę', () => {
    const orders = [
      zl(1, {}), // E1 i E3 gotowe, E4 czeka na E3
      zl(2, { e1: 'JK', e3: '#WS:brak decyzji klienta' }, { problem: { reason: 'Brak szyby', at: '', by: 'JK' } }),
    ]
    const tasks = buildTasks(orders, wszystkieEtapyJakoPrzypisania('STA'))
    const kafle = kafleHali('STA', tasks, [ws('u1', 'e3'), ws('u2', 'e3')], [
      { id: 'u1', initials: 'TW' },
      { id: 'u2', initials: 'JK' },
    ], new Date('2026-12-11T10:00:00'))
    const e3 = kafle.find((k) => k.stageKey === 'e3')!
    expect(e3.gotowe).toBe(1)
    expect(e3.wstrzymane).toBe(1)
    expect(e3.problem).toBe(1)
    expect(e3.obsada).toEqual(['JK', 'TW'])
    expect(e3.najstarszeDni).toBe(3)
    const e4 = kafle.find((k) => k.stageKey === 'e4')!
    expect(e4.czeka).toBe(2)
    expect(e4.gotowe).toBe(0)
    expect(e4.najstarszeDni).toBeNull()
  })

  it('lista etapu: gotowe przed wstrzymanymi przed czekającymi', () => {
    const orders = [zl(1, { e3: '#WS' }), zl(2, {})]
    const tasks = buildTasks(orders, wszystkieEtapyJakoPrzypisania('STA'))
    const e3 = zadaniaEtapu(tasks, 'STA', 'e3')
    expect(e3.map((t) => t.order.id)).toEqual([2, 1])
  })

  it('wiek i obsada', () => {
    expect(wiekTekst(null)).toBe('—')
    expect(wiekTekst(0)).toBe('dziś')
    expect(wiekTekst(1)).toBe('1 dzień')
    expect(wiekTekst(4)).toBe('4 dni')
    const osoby = osobyDoObsady(
      [
        { id: 'a', initials: 'JK', full_name: 'Jan K', role: 'pracownik_produkcji' },
        { id: 'b', initials: 'AN', full_name: 'Anna N', role: 'obsluga_klienta' },
        { id: 'c', initials: 'KP', full_name: 'Kierownik', role: 'kierownik_produkcji' },
      ],
      [ws('c', 'e1')],
    )
    expect(osoby.map((o) => o.id)).toEqual(['a', 'c'])
  })
})

describe('Problem z hali — status dla zgłaszającego', () => {
  it('czeka na kierownika, potem przyjęty', () => {
    const p = getOrderProblem({ extra_fields: { problem: { reason: 'Brak okuć', at: '', by: 'JK' } } } as unknown as Order)!
    expect(problemStatusText(p)).toBe('czeka na kierownika')
    const q = getOrderProblem({
      extra_fields: { problem: { reason: 'Brak okuć', at: '', by: 'JK', seen_at: '2026-12-11T09:12:00', seen_by: 'KP' } },
    } as unknown as Order)!
    expect(q.seenBy).toBe('KP')
    expect(problemStatusText(q)).toMatch(/^kierownik przyjął — KP, /)
  })
})
