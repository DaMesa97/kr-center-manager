// =====================================================================
// Produkcja → Plan produkcji (11.12.2026, makieta „Planer produkcji”).
// Kierownik produkcji układa tydzień pn–pt: każdy dzień = zlecenia GOTOWE tego dnia.
// Szkic podpowiada program (trasa klienta 2 dni robocze po dniu produkcji, po terminie),
// co nie zdążyło — na górze dzisiejszego dnia z plakietką „Z PT 11.12”.
// Zapis przez RPC (hooks/usePlanProdukcji), reguły w lib/planProdukcji.
// =====================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { LeadTimeRule, Order, ToastVariant } from '../types'
import { CATEGORY_LABELS } from '../constants'
import { fetchStationOrders } from '../lib/stationFetch'
import { isExtraCancelled } from '../lib/orderCancelled'
import { oznaczPobranie, useBladPobrania } from '../lib/bledyPobrania'
import { DESK_CAT_STYLE, deskSpec, deskWarnings } from '../lib/logisticsDesk'
import {
  PLAN_KATEGORIE,
  dniTygodnia,
  dodajDni,
  dzienTrasyDlaProdukcji,
  dzisRoboczy,
  etykietaDnia,
  infoZlecenia,
  isoDnia,
  krotkoMale,
  pelnaNazwaDnia,
  planDnia,
  podpowiedzDnia,
  poniedzialekTygodnia,
  postepZlecenia,
  przestaw,
  skrotDnia,
  sortujKandydatow,
  zIso,
  zakresTygodnia,
  zlecenieGotowe,
  type InfoZlecenia,
  type PlanWpis,
  type WierszPlanu,
} from '../lib/planProdukcji'
import { ZRODLO_PLANU, planRpc, usePlanProdukcji } from '../hooks/usePlanProdukcji'
import { useFirmyTras } from '../hooks/useFirmyTras'
import { usePrzerwyFirmy } from '../hooks/usePrzerwyFirmy'
import Spinner from './Spinner'

type Props = {
  /** układa plan (production.plan); bez tego tylko podgląd */
  canEdit: boolean
  leadTimeRules: LeadTimeRule[]
  onOpenOrder: (orderId: number) => void
  pushToast: (msg: string, variant: ToastVariant) => void
}

const ZRODLO_ZLECEN = 'plan.zlecenia'
const TRASA_KROTKO: Record<string, string> = { PONIEDZIAŁEK: 'pn', WTOREK: 'wt', ŚRODA: 'śr', CZWARTEK: 'czw', PIĄTEK: 'pt' }
type Filtr = 'all' | 'podp' | 'po' | (typeof PLAN_KATEGORIE)[number]

const katLabel = (k: string | null | undefined) => CATEGORY_LABELS[k as keyof typeof CATEGORY_LABELS] ?? k ?? ''
const katStyl = (k: string | null | undefined) => DESK_CAT_STYLE[k ?? ''] ?? DESK_CAT_STYLE.Techniczne
const ddmm = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : '—')
const bezRoku = (s: string) => s.replace(/\.\d{4}$/, '')

