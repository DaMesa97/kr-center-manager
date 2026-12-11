// Statystyki → Drzwi wewnętrzne → Reklamacje (29.11, Tymek: „pod te reklamacje potrzebny komplet statystyk”).
// Liczone z WZ reklamacyjnych wystawionych do zleceń drzwi wewnętrznych (anulowane pomijamy).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { fetchWzrStat } from '../../hooks/useWzrWew'
import { POWODY_WZR, statystykiReklamacji, type Rank, type WzrStatRow } from '../../lib/wzrWew'
import { useWspolnyOkres } from '../../lib/okresStatystyk'

const OKRESY = [3, 6, 12, 24] as const
const MIES = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru']
const miesiacLabel = (k: string) => {
  const [r, m] = k.split('-')
  return `${MIES[Number(m) - 1] ?? m} ${r.slice(2)}`
}

function Tabela({ tytul, wiersze, etykieta, pierwsza }: { tytul: string; wiersze: Rank[]; etykieta?: (k: string) => string; pierwsza: string }) {
  return (
    <div className="stats-card">
      <h3>{tytul}</h3>
      {wiersze.length === 0 ? (
        <p style={{ color: '#6b7280' }}>Brak danych.</p>
      ) : (
        <table className="reklamacje-wew-tabela">
          <thead><tr><th>{pierwsza}</th><th>WZ</th><th>Sztuk</th></tr></thead>
          <tbody>
            {wiersze.map((w) => (
              <tr key={w.klucz}><td>{etykieta ? etykieta(w.klucz) : w.klucz}</td><td>{w.n}</td><td>{w.szt.toLocaleString('pl-PL')}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export default function ReklamacjeWewStats() {
  const [miesiace, setMiesiace] = useWspolnyOkres(OKRESY, 12)
  const [rows, setRows] = useState<WzrStatRow[]>([])
  const [zlecen, setZlecen] = useState<number | null>(null)
  const [blad, setBlad] = useState<string | null>(null)
  const [ladowanie, setLadowanie] = useState(true)

  const wczytaj = useCallback(async () => {
    setLadowanie(true)
    const od = new Date()
    od.setMonth(od.getMonth() - miesiace)
    const r = await fetchWzrStat(od.toISOString())
    setRows(r.data)
    setZlecen(r.zlecen)
    setBlad(r.error)
    setLadowanie(false)
  }, [miesiace])
  useEffect(() => { void wczytaj() }, [wczytaj])

  const s = useMemo(() => statystykiReklamacji(rows, zlecen), [rows, zlecen])
  const wykres = s.wgMiesiaca.map((m) => ({ ...m, mies: miesiacLabel(m.klucz) }))

  return (
    <div className="reklamacje-wew">
      <div className="stats-card-header reklamacje-wew-head">
        <h2>Reklamacje (WZ reklamacyjne)</h2>
        <div className="reklamacje-wew-okres" role="group" aria-label="Okres reklamacji">
          {OKRESY.map((m) => (
            <button key={m} type="button" className={`btn btn-sm ${miesiace === m ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={miesiace === m} onClick={() => setMiesiace(m)}>
              {m} mies.
            </button>
          ))}
        </div>
      </div>
      {blad && <p style={{ color: "#b3261e" }}>{blad}</p>}
      {ladowanie ? (
        <p style={{ color: '#6b7280' }}>Liczę…</p>
      ) : (
        <>
          <div className="stats-kpi-row reklamacje-wew-kpi">
            <div className="stats-kpi"><div className="stats-kpi-value">{s.liczba}</div><div className="stats-kpi-label">WZ reklamacyjnych</div></div>
            <div className="stats-kpi"><div className="stats-kpi-value">{s.sztuk.toLocaleString('pl-PL')}</div><div className="stats-kpi-label">sztuk na WZ</div></div>
            <div className="stats-kpi">
              <div className="stats-kpi-value">{s.procentZlecen == null ? '—' : `${s.procentZlecen.toLocaleString('pl-PL')} %`}</div>
              <div className="stats-kpi-label">zleceń z reklamacją ({s.zlecen} z {zlecen ?? '—'})</div>
            </div>
            <div className="stats-kpi">
              <div className="stats-kpi-value">{s.dniMediana == null ? '—' : s.dniMediana}</div>
              <div className="stats-kpi-label">dni od wydania do reklamacji (mediana)</div>
            </div>
            {s.anulowane > 0 && <div className="stats-kpi"><div className="stats-kpi-value">{s.anulowane}</div><div className="stats-kpi-label">anulowanych (pominięte)</div></div>}
          </div>

          {s.liczba === 0 ? (
            <p className="help-note">Brak WZ reklamacyjnych do zleceń drzwi wewnętrznych w tym okresie. Wystawia się je w oknie zlecenia (Zamówienia → Drzwi wewnętrzne → zlecenie → „Nowy WZ reklamacyjny”).</p>
          ) : (
            <div className="stats-grid">
              <div className="stats-card">
                <h3>Reklamacje miesiąc po miesiącu</h3>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={wykres}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="mies" />
                    <YAxis allowDecimals={false} />
                    <Tooltip formatter={(v, n) => [Number(v).toLocaleString('pl-PL'), n === 'n' ? 'WZ' : 'Sztuk']} />
                    <Bar dataKey="n" name="n" fill="#b3261e" />
                    <Bar dataKey="szt" name="szt" fill="#f0a39a" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <Tabela tytul="Powód reklamacji" pierwsza="Powód" wiersze={s.wgPowodu} etykieta={(k) => POWODY_WZR[k] ?? k} />
              <Tabela tytul="Rodzaj elementu" pierwsza="Rodzaj" wiersze={s.wgRodzaju} />
              <Tabela tytul="Modele (top 10)" pierwsza="Model" wiersze={s.wgModelu} />
              <Tabela tytul="Kolory (top 10)" pierwsza="Kolor" wiersze={s.wgKoloru} />
              <Tabela tytul="Klienci (top 10)" pierwsza="Klient" wiersze={s.wgKlienta} />
              <Tabela tytul="Najczęściej reklamowane pozycje" pierwsza="Pozycja" wiersze={s.topPozycje} />
            </div>
          )}
        </>
      )}
    </div>
  )
}
