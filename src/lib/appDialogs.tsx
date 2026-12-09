import { useEffect, useState } from 'react'
import DeleteConfirmDialog from '../components/DeleteConfirmDialog'
import { humanizeAndLog } from './friendlyError'
import { inferConfirmTone } from './confirmTone'

// Zamienniki natywnych window.alert / window.confirm.
//
// POWÓD (zgłoszenia #49 i #56 Dawida): natywne dialogi w Electronie na
// Windows potrafią odebrać oknu fokus klawiatury — po zamknięciu dialogu
// wszystkie pola tekstowe są martwe aż do restartu aplikacji (znany bug
// Electrona). Dlatego w apce NIE używamy window.alert/confirm — tylko
// appAlert / appConfirm, renderowane jako nasze modale.

type ConfirmRequest = {
  message: string
  title?: string
  confirmLabel?: string
  /** 09.12: własny napis zamiast „Anuluj” — gdy „Anuluj” myli się z treścią (np. anulowanie umowy) */
  cancelLabel?: string
  /** trzeci przycisk (appChoice) */
  altLabel?: string
  tone: 'danger' | 'success'
  /** klucz okna — kolejne potwierdzenie otwarte zaraz po poprzednim montuje się od nowa (fokus) */
  seq: number
  resolve: (result: 'ok' | 'alt' | 'cancel') => void
}

type AlertRequest = {
  message: string
  resolve: () => void
}

type PromptRequest = {
  message: string
  title?: string
  confirmLabel?: string
  cancelLabel?: string
  inputType?: 'text' | 'password'
  resolve: (value: string | null) => void
}

type Listener = () => void

const state: { confirm: ConfirmRequest | null; alert: AlertRequest | null; prompt: PromptRequest | null } = {
  confirm: null,
  alert: null,
  prompt: null,
}
let notify: Listener | null = null
let confirmSeq = 0

/** Potwierdzenie tak/nie — zamiennik window.confirm (Promise<boolean>).
 *  tone domyślnie z treści: pozytywne okna potwierdza Enter, niebezpieczne nie (lib/confirmTone). */
export function appConfirm(
  message: string,
  opts?: { title?: string; confirmLabel?: string; cancelLabel?: string; tone?: 'danger' | 'success' },
): Promise<boolean> {
  return new Promise((resolve) => {
    state.confirm = {
      message,
      title: opts?.title,
      confirmLabel: opts?.confirmLabel,
      cancelLabel: opts?.cancelLabel,
      tone: opts?.tone ?? inferConfirmTone(message, opts?.title, opts?.confirmLabel),
      seq: ++confirmSeq,
      resolve: (r) => resolve(r === 'ok'),
    }
    notify?.()
  })
}

/** 09.12 (sesje ról, magazyn): wybór z TRZECH jasno nazwanych przycisków — gdy „Anuluj” nie znaczy „przerwij”.
 *  'ok' = confirmLabel, 'alt' = altLabel, null = cancelLabel / Esc / klik obok (zawsze PRZERWIJ). */
export function appChoice(
  message: string,
  opts: { title?: string; confirmLabel: string; altLabel: string; cancelLabel: string; tone?: 'danger' | 'success' },
): Promise<'ok' | 'alt' | null> {
  return new Promise((resolve) => {
    state.confirm = {
      message,
      title: opts.title,
      confirmLabel: opts.confirmLabel,
      cancelLabel: opts.cancelLabel,
      altLabel: opts.altLabel,
      tone: opts.tone ?? 'success',
      seq: ++confirmSeq,
      resolve: (r) => resolve(r === 'cancel' ? null : r),
    }
    notify?.()
  })
}

/** Komunikat z przyciskiem OK — zamiennik window.alert. */
export function appAlert(message: string): Promise<void> {
  return new Promise((resolve) => {
    // techniczne błędy bazy/sieci po ludzku (zwykłe komunikaty bez zmian)
    state.alert = { message: humanizeAndLog(message, 'appAlert'), resolve }
    notify?.()
  })
}

