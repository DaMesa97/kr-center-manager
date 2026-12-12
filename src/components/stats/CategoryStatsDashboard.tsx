import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Label,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type LabelProps,
  type PieLabelRenderProps,
} from 'recharts'
import { oknoOkresu, parsujOkresKategorii, widokKategorii, type OkresKategorii, type PodsumowanieKategorii } from '../../lib/statsZlecenia'
import { OKRESY, isoDnia, zakresOkresu, type OkresId } from '../../lib/statFirma'
import { supabase } from '../../supabaseClient'
import Spinner from '../Spinner'

// 12.12 (uwaga właściciela: „tak jak Cała firma ma przedział czasowy, kategorie również powinny”): okres wspólny dla
// wszystkich kategorii, zapamiętany na tym komputerze. „Cała historia” = dotychczasowy widok (kafle z całej historii,
// wykresy z ostatnich N miesięcy).
type OkresKat = 'calosc' | 'rok' | OkresId
const OKRESY_KAT: ReadonlyArray<{ id: OkresKat; label: string }> = [
  { id: 'calosc', label: 'Cała historia' },
  { id: 'rok', label: 'Ten rok' },
  ...OKRESY.filter((opcja) => opcja.id !== 'zakres'),
  { id: 'zakres', label: 'Zakres…' },
]
const KLUCZ_OKRESU = 'stats.kategoria.okres'
const KLUCZ_ZAKRESU = 'stats.kategoria.zakres'
const czyOkresKat = (v: unknown): v is OkresKat => OKRESY_KAT.some((opcja) => opcja.id === v)

function czytajLS<T>(klucz: string, domyslna: T, ok: (v: unknown) => boolean): T {
  try {
    const raw = localStorage.getItem(klucz)
    if (raw == null) return domyslna
    const v = JSON.parse(raw) as unknown
    return ok(v) ? (v as T) : domyslna
  } catch {
    return domyslna
  }
}

const fmtLiczba = (n: number) => n.toLocaleString('pl-PL')
const fmtData = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso
}

function zakresKategorii(okres: OkresKat, dzis: Date, wlasny: { od: string; do: string }): { od: string; do: string } | null {
  if (okres === 'calosc') return null
  if (okres === 'rok') return { od: `${dzis.getFullYear()}-01-01`, do: isoDnia(dzis) }
  return zakresOkresu(okres, dzis, wlasny)
}

type Props = {
  category: string
  /** D47: gotowe zestawienia kategorii (z bazy — stat_zlecenia_podsumowanie — albo policzone ze zleceń na starej bazie) */
  podsumowanie: PodsumowanieKategorii | undefined
  loading: boolean
  /** nazwa firmy → nazwa grupy (warianty pisowni razem), z StatsView */
  canon?: (name: unknown) => string
  /** nazwa kategorii w nagłówkach (np. „Drzwi wewnętrzne” zamiast „DrzwiWewnetrzne”) */
  etykieta?: string
  /** 27.11: tylko sekcje liczone ze zleceń (bez „per system / model / kolor”) — drzwi wewnętrzne z Optimy nie mają tych pól
   *  w zleceniu; modele, kolory i rozmiary pokazuje pod spodem InternalDoorStatsDashboard */
  tylkoZlecenia?: boolean
}

