import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'

type SearchableSelectProps = {
  value: string
  onChange: (val: string) => void
  options: string[]
  placeholder?: string
  isOptionDisabled?: (option: string) => boolean
  hasError?: boolean
  disabled?: boolean
}

/**
 * Lista z szukajką (pola formularzy zlecenia, np. 16 pól w Bastionie).
 *
 * #183 (17.12): obsługa samą klawiaturą. Pole-przycisk stoi w kolejności Tab jak zwykły
 * <select>: Enter / spacja / strzałka w dół otwiera listę i stawia kursor w szukajce,
 * wpisana litera otwiera listę z tą literą w szukajce, Esc zamyka i wraca do pola,
 * Enter wybiera podświetloną (albo pierwszą pasującą) pozycję, Tab zamyka listę
 * i idzie dalej. Wcześniej pole było zwykłym <div> bez fokusu — Tab je omijał.
 */
export default function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = '— wybierz —',
  isOptionDisabled,
  hasError,
  disabled: selectDisabled,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const [highlightedIdx, setHighlightedIdx] = useState(-1)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const optionsRef = useRef<HTMLDivElement>(null)
  // po zamknięciu z klawiatury fokus wraca na pole (nie ucieka na początek strony)
  const refocusTriggerRef = useRef(false)

  const filtered = options.filter((o) => o.toLowerCase().includes(filter.toLowerCase()))

  useEffect(() => {
    if (selectDisabled) {
      setOpen(false)
      setFilter('')
      setHighlightedIdx(-1)
    }
  }, [selectDisabled])

  useEffect(() => {
    const handler = (e: Event) => {
      const t = e.target
      if (containerRef.current && t instanceof Node && !containerRef.current.contains(t)) {
        setOpen(false)
        setFilter('')
        setHighlightedIdx(-1)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // lista otwarta → kursor w szukajce; zamknięta z klawiatury → fokus z powrotem na polu
  useEffect(() => {
    if (open) {
      inputRef.current?.focus()
      return
    }
    if (refocusTriggerRef.current) {
      refocusTriggerRef.current = false
      triggerRef.current?.focus()
    }
  }, [open])

  // podświetlona pozycja zawsze w widoku (strzałki na długiej liście)
  useEffect(() => {
    if (!open || highlightedIdx < 0) return
    const el = optionsRef.current?.children[highlightedIdx] as HTMLElement | undefined
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [open, highlightedIdx])

  const openList = (initialFilter = '') => {
    if (selectDisabled) return
    setFilter(initialFilter)
    // bez filtra podświetl aktualną wartość — Enter zostawia ją bez zmian
    const cur = initialFilter ? -1 : options.indexOf(value)
    setHighlightedIdx(cur)
    setOpen(true)
  }

  const closeList = (refocus: boolean) => {
    refocusTriggerRef.current = refocus
    setOpen(false)
    setFilter('')
    setHighlightedIdx(-1)
  }

  const handleSelect = (val: string, refocus = false) => {
    onChange(val)
    closeList(refocus)
  }

  const handleTriggerKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (selectDisabled) return
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation()
      openList()
      return
    }
    // litera / cyfra: otwórz od razu z wpisanym znakiem (jak w natywnym <select>)
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
      e.preventDefault()
      e.stopPropagation()
      openList(e.key)
    }
  }

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    // Esc ma zamknąć listę, nie całe okno zlecenia
    e.stopPropagation()
    if (e.key === 'Tab') {
      // Tab idzie dalej do następnego pola; lista się zwija (fokus bez wymuszania)
      closeList(false)
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlightedIdx((p) => Math.min(p + 1, filtered.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlightedIdx((p) => Math.max(p - 1, -1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (highlightedIdx >= 0 && filtered[highlightedIdx]) {
        if (!isOptionDisabled?.(filtered[highlightedIdx])) {
          handleSelect(filtered[highlightedIdx], true)
        }
      } else if (filtered.length > 0) {
        const first = filtered.find((o) => !isOptionDisabled?.(o))
        if (first) handleSelect(first, true)
      }
    } else if (e.key === 'Escape') {
      e.preventDefault()
      closeList(true)
    }
  }

  return (
    <div className="searchable-select" ref={containerRef}>
      <button
        type="button"
        ref={triggerRef}
        className={`searchable-select__trigger${open ? ' searchable-select__trigger--open' : ''}${hasError ? ' searchable-select__trigger--error' : ''}${selectDisabled ? ' searchable-select__trigger--disabled' : ''}`}
        disabled={selectDisabled}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => {
          if (selectDisabled) return
          if (open) closeList(false)
          else openList()
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className={value ? '' : 'searchable-select__placeholder'}>{value || placeholder}</span>
        <span className="searchable-select__arrow" aria-hidden="true">▾</span>
      </button>
      {open && !selectDisabled && (
        <div className="searchable-select__dropdown">
          <input
            ref={inputRef}
            className="searchable-select__search"
            placeholder="Szukaj..."
            aria-label="Szukaj na liście"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setHighlightedIdx(-1)
            }}
            onKeyDown={handleKeyDown}
          />
          <div className="searchable-select__options" ref={optionsRef} role="listbox">
            {filtered.length === 0 ? (
              <div className="searchable-select__empty">Brak wyników</div>
            ) : (
              filtered.map((opt, idx) => {
                const disabled = isOptionDisabled?.(opt) ?? false
                return (
                  <div
                    key={opt}
                    role="option"
                    aria-selected={value === opt}
                    aria-disabled={disabled || undefined}
                    className={[
                      'searchable-select__option',
                      disabled ? 'searchable-select__option--disabled' : '',
                      highlightedIdx === idx ? 'searchable-select__option--highlighted' : '',
                      value === opt ? 'searchable-select__option--selected' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onClick={() => !disabled && handleSelect(opt)}
                  >
                    {opt}
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
