// Karta zlecenia w panelu bocznym (audyt UX etap 2a, #1): klik w wiersz listy
// otwiera kartę z prawej, lista zostaje obok i dalej działa (klik w inny
// wiersz podmienia kartę). Tylko odczyt — edycja, komentarze, druk i pełna
// historia otwierają dotychczasowe okna.
import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { supabase } from '../supabaseClient'
import type { LeadTimeRule, Order, OrderCategory } from '../types'
import { CATEGORY_LABELS } from '../constants'
import { countCompletedStages, getDaysElapsed, getOrderAgeStatus, getOrderDeadline, isReleaseDateEmpty, isRushOrderSequence, parseProductionStages } from '../utils'
import { isOrderCancelled } from '../lib/orderCancelled'
import { getOrderProblem, getProblemHistoria, problemHistoriaTekst, problemStatusText } from '../lib/orderProblem'
import { isStageHold, isStageNA, stageHoldReason, stageInitials } from '../lib/stageSpecial'
import { erpStatusLabel, hasErpInfo, isErpError, isErpOk } from '../lib/erpStatus'
import { findCompanyInfo, isPersonalPickup } from '../lib/companyMatch'
import { dzienTrasy, fmtKrotko, planTrasy } from '../lib/planTrasy'
import { useFirmyTras } from '../hooks/useFirmyTras'
import { usePrzerwyFirmy } from '../hooks/usePrzerwyFirmy'
import {
  fmtData,
  fmtKiedy,
  kiedyEtap,
  krokiSprawy,
  radaBezDniaTrasy,
  specyfikacja,
  zdarzeniaEtapow,
  zdarzeniaZFunkcji,
  zostaloZRezerwacji,
  type WierszHistoriiEtapow,
  type WpisAudytuEtapow,
  type ZdarzenieEtapu,
} from '../lib/kartaZlecenia'

export type ZakladkaKarty = 'przeglad' | 'spec' | 'magazyn' | 'historia'
type Zakladka = ZakladkaKarty

type Rezerwacja = {
  id: number
  quantity_reserved: number
  quantity_released: number
  status: string
  stage_key: string | null
  warehouse_components: { code: string | null; name: string | null; unit: string | null } | null
  warehouses: { code: string | null } | null
}

type Props = {
  order: Order
  leadTimeRules: LeadTimeRule[]
  canEdit: boolean
  canSeePrices: boolean
  /** prawo audit.view — pełna historia zmian (audit_log) tylko dla kierowników */
  canSeeAudit: boolean
  commentsCount?: number
  onClose: () => void
  onOpenForm: (order: Order) => void
  /** 11.12 (U93): karta otwarta poza listą swojej kategorii — przejście do listy (zakładka + szukanie numeru) */
  onShowOnList?: (order: Order) => void
  onComments: (order: Order) => void
  onHistory: (order: Order) => void
  onPrint?: (order: Order) => void
  /** 11.12 (etap 4): kierownik przyjmuje / zamyka problem z hali (undefined = brak uprawnień) */
  onProblemAck?: (order: Order) => Promise<void>
  onProblemClear?: (order: Order) => Promise<void>
  /** 11.12 (U36/U102): zakładka, od której karta startuje (np. 'magazyn' z ruchów / rezerwacji) */
  zakladkaStartowa?: ZakladkaKarty
  /** 11.12 (Paczka 4, U3): rola ma Kontrahentów (admin) — inna rada, gdy firma nie ma dnia trasy */
  moznaKontrahentow?: boolean
  /** U33/U96: pracownik hali — większe przyciski, zakładki i tekst; druk etykiety pierwszy */
  duza?: boolean
}

const STATUS_REZERWACJI: Record<string, string> = {
  reserved: 'zarezerwowane',
  partially_released: 'częściowo wydane',
  released: 'wydane',
  cancelled: 'anulowane',
}