/** Pytanie o wartość tekstową — zamiennik window.prompt (null = anulowano). */
export function appPrompt(
  message: string,
  opts?: { title?: string; confirmLabel?: string; cancelLabel?: string; inputType?: 'text' | 'password' },
): Promise<string | null> {
  return new Promise((resolve) => {
    state.prompt = {
      message,
      title: opts?.title,
      confirmLabel: opts?.confirmLabel,
      cancelLabel: opts?.cancelLabel,
      inputType: opts?.inputType ?? 'text',
      resolve,
    }
    notify?.()
  })
}

function PromptDialog({ req, onClose }: { req: PromptRequest; onClose: () => void }) {
  const [value, setValue] = useState('')
  const finish = (v: string | null) => {
    onClose()
    req.resolve(v)
  }
  return (
    <div className="confirm-dialog-overlay" role="presentation" onClick={() => finish(null)}>
      <div className="confirm-dialog-card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <p className="confirm-dialog-message">
          <strong>{req.title ?? 'Podaj wartość'}</strong>
          <br />
          {req.message}
        </p>
        <input
          type={req.inputType}
          className="search-input"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            // nie przepuszczaj do okna pod spodem (Esc zamykał też formularz)
            if (e.key === 'Enter' || e.key === 'Escape') e.stopPropagation()
            if (e.key === 'Enter') finish(value)
            if (e.key === 'Escape') finish(null)
          }}
          style={{ width: '100%', marginBottom: 12 }}
        />
        <div className="confirm-dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={() => finish(null)}>
            {req.cancelLabel ?? 'Anuluj'}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => finish(value)}>
            {req.confirmLabel ?? 'OK'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Host dialogów — montowany RAZ w App. */
export function AppDialogHost() {
  const [, setTick] = useState(0)

  useEffect(() => {
    notify = () => setTick((t) => t + 1)
    return () => {
      notify = null
    }
  }, [])

  const confirmReq = state.confirm
  const alertReq = state.alert
  const promptReq = state.prompt

  // Esc zamyka komunikat (OK) — tylko ten, bez okna pod spodem
  useEffect(() => {
    if (!alertReq) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      state.alert = null
      setTick((t) => t + 1)
      alertReq.resolve()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [alertReq])

  return (
    <>
      {promptReq && (
        <PromptDialog
          req={promptReq}
          onClose={() => {
            state.prompt = null
            setTick((t) => t + 1)
          }}
        />
      )}
      {confirmReq && (
        <DeleteConfirmDialog
          key={confirmReq.seq}
          title={confirmReq.title ?? 'Potwierdzenie'}
          message={confirmReq.message}
          confirmLabel={confirmReq.confirmLabel ?? 'Tak'}
          cancelLabel={confirmReq.cancelLabel ?? 'Anuluj'}
          tone={confirmReq.tone}
          altLabel={confirmReq.altLabel}
          onAlt={
            confirmReq.altLabel
              ? () => {
                  state.confirm = null
                  setTick((t) => t + 1)
                  confirmReq.resolve('alt')
                }
              : undefined
          }
          onConfirm={() => {
            state.confirm = null
            setTick((t) => t + 1)
            confirmReq.resolve('ok')
          }}
          onCancel={() => {
            state.confirm = null
            setTick((t) => t + 1)
            confirmReq.resolve('cancel')
          }}
        />
      )}
      {alertReq && (
        <div
          className="confirm-dialog-overlay"
          role="presentation"
          onClick={() => {
            state.alert = null
            setTick((t) => t + 1)
            alertReq.resolve()
          }}
        >
          <div
            className="confirm-dialog-card"
            role="alertdialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="confirm-dialog-icon-wrap" aria-hidden>
              <span className="confirm-dialog-icon-warning">ℹ️</span>
            </div>
            <p className="confirm-dialog-message">{alertReq.message}</p>
            <div className="confirm-dialog-actions">
              <button
                type="button"
                className="btn btn-primary"
                autoFocus
                onClick={() => {
                  state.alert = null
                  setTick((t) => t + 1)
                  alertReq.resolve()
                }}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
