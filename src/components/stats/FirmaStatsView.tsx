import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../supabaseClient'
import { CATEGORY_LABELS } from '../../constants'
import type { LeadTimeRule } from '../../types'
import { fetchAllPages } from '../../lib/fetchPaged'
import { summarizeDashboard, type DashboardRow } from '../../lib/dashboardCounts'
import { OKRESY, czyOkres, fmtCzas, parsujOkres, zakresOkresu, zlozTabele, type OkresId, type WierszOkresu } from '../../lib/statFirma'

const KLUCZ_OKRESU = 'stats.cala-firma.okres'
const KLUCZ_ZAKRESU = 'stats.cala-firma.zakres'

const fmt = (n: number) => n.toLocaleString('pl-PL')
const fmtData = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso
}

function czytaj<T>(klucz: string, domyslna: T, ok: (v: unknown) => boolean): T {
  try {
    const raw = localStorage.getItem(klucz)
    if (raw == null) return domyslna
    const v = JSON.parse(raw) as unknown
    return ok(v) ? (v as T) : domyslna
  } catch {
    return domyslna
  }
}

type Props = {
  /** klik w kategorię → zakładka statystyk tej kategorii */
  onKategoria?: (kategoria: string) => void
}

/**
 * Audyt UX etap 6: „Cała firma” — jeden okres dla wszystkiego na ekranie: kafle (przyjęte, wydane, po terminie,
 * reklamacje, średni czas realizacji) i tabela kategorii. Okres zapamiętany na tym komputerze.
 */
