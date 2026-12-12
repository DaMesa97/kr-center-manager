import { mediana } from '../../lib/mediana'
import { useCallback, useEffect, useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
} from 'recharts'
import { supabase } from '../../supabaseClient'
import Spinner from '../Spinner'
import DataTable, { type DataTableColumn } from '../DataTable'
import { fetchAllPages } from '../../lib/fetchPaged'
import { localDateStr, minusMonths } from '../../lib/localDates'
import { dataWydaniaSzacunkowa, daysBetween } from '../../lib/companyStats'
import { useWspolnyOkres } from '../../lib/okresStatystyk'

// 12.12: Titan osobno (widok stat_zlecenia_v: zestaw STA+ST+Bastion = jedno zlecenie, wydane gdy wydane wszystkie nogi)
const PROD_CATEGORIES = ['STA', 'Disting', 'ST', 'Techniczne', 'Bastion', 'Titan', 'DrzwiWewnetrzne'] as const

const CAT_COLORS: Record<string, string> = {
  STA: '#005faf', Disting: '#4f46e5', ST: '#1d6d45',
  Techniczne: '#854d0e', Bastion: '#b3261e', Titan: '#7c2d12', DrzwiWewnetrzne: '#0369a1',
}

type Preset = 'month' | 'quarter' | 'halfyear' | 'year'

type CategoryStat = {
  category: string
  count: number
  avgDays: number
  medianDays: number
  minDays: number
  maxDays: number
}

type Bucket = { label: string; count: number }


function presetFromDate(preset: Preset): string {
  // runda 10: minusMonths zamiast setMonth (31.03 − 1 mies. dawało 3.03)
  const n = preset === 'month' ? 1 : preset === 'quarter' ? 3 : preset === 'halfyear' ? 6 : 12
  return localDateStr(minusMonths(new Date(), n))
}

