// =====================================================================
// Nowe liczenie ofert — krok 1 „Rodzaj i wejście” (makieta 04.12, ekran 1; na razie tylko superadmin).
// Handlowiec wybiera rodzaj (Sklep / Cennik / Konfiguracja PDF), daje jedno wejście (pliki / zrzut Ctrl+V + tekst)
// i może dobrać maile i rozmowy z historii klienta. Montaż, VAT i zakres pyta krok 2 (CrmOfertaTabela).
// Konfiguracja PDF: tekst „co zmienić” NIE idzie do odczytu — zapisujemy go w localStorage i krok 2 po odczycie
// sam wysyła go jako „zmianę wiadomością” (lista różnic do zatwierdzenia).
// 16.12: Sklep / Cennik — tekst handlowca idzie osobno od wybranych maili i rozmów (liczenie.wejscie): dopłaty i rabat tylko z tekstu
// handlowca, maile / rozmowy to fakty klienta. Maile i rozmowy w całości (decyzje bywają na końcu), z załącznikami zaznaczonych maili.
// =====================================================================
import { useEffect, useRef, useState, type ClipboardEvent } from 'react'
import type { ToastVariant } from '../../types'
import type { CrmMail, CrmRozmowa } from '../../types/crm'
import { CRM_ZAKRES_PODPOWIEDZI } from '../../types/crm'
import {
  fetchMaileLeada,
  fetchRozmowy,
  pobierzZalacznik,
  zlecOferteTabela,
  useCennikiDoOfert,
  useProducenciCennikow,
  KONFIGURACJA_MAX_PLIKOW,
  KONFIGURACJA_MAX_MB_RAZEM,
  type OfertaOficjalnaForm,
} from '../../hooks/useCrm'
import Spinner from '../Spinner'
import { arkuszNaTekst, rodzajZalacznika, typPlikuOferty } from '../../lib/crmZalacznikiOferty'
import { czyObrazekStopki } from '../../lib/crmZalaczniki'

type Rodzaj = 'sklep' | 'cennik' | 'pdf'

type Props = {
  leadId: string
  klient: string
  pushToast: (message: string, variant: ToastVariant) => void
  onCreated: (ofertaId: string | null, nowe?: boolean) => void
  onCancel: () => void
  /** przejście do starego formularza „Oferta z PDF” */
  onStary: () => void
  /** 08.12: start z karty klienta (notatka „Czego chce” → „Licz z cennika”): rodzaj i tekst rozpiski od razu wypełnione */
  startRodzaj?: Rodzaj
  startTekst?: string
}

/** klucz localStorage: tekst „co zmienić” dla Konfiguracji PDF, wysyłany przez krok 2 po odczycie */
export const ZMIANA_PO_ODCZYCIE = (ofertaId: string) => `crm-zmiana-po-odczycie:${ofertaId}`

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.gif,application/pdf,image/jpeg,image/png,image/webp,image/gif'
const ACCEPT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif']
const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1)

const RODZAJE: { key: Rodzaj; nazwa: string; opis: string; wynik: string }[] = [
  { key: 'sklep', nazwa: 'Sklep', opis: 'Rozpiska (mail klienta albo Twoja wiadomość) → produkty ze sklepu + wysyłka, bez montażu. Niestandard jako „Dopłata”, rabat kodem.', wynik: 'Wynik: link do koszyka + PDF koszyka' },
  { key: 'cennik', nazwa: 'Cennik', opis: 'Rozpiska (mail klienta, Twoja wiadomość albo skan) → wiersze z cennika producenta (KR Center, DRE i cenniki wgrane w Ustawieniach). Z montażem lub bez.', wynik: 'Wynik: oferta PDF, z montażem lub bez' },
  { key: 'pdf', nazwa: 'Konfiguracja PDF', opis: 'Pozycje przepisane z PDF-a producenta, potem dowolnie zmieniane: rabat, montaż, pozycje.', wynik: 'Wynik: oferta PDF' },
]

