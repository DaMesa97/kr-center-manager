import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { PROBLEM_POWODY } from '../lib/orderProblem'

type Props = {
  /** „zlecenie 231/11 · E3” — w nagłówku okna */
  title: string
  onPick: (reason: string) => void
  onCancel: () => void
}

/**
 * Zgłoszenie problemu z hali (audyt UX etap 4, #5): duże przyciski z najczęstszymi
 * powodami zamiast pisania; „Inne…” otwiera pole tekstowe.
 */
export default function ProblemDialog({ title, onPick, onCancel }: Props) {
  const [inne, setInne] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (inne !== null) inputRef.current?.focus()
  }, [inne])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  return createPortal(
    <div className="modal-overlay" onClick={onCancel}>
      <div className="problem-dialog" role="dialog" aria-modal="true" aria-label={`Zgłoś problem — ${title}`} onClick={(e) => e.stopPropagation()}>
        <div className="problem-dialog__head">
          <b>Zgłoś problem · {title}</b>
          <button type="button" className="btn btn-icon btn-ghost" aria-label="Zamknij" onClick={onCancel}>
            ✕
          </button>
        </div>
        {inne === null ? (
          <div className="problem-dialog__grid">
            {PROBLEM_POWODY.map((p) => (
              <button key={p} type="button" className="problem-dialog__tile" onClick={() => onPick(p)}>
                {p}
              </button>
            ))}
            <button type="button" className="problem-dialog__tile problem-dialog__tile--inne" onClick={() => setInne('')}>
              Inne…
            </button>
          </div>
        ) : (
          <form
            className="problem-dialog__inne"
            onSubmit={(e) => {
              e.preventDefault()
              if (inne.trim()) onPick(inne.trim())
            }}
          >
            <label htmlFor="problem-inne">Co jest nie tak?</label>
            <input
              id="problem-inne"
              ref={inputRef}
              className="search-input"
              value={inne}
              maxLength={200}
              placeholder="np. pęknięty profil, zły wymiar na rysunku"
              onChange={(e) => setInne(e.target.value)}
            />
            <div className="problem-dialog__actions">
              <button type="button" className="btn btn-secondary" onClick={() => setInne(null)}>
                Wróć
              </button>
              <button type="submit" className="btn btn-primary" disabled={!inne.trim()}>
                Zgłoś problem
              </button>
            </div>
          </form>
        )}
        <p className="problem-dialog__note">Kierownik dostanie powiadomienie. Gdy je przyjmie, zobaczysz to przy zleceniu.</p>
      </div>
    </div>,
    document.body,
  )
}