export default function KartaZlecenia({
  order,
  leadTimeRules,
  canEdit,
  canSeePrices,
  canSeeAudit,
  commentsCount = 0,
  onClose,
  onOpenForm,
  onShowOnList,
  onComments,
  onHistory,
  onPrint,
  onProblemAck,
  onProblemClear,
  zakladkaStartowa,
  moznaKontrahentow = false,
  duza = false,
}: Props) {
  const [problemZapis, setProblemZapis] = useState(false)
  const [zakladka, setZakladka] = useState<Zakladka>(zakladkaStartowa ?? 'przeglad')
  const [wpisy, setWpisy] = useState<WpisAudytuEtapow[] | null>(null)
  // wynik funkcji historia_etapow_zlecenia (po migracji); null = stara droga przez audit_log
  const [zdarzeniaRpc, setZdarzeniaRpc] = useState<ZdarzenieEtapu[] | null>(null)
  // stara droga bez prawa do audytu: pusta lista nie znaczy „brak zmian”
  const [tylkoKierownik, setTylkoKierownik] = useState(false)
  const [bladAudytu, setBladAudytu] = useState<string | null>(null)
  const [rezerwacje, setRezerwacje] = useState<Rezerwacja[] | null>(null)
  const [bladRezerwacji, setBladRezerwacji] = useState<string | null>(null)
  const [odswiez, setOdswiez] = useState(0)
  const id = order.id
  // zmiana etapów (realtime) → pobierz kto/kiedy jeszcze raz
  const etapyKlucz = JSON.stringify(order.production_stages ?? null)

  // Karta zaczyna się pod paskiem narzędzi (dzwonek, konto zostają widoczne);
  // lista robi miejsce (klasa na body → padding w .app-main)
  const [gora, setGora] = useState(0)
  useEffect(() => {
    const zmierz = () => {
      const pasek = document.querySelector('.app-toolbar')
      setGora(pasek ? Math.max(0, Math.round(pasek.getBoundingClientRect().bottom)) : 0)
    }
    zmierz()
    window.addEventListener('resize', zmierz)
    document.body.classList.add('karta-zl-otwarta')
    return () => {
      window.removeEventListener('resize', zmierz)
      document.body.classList.remove('karta-zl-otwarta')
    }
  }, [])

  // Esc zamyka kartę — chyba że jest otwarte okno (modal) nad nią
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (document.querySelector('.modal-overlay, .order-comments-overlay')) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (id == null) return
    let anulowano = false
    setBladAudytu(null)
    void (async () => {
      // 11.12 (U1/U69): funkcja w bazie zwraca same zmiany etapów — dla każdej roli z dostępem do zlecenia
      // (audit_log wprost czytają tylko kierownicy). Bez migracji (PGRST202) — stara droga.
      const rpc = await supabase.rpc('historia_etapow_zlecenia', { p_order_id: id })
      if (anulowano) return
      if (!rpc.error) {
        setWpisy(null)
        setZdarzeniaRpc(zdarzeniaZFunkcji((rpc.data ?? []) as WierszHistoriiEtapow[]))
        setTylkoKierownik(false)
        return
      }
      if (rpc.error.code !== 'PGRST202') {
        setBladAudytu(rpc.error.message)
        setZdarzeniaRpc([])
        return
      }
      const { data, error } = await supabase
        .from('audit_log')
        .select('created_at, user_email, stare:old_data->production_stages, nowe:new_data->production_stages')
        .eq('table_name', 'orders')
        .eq('record_id', String(id))
        .contains('changed_fields', ['production_stages'])
        .order('created_at', { ascending: true })
        .limit(500)
      if (anulowano) return
      setZdarzeniaRpc(null)
      // stara droga: bez prawa do audytu baza zwraca pustą listę (RLS), a nie błąd
      setTylkoKierownik(!canSeeAudit)
      if (error) {
        setBladAudytu(error.message)
        setWpisy([])
      } else {
        setWpisy((data ?? []) as unknown as WpisAudytuEtapow[])
      }
    })()
    return () => {
      anulowano = true
    }
  }, [id, etapyKlucz, odswiez, canSeeAudit])

  useEffect(() => {
    if (id == null || zakladka !== 'magazyn') return
    let anulowano = false
    setBladRezerwacji(null)
    void (async () => {
      const { data, error } = await supabase
        .from('stock_reservations')
        .select('id, quantity_reserved, quantity_released, status, stage_key, warehouse_components(code, name, unit), warehouses(code)')
        .eq('order_id', id)
        .order('id', { ascending: true })
      if (anulowano) return
      if (error) {
        setBladRezerwacji(error.message)
        setRezerwacje([])
      } else {
        setRezerwacje((data ?? []) as unknown as Rezerwacja[])
      }
    })()
    return () => {
      anulowano = true
    }
  }, [id, zakladka, odswiez])

  // nowa karta → od Przeglądu (albo od zakładki startowej, np. Magazyn z ruchów magazynowych)
  useEffect(() => {
    setZakladka(zakladkaStartowa ?? 'przeglad')
    setWpisy(null)
    setZdarzeniaRpc(null)
    setTylkoKierownik(false)
    setRezerwacje(null)
  }, [id, zakladkaStartowa])

  const kategoria = String(order.category ?? '')
  const anulowane = isOrderCancelled(order)
  const problem = getOrderProblem(order)
  // 11.12 (Paczka 3, U26/U89/U112): zamknięte problemy z hali — kto, kiedy, co zrobiono
  const problemHistoria = useMemo(() => getProblemHistoria(order), [order])
  const pilne = isRushOrderSequence(order.sequence)
  const postep = useMemo(() => countCompletedStages(order), [order])
  const wartosci = useMemo(() => parseProductionStages(order.production_stages, kategoria), [order.production_stages, kategoria])
  const zdarzenia = useMemo<ZdarzenieEtapu[]>(() => zdarzeniaRpc ?? zdarzeniaEtapow(wpisy ?? []), [zdarzeniaRpc, wpisy])
  const historiaWczytana = zdarzeniaRpc !== null || wpisy !== null
  const kroki = useMemo(() => krokiSprawy(order, postep, anulowane), [order, postep, anulowane])
  const spec = useMemo(() => specyfikacja(order), [order])
  const etykietaEtapu = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of postep.stages) m.set(s.key, nazwaEtapu(s))
    return m
  }, [postep.stages])

  const wydane = !isReleaseDateEmpty(order.release_date)
  const dni = getDaysElapsed(order)
  const termin = getOrderAgeStatus(order, leadTimeRules)
  // 11.12: kafel „Termin” pokazywał WIEK zlecenia („1 dzień roboczy od zamówienia”) —
  // teraz prawdziwy termin z reguł terminów (data + ile dni rob.), wiek osobną linijką
  const deadline = getOrderDeadline(order, leadTimeRules)
  const terminData = deadline.overdueFrom
    ? `${String(deadline.overdueFrom.getDate()).padStart(2, '0')}.${String(deadline.overdueFrom.getMonth() + 1).padStart(2, '0')}.${deadline.overdueFrom.getFullYear()}`
    : ''
  const terminTekst = anulowane
    ? 'anulowane'
    : wydane
      ? `wydane ${fmtData(order.release_date)}`
      : terminData
        ? `${terminData} (${deadline.overdueDays} dni rob.)`
        : `${deadline.overdueDays} dni roboczych od zamówienia`
  // 11.12: wstępny plan — ostatnia trasa klienta przed terminem i do kiedy gotowe
  const { mapa: firmy, wczytano: firmyWczytane, blad: firmyBlad } = useFirmyTras()
  const przerwy = usePrzerwyFirmy()
  const plan = useMemo(() => {
    if (anulowane || wydane || !deadline.overdueFrom || kategoria === 'Aluminium') return null
    if (isPersonalPickup(order)) return { tekst: 'odbiór osobisty — bez trasy', dop: '', zle: false }
    // 11.12 (Paczka 4, U43): dane firm jeszcze się wczytują / nie wczytały — bez fałszywego „brak dnia trasy”
    if (!firmyWczytane) return { tekst: '…', dop: '', zle: false }
    const info = firmyBlad ? null : findCompanyInfo(firmy, order.company)
    const td = dzienTrasy(info?.route_day, order.production_day)
    if (!td) {
      return firmyBlad
        ? { tekst: 'plan niepewny', dop: 'nie wczytano dni tras firm', zle: false }
        : { tekst: 'firma nie ma dnia trasy', dop: radaBezDniaTrasy(moznaKontrahentow), zle: false }
    }
    const p = planTrasy(deadline.overdueFrom, td, new Date(), przerwy)
    const dop = p.poTerminie
      ? `przed terminem nie zdąży już na trasę (${td.toLowerCase()}) — to najbliższa możliwa`
      : p.przesuniecie
        ? p.przesuniecie.powod === 'święto'
          ? `trasa ${fmtKrotko(p.przesuniecie.z)} wypada w święto — przesunięta tydzień naprzód`
          : `trasa ${fmtKrotko(p.przesuniecie.z)} wypada w przerwie (${p.przesuniecie.powod}) — pierwsza trasa po przerwie`
        : `ostatnia trasa klienta (${td.toLowerCase()}) przed terminem`
    return {
      tekst: `gotowe do ${fmtKrotko(p.gotoweDo)} → trasa ${fmtKrotko(p.trasa)}`,
      dop: firmyBlad ? `plan niepewny — nie wczytano dni tras firm` : dop,
      zle: p.poTerminie,
    }
  }, [anulowane, wydane, deadline.overdueFrom, kategoria, order, firmy, firmyWczytane, firmyBlad, moznaKontrahentow, przerwy])
  const wiekTekst = !anulowane && !wydane && order.order_date
    ? `zamówione ${dni} ${dni === 1 ? 'dzień roboczy' : 'dni roboczych'} temu${deadline.ruleName ? ` · reguła: ${deadline.ruleName}` : ''}`
    : ''
  const terminKlasa = !anulowane && !wydane && termin === 'overdue' ? 'karta-zl-zle' : !anulowane && !wydane && termin === 'warning' ? 'karta-zl-uwaga' : ''

  const etykietaKategorii = CATEGORY_LABELS[kategoria as OrderCategory] ?? kategoria
  const podtytul = [
    order.company,
    order.client_order_number ? `nr kl. ${order.client_order_number}` : '',
    order.order_date ? `zam. ${fmtData(order.order_date)}` : '',
    order.production_day ? `dzień prod. ${order.production_day}` : '',
  ].filter(Boolean).join(' · ')

  const wartosc = String(order.configurator_value ?? '').trim()

  const zakladki: Array<[Zakladka, string]> = [
    ['przeglad', 'Przegląd'],
    ['spec', 'Specyfikacja'],
    ['magazyn', 'Magazyn'],
    ['historia', 'Historia etapów'],
  ]

  const wierszEtapu = (s: { key: string; header: string; title: string; done: boolean }) => {
    const raw = String(wartosci[s.key] ?? '').trim()
    const lustro = !raw ? String(wartosci[`dist_${s.key}`] ?? wartosci[`sta_${s.key}`] ?? '').trim() : ''
    const v = raw || lustro
    let stan: 'ok' | 'stop' | 'na' | 'czeka' = 'czeka'
    let opis = 'do zrobienia'
    if (isStageHold(v)) {
      stan = 'stop'
      const r = stageHoldReason(v)
      opis = r ? `wstrzymane: ${r}` : 'wstrzymane'
    } else if (isStageNA(v)) {
      stan = 'na'
      opis = 'nie dotyczy'
    } else if (s.done) {
      stan = 'ok'
      const ini = stageInitials(v)
      const kiedy = raw ? kiedyEtap(zdarzenia, s.key, raw) : null
      opis = ['zrobione', ini, kiedy ? fmtKiedy(kiedy.at) : '', lustro ? '(u partnera)' : ''].filter(Boolean).join(' · ')
      if (!v) opis = 'nie dotyczy (brak dostawki i naświetla)'
    }
    return (
      <li key={s.key} className={`karta-zl-etap karta-zl-etap--${stan}`}>
        <span className="karta-zl-kropka" aria-hidden="true" />
        <b title={s.title || undefined}>{nazwaEtapu(s)}</b>
        <span>{opis}</span>
      </li>
    )
  }

  // 3.20: jeden napis przycisku druku (stanowisko, NASTĘPNE, karta)
  const przyciskDruku = onPrint ? (
    <button type="button" className={`btn btn-sm ${duza ? 'btn-primary' : 'btn-secondary'}`} onClick={() => onPrint(order)}>
      Etykieta / DoP
    </button>
  ) : null

  return (
    <aside className={duza ? 'karta-zl karta-zl--duza' : 'karta-zl'} style={{ top: gora }} role="complementary" aria-label={`Karta zlecenia ${order.order_number}`}>
      <div className="karta-zl-gora">
        <div className="karta-zl-tytul">
          <div className="karta-zl-tytul-tekst">
            <div className="karta-zl-plakietki">
              <h2>{order.order_number || '—'}</h2>
              <span className="karta-zl-chip">{etykietaKategorii}</span>
              {pilne && <span className="karta-zl-chip karta-zl-chip--pilne">PILNE</span>}
              {anulowane && <span className="karta-zl-chip karta-zl-chip--anul">ANULOWANE</span>}
              {problem && <span className="karta-zl-chip karta-zl-chip--problem">PROBLEM Z HALI</span>}
            </div>
            {podtytul && <span className="karta-zl-podtytul">{podtytul}</span>}
          </div>
          <button type="button" className="btn btn-icon btn-ghost karta-zl-zamknij" aria-label="Zamknij" title="Zamknij (Esc)" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="karta-zl-akcje">
          {duza && przyciskDruku}
          <button type="button" className={`btn btn-sm ${duza ? 'btn-secondary' : 'btn-primary'}`} onClick={() => onOpenForm(order)}>
            {canEdit ? 'Edytuj' : 'Pełne dane zlecenia'}
          </button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => onComments(order)}>
            Komentarze{commentsCount > 0 ? ` (${commentsCount})` : ''}
          </button>
          {!duza && przyciskDruku}
          {canSeeAudit && (
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => onHistory(order)}>
              Historia zmian
            </button>
          )}
          {onShowOnList && (
            <button type="button" className="btn btn-sm btn-secondary" title="Przechodzi do zakładki kategorii i wyszukuje to zlecenie na liście" onClick={() => onShowOnList(order)}>
              Pokaż na liście
            </button>
          )}
        </div>
        <ol className="karta-zl-kroki" aria-label="Gdzie jest zlecenie">
          {kroki.map((k) => (
            <li key={k.nazwa} className={`karta-zl-krok karta-zl-krok--${k.stan}`}>
              <b>{k.nazwa}</b>
              <span>{k.opis}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="karta-zl-zakladki" role="tablist" aria-label="Sekcje karty">
        {zakladki.map(([z, etykieta]) => (
          <button
            key={z}
            type="button"
            role="tab"
            aria-selected={zakladka === z}
            className={zakladka === z ? 'is-active' : undefined}
            onClick={() => setZakladka(z)}
          >
            {etykieta}
          </button>
        ))}
      </div>

      <div className="karta-zl-tresc">
        {zakladka === 'przeglad' && (
          <>
            {problem && (
              <div className="karta-zl-problem">
                <b>Problem z hali: {problem.reason}</b>
                <span>
                  {[problem.by && `zgłosił ${problem.by}`, problem.at && fmtKiedy(problem.at), problemStatusText(problem)].filter(Boolean).join(' · ')}
                </span>
                {(onProblemAck || onProblemClear) && (
                  <div className="karta-zl-problem-akcje">
                    {onProblemAck && !problem.seenAt && (
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        disabled={problemZapis}
                        title="Zgłaszający zobaczy, że kierownik się tym zajął"
                        onClick={() => {
                          setProblemZapis(true)
                          void onProblemAck(order).finally(() => setProblemZapis(false))
                        }}
                      >
                        Przyjąłem
                      </button>
                    )}
                    {onProblemClear && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={problemZapis}
                        title="Zdejmuje flagę problemu — zgłaszający dostanie powiadomienie, że może pracować dalej"
                        onClick={() => {
                          setProblemZapis(true)
                          void onProblemClear(order).finally(() => setProblemZapis(false))
                        }}
                      >
                        Załatwione — zdejmij problem
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="karta-zl-kafle">
              <div className="karta-zl-kafel">
                <span>Termin</span>
                <b className={terminKlasa}>
                  {terminTekst}
                  {terminKlasa === 'karta-zl-zle' ? ' · po terminie' : terminKlasa === 'karta-zl-uwaga' ? ' · zbliża się termin' : ''}
                </b>
                {wiekTekst && <small className="karta-zl-kafel-dop">{wiekTekst}</small>}
              </div>
              {plan && (
                <div className="karta-zl-kafel" title="Uwzględnia święta i przerwy firmy">
                  <span>Plan (wstępny)</span>
                  <b className={plan.zle ? 'karta-zl-zle' : ''}>{plan.tekst}</b>
                  {plan.dop && <small className="karta-zl-kafel-dop">{plan.dop}</small>}
                </div>
              )}
              <div className="karta-zl-kafel">
                <span>Wydanie</span>
                <b>
                  {wydane ? `Wydane ${fmtData(order.release_date)}` : 'Nie wydane'}
                  {order.shipped_at ? ` · w trasie ${fmtData(order.shipped_at)}${order.shipped_route ? ` (${order.shipped_route})` : ''}` : ''}
                </b>
              </div>
              {hasErpInfo(order) && (
                <div className="karta-zl-kafel">
                  <span>Optima</span>
                  <b className={isErpError(order) ? 'karta-zl-zle' : isErpOk(order) ? 'karta-zl-ok' : ''} title={String(order.erp_error ?? '') || undefined}>
                    {String(order.erp_ro_number ?? '').trim() ? `RO ${order.erp_ro_number}` : erpStatusLabel(order)}
                    {isErpOk(order) ? ' ✓' : isErpError(order) ? ' · błąd' : ''}
                  </b>
                </div>
              )}
              {canSeePrices && wartosc && (
                <div className="karta-zl-kafel">
                  <span>Wartość z konfiguratora</span>
                  <b>{wartosc}</b>
                </div>
              )}
              {order.stock_status && order.stock_status !== 'ok' && (
                <div className="karta-zl-kafel">
                  <span>Magazyn</span>
                  <b className="karta-zl-uwaga">
                    {order.stock_status === 'insufficient' ? 'Braki materiału' : 'Brak receptury'} ·{' '}
                    <button type="button" className="karta-zl-link" onClick={() => setZakladka('magazyn')}>
                      szczegóły
                    </button>
                  </b>
                </div>
              )}
            </div>
            {postep.stages.length > 0 ? (
              <section className="karta-zl-sekcja">
                <h3>
                  Etapy <span className="muted">({postep.completed}/{postep.total})</span>
                </h3>
                {bladAudytu && (
                  <p className="muted">
                    Nie udało się wczytać, kiedy odhaczono etapy.{' '}
                    <button type="button" className="karta-zl-link" onClick={() => setOdswiez((n) => n + 1)}>
                      Spróbuj ponownie
                    </button>
                  </p>
                )}
                <ul className="karta-zl-etapy">{postep.stages.map(wierszEtapu)}</ul>
              </section>
            ) : kategoria === 'Aluminium' && postep.total > 0 ? (
              <p className="muted">
                Etapy aluminium liczone per sztuka: {postep.completed}/{postep.total} ({postep.percent}%). Szczegóły w „Pełne dane zlecenia”.
              </p>
            ) : null}
            {String(order.notes ?? '').trim() && (
              <section className="karta-zl-sekcja">
                <h3>Uwagi</h3>
                <p className="karta-zl-uwagi">{String(order.notes).trim()}</p>
              </section>
            )}
          </>
        )}

        {zakladka === 'spec' && (
          spec.length === 0 ? (
            <p className="muted">Brak wypełnionych pól specyfikacji.</p>
          ) : (
            <dl className="karta-zl-spec">
              {spec.map((p) => (
                <div key={p.etykieta}>
                  <dt>{p.etykieta}</dt>
                  <dd>{p.wartosc}</dd>
                </div>
              ))}
            </dl>
          )
        )}

        {zakladka === 'magazyn' && (
          <>
            {order.stock_issues && order.stock_issues.length > 0 && (
              <section className="karta-zl-sekcja">
                <h3>Do sprawdzenia</h3>
                <ul className="karta-zl-lista">
                  {order.stock_issues.map((i, n) => (
                    <li key={n}>
                      {i.message ||
                        [i.component_name || i.component_code, i.shortage ? `brakuje ${i.shortage}` : '', i.warehouse, i.part]
                          .filter(Boolean)
                          .join(' · ')}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="karta-zl-sekcja">
              <div className="karta-zl-sekcja-naglowek">
                <h3>Rezerwacje i wydania</h3>
                {/* 11.12 (U40/U103): po wydaniu na hali stan rezerwacji zmienia się bez zamykania karty */}
                <button
                  type="button"
                  className="karta-zl-link"
                  onClick={() => {
                    setRezerwacje(null)
                    setOdswiez((n) => n + 1)
                  }}
                  disabled={rezerwacje === null}
                >
                  Odśwież
                </button>
              </div>
              {rezerwacje === null ? (
                <p className="muted">Wczytywanie…</p>
              ) : bladRezerwacji ? (
                <p className="muted">
                  Nie udało się wczytać rezerwacji — to nie znaczy, że ich nie ma.{' '}
                  <button type="button" className="karta-zl-link" onClick={() => setOdswiez((n) => n + 1)}>
                    Spróbuj ponownie
                  </button>
                </p>
              ) : rezerwacje.length === 0 ? (
                <p className="muted">Zlecenie nie ma rezerwacji magazynowych.</p>
              ) : (
                <table className="karta-zl-tabela">
                  <thead>
                    <tr>
                      <th>Komponent</th>
                      <th>Mag.</th>
                      <th className="num">Zarezerw.</th>
                      <th className="num">Wydano</th>
                      <th className="num" title="Zarezerwowane minus wydane — tyle jeszcze czeka na wydanie">Zostało</th>
                      <th>Stan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rezerwacje.map((r) => (
                      <tr key={r.id} className={r.status === 'cancelled' ? 'muted' : undefined}>
                        <td>
                          {r.warehouse_components?.name || r.warehouse_components?.code || '—'}
                          {r.stage_key ? <span className="muted"> · {etykietaEtapu.get(r.stage_key) ?? r.stage_key}</span> : null}
                        </td>
                        <td>{r.warehouses?.code ?? ''}</td>
                        <td className="num">
                          {r.quantity_reserved} {r.warehouse_components?.unit ?? ''}
                        </td>
                        <td className="num">{r.quantity_released}</td>
                        <td className="num">{(() => {
                          const z = zostaloZRezerwacji(r)
                          return z == null ? '—' : z > 0 ? <b>{z}</b> : z
                        })()}</td>
                        <td>{STATUS_REZERWACJI[r.status] ?? r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}

        {zakladka === 'historia' && (
          <section className="karta-zl-sekcja">
            {problemHistoria.length > 0 && (
              <div className="karta-zl-problem-historia">
                <h4>Problemy z hali</h4>
                <ul className="karta-zl-lista karta-zl-historia">
                  {problemHistoria.map((w, n) => (
                    <li key={n}>{problemHistoriaTekst(w)}</li>
                  ))}
                </ul>
              </div>
            )}
            {!historiaWczytana ? (
              <p className="muted">Wczytywanie…</p>
            ) : bladAudytu ? (
              <p className="muted">
                Nie udało się wczytać historii etapów.{' '}
                <button type="button" className="karta-zl-link" onClick={() => setOdswiez((n) => n + 1)}>
                  Spróbuj ponownie
                </button>
              </p>
            ) : zdarzenia.length === 0 ? (
              <p className="muted">{tylkoKierownik ? 'Historię zmian widzi kierownik.' : 'Brak zapisanych zmian etapów.'}</p>
            ) : (
              <ul className="karta-zl-lista karta-zl-historia">
                {[...zdarzenia].reverse().map((z, n) => (
                  <li key={n}>
                    <span className="muted">{fmtKiedy(z.at)}</span>{' '}
                    <b>{etykietaEtapu.get(z.klucz) ?? z.klucz}</b>:{' '}
                    {z.jest ? (z.bylo ? `${opisWartosci(z.bylo)} → ${opisWartosci(z.jest)}` : opisWartosci(z.jest)) : `cofnięte (było ${opisWartosci(z.bylo)})`}
                    {z.kto ? <span className="muted"> · {z.kto}</span> : null}
                  </li>
                ))}
              </ul>
            )}
            {canSeeAudit && (
              <button type="button" className="karta-zl-link" onClick={() => onHistory(order)}>
                Pełna historia zmian zlecenia →
              </button>
            )}
          </section>
        )}
      </div>
    </aside>
  )
}

function opisWartosci(v: string): string {
  if (isStageNA(v)) return 'nie dotyczy'
  if (isStageHold(v)) {
    const r = stageHoldReason(v)
    return r ? `wstrzymane (${r})` : 'wstrzymane'
  }
  return v
}

/** „E1 · cięcie i frezowanie ościeżnicy” — bez powtórzonego „ETAP 1 -” z definicji. */
function nazwaEtapu(s: { header: string; title: string }): string {
  const opis = s.title.replace(/^\s*etap\s*[\d.]+\s*[-–—:]\s*/i, '').trim()
  return opis && opis.toUpperCase() !== s.header.trim().toUpperCase() ? `${s.header} · ${opis}` : s.header
}