export default function FirmaStatsView({ onKategoria }: Props) {
  const [okres, setOkres] = useState<OkresId>(() => czytaj<OkresId>(KLUCZ_OKRESU, 'mies', czyOkres))
  const [wlasny, setWlasny] = useState<{ od: string; do: string }>(() =>
    czytaj(KLUCZ_ZAKRESU, { od: '', do: '' }, (v) => !!v && typeof v === 'object'),
  )
  useEffect(() => {
    try {
      localStorage.setItem(KLUCZ_OKRESU, JSON.stringify(okres))
      localStorage.setItem(KLUCZ_ZAKRESU, JSON.stringify(wlasny))
    } catch {
      /* tryb prywatny */
    }
  }, [okres, wlasny])

  const zakres = useMemo(() => zakresOkresu(okres, new Date(), wlasny), [okres, wlasny])

  // ── liczby okresu (baza) ──
  const [wiersze, setWiersze] = useState<WierszOkresu[] | null>(null)
  const [blad, setBlad] = useState<string | null>(null)
  const nr = useRef(0)
  const wczytajOkres = useCallback(async () => {
    const moj = ++nr.current
    setWiersze(null)
    setBlad(null)
    const { data, error } = await supabase.rpc('stat_firma_okres', { p_od: zakres.od, p_do: zakres.do })
    if (moj !== nr.current) return
    if (error) {
      setBlad(error.message)
      setWiersze([])
      return
    }
    setWiersze(parsujOkres(data))
  }, [zakres.od, zakres.do])
  useEffect(() => {
    void wczytajOkres()
  }, [wczytajOkres])

  // ── po terminie teraz (jak Pulpit) ──
  const [poTerminie, setPoTerminie] = useState<Record<string, number> | null>(null)
  const [bladTerminow, setBladTerminow] = useState<string | null>(null)
  const wczytajTerminy = useCallback(async () => {
    setBladTerminow(null)
    const [rows, reguly] = await Promise.all([
      fetchAllPages<DashboardRow>((from, to) =>
        supabase
          .from('orders')
          .select('id, category, linked_order_id, titan_group:extra_fields->>titan_group, order_date, system, production_stages, top_light, side_panel, side_panel_a, side_panel_b, bastion_frame_type')
          .is('release_date', null)
          .or('extra_fields->>cancelled.is.null,extra_fields->>cancelled.eq.false')
          .order('id', { ascending: true })
          .range(from, to)
          .overrideTypes<DashboardRow[], { merge: false }>(),
      ),
      supabase.from('order_lead_time_rules').select('*'),
    ])
    if (rows.error || reguly.error) {
      setBladTerminow((rows.error ?? reguly.error)?.message ?? 'błąd')
      setPoTerminie({})
      return
    }
    const s = summarizeDashboard(rows.data, (reguly.data ?? []) as LeadTimeRule[])
    setPoTerminie({ ...s.overdueByStatCategory, ...(s.technicalOverdue ? { Techniczne: s.technicalOverdue } : {}) })
  }, [])
  useEffect(() => {
    void wczytajTerminy()
  }, [wczytajTerminy])

  const tabela = useMemo(() => (wiersze ? zlozTabele(wiersze, poTerminie ?? {}) : null), [wiersze, poTerminie])
  const s = tabela?.suma
  const wczytuje = wiersze === null
  // 12.12: podpowiedź po najechaniu — co znaczy duża i mała liczba (pytanie właściciela o „małe cyfry”)
  const LICZENIE = 'Para Disting Plus i zestaw Titan liczą się jako jedno zlecenie; anulowane nie liczą się wcale.'
  const kafle: Array<{ l: string; v: string; d: string; t: string; czerwony?: boolean }> = [
    {
      l: 'Przyjęte zlecenia',
      v: s ? fmt(s.przyjete) : '…',
      d: s ? `${fmt(s.przyjete_szt)} szt. w tych zleceniach` : '',
      t: `Duża liczba: zlecenia z datą zamówienia w wybranym okresie. Mała: ile sztuk (drzwi, skrzydeł, okien) jest w tych zleceniach razem — jedno zlecenie może mieć kilka sztuk. ${LICZENIE}`,
    },
    {
      l: 'Wydane zlecenia',
      v: s ? fmt(s.wydane) : '…',
      d: s ? `${fmt(s.wydane_szt)} szt. w tych zleceniach` : '',
      t: `Duża liczba: zlecenia z datą wydania w wybranym okresie. Mała: ile sztuk (drzwi, skrzydeł, okien) wydano w tych zleceniach razem. ${LICZENIE} Hurtowe przeniesienie z Excela z 06.11 (jedna wspólna data) nie liczy się.`,
    },
    {
      l: 'Po terminie teraz',
      v: poTerminie ? fmt(s?.poTerminie ?? Object.values(poTerminie).reduce((a, b) => a + b, 0)) : '…',
      d: 'niewydane, wg reguł terminów',
      t: 'Niewydane zlecenia, którym minął termin wg reguł terminów (dni robocze, bez świąt i przerw). Stan na teraz — nie zależy od wybranego okresu.',
      czerwony: true,
    },
    { l: 'Reklamacje', v: s ? fmt(s.reklamacje) : '…', d: 'zgłoszone w okresie', t: 'Reklamacje z datą zgłoszenia w wybranym okresie, bez anulowanych.' },
    {
      l: 'Śr. czas realizacji',
      v: s ? fmtCzas(s.czas_suma, s.czas_n) : '…',
      d: s && s.czas_n ? `od zamówienia do wydania · ${fmt(s.czas_n)} zleceń` : 'od zamówienia do wydania',
      t: 'Średnia liczba dni od daty zamówienia do wydania — dla zleceń wydanych w wybranym okresie (mała liczba: z ilu zleceń policzono). Bez dat szacunkowych z hurtowego przeniesienia z Excela.',
    },
  ]

  return (
    <div className="firma-stat">
      <div className="firma-stat__pasek">
        <div className="firma-stat__okresy" role="group" aria-label="Okres">
          {OKRESY.map((o) => (
            <button key={o.id} type="button" aria-pressed={okres === o.id} className={okres === o.id ? 'on' : ''} onClick={() => setOkres(o.id)}>
              {o.label}
            </button>
          ))}
        </div>
        {okres === 'zakres' && (
          <div className="firma-stat__zakres">
            <label>
              od <input type="date" className="search-input" value={zakres.od} onChange={(e) => setWlasny((w) => ({ ...w, od: e.target.value }))} />
            </label>
            <label>
              do <input type="date" className="search-input" value={zakres.do} onChange={(e) => setWlasny((w) => ({ ...w, do: e.target.value }))} />
            </label>
          </div>
        )}
        <span className="firma-stat__okres-tekst">
          {zakres.od === zakres.do ? fmtData(zakres.od) : `${fmtData(zakres.od)} – ${fmtData(zakres.do)}`}
        </span>
      </div>

      {blad && (
        <div className="pasek-bledu" role="alert">
          Nie udało się wczytać liczb za okres ({blad}).{' '}
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => void wczytajOkres()}>
            Spróbuj ponownie
          </button>
        </div>
      )}
      {bladTerminow && (
        <div className="pasek-bledu" role="alert">
          Nie udało się policzyć zleceń po terminie ({bladTerminow}).{' '}
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => void wczytajTerminy()}>
            Spróbuj ponownie
          </button>
        </div>
      )}

      <div className="firma-stat__kafle">
        {kafle.map((k) => (
          <div key={k.l} className="firma-stat__kafel" title={k.t}>
            <span>{k.l}</span>
            <b className={k.czerwony && k.v !== '0' && k.v !== '…' ? 'czerwony' : ''}>{k.v}</b>
            {k.d && <small>{k.d}</small>}
          </div>
        ))}
      </div>

      <section className="firma-stat__tabela-box">
        <table className="firma-stat__tabela">
          <thead>
            <tr>
              <th scope="col">Kategoria</th>
              <th scope="col" className="num" title="Zlecenia z datą zamówienia w wybranym okresie">Przyjęte</th>
              <th scope="col" className="num" title="Zlecenia z datą wydania w wybranym okresie (* = przeniesione hurtem z Excela, nie liczone)">Wydane</th>
              <th scope="col" className="num" title="Niewydane zlecenia po terminie — stan na teraz, nie zależy od okresu">Po terminie teraz</th>
              <th scope="col" className="num" title="Reklamacje zgłoszone w wybranym okresie, bez anulowanych">Reklamacje</th>
              <th scope="col" className="num" title="Średnio dni od zamówienia do wydania — zlecenia wydane w okresie">Śr. czas realizacji</th>
            </tr>
          </thead>
          <tbody>
            {wczytuje && (
              <tr>
                <td colSpan={6} className="firma-stat__info">Wczytywanie…</td>
              </tr>
            )}
            {!wczytuje && tabela && tabela.kategorie.length === 0 && (
              <tr>
                <td colSpan={6} className="firma-stat__info">W tym okresie nie ma przyjętych ani wydanych zleceń.</td>
              </tr>
            )}
            {tabela?.kategorie.map((w) => (
              <tr key={w.kategoria}>
                <th scope="row">
                  {onKategoria ? (
                    <button type="button" className="firma-stat__kat" onClick={() => onKategoria(w.kategoria)} title="Statystyki tej kategorii">
                      {CATEGORY_LABELS[w.kategoria as keyof typeof CATEGORY_LABELS] ?? w.kategoria}
                    </button>
                  ) : (
                    CATEGORY_LABELS[w.kategoria as keyof typeof CATEGORY_LABELS] ?? w.kategoria
                  )}
                </th>
                <td className="num">{fmt(w.przyjete)}</td>
                <td className="num" title={w.wydane_szac ? `+ ${fmt(w.wydane_szac)} przeniesionych hurtem z Excela z jedną datą — nie liczone` : undefined}>
                  {fmt(w.wydane)}
                  {w.wydane_szac > 0 && <span className="firma-stat__szac"> +{fmt(w.wydane_szac)}*</span>}
                </td>
                <td className={`num ${w.poTerminie ? 'czerwony' : ''}`}>{poTerminie ? fmt(w.poTerminie) : '…'}</td>
                <td className="num">{fmt(w.reklamacje)}</td>
                <td className="num">{fmtCzas(w.czas_suma, w.czas_n)}</td>
              </tr>
            ))}
            {tabela && tabela.kategorie.length > 0 && (
              <tr className="suma">
                <th scope="row">Cała firma</th>
                <td className="num">{fmt(tabela.suma.przyjete)}</td>
                <td className="num">{fmt(tabela.suma.wydane)}</td>
                <td className={`num ${tabela.suma.poTerminie ? 'czerwony' : ''}`}>{poTerminie ? fmt(tabela.suma.poTerminie) : '…'}</td>
                <td className="num">{fmt(tabela.suma.reklamacje)}</td>
                <td className="num">{fmtCzas(tabela.suma.czas_suma, tabela.suma.czas_n)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
      <p className="firma-stat__przypis">
        Przyjęte = data zamówienia w okresie, wydane = data wydania w okresie; anulowane i drugie „nogi” par (Disting Plus, Titan) nie są
        liczone osobno. „szt.” na kaflach = ile sztuk (drzwi, skrzydeł, okien) jest w tych zleceniach razem — jedno zlecenie może mieć
        kilka sztuk. Po terminie to stan na teraz (jak na Pulpicie), niezależnie od okresu.
        {tabela && tabela.suma.wydane_szac > 0 && ' * zlecenia przeniesione hurtem z Excela z jedną wspólną datą wydania — pokazane osobno, bo to nie jest prawdziwa data wydania.'}
      </p>
    </div>
  )
}
