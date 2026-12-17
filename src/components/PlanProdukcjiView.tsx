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
  kluczTygodnia,
  opisPartnerow,
  indeksPartnerow,
  krotkoMale,
  pelnaNazwaDnia,
  planDnia,
  pilneZPodpowiedzi,
  podpowiedzDnia,
  poniedzialekTygodnia,
  postepZlecenia,
  przestaw,
  skrotDnia,
  sortujKandydatow,
  wstawPrzy,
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
import { OKNO_ZALEGLYCH_DNI } from '../lib/planProdukcji'
import { useDzienKalendarza } from '../hooks/useDzienKalendarza'
import { HALA_STARE_DNI, staraBezRuchu } from '../lib/halaStare'

/** 12.12: klik w wiersz otwiera kartę zlecenia — poza przyciskami, listami i polami w wierszu */
const otworzZWiersza = (e: React.MouseEvent, otworz: () => void) => {
  if ((e.target as HTMLElement).closest('button, select, input, a, label')) return
  otworz()
}

type Props = {
  /** układa plan (production.plan); bez tego tylko podgląd */
  canEdit: boolean
  /**
   * Kategorie, które ten użytkownik planuje (kierownik działu — swoje), null = wszystkie.
   * Ustalenia 11.12: każdą kategorię planuje inna osoba — plan i zatwierdzenie tygodnia per kategoria.
   */
  kategorieEdycji?: string[] | null
  leadTimeRules: LeadTimeRule[]
  onOpenOrder: (orderId: number) => void
  pushToast: (msg: string, variant: ToastVariant) => void
}

const ZRODLO_ZLECEN = 'plan.zlecenia'
const TRASA_KROTKO: Record<string, string> = { PONIEDZIAŁEK: 'pn', WTOREK: 'wt', ŚRODA: 'śr', CZWARTEK: 'czw', PIĄTEK: 'pt' }
type Filtr = 'all' | 'podp' | 'po'
type KategoriaPlanu = (typeof PLAN_KATEGORIE)[number]
// #179 (17.12): przeciąganie — co ciągniemy i nad czym jesteśmy
type Ciagniete = { id: number; zrodlo: 'dzien' | 'kand' }
type CelUpuszczenia = { typ: 'wiersz'; id: number; po: boolean } | { typ: 'tabela' } | { typ: 'dzien'; dzien: string }
type WierszDrag = {
  klasa: string
  onDragStart: (e: React.DragEvent<HTMLTableRowElement>) => void
  onDragEnd: () => void
  onDragOver: (e: React.DragEvent<HTMLTableRowElement>) => void
  onDrop: (e: React.DragEvent<HTMLTableRowElement>) => void
}
const KLUCZ_KATEGORII = 'plan.kategoria'

const katLabel = (k: string | null | undefined) => CATEGORY_LABELS[k as keyof typeof CATEGORY_LABELS] ?? k ?? ''
const katStyl = (k: string | null | undefined) => DESK_CAT_STYLE[k ?? ''] ?? DESK_CAT_STYLE.Techniczne
const ddmm = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : '—')
const bezRoku = (s: string) => s.replace(/\.\d{4}$/, '')