export default function PlanProdukcjiView({ canEdit, leadTimeRules, onOpenOrder, pushToast }: Props) {
  const przerwy = usePrzerwyFirmy()
  const { mapa: firmy } = useFirmyTras()
  const dzis = useMemo(() => dzisRoboczy(new Date(), przerwy), [przerwy])
  const [pn, setPn] = useState<Date>(() => poniedzialekTygodnia(zIso(dzisRoboczy(new Date()))))
  const pnIso = isoDnia(pn)
  const dni = useMemo(() => dniTygodnia(pn, przerwy), [pn, przerwy])
  const [wybrany, setWybrany] = useState<string>(dzis)
  const dzien = dni.includes(wybrany) ? wybrany : (dni.includes(dzis) ? dzis : (dni[0] ?? wybrany))
  const [filtr, setFiltr] = useState<Filtr>('all')
  const [busy, setBusy] = useState(false)

  // plan od 6 tygodni wstecz (zaległe) do końca planowania (późniejsze tygodnie też — zlecenie jest w planie raz)
  const od = useMemo(() => {
    const a = isoDnia(dodajDni(zIso(dzis), -42))
    return a < pnIso ? a : pnIso
  }, [dzis, pnIso])
  const { wpisy, tygodnie, zlecenia, loading, odswiez, setWpisy } = usePlanProdukcji({ od, do: '2999-12-31', zrodlo: ZRODLO_PLANU })
  const blad = useBladPobrania([ZRODLO_PLANU, ZRODLO_ZLECEN])

  // otwarte zlecenia kategorii z etapami — kandydaci do planu
  const [otwarte, setOtwarte] = useState<Order[]>([])
  const [ladujeOtwarte, setLadujeOtwarte] = useState(false)
  const ponowOtwarte = useRef<() => void>(() => {})
  const wczytajOtwarte = useCallback(async (cicho = false) => {
    if (!cicho) setLadujeOtwarte(true)
    const r = await fetchStationOrders([...PLAN_KATEGORIE])
    setLadujeOtwarte(false)
    oznaczPobranie(ZRODLO_ZLECEN, r.error, () => ponowOtwarte.current())
    if (!r.error) setOtwarte(r.data)
  }, [])
  ponowOtwarte.current = () => void wczytajOtwarte()
  useEffect(() => {
    void wczytajOtwarte()
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void wczytajOtwarte(true)
    }, 180_000)
    return () => clearInterval(t)
  }, [wczytajOtwarte])

  const wszystkie = useMemo(() => {
    const m = new Map<number, Order>()
    for (const o of otwarte) if (o.id != null) m.set(o.id, o)
    for (const [id, o] of zlecenia) m.set(id, o)
    return m
  }, [otwarte, zlecenia])
  const gotowe = useCallback((id: number) => {
    const o = wszystkie.get(id)
    return o ? zlecenieGotowe(o) : true
  }, [wszystkie])

  const info = useMemo(() => {
    const teraz = new Date()
    const m = new Map<number, InfoZlecenia>()
    for (const [id, o] of wszystkie) m.set(id, infoZlecenia(o, leadTimeRules, firmy, teraz, przerwy))
    return m
  }, [wszystkie, leadTimeRules, firmy, przerwy])

  const wPlanie = useMemo(() => new Set(wpisy.map((w) => w.order_id)), [wpisy])
  const wiersze = useMemo(() => planDnia(wpisy, dzien, dzis, gotowe), [wpisy, dzien, dzis, gotowe])

  const wolne = useMemo(() => {
    const out: InfoZlecenia[] = []
    for (const o of otwarte) {
      if (o.id == null || wPlanie.has(o.id)) continue
      if (!(PLAN_KATEGORIE as readonly string[]).includes(o.category ?? '')) continue
      if (isExtraCancelled(o.extra_fields) || zlecenieGotowe(o)) continue
      const i = info.get(o.id)
      if (i) out.push(i)
    }
    return sortujKandydatow(out)
  }, [otwarte, wPlanie, info])
  const podpowiedz = useMemo(() => podpowiedzDnia(dzien, wolne), [dzien, wolne])
  const podpIds = useMemo(() => new Set(podpowiedz.map((k) => k.order.id!)), [podpowiedz])
  const pasuje = useCallback(
    (k: InfoZlecenia, f: Filtr) => f === 'all' || (f === 'podp' ? podpIds.has(k.order.id!) : f === 'po' ? k.poTerminie : k.order.category === f),
    [podpIds],
  )
  const kandydaci = useMemo(() => wolne.filter((k) => pasuje(k, filtr)), [wolne, filtr, pasuje])

  const tydzien = tygodnie.get(pnIso)
  const zatwierdzony = !!tydzien?.zatwierdzony_at
  const minal = dzien < dzis
  const mozeDodac = canEdit && !minal && !busy
  const wpisyTygodnia = wpisy.filter((w) => dni.includes(w.dzien)).length

  // ── akcje ─────────────────────────────────────────────────────────
  const wykonaj = async (akcja: () => Promise<string | null>, okMsg?: string) => {
    setBusy(true)
    const err = await akcja()
    setBusy(false)
    if (err) pushToast(`Plan nie zapisany: ${err}`, 'error')
    else if (okMsg) pushToast(okMsg, 'success')
    void odswiez(true)
    return !err
  }
  const dodaj = (k: InfoZlecenia) => void wykonaj(() => planRpc.ustawDzien(k.order.id!, dzien))
  const dodajPodpowiedz = () =>
    void wykonaj(async () => {
      for (const k of podpowiedz) {
        const err = await planRpc.ustawDzien(k.order.id!, dzien)
        if (err) return err
      }
      return null
    }, `Dodano ${podpowiedz.length} z podpowiedzi`)
  const usun = (w: WierszPlanu) => void wykonaj(() => planRpc.usun(w.wpis.order_id))
  const przenies = (w: WierszPlanu, na: string) => {
    if (!na || (na === w.wpis.dzien && !w.zalegle)) return
    void wykonaj(() => planRpc.ustawDzien(w.wpis.order_id, na))
  }
  const ruszaj = (w: WierszPlanu, kierunek: -1 | 1) => {
    const ids = wiersze.map((x) => x.wpis.order_id)
    const nowa = przestaw(ids, w.wpis.order_id, kierunek)
    if (!nowa) return
    // od razu na ekranie; baza potwierdzi (realtime / odświeżenie)
    const poz = new Map(nowa.map((id, i) => [id, i + 1]))
    setWpisy((prev: PlanWpis[]) =>
      prev.map((x) =>
        poz.has(x.order_id)
          ? { ...x, dzien, pozycja: poz.get(x.order_id)!, przeniesione_z: x.dzien !== dzien && x.dzien < dzis ? (x.przeniesione_z ?? x.dzien) : x.przeniesione_z }
          : x,
      ),
    )
    void wykonaj(() => planRpc.przestaw(dzien, nowa))
  }
  const zatwierdz = () => void wykonaj(() => planRpc.zatwierdzTydzien(pnIso), 'Tydzień zatwierdzony')

  // ── nagłówek tygodnia ─────────────────────────────────────────────
  const tydzienPrzed = dniTygodnia(dodajDni(pn, -7), przerwy)
  const tydzienPo = dniTygodnia(dodajDni(pn, 7), przerwy)
  const zakres = zakresTygodnia(dni.length ? dni : [pnIso, isoDnia(dodajDni(pn, 4))])
  const zatwierdzonyTxt = tydzien?.zatwierdzony_at
    ? `${krotkoMale(isoDnia(new Date(tydzien.zatwierdzony_at)))} ${new Date(tydzien.zatwierdzony_at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`
    : ''
  const zmienTydzien = (n: -1 | 1) => {
    const nowy = dodajDni(pn, 7 * n)
    setPn(nowy)
    const d = dniTygodnia(nowy, przerwy)
    setWybrany(d.includes(dzis) ? dzis : (d[0] ?? isoDnia(nowy)))
  }

  const etapyDoZrobienia = wiersze.reduce((a, w) => {
    const o = wszystkie.get(w.wpis.order_id)
    if (!o) return a
    const p = postepZlecenia(o)
    return a + (p.gotowe ? 0 : Math.max(0, p.razem - p.zrobione))
  }, 0)
  const gotoweDnia = wiersze.filter((w) => gotowe(w.wpis.order_id)).length
  const dodajLabel = `${zatwierdzony ? 'Dopisz · ' : '+ '}${skrotDnia(dzien)}`

  const filtry: Array<[Filtr, string, string]> = [
    ['all', 'Wszystkie', ''],
    ['podp', `Podpowiedź ${skrotDnia(dzien)}`, ''],
    ['po', 'Po terminie', ' szybki-filtr--po_terminie'],
    ...PLAN_KATEGORIE.map((k): [Filtr, string, string] => [k, katLabel(k), '']),
  ]

  const ladowanie = (loading && wpisy.length === 0) || (ladujeOtwarte && otwarte.length === 0)

  return (
    <div className="pulpit">
      <div className="pulpit-naglowek">
        <div>
          <h1 className="pulpit-tytul">Plan produkcji</h1>
          <p className="pulpit-podtytul">
            Tydzień {zakres} · {zatwierdzony ? `zatwierdzony ${zatwierdzonyTxt}` : 'szkic'}
          </p>
        </div>
        <div className="plan-naglowek-akcje">
          <button type="button" className="pulpit-przycisk" onClick={() => zmienTydzien(-1)}>
            ‹ {bezRoku(zakresTygodnia(tydzienPrzed.length ? tydzienPrzed : [isoDnia(dodajDni(pn, -7))]))}
          </button>
          <button type="button" className="pulpit-przycisk" onClick={() => zmienTydzien(1)}>
            {bezRoku(zakresTygodnia(tydzienPo.length ? tydzienPo : [isoDnia(dodajDni(pn, 7))]))} ›
          </button>
          {canEdit && !zatwierdzony && wpisyTygodnia > 0 && (
            <button type="button" className="btn btn-success" disabled={busy} onClick={zatwierdz}>
              Zatwierdź tydzień
            </button>
          )}
          {zatwierdzony && <span className="my-station-ready-badge plan-zatwierdzony">Zatwierdzony {zatwierdzonyTxt}</span>}
        </div>
      </div>

      {dni.length === 0 ? (
        <div className="pulpit-panel plan-pusto">Tydzień bez dni roboczych.</div>
      ) : (
        <section className="pulpit-pasek" aria-label="Dni tygodnia">
          {dni.map((d) => {
            const lista = planDnia(wpisy, d, dzis, gotowe)
            const zal = lista.filter((w) => w.zalegle)
            const zDni = [...new Set(zal.map((w) => w.wpis.dzien))]
            const on = d === dzien
            return (
              <button
                key={d}
                type="button"
                className={`pulpit-pasek-pole plan-dzien${on ? ' plan-dzien--on' : ''}`}
                aria-pressed={on}
                onClick={() => setWybrany(d)}
              >
                <div className="pulpit-etykieta">{etykietaDnia(d)}{d === dzis ? ' · dziś' : ''}</div>
                <div className="pulpit-duza">{lista.length}</div>
                <div className="pulpit-opis">
                  trasa {krotkoMale(dzienTrasyDlaProdukcji(d))}
                  {zal.length > 0 && (zDni.length === 1 ? ` · ${zal.length} z ${krotkoMale(zDni[0])}` : ` · ${zal.length} zaległe`)}
                </div>
              </button>
            )
          })}
        </section>
      )}

      {dni.length > 0 && (
        <div className="pulpit-kolumny">
          <section className="pulpit-panel pulpit-panel--szeroki" aria-labelledby="plan-dzien-h">
            <div className="pulpit-panel-naglowek">
              <h2 id="plan-dzien-h">
                {pelnaNazwaDnia(dzien)} · {wiersze.length} zleceń{gotoweDnia > 0 ? ` · gotowe ${gotoweDnia}` : ''}
              </h2>
              <span className="plan-panel-prawo">
                <span className="pulpit-opis">
                  trasa {krotkoMale(dzienTrasyDlaProdukcji(dzien))} · etapy do zrobienia: {etapyDoZrobienia}
                </span>
                {mozeDodac && podpowiedz.length > 0 && (
                  <button type="button" className="btn btn-sm btn-secondary" onClick={dodajPodpowiedz}>
                    + Podpowiedź ({podpowiedz.length})
                  </button>
                )}
              </span>
            </div>
            <div className="pulpit-tabela-ramka">
              <table className="orders-table dt-table plan-tabela">
                <thead>
                  <tr>
                    <th scope="col" style={{ width: '6%' }}>LP</th>
                    <th scope="col" style={{ width: '30%' }}>ZLECENIE</th>
                    <th scope="col" style={{ width: '30%' }}>PRODUKT</th>
                    <th scope="col" style={{ width: '12%' }}>TERMIN</th>
                    <th scope="col" style={{ width: '22%' }} aria-label="Akcje" />
                  </tr>
                </thead>
                <tbody>
                  {blad && wiersze.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="data-table-empty data-table-blad" role="alert">
                        <b>Nie udało się wczytać planu</b> — to nie znaczy, że jest pusty.
                        <span className="data-table-blad-szczegol">{blad.komunikat}</span>
                        {blad.ponow && (
                          <button type="button" className="btn btn-sm" onClick={blad.ponow}>
                            Spróbuj ponownie
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : ladowanie && wiersze.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="data-table-empty">
                        <Spinner center label="Ładowanie planu…" />
                      </td>
                    </tr>
                  ) : wiersze.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="data-table-empty">Brak zleceń na ten dzień.</td>
                    </tr>
                  ) : (
                    wiersze.map((w, i) => (
                      <WierszDnia
                        key={w.wpis.order_id}
                        w={w}
                        order={wszystkie.get(w.wpis.order_id) ?? null}
                        info={info.get(w.wpis.order_id) ?? null}
                        dni={dni}
                        canEdit={canEdit}
                        busy={busy}
                        pierwszy={i === 0}
                        ostatni={i === wiersze.length - 1}
                        onOpen={onOpenOrder}
                        onUp={() => ruszaj(w, -1)}
                        onDown={() => ruszaj(w, 1)}
                        onMove={(na) => przenies(w, na)}
                        onRemove={() => usun(w)}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="pulpit-panel pulpit-panel--waski plan-kandydaci" aria-labelledby="plan-kand-h">
            <div className="pulpit-panel-naglowek">
              <h2 id="plan-kand-h">Do zaplanowania · {wolne.length}</h2>
              <span className="pulpit-opis">wg terminu</span>
            </div>
            <div className="szybkie-filtry plan-filtry" role="group" aria-label="Filtr">
              {filtry.map(([k, label, cls]) => (
                <button
                  key={k}
                  type="button"
                  className={`szybki-filtr${cls}${filtr === k ? ' szybki-filtr--on' : ''}`}
                  aria-pressed={filtr === k}
                  onClick={() => setFiltr(k)}
                >
                  {label} <span className="szybki-filtr-n">{wolne.filter((x) => pasuje(x, k)).length}</span>
                </button>
              ))}
            </div>
            <div className="pulpit-tabela-ramka">
              <table className="orders-table dt-table plan-tabela">
                <thead>
                  <tr>
                    <th scope="col" style={{ width: canEdit ? '52%' : '70%' }}>ZLECENIE</th>
                    <th scope="col" style={{ width: canEdit ? '22%' : '30%' }}>TERMIN</th>
                    {canEdit && <th scope="col" style={{ width: '26%' }} aria-label="Dodaj" />}
                  </tr>
                </thead>
                <tbody>
                  {kandydaci.length === 0 ? (
                    <tr>
                      <td colSpan={canEdit ? 3 : 2} className="data-table-empty">
                        {ladujeOtwarte && otwarte.length === 0 ? <Spinner center label="Ładowanie zleceń…" /> : 'Nic do zaplanowania.'}
                      </td>
                    </tr>
                  ) : (
                    kandydaci.map((k) => (
                      <tr key={k.order.id}>
                        <td>
                          <div className="my-station-cell-main plan-komorka">
                            <button type="button" className="plan-nr" onClick={() => onOpenOrder(k.order.id!)}>
                              {k.order.order_number}
                            </button>
                            <span className="ldesk-cat" style={{ background: katStyl(k.order.category).bg, color: katStyl(k.order.category).fg }}>
                              {katLabel(k.order.category)}
                            </span>
                          </div>
                          <div className="my-station-cell-sub">{k.order.company}</div>
                        </td>
                        <td>
                          <div className={k.poTerminie ? 'ldesk-age--late' : ''}>{ddmm(k.termin)}</div>
                          <div className="my-station-cell-sub">trasa {k.trasa ? TRASA_KROTKO[k.trasa] : '—'}</div>
                        </td>
                        {canEdit && (
                          <td className="plan-akcje">
                            <button type="button" className="btn btn-sm btn-secondary" disabled={!mozeDodac} onClick={() => dodaj(k)}>
                              {dodajLabel}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

function WierszDnia({
  w, order, info, dni, canEdit, busy, pierwszy, ostatni, onOpen, onUp, onDown, onMove, onRemove,
}: {
  w: WierszPlanu
  order: Order | null
  info: InfoZlecenia | null
  dni: string[]
  canEdit: boolean
  busy: boolean
  pierwszy: boolean
  ostatni: boolean
  onOpen: (id: number) => void
  onUp: () => void
  onDown: () => void
  onMove: (dzien: string) => void
  onRemove: () => void
}) {
  const p = order ? postepZlecenia(order) : null
  const spec = order ? deskSpec(order) : null
  const produkt = order ? [order.model, spec?.color, spec?.size].filter((x) => String(x ?? '').trim()).join(' · ') : ''
  const braki = order ? deskWarnings(order, []).filter((x) => x.kind === 'glass' || x.kind === 'stock' || x.kind === 'problem') : []
  const styl = katStyl(order?.category)
  const etap = !p
    ? ''
    : p.wydane
      ? `wydane ${ddmm(order?.release_date ?? null)}`
      : p.gotowe
        ? 'gotowe'
        : p.razem > 0
          ? `etapy ${p.zrobione}/${p.razem}${p.dalejOpis ? ` · dalej ${p.dalejOpis}` : ''}`
          : ''
  return (
    <tr className={`my-station-row${p?.gotowe ? ' plan-wiersz--gotowe' : ''}`}>
      <td>
        <span className="plan-lp">{w.lp}</span>
      </td>
      <td>
        <div className="my-station-cell-main plan-komorka">
          <button type="button" className="plan-nr" onClick={() => onOpen(w.wpis.order_id)}>
            {order?.order_number ?? `#${w.wpis.order_id}`}
          </button>
          {order && (
            <span className="ldesk-cat" style={{ background: styl.bg, color: styl.fg }}>
              {katLabel(order.category)}
            </span>
          )}
          {w.zDnia && <span className="ldesk-badge plan-z-dnia">Z {etykietaDnia(w.zDnia)}</span>}
          {w.wpis.dopisane && <span className="ldesk-badge ldesk-badge--amber">DOPISANE</span>}
        </div>
        <div className="my-station-cell-sub">{order?.company ?? ''}</div>
      </td>
      <td className="plan-produkt">
        <div className="my-station-cell-main">{produkt || '—'}</div>
        <div className="my-station-cell-sub">
          <span className={p?.gotowe ? 'plan-gotowe' : ''}>{etap}</span>
          {braki.map((b) => (
            <span key={b.kind} className="ldesk-age--warn plan-brak">
              {' · '}⚠ {b.text}
            </span>
          ))}
        </div>
      </td>
      <td>
        <div className={info?.poTerminie && !p?.gotowe ? 'ldesk-age--late' : ''}>{ddmm(info?.termin ?? null)}</div>
        <div className="my-station-cell-sub">trasa {info?.trasa ? TRASA_KROTKO[info.trasa] : '—'}</div>
      </td>
      <td className="plan-akcje">
        {canEdit && (
          <div className="plan-akcje-grupa">
            <button type="button" className="btn btn-sm btn-secondary" aria-label="Wyżej" disabled={busy || pierwszy} onClick={onUp}>
              ▲
            </button>
            <button type="button" className="btn btn-sm btn-secondary" aria-label="Niżej" disabled={busy || ostatni} onClick={onDown}>
              ▼
            </button>
            <select
              className="day-filter plan-dzien-wybor"
              aria-label="Przenieś na dzień"
              value={w.zalegle ? '' : w.wpis.dzien}
              disabled={busy}
              onChange={(e) => onMove(e.target.value)}
            >
              {(w.zalegle || !dni.includes(w.wpis.dzien)) && (
                <option value={w.zalegle ? '' : w.wpis.dzien} disabled>
                  {etykietaDnia(w.wpis.dzien)}
                </option>
              )}
              {dni.map((d) => (
                <option key={d} value={d}>
                  {skrotDnia(d)}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-sm btn-ghost" aria-label="Usuń z planu" disabled={busy} onClick={onRemove}>
              ✕
            </button>
          </div>
        )}
      </td>
    </tr>
  )
}
