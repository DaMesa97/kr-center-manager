import { createPortal } from 'react-dom'
import type { GlassAllowance, Order } from '../types'
import { calcGlassIssueDim } from '../utils'
import { useClickTooltip } from '../lib/useClickTooltip'

const PART_LABELS: Record<string, string> = {
  wing: 'Skrzydło',
  frame: 'Ościeżnica',
  hardware: 'Okucia bazowe',
  fittings: 'Okucia wykończeniowe',
  handle: 'Pochwyt',
  peephole: 'Wizjer',
  electric_strike: 'Elektrozaczep',
  glazing: 'Szklenie',
  decorative_panel: 'Panel dekoracyjny',
  other: 'Inne',
  intarsja: 'Intarsja',
  prog: 'Próg',
  naswietle: 'Naświetle',
  dostawka: 'Dostawka boczna A',
  dostawka_b: 'Dostawka boczna B',
  dostawka_prog: 'Próg dostawki A',
  dostawka_b_prog: 'Próg dostawki B',
  top_light_glass: 'Szyba naświetla',
  side_panel_a_glass: 'Szyba dostawki A',
  side_panel_b_glass: 'Szyba dostawki B',
}

const partLabel = (p: string) => PART_LABELS[p] ?? p

interface StockIssue {
  type?: string
  part: string
  glazing?: string
  component_name?: string
  component_code?: string
  shortage?: number
  warehouse?: string
  raw_dim?: string
  /** disting_plus_info (#186): skąd pochodzi status */
  message?: string
}

type Props = {
  status?: string | null
  issues?: Order['stock_issues']
  category?: string
  glassAllowances?: GlassAllowance[]
}

function StockStatusBadge({ status, issues, category, glassAllowances }: Props) {
  // dymek klikany; zamknięcie klikiem poza nim albo Esc — wspólny hook z plakietką RO
  const { open, pos, triggerRef, tooltipRef, toggle, close } = useClickTooltip<HTMLSpanElement>()

  if (!status || status === 'ok') return null
  const isNoRecipe = status === 'no_recipe'
  const isInsufficient = status === 'insufficient'
  const isPartialRecipe = status === 'partial_recipe'
  if (!isNoRecipe && !isInsufficient && !isPartialRecipe) return null
  // #186 (17.12): noga STA pary Disting Plus — receptura i rezerwacje leżą na nodze Disting; status jest stamtąd przepisany
  const allIssues = (issues ?? []) as StockIssue[]
  const partnerNote = allIssues.find((i) => i.type === 'disting_plus_info')?.message
  const listIssues = allIssues.filter((i) => i.type !== 'disting_plus_info')

  return (
    <>
      {/* #80/#81: dymek otwiera się KLIKIEM (nie po najechaniu) i ma krzyżyk —
          lista braków bywa długa, a przy niskiej rozdzielczości hover uciekał */}
      <span
        ref={triggerRef}
        className="stock-badge-wrapper"
        title="Kliknij, żeby zobaczyć szczegóły"
        onClick={toggle}
      >
        <span
          className={`stock-badge ${isNoRecipe ? 'stock-badge--no-recipe' : 'stock-badge--insufficient'}`}
        >
          {isNoRecipe ? '?' : '⚠'}
        </span>
      </span>

      {open &&
        createPortal(
          <div
            ref={tooltipRef}
            className="stock-badge-tooltip stock-badge-tooltip--click"
            style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 10000 }}
            onClick={(e) => e.stopPropagation()}
            data-no-esc-close
          >
            <button
              type="button"
              className="stock-badge-tooltip-close"
              aria-label="Zamknij"
              title="Zamknij"
              onClick={(e) => {
                e.stopPropagation()
                close()
              }}
            >
              ×
            </button>
            {isNoRecipe && (
              <div className="stock-badge-tooltip-title">Brak pasujących receptur</div>
            )}
            {partnerNote && <div className="stock-badge-tooltip-item-details">{partnerNote}</div>}
            {(isInsufficient || isPartialRecipe) && (
              <>
                {(() => {
                  const hasGlassIssue = listIssues.some((i: StockIssue) => i.type === 'glass_not_received')
                  const hasShortage = listIssues.some((i: StockIssue) => i.type === 'shortage' || !i.type)
                  const hasMissingRecipe = listIssues.some((i: StockIssue) => i.type === 'missing_recipe')

                  let title = 'Niedobór magazynowy:'
                  if (hasMissingRecipe && (hasShortage || hasGlassIssue)) title = 'Niedobór i brak receptur:'
                  else if (hasMissingRecipe) title = 'Brak receptur:'
                  else if (hasGlassIssue && !hasShortage) title = 'Brak szkła:'
                  else if (hasGlassIssue && hasShortage) title = 'Niedobór i brak szkła:'

                  return <div className="stock-badge-tooltip-title">{title}</div>
                })()}
                <ul className="stock-badge-tooltip-list">
                  {listIssues.map((i: StockIssue, idx) => {
                    if (i.type === 'missing_recipe') {
                      return (
                        <li key={idx}>
                          <strong>Brak receptury</strong>
                          <div className="stock-badge-tooltip-item-details">
                            część: {partLabel(i.part)}
                          </div>
                        </li>
                      )
                    }
                    if (i.type === 'missing_warehouse' || i.type === 'inactive_component') {
                      return (
                        <li key={idx}>
                          <strong>{i.type === 'inactive_component' ? 'Komponent usunięty z kartoteki' : 'Brak przypisania magazynu'}</strong>
                          <div className="stock-badge-tooltip-item-details">
                            {i.component_name && (
                              <>
                                {i.component_name}
                                {i.component_code && ` (${i.component_code})`}
                                <br />
                              </>
                            )}
                            część: {partLabel(i.part)}
                          </div>
                        </li>
                      )
                    }
                    if (i.type === 'glass_not_received') {
                      const dim =
                        category && glassAllowances
                          ? calcGlassIssueDim(i, category, glassAllowances)
                          : null
                      return (
                        <li key={idx}>
                          <strong>{partLabel(i.part)}</strong>
                          <div className="stock-badge-tooltip-item-details">
                            szyba nie została odebrana
                            {i.glazing && ` · ${i.glazing}`}
                            {dim && (
                              <>
                                <br />
                                wymiar: {dim.rawDim} · szyba: {dim.glassDim}
                              </>
                            )}
                          </div>
                        </li>
                      )
                    }
                    return (
                      <li key={idx}>
                        <strong>{i.component_name}</strong>
                        <div className="stock-badge-tooltip-item-details">
                          {i.component_code} · brakuje {i.shortage} szt
                          <br />
                          magazyn: {i.warehouse} · część: {partLabel(i.part)}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </div>,
          document.body,
        )}
    </>
  )
}

export default StockStatusBadge
