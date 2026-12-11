// =====================================================================
// DataTable — JEDEN komponent tabeli dla całej apki.
// Daje za darmo: wrapper z górnym paskiem przewijania, sortowanie po
// kliknięciu nagłówka (kolumny z `sortValue`), resize kolumn przeciąganiem
// krawędzi nagłówka (lib/columnResize), pusty stan i style .orders-table.
//
// Użycie:
//   <DataTable
//     rows={items}
//     rowKey={(r) => r.id}
//     columns={[
//       { key: 'code', label: 'KOD', render: (r) => r.code, sortValue: (r) => r.code },
//       { key: 'qty', label: 'ILOŚĆ', render: (r) => r.qty, align: 'right' },
//     ]}
//     emptyText="Brak danych."
//   />
// =====================================================================
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type MouseEvent, type MutableRefObject, type ReactNode } from 'react'
import { TopScrollTableWrapper } from './TopScrollTableWrapper'
import { sortRows, toggleSort, type SortState } from '../lib/tableSort'
import { applySavedColumnWidths, attachColumnResize } from '../lib/columnResize'
import { krokPietrowania, type StanPietrowania } from '../lib/pietrowanieKolumn'
import { useBladPobrania } from '../lib/bledyPobrania'

export type DataTableColumn<T> = {
  /** Unikalny klucz kolumny (też klucz sortowania). */
  key: string
  /** Treść nagłówka. */
  label: ReactNode
  /** Tooltip nagłówka. */
  title?: string
  /** Zawartość komórki. */
  render: (row: T, index: number) => ReactNode
  /** Podanie = kolumna sortowalna (wartość do porównań, patrz lib/tableSort). */
  sortValue?: (row: T) => unknown
  align?: 'left' | 'center' | 'right'
  /** Klasa na <th> i każdym <td> kolumny. */
  className?: string
  thClassName?: string
  tdClassName?: string | ((row: T) => string | undefined)
  tdStyle?: CSSProperties | ((row: T) => CSSProperties | undefined)
  thStyle?: CSSProperties
  /** Atrybut title komórki (np. pełny tekst przy ucinaniu). */
  tdTitle?: (row: T) => string | undefined
  /** Klik w komórkę NIE odpala onRowClick (checkboxy, przyciski akcji, data wydania). */
  stopRowClick?: boolean
  /**
   * Klucz kolumny-matki: gdy tabela NIE mieści się na ekranie, ta kolumna chowa
   * się pod matką (w tej samej komórce, mniejszym tekstem). Gdy się mieści —
   * zwykła osobna kolumna. Nie łączyć z przyklejonymi kolumnami ani colgroup.
   */
  stackUnder?: string
  /** Stały podpis pod etykietą nagłówka — kolumna, która ZAWSZE pokazuje dwie wartości (np. MODEL / system). */
  headerSub?: ReactNode
}

type VisibleColumn<T> = { col: DataTableColumn<T>; subs: DataTableColumn<T>[] }