const WEJSCIE: Record<Rodzaj, { tytul: string; pliki: string; etykieta: string; placeholder: string; podpowiedz: string; przycisk: string }> = {
  sklep: {
    tytul: 'Rozpiska',
    pliki: 'Skan albo zrzut rozpiski (opcjonalnie)',
    etykieta: 'Rozpiska albo Twoja wiadomość — możesz dopisać link do konkretnego produktu',
    placeholder: 'Np.: Otto 49 Alu Extra z pochwytem, orzech, 100 lewe do środka, pochwyt Stilo 170 czarny. 2 szt. Rabat 7%.',
    podpowiedz: 'Program przepisze rozpiskę do tabeli, dopasuje produkt w sklepie i opcje w jego karcie. Czego nie wie — zapyta.',
    przycisk: 'Dobierz ze sklepu',
  },
  cennik: {
    tytul: 'Rozpiska',
    pliki: 'Skan lub zdjęcie rozpiski (opcjonalnie) — kilka stron to kilka plików',
    etykieta: 'Rozpiska albo uwagi do skanu',
    placeholder: 'Np.: salon, sypialnia: Verona 02 czarne 80 lewe, ościeżnica regulowana, mur 12 cm, klamka Orlando czarna\nłazienka: to samo 70 prawe, zamek WC, podcięcie\nmontaż 350 zł netto/szt., VAT 8%',
    podpowiedz: 'Program przepisze rozpiskę do tabeli i dobierze wiersze cennika. Jeśli coś pasuje do dwóch wierszy albo brakuje ceny montażu czy VAT — zapyta.',
    przycisk: 'Odczytaj pozycje',
  },
  pdf: {
    tytul: 'Konfiguracja od producenta',
    pliki: 'Pliki z konfiguratora (PDF / JPG / PNG) — można kilka',
    etykieta: 'Co zmienić lub dodać względem PDF-a (opcjonalnie)',
    placeholder: 'Np.: Dodaj montaż 350 zł netto za szt. Na całość dodatkowo 5% rabatu.',
    podpowiedz: 'Program przepisze pozycje z PDF-a (z rabatem, jeśli jest na PDF-ie), a potem pokaże listę zmian z tego pola do zatwierdzenia.',
    przycisk: 'Odczytaj pozycje',
  },
}

type ZalacznikZrodla = { nr: number; nazwa: string; typ?: string; rozmiar?: number }
type Zrodlo = { id: string; etykieta: string; tekst: string; mailId?: string; opisMaila?: string; zalaczniki?: ZalacznikZrodla[] }

const dataKr = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pl-PL', { day: 'numeric', month: 'numeric' }) : '')

function zrodlaHistorii(maile: CrmMail[], rozmowy: CrmRozmowa[]): Zrodlo[] {
  const m: Zrodlo[] = maile
    .filter((x) => x.tresc?.trim())
    .slice(0, 6)
    .map((x) => ({
      id: `m-${x.id}`,
      etykieta: `${x.kierunek === 'wychodzacy' ? 'Mail do klienta' : 'Mail'} ${dataKr(x.data)} „${(x.temat || 'bez tematu').slice(0, 50)}”`,
      // 16.12: pełna treść (było .slice(0, 8000) — decyzje na końcu wątku przepadały); limit tnie funkcja (60 tys. znaków)
      tekst: `Mail ${x.kierunek === 'wychodzacy' ? 'do klienta' : 'od klienta'} z ${dataKr(x.data)}, temat „${x.temat ?? ''}”:\n${x.tresc ?? ''}`,
      mailId: x.id,
      opisMaila: `załącznik ${x.kierunek === 'wychodzacy' ? 'naszego maila do klienta' : 'maila klienta'} z ${dataKr(x.data)} „${(x.temat || 'bez tematu').slice(0, 60)}”`,
      // obrazki ze stopki (image001.png…) pomijamy po cichu; numer `nr` = pozycja w crm.maile.zalaczniki (tak pobiera crm-mail-sent)
      zalaczniki: (x.zalaczniki ?? []).map((z, nr) => ({ z, nr })).filter(({ z }) => !czyObrazekStopki(z))
        .map(({ z, nr }) => ({ nr, nazwa: z.nazwa || `zalacznik-${nr + 1}`, typ: z.typ, rozmiar: z.rozmiar })),
    }))
  const r: Zrodlo[] = rozmowy
    .filter((x) => (x.transkrypcja || x.podsumowanie)?.trim())
    .slice(0, 4)
    .map((x) => ({
      id: `r-${x.id}`,
      etykieta: `Rozmowa ${dataKr(x.data_rozmowy)}${x.czas_s ? ` (${Math.max(1, Math.round(x.czas_s / 60))} min)` : ''}`,
      tekst: `Rozmowa telefoniczna z ${dataKr(x.data_rozmowy)}:\n${x.transkrypcja || x.podsumowanie || ''}`,
    }))
  return [...m, ...r]
}

