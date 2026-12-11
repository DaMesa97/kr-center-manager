import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import AuditLogView, { AuditDetailsPanel } from '../components/AuditLogView'
import DataTable, { type DataTableColumn } from '../components/DataTable'
import { ukrytaWUkladzie } from '../lib/ukladKolumn'
import type { AuditLogRow } from '../types'

const wpis: AuditLogRow = {
  id: 7,
  table_name: 'orders',
  record_id: '14486',
  operation: 'UPDATE',
  user_id: null,
  user_email: 'kasia@example.com',
  old_data: { order_number: '4405', company: 'PO DRZWI', release_date: null, updated_at: 'a' },
  new_data: { order_number: '4405', company: 'PO DRZWI', release_date: '2026-10-14', updated_at: 'b' },
  changed_fields: ['release_date', 'updated_at'],
  created_at: '2026-12-11T10:05:00Z',
}

const noop = () => {}

describe('Audyt — render', () => {
  it('lista: filtry z makiety i wpis opisany po ludzku', () => {
    const html = renderToStaticMarkup(createElement(AuditLogView, { rows: [wpis], loading: false, onRefresh: noop, onFilterChange: noop }))
    for (const t of ['Czego dotyczy', 'Co się stało', 'Kto', 'Okres', '7 dni', 'Zakres…']) expect(html).toContain(t)
    expect(html).toContain('Zlecenie 4405 (PO DRZWI): data wydania')
    expect(html).toContain('kasia@example.com')
    expect(html).not.toContain('audit-panel') // panel dopiero po kliknięciu wpisu
  })

  it('panel Szczegóły: przed/po tylko zmienionych pól, polska nazwa pola i „Otwórz zlecenie”', () => {
    const html = renderToStaticMarkup(createElement(AuditDetailsPanel, { row: wpis, userLabel: 'Kasia', onClose: noop, onOpenOrder: noop }))
    expect(html).toContain('Szczegóły')
    expect(html).toContain('Otwórz zlecenie')
    expect(html).toContain('data wydania')
    expect(html).toContain('2026-10-14')
    expect(html).toContain('Tylko zmienione pola (2 z 4)')
    expect(html).not.toContain('>company<') // niezmienione pole schowane
  })

  it('bez onOpenOrder (albo usunięte zlecenie) nie ma przycisku', () => {
    const html = renderToStaticMarkup(
      createElement(AuditDetailsPanel, { row: { ...wpis, operation: 'DELETE' }, userLabel: 'Kasia', onClose: noop, onOpenOrder: noop }),
    )
    expect(html).not.toContain('Otwórz zlecenie')
  })
})

describe('Audyt — filtry z App po powrocie do zakładki', () => {
  it('plakietki i okres odpowiadają filtrom, z którymi pobrano listę', () => {
    const html = renderToStaticMarkup(
      createElement(AuditLogView, {
        rows: [wpis],
        loading: false,
        onRefresh: noop,
        onFilterChange: noop,
        initialFilters: { table: 'orders', dateFrom: '2026-12-01', dateTo: '2026-11-01' },
      }),
    )
    expect(html).toContain('Dotyczy: Zlecenia')
    expect(html).toContain('Okres: 01.12 – 01.11')
    expect(html).toContain('późniejsza niż')
  })
})

describe('DataTable — układ kolumn', () => {
  type W = { id: number }
  const kol = (key: string, label: string, extra: Partial<DataTableColumn<W>> = {}): DataTableColumn<W> => ({ key, label, render: () => key, ...extra })
  const columns = [kol('order_number', 'NR'), kol('width', 'SZEROKOŚĆ'), kol('client_order_number', 'NR KLIENTA'), kol('stage-e1', 'E1')]
  const render = (uklad: 'biuro' | 'produkcja' | null) =>
    renderToStaticMarkup(
      createElement(DataTable<W>, {
        rows: [{ id: 1 }],
        columns,
        rowKey: (r: W) => r.id,
        ukryjKolumne: uklad ? (k: string) => ukrytaWUkladzie(uklad, k) : undefined,
      }),
    )

  it('Biuro chowa szerokość i etapy, Produkcja numer klienta', () => {
    expect(render(null)).toContain('SZEROKOŚĆ')
    const biuro = render('biuro')
    expect(biuro).not.toContain('SZEROKOŚĆ')
    expect(biuro).not.toContain('>E1<')
    expect(biuro).toContain('NR KLIENTA')
    const prod = render('produkcja')
    expect(prod).not.toContain('NR KLIENTA')
    expect(prod).toContain('SZEROKOŚĆ')
  })
})
