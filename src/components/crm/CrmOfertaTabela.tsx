// =====================================================================
// Nowe liczenie ofert (04.12.2026, test superadmina) — krok 2 „Tabela i pytania” i krok 3 „Podgląd i PDF”
// wg makiety MSvPzEFyoxTW2bWGuHv5JE. Oferta ma crm.oferty.liczenie; czyta i generuje crm-oferta-tabela,
// edycja tabeli zapisuje się wprost w crm.oferty. Pytania, sumy i rabat liczy logika.ts — ten sam plik co funkcja.
// Po wygenerowaniu PDF (liczenie.stan = 'gotowa') oferta wraca na zwykły ekran oferty (PDF, mail, „Wysłane”).
// Zasady: bez wtrąceń o źródle cen; rabat domyślnie jedną linijką; „ceny od razu po rabacie” w kroku 3.
// =====================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CrmOferta } from '../../types/crm'
import type { ToastVariant } from '../../types'
import { ofertaTabelaAkcja, signedUrlsDokumentow, useCennikiDoOfert, zapiszTabeleOferty, zdjeciaModeli } from '../../hooks/useCrm'
import {
  ZAKRES_OPCJE, bezCeny, doPdf, liczenieZ, policz, przeliczPozycje, pytania as liczPytania, zakresZdanie, etykietaRabatu,
  ETYKIETA_CENY, kluczCeny, zastosujZmiany, dobierzZdjecia, podpisZdjecia, producenciZdjec, type ZdjecieModelu,
  type Liczenie, type PozycjaT, type StawkaVat, type UslugaT, type Zmiana, type Propozycja, type Sumy,
} from '../../../supabase/functions/crm-oferta-tabela/logika.ts'
import { fmt, policzVat } from '../../../supabase/functions/crm-oferta-pdf/vat.ts'
import Spinner from '../Spinner'
import { ZMIANA_PO_ODCZYCIE } from './CrmNowaOferta'

type Props = {
  oferta: CrmOferta
  klient: string
  pushToast: (message: string, variant: ToastVariant) => void
  onBack: () => void
  onOpenLead?: (id: string) => void
}

const kroki = (tryb: Liczenie['tryb']) => [
  { nazwa: 'Źródło', opis: tryb === 'sklep' ? 'rozpiska + sklep podrzwi.pl' : tryb === 'cennik' ? 'rozpiska + cennik producenta' : 'konfiguracja producenta' },
  { nazwa: 'Tabela i pytania', opis: 'sprawdź pozycje, odpowiedz' },
  { nazwa: 'Podgląd i PDF', opis: 'rabat, PDF i mail' },
]
/** Słowa zależne od rodzaju: co czytamy (biernik / dopełniacz). */
const zrodloSlowa = (tryb: Liczenie['tryb']) => (tryb === 'sklep'
  ? { b: 'rozpiskę', d: 'rozpiski', tytul: 'Oferta ze sklepu' }
  : tryb === 'cennik'
  ? { b: 'rozpiskę', d: 'rozpiski', tytul: 'Oferta z cennika' }
  : { b: 'konfigurację', d: 'konfiguracji', tytul: 'Oferta z PDF' })