export default function CrmNowaOferta({ leadId, klient, pushToast, onCreated, onCancel, onStary, startRodzaj, startTekst }: Props) {
  const [rodzaj, setRodzaj] = useState<Rodzaj>(startRodzaj ?? 'pdf')
  const [pliki, setPliki] = useState<File[]>([])
  const [tekst, setTekst] = useState(startTekst ?? '')
  const [konfTekst, setKonfTekst] = useState('')
  const [pokazKonfTekst, setPokazKonfTekst] = useState(false)
  const [producent, setProducent] = useState('')
  const CENNIKI = useProducenciCennikow()
  // 06.12: konkretny cennik (np. Katalog Bastion) albo '' = wszystkie cenniki producenta, program dobiera wg rodzaju drzwi
  const ZRODLA = useCennikiDoOfert()
  const [zrodloId, setZrodloId] = useState<number | null>(null)
  const [zMontazem, setZMontazem] = useState(true)
  const [historia, setHistoria] = useState<Zrodlo[] | null>(null)
  const [wybrane, setWybrane] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [thumbs, setThumbs] = useState<Map<File, string>>(new Map())
  const thumbsRef = useRef(thumbs)
  thumbsRef.current = thumbs
  const zrzutNr = useRef(0)
  const w = WEJSCIE[rodzaj]
  const rozpiska = rodzaj !== 'pdf'

  useEffect(() => () => { thumbsRef.current.forEach((u) => URL.revokeObjectURL(u)) }, [])

  useEffect(() => {
    let zyje = true
    void Promise.all([fetchMaileLeada(leadId, { zTrescia: true }), fetchRozmowy(leadId)]).then(([m, r]) => {
      if (zyje) setHistoria(zrodlaHistorii(m.data ?? [], r.data ?? []))
    })
    return () => { zyje = false }
  }, [leadId])

  const addFiles = (files: File[]) => {
    if (!files.length) return
    const ok = files.filter((file) => {
      const t = ACCEPT_TYPES.includes(file.type) || /\.(pdf|jpe?g|png|webp|gif)$/i.test(file.name)
      if (!t) pushToast(`„${file.name}” — ten rodzaj pliku nie jest obsługiwany (PDF, JPG, PNG, WEBP, GIF)`, 'error')
      return t
    })
    const dodane: File[] = []
    setPliki((s) => {
      const next = [...s]
      for (const file of ok) {
        if (next.length >= KONFIGURACJA_MAX_PLIKOW) { pushToast(`Maksymalnie ${KONFIGURACJA_MAX_PLIKOW} plików w jednej ofercie`, 'error'); break }
        if (next.reduce((a, x) => a + x.size, 0) + file.size > KONFIGURACJA_MAX_MB_RAZEM * 1024 * 1024) {
          pushToast(`Pliki razem przekroczyłyby ${KONFIGURACJA_MAX_MB_RAZEM} MB — „${file.name}” pominięty`, 'error')
          continue
        }
        next.push(file)
        dodane.push(file)
      }
      return next
    })
    const obrazki = ok.filter((f) => f.type.startsWith('image/'))
    if (obrazki.length) setThumbs((m) => { const n = new Map(m); for (const f of obrazki) n.set(f, URL.createObjectURL(f)); return n })
  }

  const removeFile = (file: File) => {
    setPliki((s) => s.filter((x) => x !== file))
    setThumbs((m) => {
      const u = m.get(file)
      if (!u) return m
      URL.revokeObjectURL(u)
      const n = new Map(m)
      n.delete(file)
      return n
    })
  }

  const onPaste = (e: ClipboardEvent<HTMLElement>) => {
    if (busy) return
    const images = Array.from(e.clipboardData?.items ?? []).filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
    if (!images.length) return
    e.preventDefault()
    const files: File[] = []
    for (const it of images) {
      const blob = it.getAsFile()
      if (!blob) continue
      zrzutNr.current += 1
      files.push(new File([blob], `zrzut-${zrzutNr.current}.png`, { type: blob.type || 'image/png' }))
    }
    addFiles(files)
    if (files.length) pushToast(files.length === 1 ? 'Dodano zrzut ekranu' : `Dodano ${files.length} zrzuty ekranu`, 'success')
  }

  const przelacz = (id: string) => setWybrane((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  /** 16.12: załączniki zaznaczonych maili → pliki oferty (PDF / obraz, z opisem skąd) albo tekst (arkusze) doklejony do treści maila. */
  const zZalacznikami = async (zrodla: Zrodlo[]) => {
    const teksty: string[] = []
    const dodatkowe: File[] = []
    const opisy: string[] = []
    const pominiete: string[] = []
    let rozmiar = pliki.reduce((a, x) => a + x.size, 0)
    for (const z of zrodla) {
      let t = z.tekst
      for (const zal of z.mailId ? z.zalaczniki ?? [] : []) {
        const rodz = rodzajZalacznika(zal)
        if (rodz === 'pomin') { pominiete.push(`${zal.nazwa} (nieobsługiwany typ)`); continue }
        if (rodz === 'plik' && pliki.length + dodatkowe.length >= KONFIGURACJA_MAX_PLIKOW) { pominiete.push(`${zal.nazwa} (limit ${KONFIGURACJA_MAX_PLIKOW} plików)`); continue }
        const r = await pobierzZalacznik(z.mailId!, zal.nr)
        if ('blad' in r) { pominiete.push(`${zal.nazwa} (${r.blad})`); continue }
        if (rodz === 'arkusz') {
          try { t += `\n\nZałącznik „${zal.nazwa}” (arkusz):\n${arkuszNaTekst(r.dane)}` } catch { pominiete.push(`${zal.nazwa} (nie da się odczytać arkusza)`) }
          continue
        }
        if (rozmiar + r.dane.byteLength > KONFIGURACJA_MAX_MB_RAZEM * 1024 * 1024) { pominiete.push(`${zal.nazwa} (limit ${KONFIGURACJA_MAX_MB_RAZEM} MB)`); continue }
        rozmiar += r.dane.byteLength
        dodatkowe.push(new File([r.dane], zal.nazwa, { type: typPlikuOferty(zal) ?? 'application/pdf' }))
        opisy.push(z.opisMaila ?? 'załącznik maila')
      }
      teksty.push(t)
    }
    return { teksty, dodatkowe, opisy, pominiete }
  }

  const onSave = async () => {
    const wybraneZrodla = (historia ?? []).filter((z) => wybrane.has(z.id))
    const tekstRazem = [tekst.trim(), ...wybraneZrodla.map((z) => z.tekst)].filter(Boolean).join('\n\n---\n\n')
    if (rozpiska && !pliki.length && tekstRazem.length < 10) {
      pushToast('Wklej rozpiskę, dodaj jej skan albo zaznacz mail z historii klienta', 'error')
      return
    }
    if (rodzaj === 'cennik' && !producent) { pushToast('Wybierz producenta — z jego cennika weźmiemy ceny', 'error'); return }
    if (rodzaj === 'pdf' && !pliki.length && !konfTekst.trim()) {
      pushToast('Dodaj plik lub zrzut z konfiguratora producenta (albo wklej jego treść)', 'error')
      return
    }
    setBusy(true)
    // Sklep / Cennik: załączniki zaznaczonych maili dochodzą do wejścia; tekst handlowca osobno (liczenie.wejscie)
    const zal = rozpiska && wybraneZrodla.some((z) => z.zalaczniki?.length) ? await zZalacznikami(wybraneZrodla) : null
    if (zal?.pominiete.length) pushToast(`Pominięte załączniki: ${zal.pominiete.join(', ')}`, 'error')
    const tekstWejscia = zal ? [tekst.trim(), ...zal.teksty].filter(Boolean).join('\n\n---\n\n') : tekstRazem
    const plikiWejscia = zal ? [...pliki, ...zal.dodatkowe] : pliki
    const f: OfertaOficjalnaForm = {
      konfiguracja_pliki: plikiWejscia,
      konfiguracja_tekst: rozpiska ? tekstWejscia : konfTekst.trim(),
      sklep_tekst: '',
      producent: rodzaj === 'cennik' ? producent : '',
      uslugi: rodzaj === 'sklep' || !zMontazem ? [] : [{ nazwa: 'Montaż', netto: 0 }],
      zakres: CRM_ZAKRES_PODPOWIEDZI[0],
      z_montazem: rodzaj === 'sklep' ? false : zMontazem,
      lokal_mieszkalny: true,
      rodzaj_lokalu: 'dom',
      powierzchnia_m2: '',
    }
    const wejscie = rozpiska
      ? { handlowiec: tekst.trim(), ...(zal?.opisy.length ? { pliki: [...pliki.map(() => null), ...zal.opisy] } : {}) }
      : undefined
    const r = await zlecOferteTabela(leadId, f, rodzaj, rodzaj === 'cennik' && zrodloId ? [zrodloId] : null, wejscie)
    setBusy(false)
    if (r.error) { pushToast(`Nie udało się zlecić oferty: ${r.error.message}`, 'error'); return }
    // Konfiguracja PDF: „co zmienić” + zaznaczona historia → krok 2 wyśle to jako zmianę po odczycie
    if (rodzaj === 'pdf' && r.data && tekstRazem) {
      try { localStorage.setItem(ZMIANA_PO_ODCZYCIE(r.data), tekstRazem) } catch { /* brak miejsca — handlowiec wpisze zmianę w kroku 2 */ }
    }
    pushToast(rodzaj === 'sklep' ? 'System dobiera produkty ze sklepu — za chwilę tabela pozycji'
      : rodzaj === 'cennik' ? 'System czyta rozpiskę i szuka cen w cenniku — za chwilę tabela pozycji'
      : 'System czyta konfigurację — za chwilę tabela pozycji', 'success')
    onCreated(r.data, true)
  }

  const rozmiar = pliki.reduce((a, x) => a + x.size, 0)

  return (
    <section className="crm-box crm-nowa" onPaste={onPaste} aria-label="Nowa oferta">
      <div className="crm-nowa-head">
        <div>
          <div className="crm-muted">{klient} › Nowa oferta</div>
          <h4>Nowa oferta</h4>
        </div>
        <ol className="crm-nowa-kroki" aria-label="Kroki oferty">
          <li className="crm-nowa-krok--on" aria-current="step">1. Rodzaj i wejście</li>
          <li>2. Pozycje i pytania</li>
          <li>3. Podgląd i wysyłka</li>
        </ol>
      </div>

      <div role="radiogroup" aria-label="Rodzaj oferty" className="crm-nowa-rodzaje">
        {RODZAJE.map((r) => (
          <button key={r.key} type="button" role="radio" aria-checked={rodzaj === r.key} disabled={busy}
            className={`crm-nowa-rodzaj${rodzaj === r.key ? ' crm-nowa-rodzaj--on' : ''}`} onClick={() => setRodzaj(r.key)}>
            <span className="crm-nowa-rodzaj-nazwa">{r.nazwa}</span>
            <span className="crm-nowa-rodzaj-opis">{r.opis}</span>
            <span className="crm-nowa-rodzaj-wynik">{r.wynik}</span>
          </button>
        ))}
      </div>

      <div className="crm-nowa-wejscie">
        <h5>{w.tytul}</h5>

        <div className="crm-nowa-pliki">
          <span className="crm-pf-label">{w.pliki}</span>
          <div className="crm-konf-dodaj">
            <input type="file" accept={ACCEPT} multiple disabled={busy}
              onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
            <span className="crm-muted">albo zrób zrzut ekranu i wklej go tutaj: <b>Ctrl+V</b></span>
          </div>
          {pliki.length > 0 && (
            <ul className="crm-konf-pliki">
              {pliki.map((file, i) => {
                const t = thumbs.get(file)
                return (
                  <li key={`${file.name}-${i}-${file.size}`} className="crm-konf-plik">
                    {t ? <img src={t} alt="" className="crm-konf-thumb" /> : <span className="crm-konf-ikona" aria-hidden="true">{file.type.startsWith('image/') ? 'IMG' : 'PDF'}</span>}
                    <span className="crm-konf-nazwa" title={file.name}>{file.name}</span>
                    <span className="crm-muted">{mb(file.size)} MB</span>
                    <button type="button" className="crm-link" disabled={busy} onClick={() => removeFile(file)} aria-label={`Usuń ${file.name}`}>Usuń</button>
                  </li>
                )
              })}
              <li className="crm-muted">Plików: {pliki.length}/{KONFIGURACJA_MAX_PLIKOW}, razem {mb(rozmiar)} z {KONFIGURACJA_MAX_MB_RAZEM} MB</li>
            </ul>
          )}
          {rodzaj === 'pdf' && (pokazKonfTekst ? (
            <label className="crm-pf-field crm-pf-field--wide">
              <span className="crm-pf-label">Treść konfiguracji (gdy nie masz pliku)</span>
              <textarea className="crm-fix-textarea" rows={4} value={konfTekst} onChange={(e) => setKonfTekst(e.target.value)} disabled={busy}
                placeholder="Skopiuj z wydruku konfiguratora: pozycje, ilości, ceny." />
            </label>
          ) : (
            <button type="button" className="btn-link crm-nowa-link" onClick={() => setPokazKonfTekst(true)}>Nie masz pliku? Wklej treść konfiguracji</button>
          ))}
        </div>

        <label className="crm-pf-field crm-pf-field--wide">
          <span className="crm-pf-label">{w.etykieta}</span>
          <textarea key={rodzaj === 'pdf' ? 'zmiany' : 'rozpiska'} className="crm-fix-textarea" rows={rozpiska ? 6 : 3} value={tekst}
            onChange={(e) => setTekst(e.target.value)} placeholder={w.placeholder} disabled={busy} />
        </label>

        {rodzaj !== 'sklep' && (
          <div className="crm-nowa-opcje">
            {rodzaj === 'cennik' && (
              <label className="crm-pf-field crm-pf-field--short">
                <span className="crm-pf-label">Cennik</span>
                <select value={zrodloId ? `z:${zrodloId}` : producent ? `p:${producent}` : ''} disabled={busy} onChange={(e) => {
                  const v = e.target.value
                  if (v.startsWith('z:')) {
                    const z = ZRODLA?.find((x) => x.id === Number(v.slice(2)))
                    setZrodloId(z?.id ?? null); setProducent(z?.producent ?? '')
                  } else { setZrodloId(null); setProducent(v.slice(2)) }
                }}>
                  <option value="">— wybierz —</option>
                  {CENNIKI.map((p) => {
                    const wl = (ZRODLA ?? []).filter((z) => z.producent === p)
                    return (
                      <optgroup key={p} label={p}>
                        <option value={`p:${p}`}>{wl.length > 1 ? `${p} — program dobierze z ${wl.length} cenników` : `${p} — wszystkie`}</option>
                        {wl.length > 1 && wl.map((z) => <option key={z.id} value={`z:${z.id}`}>{z.nazwa}{z.edycja && !z.nazwa.includes(z.edycja) ? ` (${z.edycja})` : ''}</option>)}
                      </optgroup>
                    )
                  })}
                </select>
              </label>
            )}
            <div role="radiogroup" aria-label="Montaż" className="crm-nowa-montaz">
              <span className="crm-pf-label">Montaż</span>
              <div>
                <button type="button" role="radio" aria-checked={zMontazem} disabled={busy} className={`btn btn-sm ${zMontazem ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setZMontazem(true)}>Z montażem</button>
                <button type="button" role="radio" aria-checked={!zMontazem} disabled={busy} className={`btn btn-sm ${!zMontazem ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setZMontazem(false)}>Bez montażu</button>
              </div>
              <span className="crm-muted">{zMontazem ? 'Cenę montażu, zakres i VAT podasz w kroku 2 (albo wpisz w polu wyżej).' : 'VAT podasz w kroku 2.'}</span>
            </div>
          </div>
        )}
        {rodzaj === 'sklep' && <p className="crm-muted">Bez montażu, ceny sklepu z VAT 23%. Dostawę kurierem system doda sam, chyba że rozpiska mówi o odbiorze osobistym.</p>}

        <div className="crm-nowa-historia">
          <span className="crm-pf-label">Weź też z historii klienta</span>
          {historia == null ? <span className="crm-muted"><Spinner inline size={12} /> wczytuję maile i rozmowy…</span>
            : historia.length === 0 ? <span className="crm-muted">Brak maili i rozmów z treścią.</span>
            : (
              <div className="crm-nowa-historia-lista">
                {historia.map((z) => (
                  <label key={z.id} className={`crm-nowa-chip${wybrane.has(z.id) ? ' crm-nowa-chip--on' : ''}`}>
                    <input type="checkbox" checked={wybrane.has(z.id)} onChange={() => przelacz(z.id)} disabled={busy} /> {z.etykieta}
                    {rozpiska && z.zalaczniki?.length ? <span className="crm-muted" title={z.zalaczniki.map((x) => x.nazwa).join(', ')}> · zał. {z.zalaczniki.length}</span> : null}
                  </label>
                ))}
              </div>
            )}
        </div>

        <p className="crm-muted crm-nowa-podp">{w.podpowiedz}</p>
      </div>

      <div className="crm-nowa-akcje">
        <button type="button" className="btn-link" onClick={onStary} disabled={busy}>stary formularz „Oferta z PDF”</button>
        <span className="crm-nowa-akcje-prawo">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>Anuluj</button>
          <button type="button" className="btn btn-primary" onClick={() => void onSave()} disabled={busy}>
            {busy ? <Spinner inline size={14} /> : null} {w.przycisk}
          </button>
        </span>
      </div>
    </section>
  )
}