type Props<T> = {
  rows: T[]
  columns: DataTableColumn<T>[]
  rowKey: (row: T, index: number) => string | number
  /** Dodatkowe klasy tabeli (obok bazowej orders-table). */
  className?: string
  tableStyle?: CSSProperties
  /** Dodatkowe klasy wrappera (obok table-wrapper). */
  wrapperClassName?: string
  wrapperStyle?: CSSProperties
  /** Ref do wrappera (np. pomiar szerokości zamrożonej kolumny). */
  tableWrapperRef?: MutableRefObject<HTMLDivElement | null>
  /** false = bez wrappera/paska (np. tabela w modalu, która ma własny kontener). */
  wrapped?: boolean
  /** Opcjonalny <colgroup> (szerokości kolumn podpięte pod CSS col.*). */
  colgroup?: ReactNode
  emptyText?: ReactNode
  /**
   * Źródło danych w rejestrze błędów pobierania (lib/bledyPobrania), np. 'zlecenia', 'magazyn.ruchy'.
   * Gdy ostatnie wczytanie się nie udało: pusta tabela pokazuje błąd i „Spróbuj ponownie” zamiast emptyText,
   * a tabela z wierszami — pasek „lista może być nieaktualna” (audyt UX #9).
   */
  zrodlo?: string | readonly string[]
  /** Treść zamiast wierszy, gdy loading = true. */
  loading?: boolean
  loadingText?: ReactNode
  rowClassName?: (row: T, index: number) => string | undefined
  rowStyle?: (row: T, index: number) => CSSProperties | undefined
  rowTitle?: (row: T, index: number) => string | undefined
  onRowClick?: (row: T, e: MouseEvent<HTMLTableRowElement>) => void
  /**
   * Dwuklik w wiersz (np. formularz zlecenia). Pomija komórki ze stopRowClick i kontrolki (przyciski, pola);
   * zaznaczenie słowa, które przeglądarka robi przy dwukliku, jest czyszczone.
   */
  onRowDoubleClick?: (row: T, e: MouseEvent<HTMLTableRowElement>) => void
  /** Pozostałe atrybuty <tr> (np. draggable + onDragStart/onDragOver do zmiany kolejności). */
  rowProps?: (row: T, index: number) => HTMLAttributes<HTMLTableRowElement> | undefined
  /** Dodatkowe wiersze pod danym wierszem (rozwinięcia, szczegóły). */
  renderAfterRow?: (row: T, index: number) => ReactNode
  /**
   * Furtka na wiersze innego typu (nagłówek grupy, podsumowanie dokumentu ze
   * scalonymi komórkami): zwróć własny <tr>, a undefined = zwykły wiersz z kolumn.
   */
  renderRow?: (row: T, index: number) => ReactNode | undefined
  /** Dodatkowe wiersze nagłówka NAD wierszem kolumn (np. grupy z colSpan). */
  headerTop?: ReactNode
  /** Zawartość <tfoot> (np. sumy). */
  footer?: ReactNode
  /** Sortowanie startowe (niekontrolowane). */
  defaultSort?: SortState
  /** Sortowanie kontrolowane z zewnątrz (np. gdy widok sam musi znać kolejność). */
  sort?: SortState
  onSortChange?: (s: SortState) => void
  /** Chowanie kolumn po kluczu (np. układ Biuro / Produkcja na liście zleceń) — bez zmiany definicji kolumn. */
  ukryjKolumne?: (key: string) => boolean
}

