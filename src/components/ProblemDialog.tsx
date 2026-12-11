import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { PROBLEM_POWODY, problemZeSzczegolami } from '../lib/orderProblem'

type Props = {
  /** „zlecenie 231/11 · E3” — w nagłówku okna */
  title: string
  onPick: (reason: string) => void
  onCancel: () => void
}

/**
 * Zgłoszenie problemu z hali (audyt UX etap 4, #5): duże przyciski z najczęstszymi powodami.
 * U31/U94: po wyborze kafla drugi krok — powód, opcjonalne „Szczegóły” (dopisane do powodu)
 * i „Wyślij do kierownika” / „Wróć”. „Inne…” = ten sam krok z polem obowiązkowym.
 */
export default function ProblemDialog({ title, onPick, onCancel }: Props) {
  // null = krok 1 (kafle); '' = „Inne…” (powód wpisywany); tekst = wybrany kafel
  const [powod, setPowod] = useState<string | null>(null)
  const [szczegoly, setSzczegoly] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (powod !== null) inputRef.current?.focus()
  }, [powod])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const inne = powod === ''
  const gotowe = inne ? szczegoly.trim() : powod
  const wroc = () => {
    setPowod(null)
    setSzczegoly('')
  }

  return createPortal(
    <div className="modal-overlay" onClick={onCancel}>
      <div className="problem-dialog" role="dialog" aria-modal="true" aria-label={`Zgłoś problem — ${title}`} onClick={(e) => e.stopPropagation()}>
        <div className="problem-dialog__head">
          <b>Zgłoś problem · {title}</b>
          <button type="button" className="btn btn-icon btn-ghost" aria-label="Zamknij" onClick={onCancel}>
            <X size={18} />
          </button>
        </div>
        {powod === null ? (
          <div className="problem-dialog__grid">
            {PROBLEM_POWODY.map((p) => (
              <button key={p} type="button" className="problem-dialog__tile" onClick={() => setPowod(p)}>
                {p}
              </button>
            ))}
            <button type="button" className="problem-dialog__tile problem-dialog__tile--inne" onClick={() => setPowod('')}>
              Inne…
            </button>
          </div>
        ) : (
          <form
            className="problem-dialog__inne"
            onSubmit={(e) => {
              e.preventDefault()
              if (!gotowe) return
              onPick(inne ? szczegoly.trim() : problemZeSzczegolami(powod, szczegoly))
            }}
          >
            {!inne && <div className="problem-dialog__powod">{powod}</div>}
            <label htmlFor="problem-szczegoly">{inne ? 'Co jest nie tak?' : 'Szczegóły (opcjonalnie)'}</label>
            <input
              id="problem-szczegoly"
              ref={inputRef}
              className="search-input"
              value={szczegoly}
              maxLength={200}
              placeholder={inne ? 'np. pęknięty profil, zły wymiar na rysunku' : 'np. szyba 4 mm hartowana, lewe skrzydło'}
              onChange={(e) => setSzczegoly(e.target.value)}
            />
            <div className="problem-dialog__actions">
              <button type="button" className="btn btn-secondary" onClick={wroc}>
                Wróć
              </button>
              <button type="submit" className="btn btn-primary" disabled={!gotowe}>
                Wyślij do kierownika
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  )
}