const liczba = (s: string): number => {
  const n = Number(String(s).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}
const pozycjeZ = (o: CrmOferta): PozycjaT[] => (Array.isArray(o.pozycje) ? (o.pozycje as unknown as PozycjaT[]) : [])
const uslugiZ = (o: CrmOferta): UslugaT[] => (Array.isArray(o.uslugi) ? (o.uslugi as unknown as UslugaT[]) : [])
const zl = (x: number) => `${fmt(x)} zł`
/** Rodzaj „Sklep”: wiersz z produktem sklepu (cena z kalkulatora sklepu, model i opcje zmienia się wiadomością). */
const zeSklepu = (p: PozycjaT) => !!p.sklep && !p.sklep.doplata

/** Pole liczby z zapisem na blur (wpisywanie „12,5” bez skakania kursora). */
function PoleKwoty({ value, onCommit, disabled, brak, label, width = 96 }: { value: number; onCommit: (n: number) => void; disabled?: boolean; brak?: boolean; label: string; width?: number }) {
  const [txt, setTxt] = useState(value ? String(value).replace('.', ',') : '')
  useEffect(() => { setTxt(value ? String(value).replace('.', ',') : '') }, [value])
  return (
    <input
      type="text" inputMode="decimal" aria-label={label} value={txt} disabled={disabled}
      placeholder={brak ? 'podaj' : '0'}
      style={{ width, textAlign: 'right', ...(brak ? { borderColor: 'var(--crm-late)', background: 'var(--crm-late-bg)' } : {}) }}
      onChange={(e) => setTxt(e.target.value)}
      onBlur={() => { const n = liczba(txt); if (n !== value) onCommit(n) }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
    />
  )
}

const opisPoz = (p: PozycjaT) => `${p.nazwa}${p.opis ? ` — ${p.opis}` : ''}`
/** Propozycja zmienia pozycję, której w tabeli już nie ma albo która się zmieniła (edycja po wysłaniu wiadomości). */
const nieaktualna = (p: Propozycja, pozycje: PozycjaT[]) =>
  p.akcja !== 'dodaj' && (!p.przed || !pozycje.some((x) => x.lp === p.lp && x.nazwa === p.przed!.nazwa))
const razem = (s: Sumy) => (s.vat ? `${zl(s.vat.brutto)} brutto` : `${zl(s.netto)} netto`)

/** Etap 2 — „Zmiana wiadomością”: propozycje (było → będzie) do zaznaczenia; nic nie zmienia się bez „Zastosuj”. */
function PanelZmiany({ z, pozycje, uslugi, l, sumyDla, busy, onWyslij, onZastosuj, onOdrzuc }: {
  z: Zmiana | null | undefined
  pozycje: PozycjaT[]; uslugi: UslugaT[]; l: Liczenie
  sumyDla: (p: PozycjaT[], u: UslugaT[], l: Liczenie) => Sumy
  busy: boolean
  onWyslij: (tekst: string) => void
  onZastosuj: (wynik: { pozycje: PozycjaT[]; uslugi: UslugaT[]; l: Liczenie }) => void
  onOdrzuc: () => void
}) {
  const [tekst, setTekst] = useState('')
  const [wybrane, setWybrane] = useState<Set<string>>(new Set())
  const [ceny, setCeny] = useState<Record<string, number>>({})
  const klucz = z?.stan === 'gotowa' ? z.od ?? z.tekst : ''
  useEffect(() => {
    if (!z || z.stan !== 'gotowa') return
    setWybrane(new Set([...z.propozycje.filter((p) => !nieaktualna(p, pozycje)).map((p) => p.id), ...z.uslugi.map((u) => u.id), ...(z.rabat != null ? ['rabat'] : [])]))
    setCeny({})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [klucz])

  if (!z) {
    return (
      <section className="crm-box crm-tab-zmiana" aria-label="Zmiana wiadomością">
        <h5 className="crm-tab-h" style={{ marginTop: 0 }}>Zmiana wiadomością</h5>
        <textarea rows={2} value={tekst} placeholder="Np. „poz. 2 na 90 prawe, klamki w pokojach Orlando czarne, montaż 250 zł, rabat 5%”" onChange={(e) => setTekst(e.target.value)} />
        <div className="crm-tab-zmiana-akcje">
          <button type="button" className="btn btn-sm btn-primary" disabled={busy || tekst.trim().length < 3} onClick={() => { onWyslij(tekst.trim()); setTekst('') }}>Pokaż zmiany</button>
          <span className="crm-muted">System pokaże „było → będzie”. Nic nie zmieni się bez Twojego „Zastosuj”.</span>
        </div>
      </section>
    )
  }

  const utknela = z.stan === 'liczy' && (!z.od || Date.now() - new Date(z.od).getTime() > 5 * 60_000)
  if (z.stan !== 'gotowa') {
    return (
      <section className="crm-box crm-tab-zmiana" aria-label="Zmiana wiadomością">
        <h5 className="crm-tab-h" style={{ marginTop: 0 }}>Zmiana wiadomością</h5>
        <p className="crm-muted">„{z.tekst}”</p>
        {z.stan === 'blad' || utknela
          ? <p className="crm-tab-blad">{z.stan === 'blad' ? `Nie udało się: ${z.blad ?? 'błąd systemu'}` : 'Liczenie zmiany trwa za długo.'}</p>
          : <p><Spinner inline size={14} /> Liczę zmiany — zwykle kilkanaście sekund.</p>}
        {(z.stan === 'blad' || utknela) && (
          <div className="crm-tab-zmiana-akcje">
            <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => onWyslij(z.tekst)}>Spróbuj ponownie</button>
            <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={onOdrzuc}>Odrzuć</button>
          </div>
        )}
      </section>
    )
  }

  const przelaczony = (id: string) => setWybrane((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const wynik = zastosujZmiany(pozycje, uslugi, l, z, wybrane, ceny)
  const przed = sumyDla(pozycje, uslugi, l)
  const po = sumyDla(wynik.pozycje, wynik.uslugi, wynik.l)
  const bezCenyPo = z.propozycje.filter((p) => wybrane.has(p.id)).flatMap((p) => p.po.map((x, i) => ({ p, x, i }))).filter(({ p, x, i }) => !(ceny[kluczCeny(p.id, i)] > 0) && bezCeny(x)).length
  const pusta = !z.propozycje.length && !z.uslugi.length && z.rabat == null
  return (
    <section className="crm-box crm-tab-zmiana" aria-label="Zmiana wiadomością">
      <h5 className="crm-tab-h" style={{ marginTop: 0 }}>Zmiany do zatwierdzenia</h5>
      <p className="crm-muted">„{z.tekst}”</p>
      {pusta ? <p>System nie znalazł w wiadomości nic do zmiany.</p> : (
        <table className="crm-tab-tabela crm-tab-diff">
          <thead><tr><th aria-label="Zastosuj" /><th>Gdzie</th><th>Było</th><th>Będzie</th><th>Cena</th><th className="num">Zmiana netto</th></tr></thead>
          <tbody>
            {z.propozycje.map((p) => {
              const stara = nieaktualna(p, pozycje)
              const wiersze = p.po.map((x, i) => { const r = ceny[kluczCeny(p.id, i)]; return przeliczPozycje(r > 0 ? { ...x, netto_szt: r } : x) })
              const roznica = wiersze.reduce((s, x) => s + x.netto, 0) - (p.przed?.netto ?? 0)
              return (
                <tr key={p.id} className={wybrane.has(p.id) ? undefined : 'crm-tab-off'}>
                  <td><input type="checkbox" aria-label={`Zastosuj: ${p.opis}`} disabled={stara} checked={wybrane.has(p.id)} onChange={() => przelaczony(p.id)} /></td>
                  <td>{p.akcja === 'dodaj' ? 'nowa' : `poz. ${p.lp}`}{stara ? <div className="crm-tab-blad">tabela zmieniła się w międzyczasie</div> : null}</td>
                  <td>{p.przed ? <span className="crm-tab-bylo">{opisPoz(p.przed)} · {String(p.przed.ilosc).replace('.', ',')} × {fmt(p.przed.netto_szt)}</span> : '—'}</td>
                  <td>
                    {p.akcja === 'usun' ? <i>usunięta</i> : wiersze.map((x, i) => (
                      <div key={i}>
                        {opisPoz(x)} · {String(x.ilosc).replace('.', ',')} ×{' '}
                        {p.cena === 'brak' || ceny[kluczCeny(p.id, i)] != null
                          ? <PoleKwoty label={`Cena netto: ${x.nazwa}`} width={84} value={ceny[kluczCeny(p.id, i)] ?? 0} brak={!(ceny[kluczCeny(p.id, i)] > 0)} onCommit={(n) => setCeny((c) => ({ ...c, [kluczCeny(p.id, i)]: n }))} />
                          : fmt(x.netto_szt)}
                      </div>
                    ))}
                  </td>
                  <td>{p.akcja === 'usun' ? null : <span className={`crm-tab-tag${p.cena === 'brak' ? ' crm-tab-tag--brak' : p.cena === 'cennik' ? ' crm-tab-tag--ok' : ''}`}>{ETYKIETA_CENY[p.cena]}</span>}</td>
                  <td className="num">{roznica ? `${roznica > 0 ? '+' : '−'}${fmt(Math.abs(roznica))}` : '—'}</td>
                </tr>
              )
            })}
            {z.uslugi.map((u) => (
              <tr key={u.id} className={wybrane.has(u.id) ? undefined : 'crm-tab-off'}>
                <td><input type="checkbox" aria-label={`Zastosuj: ${u.opis}`} checked={wybrane.has(u.id)} onChange={() => przelaczony(u.id)} /></td>
                <td>usługa</td>
                <td>{u.przed ? <span className="crm-tab-bylo">{u.przed.nazwa}: {zl(u.przed.netto)}</span> : '—'}</td>
                <td>{u.po ? `${u.po.nazwa}: ${zl(u.po.netto)}` : <i>usunięta</i>}</td>
                <td>{u.po ? <span className="crm-tab-tag">{u.po.netto > 0 ? ETYKIETA_CENY.wiadomosc : ETYKIETA_CENY.brak}</span> : null}</td>
                <td className="num">{(() => { const d = (u.po?.netto ?? 0) - (u.przed?.netto ?? 0); return d ? `${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}` : '—' })()}</td>
              </tr>
            ))}
            {z.rabat != null && (
              <tr className={wybrane.has('rabat') ? undefined : 'crm-tab-off'}>
                <td><input type="checkbox" aria-label="Zastosuj zmianę rabatu" checked={wybrane.has('rabat')} onChange={() => przelaczony('rabat')} /></td>
                <td>rabat</td>
                <td><span className="crm-tab-bylo">{l.rabat.procent || 0}%</span></td>
                <td>{z.rabat}%</td>
                <td />
                <td />
              </tr>
            )}
          </tbody>
        </table>
      )}
      {z.niezrozumiane.length > 0 && <p className="crm-tab-blad">Nie zrozumiałem: {z.niezrozumiane.join('; ')}</p>}
      {z.uwagi.length > 0 && <ul className="crm-tab-uwagi">{z.uwagi.map((u, i) => <li key={i}>{u}</li>)}</ul>}
      <div className="crm-tab-zmiana-akcje">
        {!pusta && <button type="button" className="btn btn-sm btn-primary" disabled={busy || wybrane.size === 0} onClick={() => onZastosuj(wynik)}>Zastosuj zaznaczone</button>}
        <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={onOdrzuc}>{pusta ? 'Zamknij' : 'Odrzuć'}</button>
        {!pusta && <span className="crm-muted">Razem: {razem(przed)} → <b>{razem(po)}</b>{bezCenyPo ? ` · ${bezCenyPo} poz. bez ceny trafi do pytań` : ''}</span>}
      </div>
    </section>
  )
}

/** Etap 3 — „Wybrane modele” w PDF: dobór automatyczny (logika.ts, ta sama co w funkcji), handlowiec odznacza zbędne. */
function Wizualizacja({ pozycje, producent, l, onZmien }: { pozycje: PozycjaT[]; producent: string | null; l: Liczenie; onZmien: (zdjecia: string[] | null) => void }) {
  const [kat, setKat] = useState<ZdjecieModelu[] | null>(null)
  const [url, setUrl] = useState<Record<string, string>>({})
  const prodKlucz = producenciZdjec(producent).join(',')
  useEffect(() => {
    let zyje = true
    void zdjeciaModeli(prodKlucz ? prodKlucz.split(',') : []).then((r) => { if (zyje) setKat(r.data ?? []) })
    return () => { zyje = false }
  }, [prodKlucz])
  const auto = useMemo(() => (kat ? dobierzZdjecia(pozycje, kat, producent) : []), [kat, pozycje, producent])
  // do wyboru: dobrane automatycznie + to, co handlowiec już zaznaczył wcześniej (gdy tabela się zmieniła)
  const opcje = useMemo(() => {
    const m = new Map(auto.map((z) => [z.plik, z.podpis]))
    for (const p of l.zdjecia ?? []) if (!m.has(p)) { const z = kat?.find((k) => k.plik === p); if (z) m.set(p, podpisZdjecia(z)) }
    return [...m.entries()].map(([plik, podpis]) => ({ plik, podpis }))
  }, [auto, l.zdjecia, kat])
  const wybrane = new Set(Array.isArray(l.zdjecia) ? l.zdjecia : auto.map((z) => z.plik))
  const sciezki = opcje.map((o) => o.plik).join('|')
  useEffect(() => {
    let zyje = true
    if (sciezki) void signedUrlsDokumentow(sciezki.split('|')).then((u) => { if (zyje) setUrl(u) })
    return () => { zyje = false }
  }, [sciezki])
  if (!kat) return <p className="crm-muted"><Spinner inline size={12} /> Szukam zdjęć modeli…</p>
  if (!opcje.length) return <p className="crm-muted"><b>Wybrane modele:</b> brak zdjęć dla modeli z tej oferty — PDF bez tej sekcji.</p>
  const przelacz = (plik: string) => {
    const n = new Set(wybrane)
    if (n.has(plik)) n.delete(plik); else n.add(plik)
    onZmien(opcje.map((o) => o.plik).filter((p) => n.has(p)))
  }
  return (
    <div className="crm-tab-wiz">
      <div className="crm-tab-wiz-head">
        <b>Wybrane modele w PDF</b>
        <span className="crm-muted">{wybrane.size ? `${wybrane.size} ${wybrane.size === 1 ? 'zdjęcie' : 'zdjęcia'} pod podsumowaniem` : 'bez zdjęć'}</span>
        {Array.isArray(l.zdjecia) && <button type="button" className="btn-link" onClick={() => onZmien(null)}>dobierz automatycznie</button>}
      </div>
      <div className="crm-tab-wiz-lista">
        {opcje.map((o) => (
          <label key={o.plik} className={`crm-tab-wiz-fig${wybrane.has(o.plik) ? '' : ' crm-tab-wiz-off'}`}>
            {url[o.plik] ? <img src={url[o.plik]} alt={o.podpis} /> : <span className="crm-tab-wiz-img" />}
            <span><input type="checkbox" checked={wybrane.has(o.plik)} onChange={() => przelacz(o.plik)} /> {o.podpis}</span>
          </label>
        ))}
      </div>
    </div>
  )
}

export default function CrmOfertaTabela({ oferta, klient, pushToast, onBack, onOpenLead }: Props) {
  const [pozycje, setPozycje] = useState<PozycjaT[]>(() => pozycjeZ(oferta))
  const [uslugi, setUslugi] = useState<UslugaT[]>(() => uslugiZ(oferta))
  const [l, setL] = useState<Liczenie>(() => liczenieZ(oferta.liczenie))
  const [podglad, setPodglad] = useState(false)
  const [busy, setBusy] = useState(false)
  const zapisuje = useRef(0)

  // dane z bazy (realtime/odświeżenie) nadpisują lokalne tylko, gdy nic nie zapisujemy
  useEffect(() => {
    if (zapisuje.current > 0) return
    setPozycje(pozycjeZ(oferta))
    setUslugi(uslugiZ(oferta))
    setL(liczenieZ(oferta.liczenie))
  }, [oferta])

  const dane = { pozycje, uslugi, z_montazem: oferta.z_montazem ?? true, lokal_mieszkalny: oferta.lokal_mieszkalny ?? null, rodzaj_lokalu: oferta.rodzaj_lokalu ?? null, powierzchnia_m2: oferta.powierzchnia_m2 ?? null }
  const otwarte = liczPytania(dane, l)
  const sumy = policz(dane, l)
  const pdf = doPdf(dane, l)
  const wgRegul = useMemo(() => policzVat(1000, { z_montazem: oferta.z_montazem !== false, lokal_mieszkalny: oferta.lokal_mieszkalny ?? null,
    rodzaj_lokalu: (oferta.rodzaj_lokalu as 'mieszkanie' | 'dom' | 'uzytkowy' | null) ?? null, powierzchnia_m2: oferta.powierzchnia_m2 != null ? Number(oferta.powierzchnia_m2) : null }, { mieszkanie: 150, dom: 300 }),
  [oferta.z_montazem, oferta.lokal_mieszkalny, oferta.rodzaj_lokalu, oferta.powierzchnia_m2])
  const zajeta = l.stan === 'czyta' || l.stan === 'generuje'
  const odKiedy = oferta.liczenie_od ? Date.now() - new Date(oferta.liczenie_od).getTime() : 0
  const utknela = zajeta && (!oferta.liczenie_od || odKiedy > 5 * 60_000)
  const krokIdx = l.stan === 'czyta' || l.stan === 'blad' ? 0 : podglad || l.stan === 'generuje' ? 2 : 1
  const sl = zrodloSlowa(l.tryb)

  const zapisz = async (next: { pozycje?: PozycjaT[]; uslugi?: UslugaT[]; l?: Liczenie }) => {
    const p = (next.pozycje ?? pozycje).map((x, i) => ({ ...x, lp: i + 1 }))
    const u = next.uslugi ?? uslugi
    const nl = { ...(next.l ?? l), blad: null }
    setPozycje(p); setUslugi(u); setL(nl)
    zapisuje.current++
    // samą edycję tabeli zapisujemy bez `liczenie` — inaczej nadpisalibyśmy wynik zmiany wiadomością, który funkcja właśnie dopisuje
    const zLiczeniem = !!next.l || !!l.blad
    const err = await zapiszTabeleOferty(oferta.id, { pozycje: p, uslugi: u, ...(zLiczeniem ? { liczenie: nl } : {}), status: 'robocza' })
    zapisuje.current--
    if (err) pushToast(`Nie zapisano zmiany: ${err.message}`, 'error')
  }
  const zmienPozycje = (i: number, patch: Partial<PozycjaT>) =>
    void zapisz({ pozycje: pozycje.map((p, j) => (j === i ? przeliczPozycje({ ...p, ...patch, zrodlo: p.zrodlo === 'pdf' || p.zrodlo === 'cennik' || p.zrodlo === 'sklep' ? 'recznie' : p.zrodlo, brutto_szt_z_pliku: null }) : p)) })
  const zmienTekst = (i: number, patch: Partial<PozycjaT>) => setPozycje((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  const ustawMontaz = (n: number) => {
    const i = uslugi.findIndex((u) => /monta/i.test(u.nazwa))
    void zapisz({ uslugi: i >= 0 ? uslugi.map((u, j) => (j === i ? { ...u, netto: n } : u)) : [...uslugi, { nazwa: 'Montaż', netto: n, zrodlo: 'recznie' }] })
  }

  // 06.12: rodzaj „Cennik” — handlowiec może przeliczyć ofertę z konkretnego cennika producenta (np. Katalog Bastion)
  const ZRODLA = useCennikiDoOfert()
  const cennikiProd = l.tryb === 'cennik' ? (ZRODLA ?? []).filter((z) => z.producent === oferta.producent) : []

  const akcja = async (a: 'odczytaj' | 'generuj', extra?: { zrodla: number[] }) => {
    setBusy(true)
    const err = await ofertaTabelaAkcja(oferta.id, a, undefined, extra)
    setBusy(false)
    if (err) { pushToast(err.message, 'error'); return }
    pushToast(a === 'odczytaj' ? `System czyta ${sl.b} od nowa` : 'Robię PDF i mail — zwykle do minuty', 'success')
    setL((x) => ({ ...x, stan: a === 'odczytaj' ? 'czyta' : 'generuje', blad: null }))
  }
  const wyslijZmiane = async (tekst: string) => {
    setBusy(true)
    const err = await ofertaTabelaAkcja(oferta.id, 'zmiana', tekst)
    setBusy(false)
    if (err) { pushToast(err.message, 'error'); return }
    setL((x) => ({ ...x, zmiana: { tekst, stan: 'liczy', od: new Date().toISOString(), propozycje: [], uslugi: [], rabat: null, niezrozumiane: [], uwagi: [] } }))
  }
  // krok 1 (Konfiguracja PDF): „co zmienić względem PDF-a” czeka w localStorage — po odczycie idzie jako zmiana wiadomością
  useEffect(() => {
    if (l.stan !== 'tabela' || l.zmiana || busy) return
    let tekst: string | null = null
    try { tekst = localStorage.getItem(ZMIANA_PO_ODCZYCIE(oferta.id)) } catch { /* brak dostępu */ }
    if (!tekst) return
    try { localStorage.removeItem(ZMIANA_PO_ODCZYCIE(oferta.id)) } catch { /* nic */ }
    void wyslijZmiane(tekst)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [l.stan, l.zmiana, oferta.id])
  const sumyDla = (p: PozycjaT[], u: UslugaT[], ll: Liczenie) => policz({ ...dane, pozycje: p, uslugi: u }, ll)

  // ---------------------------------------------------------------- render
  const naglowek = (
    <>
      <div className="crm-screen-head">
        <button type="button" className="btn btn-sm btn-secondary" onClick={onBack}>Wróć</button>
        <div className="crm-screen-title">
          <h4>{sl.tytul}{oferta.numer ? ` nr ${oferta.numer}` : ''} · {oferta.lead_id && onOpenLead ? <button type="button" className="btn-link" onClick={() => onOpenLead(oferta.lead_id as string)}>{klient}</button> : klient}</h4>
          <div className="crm-screen-sub">Nowe liczenie (test) · v{oferta.wersja}{oferta.producent ? ` · ${oferta.producent}` : ''}{oferta.z_montazem === false ? ' · bez montażu' : ' · z montażem'}</div>
        </div>
      </div>
      <ol className="crm-etapy" aria-label="Etap tej oferty">
        {kroki(l.tryb).map((k, i) => (
          <li key={k.nazwa} className={`crm-etap${i < krokIdx ? ' crm-etap--done' : i === krokIdx ? ' crm-etap--on' : ''}`} aria-current={i === krokIdx ? 'step' : undefined}>
            <span className="crm-etap-nr" aria-hidden="true">{i < krokIdx ? '✓' : i + 1}</span>
            <span className="crm-etap-tekst">{k.nazwa}<span className="crm-etap-opis">{k.opis}</span></span>
          </li>
        ))}
      </ol>
    </>
  )

  if (zajeta || l.stan === 'blad') {
    return (
      <div className="crm-screen crm-tab">
        {naglowek}
        <section className={`crm-k2-krok${l.stan === 'blad' || utknela ? ' crm-k2-krok--late' : ''}`} aria-label="Co teraz">
          <div className="crm-k2-krok-tekst">
            <span className="crm-k2-krok-label">Co teraz</span>
            <span className="crm-k2-krok-tytul">
              {l.stan === 'blad' ? `Nie udało się przepisać ${sl.d}` : utknela ? 'Liczenie trwa za długo' : l.stan === 'czyta' ? (l.tryb === 'sklep' ? 'System dobiera produkty i opcje ze sklepu' : l.tryb === 'cennik' ? 'System przepisuje rozpiskę i szuka cen w cenniku' : 'System przepisuje konfigurację do tabeli') : 'Robię PDF i mail'}
            </span>
            <span className="crm-k2-krok-opis crm-k2-krok-opis--pelny">
              {l.stan === 'blad' ? (l.blad ?? 'Błąd systemu.') : utknela ? 'Coś poszło nie tak po drodze. Spróbuj jeszcze raz.' : <><Spinner inline size={14} /> Zwykle 30–90 sekund. Ekran odświeży się sam.</>}
            </span>
          </div>
          {(l.stan === 'blad' || utknela) && (
            <div className="crm-k2-krok-akcje">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void akcja(l.stan === 'generuje' ? 'generuj' : 'odczytaj')}>
                {l.stan === 'generuje' ? 'Generuj ponownie' : 'Czytaj ponownie'}
              </button>
            </div>
          )}
        </section>
      </div>
    )
  }

  // ---------------------------------------------------------------- krok 3: podgląd
  if (podglad) {
    const vat = pdf.sumy.vat
    return (
      <div className="crm-screen crm-tab">
        {naglowek}
        <section className="crm-k2-krok" aria-label="Co teraz">
          <div className="crm-k2-krok-tekst">
            <span className="crm-k2-krok-label">Co teraz</span>
            <span className="crm-k2-krok-tytul">Sprawdź podgląd i zrób PDF</span>
            <span className="crm-k2-krok-opis crm-k2-krok-opis--pelny">Tak pozycje i sumy będą wyglądać w PDF. Mail do klienta powstanie razem z PDF.{l.tryb === 'sklep' ? ' Przy tym system złoży w sklepie koszyk z tymi pozycjami (rabat jako jednorazowy kupon) i wstawi link do maila.' : ''}</span>
          </div>
          <div className="crm-k2-krok-akcje">
            <button type="button" className="btn btn-primary" disabled={busy || otwarte.length > 0} onClick={() => void akcja('generuj')}>{busy ? <Spinner inline size={14} /> : null} Generuj PDF i mail</button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setPodglad(false)}>Wróć do tabeli</button>
          </div>
        </section>
        {l.blad && <p className="crm-tab-blad">Poprzednia próba: {l.blad}</p>}
        <section className="crm-box">
          {sumy.rabat > 0 && (
            <label className="crm-pf-field crm-pf-field--check">
              <input type="checkbox" checked={l.po_rabacie} onChange={(e) => void zapisz({ l: { ...l, po_rabacie: e.target.checked } })} />
              <span>Ceny od razu po rabacie (bez osobnej linijki „{etykietaRabatu(l)}”)</span>
            </label>
          )}
          <table className="crm-tab-tabela">
            <thead><tr><th>Lp.</th><th>Pozycja</th><th>Ilość</th><th className="num">Cena jedn. netto</th><th className="num">Wartość netto</th></tr></thead>
            <tbody>
              {pdf.pozycje.map((p, i) => (
                <tr key={i}><td>{i + 1}</td><td><b>{p.nazwa}</b>{p.opis ? <div className="crm-muted">{p.opis}</div> : null}</td><td>{String(p.ilosc).replace('.', ',')} {p.jm || 'szt.'}</td><td className="num">{fmt(p.netto_szt)}</td><td className="num">{fmt(p.netto)}</td></tr>
              ))}
              {pdf.uslugi.filter((u) => u.nazwa).map((u, i) => (
                <tr key={`u${i}`}><td>{pdf.pozycje.length + i + 1}</td><td><b>{u.nazwa}</b></td><td>1 usł.</td><td className="num">{fmt(u.netto)}</td><td className="num">{fmt(u.netto)}</td></tr>
              ))}
            </tbody>
          </table>
          <dl className="crm-tab-sumy">
            <dt>Towar netto</dt><dd>{zl(pdf.sumy.towar)}</dd>
            {pdf.uslugi.length > 0 && <><dt>Usługi netto</dt><dd>{zl(pdf.sumy.uslugi)}</dd></>}
            {pdf.rabat && <><dt>{pdf.rabat.etykieta}</dt><dd>-{zl(pdf.rabat.kwota)}</dd></>}
            <dt>Wartość netto</dt><dd>{zl(pdf.sumy.netto)}</dd>
            {vat && (vat.stawka === '8% / 23%'
              ? <><dt>VAT 8% (od {fmt(vat.podstawa8)} zł)</dt><dd>{zl(vat.vat8)}</dd><dt>VAT 23% (od {fmt(vat.podstawa23)} zł)</dt><dd>{zl(vat.vat23)}</dd></>
              : <><dt>VAT {vat.stawka}</dt><dd>{zl(vat.vat)}</dd></>)}
            <dt className="crm-tab-razem">Razem brutto</dt><dd className="crm-tab-razem">{vat ? zl(vat.brutto) : '—'}</dd>
          </dl>
          <Wizualizacja pozycje={pozycje} producent={oferta.producent ?? null} l={l} onZmien={(z) => void zapisz({ l: { ...l, zdjecia: z } })} />
          <p className="crm-muted"><b>Zakres w PDF:</b> {oferta.z_montazem !== false || !oferta.zakres ? zakresZdanie(l.zakres, oferta.z_montazem !== false) : oferta.zakres}</p>
          {vat?.uwaga && <p className="crm-tab-blad">{vat.uwaga}</p>}
        </section>
      </div>
    )
  }

  // ---------------------------------------------------------------- krok 2: tabela i pytania
  const montaz = uslugi.find((u) => /monta/i.test(u.nazwa))
  return (
    <div className="crm-screen crm-tab">
      {naglowek}
      <section className={`crm-k2-krok${otwarte.length ? ' crm-k2-krok--late' : ''}`} aria-label="Co teraz">
        <div className="crm-k2-krok-tekst">
          <span className="crm-k2-krok-label">Co teraz</span>
          <span className="crm-k2-krok-tytul">{otwarte.length ? `Odpowiedz na ${otwarte.length} ${otwarte.length === 1 ? 'pytanie' : otwarte.length < 5 ? 'pytania' : 'pytań'}` : 'Sprawdź pozycje i przejdź do podglądu'}</span>
          <span className="crm-k2-krok-opis crm-k2-krok-opis--pelny">{l.tryb === 'sklep'
            ? 'Produkty sklepu z opcjami, ceny ze sklepu. Ilość zmienisz w tabeli, model i opcje — wiadomością. Pozycja spoza sklepu trafi do koszyka jako dopłata.'
            : `${l.tryb === 'cennik' ? 'Pozycje z rozpiski, ceny z cennika producenta.' : 'Pozycje przepisane z konfiguracji.'} Ceny, ilości i nazwy poprawisz wprost w tabeli; sumy liczą się od razu.`}</span>
        </div>
        <div className="crm-k2-krok-akcje">
          <button type="button" className="btn btn-primary" disabled={otwarte.length > 0 || !pozycje.length} onClick={() => setPodglad(true)}>Dalej: podgląd</button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void (async () => {
            if (window.confirm(`Przepisać ${sl.b} od nowa? Zmiany w tabeli przepadną.`)) await akcja('odczytaj')
          })()}>Przepisz od nowa</button>
          {cennikiProd.length > 1 && (
            <label className="crm-k2-cennik">
              <span className="crm-pf-label">Cennik</span>
              <select value={l.zrodla?.[0] ?? ''} disabled={busy} onChange={(e) => {
                const id = Number(e.target.value) || null
                const nazwa = id ? cennikiProd.find((z) => z.id === id)?.nazwa : `wszystkich cenników ${oferta.producent}`
                if (window.confirm(`Przeliczyć ofertę z „${nazwa}”? System przepisze ${sl.b} od nowa, zmiany w tabeli przepadną.`)) {
                  void akcja('odczytaj', { zrodla: id ? [id] : [] })
                }
              }}>
                <option value="">Program dobiera</option>
                {cennikiProd.map((z) => <option key={z.id} value={z.id}>{z.nazwa}</option>)}
              </select>
            </label>
          )}
        </div>
      </section>
      {l.blad && <p className="crm-tab-blad">{l.blad}</p>}

      <PanelZmiany
        z={l.zmiana} pozycje={pozycje} uslugi={uslugi} l={l} sumyDla={sumyDla} busy={busy}
        onWyslij={(t) => void wyslijZmiane(t)}
        onZastosuj={(w) => { void zapisz(w); pushToast('Zmiany zastosowane', 'success') }}
        onOdrzuc={() => void zapisz({ l: { ...l, zmiana: null } })}
      />

      <div className="crm-tab-cols">
        <section className="crm-box crm-tab-main" aria-label="Pozycje oferty">
          <table className="crm-tab-tabela">
            <thead><tr><th>Lp.</th><th>Pozycja</th><th>Ilość</th><th>j.m.</th><th className="num">Cena netto/szt.</th><th className="num">Wartość netto</th><th aria-label="Usuń" /></tr></thead>
            <tbody>
              {pozycje.map((p, i) => (
                <tr key={i} className={bezCeny(p) ? 'crm-tab-brak' : undefined}>
                  <td>{i + 1}</td>
                  <td>
                    <input type="text" className="crm-tab-nazwa" aria-label="Nazwa pozycji" value={p.nazwa} readOnly={zeSklepu(p)} title={zeSklepu(p) ? 'Produkt sklepu — model i opcje zmienisz wiadomością' : undefined} onChange={(e) => zmienTekst(i, { nazwa: e.target.value })} onBlur={() => void zapisz({})} />
                    <input type="text" className="crm-tab-opis" aria-label="Opis pozycji" value={p.opis} readOnly={zeSklepu(p)} placeholder="opis (kolor, rozmiar, kierunek…)" onChange={(e) => zmienTekst(i, { opis: e.target.value })} onBlur={() => void zapisz({})} />
                  </td>
                  <td><PoleKwoty label="Ilość" width={56} value={p.ilosc} onCommit={(n) => zmienPozycje(i, { ilosc: n })} /></td>
                  <td><input type="text" aria-label="Jednostka" style={{ width: 48 }} value={p.jm} onChange={(e) => zmienTekst(i, { jm: e.target.value })} onBlur={() => void zapisz({})} /></td>
                  <td className="num">{zeSklepu(p)
                    ? <span title="Cena sklepu (kalkulator opcji); różnicę dopisz jako dopłatę albo rabat">{fmt(p.netto_szt)}</span>
                    : <PoleKwoty label="Cena netto za sztukę" value={p.netto_szt} brak={bezCeny(p)} onCommit={(n) => zmienPozycje(i, { netto_szt: n, ...(p.sklep?.doplata ? { sklep: undefined } : {}) })} />}</td>
                  <td className="num">{fmt(p.netto)}</td>
                  <td><button type="button" className="btn btn-sm btn-secondary" aria-label={`Usuń ${p.nazwa}`} onClick={() => void zapisz({ pozycje: pozycje.filter((_, j) => j !== i) })}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => void zapisz({ pozycje: [...pozycje, { lp: pozycje.length + 1, nazwa: 'Nowa pozycja', opis: '', ilosc: 1, jm: 'szt.', netto_szt: 0, netto: 0, brutto_szt_z_pliku: null, zrodlo: 'recznie' }] })}>+ Dodaj pozycję</button>

          <h5 className="crm-tab-h">Usługi</h5>
          <table className="crm-tab-tabela">
            <tbody>
              {uslugi.map((u, i) => (
                <tr key={i}>
                  <td><input type="text" aria-label="Nazwa usługi" value={u.nazwa} onChange={(e) => setUslugi((us) => us.map((x, j) => (j === i ? { ...x, nazwa: e.target.value } : x)))} onBlur={() => void zapisz({})} /></td>
                  <td className="num"><PoleKwoty label="Kwota usługi netto" value={u.netto} brak={/monta/i.test(u.nazwa) && !(u.netto > 0)} onCommit={(n) => void zapisz({ uslugi: uslugi.map((x, j) => (j === i ? { ...x, netto: n } : x)) })} /></td>
                  <td><button type="button" className="btn btn-sm btn-secondary" aria-label={`Usuń ${u.nazwa}`} onClick={() => void zapisz({ uslugi: uslugi.filter((_, j) => j !== i) })}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => void zapisz({ uslugi: [...uslugi, { nazwa: 'Usługa', netto: 0, zrodlo: 'recznie' }] })}>+ Dodaj usługę</button>

          <dl className="crm-tab-sumy">
            <dt>Towar netto</dt><dd>{zl(sumy.towar)}</dd>
            {uslugi.length > 0 && <><dt>Usługi netto</dt><dd>{zl(sumy.uslugi)}</dd></>}
            <dt>
              Rabat{' '}
              <PoleKwoty label="Rabat w procentach" width={52} value={l.rabat.procent} onCommit={(n) => void zapisz({ l: { ...l, rabat: { ...l.rabat, procent: n > 0 && n < 100 ? n : 0 } } })} />
              {l.tryb === 'sklep' ? ' % na towar (kupon w koszyku)' : ' % na '}
              {l.tryb !== 'sklep' && <select aria-label="Rabat na" value={l.rabat.na} onChange={(e) => void zapisz({ l: { ...l, rabat: { ...l.rabat, na: e.target.value as 'towar' | 'wszystko' } } })}>
                <option value="towar">towar</option>
                <option value="wszystko">towar i usługi</option>
              </select>}
            </dt>
            <dd>{sumy.rabat ? `-${zl(sumy.rabat)}` : '—'}</dd>
            <dt>Wartość netto</dt><dd>{zl(sumy.netto)}</dd>
            <dt>VAT {l.vat ?? '?'}</dt><dd>{sumy.vat ? zl(sumy.vat.vat) : '—'}</dd>
            <dt className="crm-tab-razem">Razem brutto</dt><dd className="crm-tab-razem">{sumy.vat ? zl(sumy.vat.brutto) : '—'}</dd>
          </dl>
          {l.rabat.z_pliku ? <p className="crm-muted">Ceny z konfiguracji są już po rabacie {String(l.rabat.z_pliku).replace('.', ',')}%. Rabat powyżej to rabat dodatkowy.</p> : null}
        </section>

        <aside className="crm-tab-side" aria-label="Pytania">
          <section className="crm-box">
            <h5 className="crm-tab-h">{otwarte.length ? 'Pytania przed PDF' : 'Pytania — wszystko jasne'}</h5>
            {otwarte.filter((q) => q.typ === 'cena').map((q) => (
              <div key={q.id} className="crm-tab-pyt">
                <span>{q.tekst}</span>
                <PoleKwoty label={q.tekst} value={0} brak onCommit={(n) => { const i = pozycje.findIndex((p) => p.lp === q.lp); if (i >= 0) zmienPozycje(i, { netto_szt: n }) }} />
              </div>
            ))}

            <div className={`crm-tab-pyt${l.vat ? ' crm-tab-pyt--ok' : ''}`}>
              <span>Stawka VAT{l.vat ? `: ${l.vat}${l.vat_zrodlo === 'plik' ? ' (z konfiguracji)' : ''}` : '?'}</span>
              {l.tryb !== 'sklep' && <div className="crm-tab-wybor">
                {(['8%', '23%', ...(wgRegul.stawka === '8% / 23%' ? ['8% / 23%'] : [])] as StawkaVat[]).map((s) => (
                  <button key={s} type="button" className={`btn btn-sm ${l.vat === s ? 'btn-primary' : 'btn-secondary'}`} onClick={() => void zapisz({ l: { ...l, vat: s, vat_zrodlo: 'handlowiec' } })}>{s}</button>
                ))}
              </div>}
              {l.tryb === 'sklep' ? <span className="crm-muted">Ceny sklepu są z VAT 23%, oferta bez montażu.</span> : <span className="crm-muted">Z danych o obiekcie: {wgRegul.stawka}{wgRegul.uwaga ? ` — ${wgRegul.uwaga}` : ''}</span>}
              {sumy.vat?.uwaga && <span className="crm-tab-blad">{sumy.vat.uwaga}</span>}
            </div>

            {oferta.z_montazem !== false && (
              <div className={`crm-tab-pyt${montaz && montaz.netto > 0 ? ' crm-tab-pyt--ok' : ''}`}>
                <span>Cena montażu (netto)</span>
                <PoleKwoty label="Cena montażu netto" value={montaz?.netto ?? 0} brak={!(montaz && montaz.netto > 0)} onCommit={ustawMontaz} />
              </div>
            )}

            {oferta.z_montazem !== false && (
              <div className={`crm-tab-pyt${l.zakres_ok ? ' crm-tab-pyt--ok' : ''}`}>
                <span>Co obejmuje montaż?</span>
                <div className="crm-tab-zakres">
                  {ZAKRES_OPCJE.map((z) => (
                    <label key={z.klucz} className="crm-pf-field--check">
                      <input type="checkbox" checked={!!l.zakres[z.klucz]} onChange={(e) => void zapisz({ l: { ...l, zakres: { ...l.zakres, [z.klucz]: e.target.checked } } })} /> {z.nazwa}
                    </label>
                  ))}
                </div>
                <span className="crm-muted">W PDF: {zakresZdanie(l.zakres, true)}</span>
                {!l.zakres_ok
                  ? <button type="button" className="btn btn-sm btn-primary" onClick={() => void zapisz({ l: { ...l, zakres_ok: true } })}>Zakres ustalony</button>
                  : <button type="button" className="btn btn-sm btn-secondary" onClick={() => void zapisz({ l: { ...l, zakres_ok: false } })}>Zmień zakres</button>}
              </div>
            )}
          </section>

          {l.uwagi.length > 0 && (
            <section className="crm-box">
              <h5 className="crm-tab-h">Sprawdź</h5>
              <ul className="crm-tab-uwagi">{l.uwagi.map((u, i) => <li key={i}>{u}</li>)}</ul>
            </section>
          )}

          {(l.historia?.length ?? 0) > 0 && (
            <section className="crm-box">
              <h5 className="crm-tab-h">Zastosowane zmiany</h5>
              <ul className="crm-tab-historia">
                {[...(l.historia ?? [])].reverse().slice(0, 8).map((h, i) => (
                  <li key={i} title={h.tekst}>{new Date(h.kiedy).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {h.opis || h.tekst}</li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