export default function DataTable<T>({
  rows,
  columns: kolumnyWe,
  rowKey,
  className,
  tableStyle,
  wrapperClassName,
  wrapperStyle,
  tableWrapperRef,
  wrapped = true,
  colgroup,
  emptyText = 'Brak danych.',
  zrodlo,
  loading,
  loadingText = 'Ładowanie…',
  rowClassName,
  rowStyle,
  rowTitle,
  onRowClick,
  onRowDoubleClick,
  rowProps,
  renderAfterRow,
  renderRow,
  headerTop,
  footer,
  defaultSort = null,
  sort: sortProp,
  onSortChange,
  ukryjKolumne,
}: Props<T>) {
  const bladPobrania = useBladPobrania(zrodlo)
  // Układ kolumn (Biuro / Produkcja): chowamy po kluczu; kolumna piętrowana pod schowaną staje się zwykłą
  const columns = useMemo(() => {
    if (!ukryjKolumne) return kolumnyWe
    const ukryte = new Set(kolumnyWe.filter((c) => ukryjKolumne(c.key)).map((c) => c.key))
    if (ukryte.size === 0) return kolumnyWe
    return kolumnyWe
      .filter((c) => !ukryte.has(c.key))
      .map((c) => (c.stackUnder && ukryte.has(c.stackUnder) ? { ...c, stackUnder: undefined } : c))
  }, [kolumnyWe, ukryjKolumne])
  const tableRef = useRef<HTMLTableElement>(null)
  // resize kolumn: przeciąganie krawędzi nagłówka; szerokości per KLUCZ kolumny,
  // tabela rozpoznawana po kluczach WSZYSTKICH kolumn (stałe mimo piętrowania)
  // klucz z kolumn PRZED układem Biuro/Produkcja — zapamiętane szerokości wspólne dla układów
  const tableKey = useMemo(() => kolumnyWe.map((c) => c.key).join('|'), [kolumnyWe])
  const tableKeyRef = useRef(tableKey)
  tableKeyRef.current = tableKey
  useEffect(
    () => (tableRef.current ? attachColumnResize(tableRef.current, () => tableKeyRef.current) : undefined),
    [],
  )
  useLayoutEffect(() => {
    if (tableRef.current) applySavedColumnWidths(tableRef.current, tableKey)
  })

  // Piętrowanie „na miarę ekranu”, STOPNIOWE: rysujemy szeroko i mierzymy kolumny;
  // jak tabela nie mieści się w kontenerze — chowamy pod matki tylko tyle kolumn ze
  // stackUnder (w kolejności deklaracji), ile trzeba. Wcześniej było „wszystko albo
  // nic” i na szerokim ekranie tabela składała się cała, zostawiając pół ekranu pustki.
  // Gdy po spiętrowaniu nadal nie wchodzi (pod-wiersz poszerzył matkę) — dokładamy
  // kolejną; gdy okno urośnie — rozkładamy z powrotem (z histerezą 24 px).
  const hasStack = columns.some((c) => c.stackUnder)
  const stackableKeys = useMemo(() => {
    const keys = new Set(columns.map((c) => c.key))
    return columns.filter((c) => c.stackUnder && keys.has(c.stackUnder)).map((c) => c.key)
  }, [columns])
  const [stackedKeys, setStackedKeys] = useState<string[]>([])
  const wideWidthsRef = useRef<Map<string, number> | null>(null)
  const noUnstackBelowRef = useRef(0)
  // zmiana układu kolumn (Biuro / Produkcja): stary stan piętrowania dotyczył innego zestawu kolumn — od nowa
  // (funkcja w obiekcie — useState wywołałby samą funkcję jako inicjalizator)
  const [ukladPoprz, setUkladPoprz] = useState({ f: ukryjKolumne })
  if (ukladPoprz.f !== ukryjKolumne) {
    setUkladPoprz({ f: ukryjKolumne })
    setStackedKeys([])
  }
  // przed efektem piętrowania (kolejność efektów = kolejność deklaracji): stare pomiary szerokości do kosza
  useLayoutEffect(() => {
    wideWidthsRef.current = null
    noUnstackBelowRef.current = 0
  }, [ukryjKolumne])
  useLayoutEffect(() => {
    const table = tableRef.current
    const box = table?.parentElement
    if (!hasStack || !table || !box) return
    const headerRow = () => {
      const rows = table.tHead?.rows
      return rows && rows.length ? Array.from(rows[rows.length - 1].cells) : []
    }
    // decyzja w lib/pietrowanieKolumn (testowana bez DOM); #172: pętla schowaj ↔ rozłóż → React #185
    const check = () => {
      const stan: StanPietrowania = { stacked: stackedKeys, widths: wideWidthsRef.current, noUnstackBelow: noUnstackBelowRef.current }
      const nowy = krokPietrowania(stan, stackableKeys, {
        avail: box.clientWidth,
        scrollWidth: table.scrollWidth,
        zmierzKolumny: () => {
          const m = new Map<string, number>()
          for (const th of headerRow()) if (th.dataset.colKey) m.set(th.dataset.colKey, th.getBoundingClientRect().width)
          return m
        },
      })
      if (nowy === stan) return
      wideWidthsRef.current = nowy.widths
      noUnstackBelowRef.current = nowy.noUnstackBelow
      if (nowy.stacked !== stan.stacked) setStackedKeys(nowy.stacked)
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(box)
    return () => ro.disconnect()
  }, [hasStack, stackableKeys, stackedKeys, columns, rows])

  const visible = useMemo<VisibleColumn<T>[]>(() => {
    // tylko klucze, które w bieżącym zestawie da się spiętrować (inaczej kolumna znikałaby bez matki)
    const dozwolone = new Set(stackableKeys)
    const aktywne = stackedKeys.filter((k) => dozwolone.has(k))
    if (aktywne.length === 0) return columns.map((col) => ({ col, subs: [] }))
    const hidden = new Set(aktywne)
    const subsBy = new Map<string, DataTableColumn<T>[]>()
    for (const c of columns) {
      if (c.stackUnder && hidden.has(c.key)) subsBy.set(c.stackUnder, [...(subsBy.get(c.stackUnder) ?? []), c])
    }
    return columns
      .filter((c) => !hidden.has(c.key))
      .map((col) => ({ col, subs: subsBy.get(col.key) ?? [] }))
  }, [columns, stackedKeys, stackableKeys])

  const [sortInner, setSortInner] = useState<SortState>(defaultSort)
  const controlled = sortProp !== undefined
  const sort = controlled ? sortProp : sortInner

  const handleSort = (key: string) => {
    const next = toggleSort(sort, key)
    if (!controlled) setSortInner(next)
    onSortChange?.(next)
  }

  const getters = useMemo(() => {
    const g: Record<string, (row: T) => unknown> = {}
    // z kolumn PRZED układem Biuro/Produkcja — sortowanie po schowanej kolumnie dalej działa
    for (const c of kolumnyWe) if (c.sortValue) g[c.key] = c.sortValue
    return g
  }, [kolumnyWe])

  const sortedRows = useMemo(() => sortRows(rows, sort, getters), [rows, sort, getters])

  // Renderowanie porcjami: duże zakładki (tysiące wierszy) nie budują całego
  // DOM od razu — rysujemy pierwsze CHUNK, a wiersz-sentinel na dole dogrywa
  // kolejne porcje gdy zbliża się do ekranu. Sortowanie/filtr działają na
  // pełnych danych; licznik NIE resetuje się przy aktualizacjach realtime,
  // żeby nie zwijać tabeli komuś, kto doscrollował głębiej.
  const CHUNK = 300
  const [visibleCount, setVisibleCount] = useState(CHUNK)
  const hasMore = !loading && sortedRows.length > visibleCount
  const shownRows = hasMore ? sortedRows.slice(0, visibleCount) : sortedRows
  const sentinelRef = useRef<HTMLTableRowElement | null>(null)
  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return
    // root = najbliższy przewijany przodek — z root:null (viewport) rootMargin
    // nie działał dla tabel przewijanych wewnątrz .table-wrapper i porcje
    // doładowywały się dopiero, gdy sentinel był fizycznie widoczny
    // Ale tylko gdy wrapper NAPRAWDĘ przewija w pionie: .table-wrapper bez max-height
    // rośnie z treścią, sentinel zawsze się w nim „przecina” i porcje dogrywały się
    // lawinowo (kilkanaście renderów zamiast jednego) — wtedy obserwujemy viewport.
    const wrapper = el.closest('.table-wrapper, .orders-table-wrapper')
    const scrollsVertically =
      wrapper instanceof HTMLElement &&
      /(auto|scroll)/.test(getComputedStyle(wrapper).overflowY) &&
      wrapper.scrollHeight > wrapper.clientHeight + 1
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setVisibleCount((c) => c + CHUNK)
      },
      { root: scrollsVertically ? wrapper : null, rootMargin: '600px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, visibleCount])

  // Zmiana sortowania = nowa kolejność od góry: wracamy do pierwszej porcji,
  // zamiast od razu renderować tysiące wierszy po głębokim przewinięciu
  useEffect(() => {
    setVisibleCount(CHUNK)
  }, [sort])

  const alignStyle = (a?: DataTableColumn<T>['align']): CSSProperties | undefined =>
    a && a !== 'left' ? { textAlign: a } : undefined

  const header = (
    <thead>
      {headerTop}
      <tr>
        {visible.map(({ col: c, subs }) => {
          const style = { ...alignStyle(c.align), ...c.thStyle }
          // pod-etykiety spiętrowanych kolumn — każda sortuje po swojej kolumnie
          const subLabels = (subs.length > 0 || c.headerSub) && (
            <span className="dt-stack-th-subs">
              {c.headerSub && <span className="dt-stack-th-sub">{c.headerSub}</span>}
              {subs.map((sc) => {
                const on = sort?.key === sc.key
                return (
                  <span
                    key={sc.key}
                    className={`dt-stack-th-sub ${sc.sortValue ? 'dt-stack-th-sub--sortable' : ''} ${on ? 'dt-stack-th-sub--active' : ''}`}
                    title={sc.title ?? (typeof sc.label === 'string' ? sc.label : undefined)}
                    onClick={
                      sc.sortValue
                        ? (e) => {
                            e.stopPropagation()
                            handleSort(sc.key)
                          }
                        : undefined
                    }
                  >
                    {sc.label}
                    {sc.sortValue && on && (sort?.dir === 'asc' ? ' ▲' : ' ▼')}
                  </span>
                )
              })}
            </span>
          )
          const cls = [c.className, c.thClassName].filter(Boolean).join(' ') || undefined
          if (!c.sortValue) {
            return (
              <th key={c.key} data-col-key={c.key} className={cls} style={style} title={c.title}>
                {c.label}
                {subLabels}
              </th>
            )
          }
          const active = sort?.key === c.key
          const arrow = !active ? '⇅' : sort?.dir === 'asc' ? '▲' : '▼'
          return (
            <th
              key={c.key}
              data-col-key={c.key}
              className={`th-sortable ${active ? 'th-sortable--active' : ''} ${cls ?? ''}`}
              style={style}
              onClick={() => handleSort(c.key)}
              title={c.title ?? (typeof c.label === 'string' ? `Sortuj po: ${c.label}` : undefined)}
            >
              <span className="th-sortable-inner">
                {c.label}
                <span className={`th-sort-arrow ${active ? 'th-sort-arrow--on' : ''}`}>{arrow}</span>
              </span>
              {subLabels}
            </th>
          )
        })}
      </tr>
    </thead>
  )

  let body: ReactNode
  if (loading) {
    body = (
      <tr>
        <td colSpan={visible.length} className="data-table-empty">
          {loadingText}
        </td>
      </tr>
    )
  } else if (sortedRows.length === 0 && bladPobrania) {
    body = (
      <tr>
        <td colSpan={visible.length} className="data-table-empty data-table-blad" role="alert">
          <b>Nie udało się wczytać listy</b> — to nie znaczy, że jest pusta.
          <span className="data-table-blad-szczegol">{bladPobrania.komunikat}</span>
          {bladPobrania.ponow && (
            <button type="button" className="btn btn-sm" onClick={bladPobrania.ponow}>
              Spróbuj ponownie
            </button>
          )}
        </td>
      </tr>
    )
  } else if (sortedRows.length === 0) {
    body = (
      <tr>
        <td colSpan={visible.length} className="data-table-empty">
          {emptyText}
        </td>
      </tr>
    )
  } else {
    const defaultRow = (row: T, i: number) => (
      <tr
        {...rowProps?.(row, i)}
        className={rowClassName?.(row, i)}
        style={{ ...rowStyle?.(row, i), ...(onRowClick ? { cursor: 'pointer' } : null) }}
        title={rowTitle?.(row, i)}
        onClick={
          onRowClick
            ? (e) => {
                // Zaznaczanie tekstu (kopiowanie numeru, klienta) nie otwiera okna zlecenia.
                if (e.detail > 1 || (window.getSelection()?.toString() ?? '').trim()) return
                onRowClick(row, e)
              }
            : undefined
        }
        onDoubleClick={
          onRowDoubleClick
            ? (e) => {
                const cel = e.target as HTMLElement | null
                if (cel?.closest?.('button, input, select, textarea, a, label, [data-no-row-dblclick]')) return
                window.getSelection()?.removeAllRanges()
                onRowDoubleClick(row, e)
              }
            : undefined
        }
      >
        {visible.map(({ col: c, subs }) => {
          const tdCls = typeof c.tdClassName === 'function' ? c.tdClassName(row) : c.tdClassName
          const tdSt = typeof c.tdStyle === 'function' ? c.tdStyle(row) : c.tdStyle
          return (
            <td
              key={c.key}
              className={[c.className, tdCls].filter(Boolean).join(' ') || undefined}
              style={{ ...alignStyle(c.align), ...tdSt }}
              title={c.tdTitle?.(row)}
              onClick={c.stopRowClick ? (e) => e.stopPropagation() : undefined}
              onDoubleClick={c.stopRowClick ? (e) => e.stopPropagation() : undefined}
            >
              {c.render(row, i)}
              {subs.map((sc) => (
                <div
                  key={sc.key}
                  className="dt-stack-sub"
                  title={sc.tdTitle?.(row)}
                  onClick={sc.stopRowClick ? (e) => e.stopPropagation() : undefined}
                  onDoubleClick={sc.stopRowClick ? (e) => e.stopPropagation() : undefined}
                >
                  {sc.render(row, i)}
                </div>
              ))}
            </td>
          )
        })}
      </tr>
    )
    body = shownRows.map((row, i) => (
      <Fragment key={rowKey(row, i)}>
        {renderRow?.(row, i) ?? defaultRow(row, i)}
        {renderAfterRow?.(row, i)}
      </Fragment>
    ))
  }

  const sentinel = hasMore && (
    <tr ref={sentinelRef}>
      <td colSpan={visible.length} className="data-table-empty">
        Ładowanie kolejnych… ({shownRows.length} z {sortedRows.length})
      </td>
    </tr>
  )

  const table = (
    <table ref={tableRef} className={`orders-table dt-table ${className ?? ''}`.trim()} style={tableStyle}>
      {colgroup}
      {header}
      <tbody>
        {bladPobrania && !loading && sortedRows.length > 0 && (
          <tr>
            <td colSpan={visible.length} className="data-table-blad data-table-blad--pasek" role="alert">
              Ostatnie odświeżenie się nie udało — lista może być nieaktualna.
              <span className="data-table-blad-szczegol">{bladPobrania.komunikat}</span>
              {bladPobrania.ponow && (
                <button type="button" className="btn btn-sm" onClick={bladPobrania.ponow}>
                  Spróbuj ponownie
                </button>
              )}
            </td>
          </tr>
        )}
        {body}
        {sentinel}
      </tbody>
      {footer && <tfoot>{footer}</tfoot>}
    </table>
  )

  if (!wrapped) return table
  return (
    <TopScrollTableWrapper
      className={`table-wrapper ${wrapperClassName ?? ''}`.trim()}
      style={wrapperStyle}
      tableWrapperRef={tableWrapperRef}
    >
      {table}
    </TopScrollTableWrapper>
  )
}