export default function LeadTimeStatsView() {
  // wspólny okres Statystyk: Miesiąc / Kwartał / Pół roku / Rok = 1 / 3 / 6 / 12 mies.
  const [mies, setMies] = useWspolnyOkres([1, 3, 6, 12], 3)
  const preset: Preset = mies === 1 ? 'month' : mies === 6 ? 'halfyear' : mies === 12 ? 'year' : 'quarter'
  const setPreset = (p: Preset) => setMies({ month: 1, quarter: 3, halfyear: 6, year: 12 }[p])
  const [loading, setLoading] = useState(false)
  const [stats, setStats] = useState<CategoryStat[]>([])
  const [buckets, setBuckets] = useState<Bucket[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [blad, setBlad] = useState<string | null>(null)
  const [pominieteSzac, setPominieteSzac] = useState(0)

  const load = useCallback(async (p: Preset) => {
    setLoading(true)
    try {
      const fromDate = presetFromDate(p)
      // Pobierz wydane zamówienia (release_date ustawiona) z zakresu
      // (porcjami po 1000 — .limit(10000) i tak dawało max 1000 wierszy)
      type Row = { category: string; order_date: string | null; release_date: string | null; cancelled: unknown; szac: unknown; hurt: unknown }
      const { data, error } = await fetchAllPages<Row>((rFrom, rTo) =>
        supabase
          .from('stat_zlecenia_v')
          .select('id, category, order_date, release_date, cancelled:extra_fields->cancelled, szac:extra_fields->release_date_szacunkowa, hurt:extra_fields->wydanie_hurtowe')
          .not('release_date', 'is', null)
          .gte('release_date', fromDate)
          .order('release_date', { ascending: false })
          .order('id', { ascending: false })
          .range(rFrom, rTo)
          .overrideTypes<Row[], { merge: false }>(),
      )

      if (error) {
        console.error('[LeadTime]', error)
        setStats([]); setBuckets([]); setTotalCount(0)
        setBlad((error as { message?: string }).message ?? String(error)) // testy 27.11 (runda 3): było „Brak wydanych zamówień”
        return
      }
      setBlad(null)

      const byCategory = new Map<string, number[]>()
      const allDays: number[] = []

      let szacunkowe = 0
      for (const row of data) {
        if (row.cancelled === true) continue
        // wspólna data z masowego przeniesienia z Excela (06.11) — nie liczymy; codzienna synchronizacja tak (11.12)
        if (dataWydaniaSzacunkowa({ extra_fields: { release_date_szacunkowa: row.szac, wydanie_hurtowe: row.hurt }, release_date: row.release_date })) { szacunkowe++; continue }
        if (!row.order_date || !row.release_date) continue
        const d = daysBetween(row.order_date, row.release_date)
        if (d == null) continue
        const cat = String(row.category)
        if (!PROD_CATEGORIES.includes(cat as typeof PROD_CATEGORIES[number])) continue
        const arr = byCategory.get(cat) ?? []
        arr.push(d)
        byCategory.set(cat, arr)
        allDays.push(d)
      }

      const result: CategoryStat[] = []
      for (const cat of PROD_CATEGORIES) {
        const arr = byCategory.get(cat) ?? []
        if (arr.length === 0) continue
        result.push({
          category: cat,
          count: arr.length,
          avgDays: arr.reduce((s, v) => s + v, 0) / arr.length,
          medianDays: mediana(arr) ?? 0, // arr niepuste (pusta kategoria pominięta wyżej)
          minDays: Math.min(...arr),
          maxDays: Math.max(...arr),
        })
      }
      setStats(result)
      setTotalCount(allDays.length)
      setPominieteSzac(szacunkowe)

      // Rozkład w przedziałach
      const b: Bucket[] = [
        { label: '0–7 dni', count: allDays.filter((d) => d <= 7).length },
        { label: '8–14 dni', count: allDays.filter((d) => d > 7 && d <= 14).length },
        { label: '15–21 dni', count: allDays.filter((d) => d > 14 && d <= 21).length },
        { label: '22–42 dni', count: allDays.filter((d) => d > 21 && d <= 42).length },
        { label: '43+ dni', count: allDays.filter((d) => d > 42).length },
      ]
      setBuckets(b)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load(preset) }, [preset, load])

  const chartData = stats.map((s) => ({
    name: s.category === 'DrzwiWewnetrzne' ? 'Wewn.' : s.category,
    category: s.category,
    avg: Number(s.avgDays.toFixed(1)),
  }))

  return (
    <div className="leadtime-view">
      <div className="leadtime-presets">
        {(['month', 'quarter', 'halfyear', 'year'] as Preset[]).map((p) => (
          <button
            key={p}
            type="button"
            className={`btn btn-sm ${preset === p ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setPreset(p)}
          >
            {{ month: 'Miesiąc', quarter: 'Kwartał', halfyear: 'Pół roku', year: 'Rok' }[p]}
          </button>
        ))}
        {!loading && (
          <span className="leadtime-total">
            Przeanalizowano <strong>{totalCount}</strong> wydanych zamówień
            {pominieteSzac > 0 && <> · pominięto {pominieteSzac} przeniesionych hurtem z Excela 06.11 (jedna wspólna data wydania)</>}
          </span>
        )}
      </div>

      {loading ? (
        <Spinner center label="Ładowanie danych…" />
      ) : blad ? (
        <p className="no-results" role="alert" style={{ color: '#991b1b' }}>
          Nie udało się wczytać danych ({blad}).{' '}
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => void load(preset)}>Odśwież</button>
        </p>
      ) : stats.length === 0 ? (
        <p className="no-results">Brak wydanych zamówień w wybranym okresie.</p>
      ) : (
        <>
          <div className="leadtime-section">
            <h3 className="leadtime-section-title">Średni czas realizacji wg kategorii (dni)</h3>
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} tickLine={false} />
                <YAxis tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
                <Tooltip
                  formatter={(value) => [`${value} dni`, 'Średnio']}
                  contentStyle={{ fontSize: '0.8rem' }}
                />
                <Bar dataKey="avg" radius={[4, 4, 0, 0]}>
                  {chartData.map((d) => (
                    <Cell key={d.category} fill={CAT_COLORS[d.category] ?? '#64748b'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="leadtime-section">
            <h3 className="leadtime-section-title">Szczegóły wg kategorii</h3>
            <DataTable rows={stats} rowKey={(s) => s.category} columns={leadTimeColumns} />
          </div>

          <div className="leadtime-section">
            <h3 className="leadtime-section-title">Rozkład czasu realizacji</h3>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={buckets} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} tickLine={false} />
                <YAxis tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
                <Tooltip formatter={(value) => [`${value} zam.`, 'Liczba']} contentStyle={{ fontSize: '0.8rem' }} />
                <Bar dataKey="count" fill="#005faf" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </div>
  )
}

const leadTimeColumns: DataTableColumn<CategoryStat>[] = [
  {
    key: 'category',
    label: 'Kategoria',
    sortValue: (s) => s.category,
    render: (s) => (
      <span className="leadtime-cat-badge" style={{ background: CAT_COLORS[s.category] }}>
        {s.category === 'DrzwiWewnetrzne' ? 'Wewn.' : s.category}
      </span>
    ),
  },
  { key: 'count', label: 'Liczba', align: 'center', sortValue: (s) => s.count, render: (s) => s.count },
  {
    key: 'avg',
    label: 'Średnia',
    align: 'center',
    sortValue: (s) => s.avgDays,
    render: (s) => <strong>{s.avgDays.toFixed(1)} dni</strong>,
  },
  { key: 'median', label: 'Mediana', align: 'center', sortValue: (s) => s.medianDays, render: (s) => `${s.medianDays.toFixed(0)} dni` },
  { key: 'min', label: 'Min', align: 'center', tdStyle: { color: '#16a34a' }, sortValue: (s) => s.minDays, render: (s) => s.minDays },
  { key: 'max', label: 'Max', align: 'center', tdStyle: { color: '#dc2626' }, sortValue: (s) => s.maxDays, render: (s) => s.maxDays },
]
