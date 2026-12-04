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
import { ofertaTabelaAkcja, zapiszTabeleOferty } from '../../hooks/useCrm'
import {
  ZAKRES_OPCJE, bezCeny, doPdf, liczenieZ, policz, przeliczPozycje, pytania as liczPytania, zakresZdanie, etykietaRabatu,
  type Liczenie, type PozycjaT, type StawkaVat, type UslugaT,
} from '../../../supabase/functions/crm-oferta-tabela/logika.ts'
import { fmt, policzVat } from '../../../supabase/functions/crm-oferta-pdf/vat.ts'
import Spinner from '../Spinner'

type Props = {
  oferta: CrmOferta
  klient: string
  pushToast: (message: string, variant: ToastVariant) => void
  onBack: () => void
  onOpenLead?: (id: string) => void
}

const KROKI = [
  { nazwa: 'Źródło', opis: 'konfiguracja producenta' },
  { nazwa: 'Tabela i pytania', opis: 'sprawdź pozycje, odpowiedz' },
  { nazwa: 'Podgląd i PDF', opis: 'rabat, PDF i mail' },
]

const liczba = (s: string): number => {
  const n = Number(String(s).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}
const pozycjeZ = (o: CrmOferta): PozycjaT[] => (Array.isArray(o.pozycje) ? (o.pozycje as unknown as PozycjaT[]) : [])
const uslugiZ = (o: CrmOferta): UslugaT[] => (Array.isArray(o.uslugi) ? (o.uslugi as unknown as UslugaT[]) : [])
const zl = (x: number) => `${fmt(x)} zł`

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

  const zapisz = async (next: { pozycje?: PozycjaT[]; uslugi?: UslugaT[]; l?: Liczenie }) => {
    const p = (next.pozycje ?? pozycje).map((x, i) => ({ ...x, lp: i + 1 }))
    const u = next.uslugi ?? uslugi
    const nl = { ...(next.l ?? l), blad: null }
    setPozycje(p); setUslugi(u); setL(nl)
    zapisuje.current++
    const err = await zapiszTabeleOferty(oferta.id, { pozycje: p, uslugi: u, liczenie: nl, status: 'robocza' })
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

  const akcja = async (a: 'odczytaj' | 'generuj') => {
    setBusy(true)
    const err = await ofertaTabelaAkcja(oferta.id, a)
    setBusy(false)
    if (err) { pushToast(err.message, 'error'); return }
    pushToast(a === 'odczytaj' ? 'System czyta konfigurację od nowa' : 'Robię PDF i mail — zwykle do minuty', 'success')
    setL((x) => ({ ...x, stan: a === 'odczytaj' ? 'czyta' : 'generuje', blad: null }))
  }

  // ---------------------------------------------------------------- render
  const naglowek = (
    <>
      <div className="crm-screen-head">
        <button type="button" className="btn btn-sm btn-secondary" onClick={onBack}>Wróć</button>
        <div className="crm-screen-title">
          <h4>Oferta z PDF{oferta.numer ? ` nr ${oferta.numer}` : ''} · {oferta.lead_id && onOpenLead ? <button type="button" className="btn-link" onClick={() => onOpenLead(oferta.lead_id as string)}>{klient}</button> : klient}</h4>
          <div className="crm-screen-sub">Nowe liczenie (test) · v{oferta.wersja}{oferta.producent ? ` · ${oferta.producent}` : ''}{oferta.z_montazem === false ? ' · bez montażu' : ' · z montażem'}</div>
        </div>
      </div>
      <ol className="crm-etapy" aria-label="Etap tej oferty">
        {KROKI.map((k, i) => (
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
              {l.stan === 'blad' ? 'Nie udało się przepisać konfiguracji' : utknela ? 'Liczenie trwa za długo' : l.stan === 'czyta' ? 'System przepisuje konfigurację do tabeli' : 'Robię PDF i mail'}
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
            <span className="crm-k2-krok-opis crm-k2-krok-opis--pelny">Tak pozycje i sumy będą wyglądać w PDF. Mail do klienta powstanie razem z PDF.</span>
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
          <span className="crm-k2-krok-opis crm-k2-krok-opis--pelny">Pozycje przepisane z konfiguracji. Ceny, ilości i nazwy poprawisz wprost w tabeli; sumy liczą się od razu.</span>
        </div>
        <div className="crm-k2-krok-akcje">
          <button type="button" className="btn btn-primary" disabled={otwarte.length > 0 || !pozycje.length} onClick={() => setPodglad(true)}>Dalej: podgląd</button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void (async () => {
            if (window.confirm('Przepisać konfigurację od nowa? Zmiany w tabeli przepadną.')) await akcja('odczytaj')
          })()}>Przepisz od nowa</button>
        </div>
      </section>
      {l.blad && <p className="crm-tab-blad">{l.blad}</p>}

      <div className="crm-tab-cols">
        <section className="crm-box crm-tab-main" aria-label="Pozycje oferty">
          <table className="crm-tab-tabela">
            <thead><tr><th>Lp.</th><th>Pozycja</th><th>Ilość</th><th>j.m.</th><th className="num">Cena netto/szt.</th><th className="num">Wartość netto</th><th aria-label="Usuń" /></tr></thead>
            <tbody>
              {pozycje.map((p, i) => (
                <tr key={i} className={bezCeny(p) ? 'crm-tab-brak' : undefined}>
                  <td>{i + 1}</td>
                  <td>
                    <input type="text" className="crm-tab-nazwa" aria-label="Nazwa pozycji" value={p.nazwa} onChange={(e) => zmienTekst(i, { nazwa: e.target.value })} onBlur={() => void zapisz({})} />
                    <input type="text" className="crm-tab-opis" aria-label="Opis pozycji" value={p.opis} placeholder="opis (kolor, rozmiar, kierunek…)" onChange={(e) => zmienTekst(i, { opis: e.target.value })} onBlur={() => void zapisz({})} />
                  </td>
                  <td><PoleKwoty label="Ilość" width={56} value={p.ilosc} onCommit={(n) => zmienPozycje(i, { ilosc: n })} /></td>
                  <td><input type="text" aria-label="Jednostka" style={{ width: 48 }} value={p.jm} onChange={(e) => zmienTekst(i, { jm: e.target.value })} onBlur={() => void zapisz({})} /></td>
                  <td className="num"><PoleKwoty label="Cena netto za sztukę" value={p.netto_szt} brak={bezCeny(p)} onCommit={(n) => zmienPozycje(i, { netto_szt: n })} /></td>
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
              {' % na '}
              <select aria-label="Rabat na" value={l.rabat.na} onChange={(e) => void zapisz({ l: { ...l, rabat: { ...l.rabat, na: e.target.value as 'towar' | 'wszystko' } } })}>
                <option value="towar">towar</option>
                <option value="wszystko">towar i usługi</option>
              </select>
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
              <div className="crm-tab-wybor">
                {(['8%', '23%', ...(wgRegul.stawka === '8% / 23%' ? ['8% / 23%'] : [])] as StawkaVat[]).map((s) => (
                  <button key={s} type="button" className={`btn btn-sm ${l.vat === s ? 'btn-primary' : 'btn-secondary'}`} onClick={() => void zapisz({ l: { ...l, vat: s, vat_zrodlo: 'handlowiec' } })}>{s}</button>
                ))}
              </div>
              <span className="crm-muted">Z danych o obiekcie: {wgRegul.stawka}{wgRegul.uwaga ? ` — ${wgRegul.uwaga}` : ''}</span>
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
        </aside>
      </div>
    </div>
  )
}