// D47 (28.11): liczby liczy baza (albo podsumujZlecenia na starej bazie) — reguły jak dotąd, opisane w lib/statsZlecenia.ts:
// zrealizowane = data wydania albo RO zamknięte w Optimie; czasy realizacji i produkcja bez wspólnej daty z masowego
// przeniesienia z Excela 06.11 (codzienna synchronizacja liczy się normalnie, 11.12); produkcja wg miesiąca WYDANIA; top firm po scaleniu pisowni (canon).
export default function CategoryStatsDashboard({ category, podsumowanie, loading, canon, etykieta, tylkoZlecenia = false }: Props) {
  const nazwa = etykieta ?? category
  const [rangeMonths, setRangeMonths] = useState(12)

  // ── okres ──
  const [okres, setOkres] = useState<OkresKat>(() => czytajLS<OkresKat>(KLUCZ_OKRESU, 'calosc', czyOkresKat))
  const [wlasny, setWlasny] = useState<{ od: string; do: string }>(() =>
    czytajLS(KLUCZ_ZAKRESU, { od: '', do: '' }, (v) => !!v && typeof v === 'object'),
  )
  useEffect(() => {
    try {
      localStorage.setItem(KLUCZ_OKRESU, JSON.stringify(okres))
      localStorage.setItem(KLUCZ_ZAKRESU, JSON.stringify(wlasny))
    } catch {
      /* tryb prywatny */
    }
  }, [okres, wlasny])
  const zakres = useMemo(() => zakresKategorii(okres, new Date(), wlasny), [okres, wlasny])

  // dane i błąd z kluczem „kategoria|od|do” — po zmianie okresu / kategorii stare nie mignęły ani przez klatkę
  const kluczOkresu = zakres ? `${category}|${zakres.od}|${zakres.do}` : ''
  const [wynik, setWynik] = useState<{ klucz: string; dane: OkresKategorii | null; blad: string | null } | null>(null)
  const daneOkresu = wynik?.klucz === kluczOkresu ? wynik.dane : null
  const bladOkresu = wynik?.klucz === kluczOkresu ? wynik.blad : null
  const nr = useRef(0)
  const wczytajOkres = useCallback(async () => {
    const moj = ++nr.current
    setWynik(null)
    if (!zakres) return
    const klucz = `${category}|${zakres.od}|${zakres.do}`
    const { data, error } = await supabase.rpc('stat_kategoria_okres', { p_kategoria: category, p_od: zakres.od, p_do: zakres.do })
    if (moj !== nr.current) return
    if (error) {
      setWynik({ klucz, dane: null, blad: error.message })
      return
    }
    const d = parsujOkresKategorii(data)
    setWynik(d ? { klucz, dane: d, blad: null } : { klucz, dane: null, blad: 'brak danych (uprawnienia?)' })
  }, [category, zakres])
  useEffect(() => {
    void wczytajOkres()
  }, [wczytajOkres])

  const zOkresu = zakres != null
  const zrodlo = zOkresu ? daneOkresu?.podsumowanie : podsumowanie
  const okno = useMemo(() => (daneOkresu ? oknoOkresu(daneOkresu.od, daneOkresu.do, daneOkresu.krok) : undefined), [daneOkresu])
  const widok = useMemo(
    () => widokKategorii(zrodlo, rangeMonths, new Date(), canon, zOkresu ? okno : undefined),
    [zrodlo, rangeMonths, canon, zOkresu, okno],
  )
  const { bezPrawdziwejDaty, productionData, systemData, statusData, topCompaniesData, avgRealizationByMonth, byWeekday, byModel, byWingColor } = widok
  const avgRealizationDays = widok.realizacja?.avg ?? null
  const minRealizationDays = widok.realizacja?.min ?? null
  const maxRealizationDays = widok.realizacja?.max ?? null
  const liczbaZCzasem = widok.realizacja?.count ?? 0

  const pasek = (
    <div className="firma-stat__pasek" style={{ marginBottom: 12 }}>
      <div className="firma-stat__okresy" role="group" aria-label={`Okres statystyk ${nazwa}`}>
        {OKRESY_KAT.map((opcja) => (
          <button key={opcja.id} type="button" aria-pressed={okres === opcja.id} className={okres === opcja.id ? 'on' : ''} onClick={() => setOkres(opcja.id)}>
            {opcja.label}
          </button>
        ))}
      </div>
      {okres === 'zakres' && (
        <div className="firma-stat__zakres">
          <label>
            od <input type="date" className="search-input" value={zakres?.od ?? ''} onChange={(e) => setWlasny((w) => ({ ...w, od: e.target.value }))} />
          </label>
          <label>
            do <input type="date" className="search-input" value={zakres?.do ?? ''} onChange={(e) => setWlasny((w) => ({ ...w, do: e.target.value }))} />
          </label>
        </div>
      )}
      {zakres && (
        <span className="firma-stat__okres-tekst">
          {zakres.od === zakres.do ? fmtData(zakres.od) : `${fmtData(zakres.od)} – ${fmtData(zakres.do)}`}
        </span>
      )}
    </div>
  )

  if (zOkresu && bladOkresu) {
    // bez wykresów — puste osie z zerami wyglądałyby jak prawdziwe zera
    return (
      <div className="stats-dashboard">
        {pasek}
        <div className="pasek-bledu" role="alert">
          Nie udało się wczytać statystyk {nazwa} za okres ({bladOkresu}).{' '}
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => void wczytajOkres()}>
            Spróbuj ponownie
          </button>
        </div>
      </div>
    )
  }

  if (zOkresu ? !daneOkresu : loading) {
    return (
      <div className="stats-dashboard">
        {pasek}
        <Spinner center label="Ładowanie…" />
      </div>
    )
  }

  const opisOkresu = zOkresu ? 'wybrany okres' : 'cała historia'
  // jak „Cała firma”: zlecenie logiczne liczy się raz — skrzydło STA pary Disting Plus w Disting; zestaw Titan (12.12) w osobnej kategorii Titan
  const PARY = 'Jak w „Cała firma”: skrzydło STA pary Disting Plus liczy się w Disting, a zestaw Titan (STA+ST+Bastion) raz, w osobnej kategorii Titan — nie ma go w STA, ST ani Bastionie.'
  const notka = { fontWeight: 400, fontSize: '0.8em', color: '#6b7280' } as const

  return (
    <div className="stats-dashboard">
      {pasek}
      {daneOkresu && (
        <div className="firma-stat__kafle" style={{ marginBottom: 12 }}>
          <div
            className="firma-stat__kafel"
            title={`Duża liczba: zlecenia ${nazwa} z datą zamówienia w wybranym okresie. Mała: ile sztuk jest w tych zleceniach razem — jedno zlecenie może mieć kilka sztuk. ${PARY} Anulowane nie liczą się.`}
          >
            <span>Przyjęte zlecenia</span>
            <b>{fmtLiczba(daneOkresu.przyjete)}</b>
            <small>{fmtLiczba(daneOkresu.przyjete_szt)} szt. w tych zleceniach</small>
          </div>
          <div
            className="firma-stat__kafel"
            title={`Duża liczba: zlecenia ${nazwa} z datą wydania w wybranym okresie. Mała: ile sztuk wydano w tych zleceniach razem. ${PARY} Hurtowe przeniesienie z Excela z 06.11 nie liczy się.`}
          >
            <span>Wydane zlecenia</span>
            <b>{fmtLiczba(daneOkresu.wydane)}</b>
            <small>{fmtLiczba(daneOkresu.wydane_szt)} szt. w tych zleceniach</small>
          </div>
        </div>
      )}
      <div className="stats-grid-full">
        <div className="stats-card">
          <h3>Średni czas realizacji — {nazwa} <span className="stats-period-note" style={notka}>{zOkresu ? '(zlecenia wydane w wybranym okresie)' : '(kafelki: cała historia; wykres: wybrany okres)'}</span></h3>
          {bezPrawdziwejDaty > 0 && (
            <p className="stats-note" style={{ color: '#b45309', margin: '0 0 8px' }}>
              Pominięto {bezPrawdziwejDaty} zleceń przeniesionych hurtem z Excela 06.11 (jedna wspólna data wydania) — czas realizacji i wykres produkcji liczone tylko z prawdziwych dat.
            </p>
          )}

          {avgRealizationDays === null ? (
            <p style={{ color: '#6b7280', padding: '20px 0' }}>{bezPrawdziwejDaty > 0 ? 'Brak zamówień z prawdziwą datą wydania' : 'Brak zrealizowanych zamówień w tej kategorii'}</p>
          ) : (
            <>
              <div className="stats-kpi-row">
                <div className="stats-kpi">
                  <div className="stats-kpi-value">{avgRealizationDays}</div>
                  <div className="stats-kpi-label">dni średnio</div>
                </div>
                <div className="stats-kpi">
                  <div className="stats-kpi-value">{minRealizationDays}</div>
                  <div className="stats-kpi-label">minimum</div>
                </div>
                <div className="stats-kpi">
                  <div className="stats-kpi-value">{maxRealizationDays}</div>
                  <div className="stats-kpi-label">maksimum</div>
                </div>
                <div className="stats-kpi">
                  <div className="stats-kpi-value">{liczbaZCzasem}</div>
                  <div className="stats-kpi-label">zamówień</div>
                </div>
              </div>

              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={avgRealizationByMonth}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="month" />
                  <YAxis label={{ value: 'Dni', angle: -90, position: 'insideLeft' }} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="avg"
                    name="Średni czas (dni)"
                    stroke="#10b981"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            </>
          )}
        </div>
      </div>

      <div className="stats-grid">
        <div className="stats-card">
          <div className="stats-card-header">
            <h3 title={`Suma drzwi z wydanych zleceń wg ${daneOkresu?.krok === 'dzien' ? 'dnia' : 'miesiąca'} daty wydania`}>Produkcja w czasie {nazwa}</h3>
            {!zOkresu && <select
              className="day-filter"
              value={rangeMonths}
              onChange={(e) => setRangeMonths(Number(e.target.value))}
            >
              <option value={3}>3 miesiące</option>
              <option value={6}>6 miesięcy</option>
              <option value={12}>12 miesięcy</option>
              <option value={24}>24 miesiące</option>
            </select>}
          </div>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={productionData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="month" />
              <YAxis />
              <Tooltip />
              <Legend />
              <Line type="monotone" dataKey="qty" name="Ilość drzwi" stroke="#3b82f6" strokeWidth={2} dot />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {!tylkoZlecenia && <div className="stats-card">
          <h3>Rozkład per system (zrealizowane) {nazwa}{zOkresu && <span style={notka}> (wydane w okresie)</span>}</h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={systemData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" />
              <YAxis />
              <Tooltip />
              <Legend />
              <Bar dataKey="value" name="Ilość drzwi" fill="#8b5cf6" />
            </BarChart>
          </ResponsiveContainer>
        </div>}

        <div className="stats-card">
          <h3 title={zOkresu ? 'Zlecenia przyjęte w wybranym okresie — co się z nimi dzieje teraz' : undefined}>Status zamówień {nazwa}{zOkresu && <span style={notka}> (przyjęte w okresie)</span>}</h3>
          {(() => {
            const total = statusData.reduce((s, d) => s + (Number(d.value) || 0), 0)
            return (
          <ResponsiveContainer width="100%" height={320}>
            <PieChart>
              <Pie
                data={statusData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={62}
                outerRadius={98}
                paddingAngle={2}
                minAngle={3}
                labelLine={false}
                label={(p: PieLabelRenderProps) => {
                  // procent w środku tylko dla wystarczająco dużych wycinków
                  if (!p.value || !p.percent || p.percent < 0.08) return null
                  const RAD = Math.PI / 180
                  const inner = Number(p.innerRadius) || 0
                  const outer = Number(p.outerRadius) || 0
                  const r = inner + (outer - inner) * 0.5
                  const x = Number(p.cx) + r * Math.cos(-Number(p.midAngle) * RAD)
                  const y = Number(p.cy) + r * Math.sin(-Number(p.midAngle) * RAD)
                  return (
                    <text x={x} y={y} fill="#fff" fontSize={13} fontWeight={700} textAnchor="middle" dominantBaseline="central">
                      {Math.round(p.percent * 100)}%
                    </text>
                  )
                }}
              >
                {statusData.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} stroke="#fff" strokeWidth={2} />
                ))}
                <Label
                  position="center"
                  content={(props: LabelProps) => {
                    // Pie podaje polarny viewBox (cx/cy środka)
                    const vb = (props.viewBox ?? {}) as { cx?: number; cy?: number }
                    const cx = vb.cx ?? 0
                    const cy = vb.cy ?? 0
                    return (
                      <g>
                        <text x={cx} y={cy - 8} textAnchor="middle" fontSize={26} fontWeight={800} fill="#1e293b">{total}</text>
                        <text x={cx} y={cy + 14} textAnchor="middle" fontSize={12} fill="#64748b">drzwi łącznie</text>
                      </g>
                    )
                  }}
                />
              </Pie>
              <Tooltip formatter={(value: unknown, name: unknown) => [`${value} szt.`, String(name)]} />
              <Legend
                verticalAlign="bottom"
                height={36}
                formatter={(value: unknown) => {
                  const item = statusData.find((d) => d.name === value)
                  const v = item?.value ?? 0
                  const pct = total > 0 ? Math.round((v / total) * 100) : 0
                  return `${value}: ${v} (${pct}%)`
                }}
              />
            </PieChart>
          </ResponsiveContainer>
            )
          })()}
        </div>

        <div className="stats-card">
          <h3>Top 10 firm {nazwa} <span style={notka}>({zOkresu ? 'przyjęte w okresie' : opisOkresu}, bez anulowanych)</span></h3>
          <ResponsiveContainer width="100%" height={400}>
            <BarChart data={topCompaniesData} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" />
              <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="value" name="Ilość drzwi" fill="#10b981" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="stats-grid-full">
        <div className="stats-card">
          <h3>Zamówienia per dzień tygodnia — {nazwa}{zOkresu && <span style={notka}> (przyjęte w okresie)</span>}</h3>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={byWeekday}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" />
              <YAxis />
              <Tooltip />
              <Bar dataKey="value" name="Ilość drzwi" fill="#06b6d4" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {!tylkoZlecenia && <div className="stats-grid-full">
        <div className="stats-card">
          <h3>Rozkład per model — {nazwa} <span style={notka}>({zOkresu ? 'przyjęte w okresie, bez anulowanych' : 'wszystkie nieanulowane'})</span></h3>
          <ResponsiveContainer width="100%" height={450}>
            <BarChart data={byModel} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" />
              <YAxis type="category" dataKey="name" width={180} />
              <Tooltip />
              <Bar dataKey="value" name="Ilość drzwi" fill="#8b5cf6" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>}

      {!tylkoZlecenia && <div className="stats-grid-full">
        <div className="stats-card">
          <h3>Rozkład per kolor skrzydła — {nazwa} <span style={notka}>({zOkresu ? 'przyjęte w okresie, bez anulowanych' : 'wszystkie nieanulowane'})</span></h3>
          <ResponsiveContainer width="100%" height={450}>
            <BarChart data={byWingColor} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" />
              <YAxis type="category" dataKey="name" width={180} />
              <Tooltip />
              <Bar dataKey="value" name="Ilość drzwi" fill="#ec4899" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>}
    </div>
  )
}