export default function PlanProdukcjiView({ canEdit: canEditRola, kategorieEdycji = null, leadTimeRules, onOpenOrder, pushToast }: Props) {
  // kategoria planu: zapamiętana na komputerze; kierownik działu startuje od swojej
  const [kategoria, setKategoriaStan] = useState<KategoriaPlanu>(() => {
    const moje = (kategorieEdycji ?? []).filter((k): k is KategoriaPlanu => (PLAN_KATEGORIE as readonly string[]).includes(k))
    let zapis: string | null = null
    try {
      zapis = localStorage.getItem(KLUCZ_KATEGORII)
    } catch {
      /* prywatne okno */
    }
    if (zapis && (PLAN_KATEGORIE as readonly string[]).includes(zapis) && (!moje.length || moje.includes(zapis as KategoriaPlanu))) return zapis as KategoriaPlanu
    return moje[0] ?? PLAN_KATEGORIE[0]
  })
  const setKategoria = (k: KategoriaPlanu) => {
    setKategoriaStan(k)
    try {
      localStorage.setItem(KLUCZ_KATEGORII, k)
    } catch {
      /* prywatne okno */
    }
  }
  const canEdit = canEditRola && (kategorieEdycji == null || kategorieEdycji.includes(kategoria))
  const przerwy = usePrzerwyFirmy()
  const { mapa: firmy } = useFirmyTras()
  // „dziś” przesuwa się o północy (aplikacja otwarta przez noc)
  const dzienKal = useDzienKalendarza()
  const dzis = useMemo(() => dzisRoboczy(zIso(dzienKal), przerwy), [dzienKal, przerwy])
  const [pn, setPn] = useState<Date>(() => poniedzialekTygodnia(zIso(dzisRoboczy(new Date()))))
  const pnIso = isoDnia(pn)
  const dni = useMemo(() => dniTygodnia(pn, przerwy), [pn, przerwy])
  const [wybrany, setWybrany] = useState<string>(dzis)
  // po północy: kto patrzył na „dziś”, przechodzi na nowe dziś (z tygodniem) — reszta wyboru zostaje
  const [poprzednieDzis, setPoprzednieDzis] = useState(dzis)
  if (poprzednieDzis !== dzis) {
    setPoprzednieDzis(dzis)
    if (wybrany === poprzednieDzis) {
      setWybrany(dzis)
      setPn(poniedzialekTygodnia(zIso(dzis)))
    }
  }
  const dzien = dni.includes(wybrany) ? wybrany : (dni.includes(dzis) ? dzis : (dni[0] ?? wybrany))
  const [filtr, setFiltr] = useState<Filtr>('all')
  const [busy, setBusy] = useState(false)

  // plan od 6 tygodni wstecz (zaległe) do końca planowania (późniejsze tygodnie też — zlecenie jest w planie raz)
  const od = useMemo(() => {
    const a = isoDnia(dodajDni(zIso(dzis), -OKNO_ZALEGLYCH_DNI))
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
    return o ? zlecenieGotowe(o, wszystkie) : true
  }, [wszystkie])

  const info = useMemo(() => {
    const teraz = new Date()
    const m = new Map<number, InfoZlecenia>()
    for (const [id, o] of wszystkie) m.set(id, infoZlecenia(o, leadTimeRules, firmy, teraz, przerwy))
    return m
  }, [wszystkie, leadTimeRules, firmy, przerwy])

  const wPlanie = useMemo(() => new Set(wpisy.map((w) => w.order_id)), [wpisy])
  // druga część pary Disting Plus / zestawu Titan — inna kategoria, inny planista (plakietka „para”)
  const dzienWPlanie = useMemo(() => new Map(wpisy.map((w) => [w.order_id, w.dzien])), [wpisy])
  const partnerzy = useMemo(() => indeksPartnerow(wszystkie), [wszystkie])
  const para = useCallback(
    (o: Order | null | undefined) => (o?.id != null ? opisPartnerow(partnerzy.get(o.id) ?? [], dzienWPlanie) : null),
    [partnerzy, dzienWPlanie],
  )
  // plan TEJ kategorii (każdą kategorię planuje inna osoba)
  const wpisyKat = useMemo(() => wpisy.filter((w) => wszystkie.get(w.order_id)?.category === kategoria), [wpisy, wszystkie, kategoria])
  const wiersze = useMemo(() => planDnia(wpisyKat, dzien, dzis, gotowe), [wpisyKat, dzien, dzis, gotowe])

  // 12.12: stare zlecenia bez ruchu w aplikacji (dane z Excela, np. Disting 3370 z czerwca) domyślnie poza listą
  const [pokazStare, setPokazStare] = useState(false)
  const { wolne, stare } = useMemo(() => {
    const out: InfoZlecenia[] = []
    let stare = 0
    const teraz = zIso(dzis)
    for (const o of otwarte) {
      if (o.id == null || wPlanie.has(o.id)) continue
      if (o.category !== kategoria) continue
      if (isExtraCancelled(o.extra_fields) || zlecenieGotowe(o, wszystkie)) continue
      if (staraBezRuchu(o, teraz)) {
        stare++
        if (!pokazStare) continue
      }
      const i = info.get(o.id)
      if (i) out.push(i)
    }
    return { wolne: sortujKandydatow(out), stare }
  }, [otwarte, wPlanie, info, kategoria, wszystkie, pokazStare, dzis])
  const podpowiedz = useMemo(() => podpowiedzDnia(dzien, wolne), [dzien, wolne])
  const pilnePodp = useMemo(() => pilneZPodpowiedzi(dzien, podpowiedz), [dzien, podpowiedz])
  const podpIds = useMemo(() => new Set(podpowiedz.map((k) => k.order.id!)), [podpowiedz])
  const pasuje = useCallback(
    (k: InfoZlecenia, f: Filtr) => f === 'all' || (f === 'podp' ? podpIds.has(k.order.id!) : k.poTerminie),
    [podpIds],
  )
  const kandydaci = useMemo(() => wolne.filter((k) => pasuje(k, filtr)), [wolne, filtr, pasuje])

  const tydzien = tygodnie.get(kluczTygodnia(pnIso, kategoria))
  const zatwierdzony = !!tydzien?.zatwierdzony_at
  const minal = dzien < dzis
  const mozeDodac = canEdit && !minal && !busy
  const wpisyTygodnia = wpisyKat.filter((w) => dni.includes(w.dzien)).length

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
  // zwiad 11.12: ▲▼ układa tylko zlecenia TEGO dnia — wcześniej lista z zaległymi szła do plan_przestaw
  // i jedno kliknięcie przepisywało na dziś wszystkie zaległe. Zaległe → „przenieś na dzień” (lista dni).
  const wierszeDnia = wiersze.filter((x) => !x.zalegle)
  const ruszaj = (w: WierszPlanu, kierunek: -1 | 1) => {
    if (w.zalegle) return
    const ids = wierszeDnia.map((x) => x.wpis.order_id)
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
    // przegląd 12.12: wpis pokazany tu z dnia, który stał się wolny — najpierw zapis dnia przez plan_ustaw_dzien
    // (DOPISANE w zatwierdzonym tygodniu + powiadomienie), dopiero potem kolejność
    const zWolnego = wierszeDnia.filter((x) => x.wpis.zDniaWolnego).map((x) => x.wpis.order_id)
    void wykonaj(async () => {
      for (const id of zWolnego) {
        const err = await planRpc.ustawDzien(id, dzien)
        if (err) return err
      }
      return planRpc.przestaw(dzien, nowa)
    })
  }
  const zatwierdz = () => void wykonaj(() => planRpc.zatwierdzTydzien(pnIso, kategoria), `Tydzień ${katLabel(kategoria)} zatwierdzony`)

  // ── #179 (17.12): przeciąganie — kandydat → dzień, wiersz dnia → inny wiersz / inny dzień ─────────
  const [ciagniete, setCiagniete] = useState<Ciagniete | null>(null)
  const [cel, setCel] = useState<CelUpuszczenia | null>(null)
  const przeciaganie = canEdit && !busy
  const startPrzeciagania = (e: React.DragEvent, id: number, zrodlo: 'dzien' | 'kand') => {
    e.dataTransfer.setData('text/plain', `${zrodlo}:${id}`)
    e.dataTransfer.effectAllowed = 'move'
    setCiagniete({ id, zrodlo })
  }
  const koniecPrzeciagania = () => {
    setCiagniete(null)
    setCel(null)
  }
  const polowa = (e: React.DragEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return e.clientY > r.top + r.height / 2
  }
  const nadWierszem = (e: React.DragEvent<HTMLTableRowElement>, id: number) => {
    if (!ciagniete || minal) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    const po = polowa(e)
    setCel((c) => (c?.typ === 'wiersz' && c.id === id && c.po === po ? c : { typ: 'wiersz', id, po }))
  }
  const nadTabela = (e: React.DragEvent) => {
    if (!ciagniete || minal) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setCel((c) => (c?.typ === 'tabela' ? c : { typ: 'tabela' }))
  }
  /** upuszczenie na wiersz dnia (przed / za nim) albo na pustą część tabeli (`celId` = null → na koniec) */
  const upusc = (celId: number | null, po: boolean) => {
    const c = ciagniete
    koniecPrzeciagania()
    if (!c || minal) return
    const ids = wierszeDnia.map((x) => x.wpis.order_id)
    let nowa: number[] | null
    if (celId == null) {
      if (ids.length > 0 && ids[ids.length - 1] === c.id) return
      nowa = [...ids.filter((id) => id !== c.id), c.id]
    } else {
      nowa = wstawPrzy(ids, c.id, celId, po)
    }
    if (!nowa) return
    const kolejnosc = nowa
    const spozaDnia = !ids.includes(c.id)
    // jak w ruszaj: od razu na ekranie (wpisy już w planie); baza potwierdzi
    const poz = new Map(kolejnosc.map((id, i) => [id, i + 1]))
    setWpisy((prev: PlanWpis[]) =>
      prev.map((x) =>
        poz.has(x.order_id)
          ? { ...x, dzien, pozycja: poz.get(x.order_id)!, przeniesione_z: x.dzien !== dzien && x.dzien < dzis ? (x.przeniesione_z ?? x.dzien) : x.przeniesione_z }
          : x,
      ),
    )
    const zWolnego = wierszeDnia.filter((x) => x.wpis.zDniaWolnego).map((x) => x.wpis.order_id)
    void wykonaj(async () => {
      // najpierw dzień (kandydat / zaległe / z dnia wolnego — plan_ustaw_dzien zakłada wpis), potem kolejność
      for (const id of [...zWolnego, ...(spozaDnia ? [c.id] : [])]) {
        const err = await planRpc.ustawDzien(id, dzien)
        if (err) return err
      }
      return planRpc.przestaw(dzien, kolejnosc)
    }, spozaDnia ? `Dodano do ${skrotDnia(dzien)}` : undefined)
  }
  /** upuszczenie na kafel dnia u góry = przeniesienie / dodanie na koniec tego dnia */
  const upuscNaDzien = (d: string) => {
    const c = ciagniete
    koniecPrzeciagania()
    if (!c) return
    if (d < dzis) {
      pushToast('Ten dzień już minął — plan tylko na dziś i dni następne', 'error')
      return
    }
    const w = c.zrodlo === 'dzien' ? wiersze.find((x) => x.wpis.order_id === c.id) : undefined
    if (w) {
      przenies(w, d)
      return
    }
    void wykonaj(() => planRpc.ustawDzien(c.id, d), `Dodano do ${skrotDnia(d)}`)
  }
  const dragWiersza = (w: WierszPlanu): WierszDrag | undefined =>
    przeciaganie
      ? {
          klasa:
            (ciagniete?.id === w.wpis.order_id ? ' plan-wiersz--ciagniety' : '') +
            (cel?.typ === 'wiersz' && cel.id === w.wpis.order_id ? (cel.po ? ' plan-wiersz--cel-za' : ' plan-wiersz--cel-przed') : ''),
          onDragStart: (e) => startPrzeciagania(e, w.wpis.order_id, 'dzien'),
          onDragEnd: koniecPrzeciagania,
          onDragOver: (e) => nadWierszem(e, w.wpis.order_id),
          onDrop: (e) => {
            e.preventDefault()
            e.stopPropagation()
            upusc(w.wpis.order_id, polowa(e))
          },
        }
      : undefined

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
    const p = postepZlecenia(o, wszystkie)
    return a + (p.gotowe ? 0 : Math.max(0, p.razem - p.zrobione))
  }, 0)
  const gotoweDnia = wiersze.filter((w) => gotowe(w.wpis.order_id)).length
  const dodajLabel = `${zatwierdzony ? 'Dopisz · ' : '+ '}${skrotDnia(dzien)}`

  const filtry: Array<[Filtr, string, string]> = [
    ['all', 'Wszystkie', ''],
    ['podp', `Podpowiedź ${skrotDnia(dzien)}`, ''],
    ['po', 'Po terminie', ' szybki-filtr--po_terminie'],
  ]

  const ladowanie = (loading && wpisy.length === 0) || (ladujeOtwarte && otwarte.length === 0)

  return (
    <div className="pulpit">
      <div className="pulpit-naglowek">
        <div>
          <h1 className="pulpit-tytul">Plan produkcji {katLabel(kategoria)}</h1>
          <p className="pulpit-podtytul">
            Tydzień {zakres} · {zatwierdzony ? `zatwierdzony ${zatwierdzonyTxt}` : 'szkic'}
            {canEditRola && !canEdit && ' · podgląd (tę kategorię planuje jej kierownik)'}
          </p>
          <div className="szybkie-filtry plan-kategorie" role="group" aria-label="Kategoria planu">
            {PLAN_KATEGORIE.map((k) => (
              <button
                key={k}
                type="button"
                className={`szybki-filtr${kategoria === k ? ' szybki-filtr--on' : ''}`}
                aria-pressed={kategoria === k}
                onClick={() => setKategoria(k)}
              >
                {katLabel(k)}
                {tygodnie.get(kluczTygodnia(pnIso, k))?.zatwierdzony_at ? ' ✓' : ''}
              </button>
            ))}
          </div>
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
            const lista = planDnia(wpisyKat, d, dzis, gotowe)
            const zal = lista.filter((w) => w.zalegle)
            const zDni = [...new Set(zal.map((w) => w.wpis.dzien))]
            const on = d === dzien
            return (
              <button
                key={d}
                type="button"
                className={`pulpit-pasek-pole plan-dzien${on ? ' plan-dzien--on' : ''}${cel?.typ === 'dzien' && cel.dzien === d ? ' plan-dzien--cel' : ''}`}
                aria-pressed={on}
                onClick={() => setWybrany(d)}
                onDragOver={(e) => {
                  if (!ciagniete || d < dzis) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  setCel((c) => (c?.typ === 'dzien' && c.dzien === d ? c : { typ: 'dzien', dzien: d }))
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  upuscNaDzien(d)
                }}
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
        <div className="pulpit-kolumny plan-kolumny">
          <section className="pulpit-panel pulpit-panel--szeroki" aria-labelledby="plan-dzien-h">
            <div className="pulpit-panel-naglowek">
              <h2 id="plan-dzien-h">
                {pelnaNazwaDnia(dzien)} · {wiersze.length} zleceń{gotoweDnia > 0 ? ` · gotowe ${gotoweDnia}` : ''}
              </h2>
              <span className="plan-panel-prawo">
                <span className="pulpit-opis">
                  trasa {krotkoMale(dzienTrasyDlaProdukcji(dzien))} · etapy do zrobienia: {etapyDoZrobienia}
                </span>
                {canEdit && (
                  // 12.12: przycisk zawsze widoczny — znikał, gdy kategoria nie miała podpowiedzi na ten dzień
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={!mozeDodac || podpowiedz.length === 0}
                    title={
                      minal
                        ? 'Dzień minął — podpowiedź tylko na dziś i dni następne'
                        : podpowiedz.length === 0
                          ? `Brak niezaplanowanych zleceń ${katLabel(kategoria)} z trasą ${krotkoMale(dzienTrasyDlaProdukcji(dzien))}`
                          : `Dodaj do planu wszystkie zlecenia ${katLabel(kategoria)} z trasą ${krotkoMale(dzienTrasyDlaProdukcji(dzien))} (${pilnePodp} pilnych, reszta na zapas — od najpilniejszych)`
                    }
                    onClick={dodajPodpowiedz}
                  >
                    + Podpowiedź ({podpowiedz.length}{pilnePodp > 0 && pilnePodp < podpowiedz.length ? `, pilne ${pilnePodp}` : ''})
                  </button>
                )}
              </span>
            </div>
            <div
              className={`pulpit-tabela-ramka${cel?.typ === 'tabela' ? ' plan-tabela-cel' : ''}`}
              onDragOver={nadTabela}
              onDrop={(e) => {
                e.preventDefault()
                upusc(null, true)
              }}
            >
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
                      <td colSpan={5} className="data-table-empty">
                        {ciagniete ? <div className="plan-upusc-tu">Upuść tutaj — {skrotDnia(dzien)}</div> : 'Brak zleceń na ten dzień.'}
                      </td>
                    </tr>
                  ) : (
                    wiersze.map((w, i) => (
                      <WierszDnia
                        key={w.wpis.order_id}
                        w={w}
                        order={wszystkie.get(w.wpis.order_id) ?? null}
                        info={info.get(w.wpis.order_id) ?? null}
                        para={para(wszystkie.get(w.wpis.order_id))}
                        dni={dni}
                        canEdit={canEdit}
                        busy={busy}
                        pierwszy={i === 0 || !!wiersze[i - 1]?.zalegle}
                        ostatni={i === wiersze.length - 1}
                        onOpen={onOpenOrder}
                        onUp={() => ruszaj(w, -1)}
                        onDown={() => ruszaj(w, 1)}
                        onMove={(na) => przenies(w, na)}
                        onRemove={() => usun(w)}
                        drag={dragWiersza(w)}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="pulpit-panel pulpit-panel--waski plan-kandydaci" aria-labelledby="plan-kand-h">
            <div className="pulpit-panel-naglowek plan-kandydaci-naglowek">
              <h2 id="plan-kand-h">
                Do zaplanowania <span className="plan-kandydaci-n">{wolne.length}</span>
              </h2>
              <span className="pulpit-opis">
                wg terminu
                {stare > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost plan-stare"
                    title={`Zamówione ponad ${HALA_STARE_DNI} dni temu, bez inicjałów w etapach (same kody z Excela), bez problemu i wstrzymania`}
                    onClick={() => setPokazStare((v) => !v)}
                  >
                    {pokazStare ? `Schowaj stare (${stare})` : `Ukryto stare: ${stare} · Pokaż`}
                  </button>
                )}
              </span>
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
                    <th scope="col" style={{ width: canEdit ? '34%' : '40%' }}>ZLECENIE</th>
                    <th scope="col" style={{ width: canEdit ? '30%' : '40%' }}>PRODUKT</th>
                    <th scope="col" style={{ width: canEdit ? '16%' : '20%' }}>TERMIN</th>
                    {canEdit && <th scope="col" style={{ width: '20%' }} aria-label="Dodaj" />}
                  </tr>
                </thead>
                <tbody>
                  {kandydaci.length === 0 ? (
                    <tr>
                      <td colSpan={canEdit ? 4 : 3} className="data-table-empty">
                        {ladujeOtwarte && otwarte.length === 0 ? <Spinner center label="Ładowanie zleceń…" /> : 'Nic do zaplanowania.'}
                      </td>
                    </tr>
                  ) : (
                    kandydaci.map((k) => (
                      <tr
                        key={k.order.id}
                        className={`plan-wiersz-klik${ciagniete?.id === k.order.id ? ' plan-wiersz--ciagniety' : ''}`}
                        draggable={przeciaganie && mozeDodac}
                        onDragStart={(e) => startPrzeciagania(e, k.order.id!, 'kand')}
                        onDragEnd={koniecPrzeciagania}
                        onClick={(e) => otworzZWiersza(e, () => onOpenOrder(k.order.id!))}
                      >
                        <td>
                          <div className="my-station-cell-main plan-komorka">
                            {przeciaganie && mozeDodac && (
                              <span className="plan-uchwyt" title={`Przeciągnij na listę dnia albo na kafel dnia u góry`} aria-hidden="true">
                                ⠿
                              </span>
                            )}
                            <button type="button" className="plan-nr" onClick={() => onOpenOrder(k.order.id!)}>
                              {k.order.order_number}
                            </button>
                            <span className="ldesk-cat" style={{ background: katStyl(k.order.category).bg, color: katStyl(k.order.category).fg }}>
                              {katLabel(k.order.category)}
                            </span>
                          </div>
                          <div className="my-station-cell-sub">{k.order.company}</div>
                          {para(k.order) && <div className="my-station-cell-sub plan-para">para: {para(k.order)}</div>}
                        </td>
                        <td className="plan-produkt">{produktKrotko(k.order) || '—'}</td>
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

function produktKrotko(order: Order): string {
  const spec = deskSpec(order)
  return [order.model, spec?.color, spec?.size].filter((x) => String(x ?? '').trim()).join(' · ')
}

function WierszDnia({
  w, order, info, para, dni, canEdit, busy, pierwszy, ostatni, onOpen, onUp, onDown, onMove, onRemove, drag,
}: {
  w: WierszPlanu
  order: Order | null
  info: InfoZlecenia | null
  /** druga część pary Disting Plus / Titan i jej dzień w planie */
  para: string | null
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
  /** #179: przeciąganie wiersza (undefined = tylko podgląd / zapis w toku) */
  drag?: WierszDrag
}) {
  const p = order ? postepZlecenia(order) : null
  const produkt = order ? produktKrotko(order) : ''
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
    <tr
      className={`my-station-row plan-wiersz-klik${p?.gotowe ? ' plan-wiersz--gotowe' : ''}${drag?.klasa ?? ''}`}
      draggable={!!drag}
      onDragStart={drag?.onDragStart}
      onDragEnd={drag?.onDragEnd}
      onDragOver={drag?.onDragOver}
      onDrop={drag?.onDrop}
      onClick={(e) => otworzZWiersza(e, () => onOpen(w.wpis.order_id))}
    >
      <td>
        {drag && (
          <span className="plan-uchwyt" title="Przeciągnij, żeby zmienić kolejność albo dzień" aria-hidden="true">
            ⠿
          </span>
        )}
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
        {para && <div className="my-station-cell-sub plan-para">para: {para}</div>}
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
            {w.zalegle ? (
              <span className="pulpit-opis plan-zalegle-podpowiedz" title="Zaległe z wcześniejszego dnia — wybierz dzień z listy, żeby wpisać je do planu">
                zaległe →
              </span>
            ) : (
              <>
                <button type="button" className="btn btn-sm btn-secondary" aria-label="Wyżej" disabled={busy || pierwszy} onClick={onUp}>
                  ▲
                </button>
                <button type="button" className="btn btn-sm btn-secondary" aria-label="Niżej" disabled={busy || ostatni} onClick={onDown}>
                  ▼
                </button>
              </>
            )}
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
