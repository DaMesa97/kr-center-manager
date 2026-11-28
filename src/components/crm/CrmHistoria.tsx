// Historia klienta (28.11, makieta „Historia klienta — propozycja”): jeden wiersz na zdarzenie, dni jako nagłówki,
// najważniejsze wydarzenia wyróżnione, pasek „najważniejsze” na górze. Wpisy techniczne (analizy, przeliczenia,
// „mail wykryty w poczcie”…) doklejone do swojego wiersza — w trybie pełnym pod „pokaż szczegóły techniczne”.
import { useMemo, useState } from 'react'
import type { CrmMail, CrmRozmowa, CrmZdarzenie } from '../../types/crm'
import { godzina, grupujPoDniach, najwazniejsze, zbudujHistorie, type RodzajWpisu, type WpisHistorii } from '../../lib/crmHistoria'
import { ileOdm } from '../../utils/odmiana'

type Props = {
  zdarzenia: CrmZdarzenie[]
  rozmowy: CrmRozmowa[]
  maile: CrmMail[]
  names: Map<string, string>
  /** 'pelny' = z przełącznikiem „szczegóły techniczne”; inaczej wpisy techniczne zawsze schowane */
  mode: string
  onOpenMail: (id: string) => void
  onOpenOferta: (id: string) => void
  onOpenPlik?: (sciezka: string) => void
}

export default function CrmHistoria({ zdarzenia, rozmowy, maile, names, mode, onOpenMail, onOpenOferta, onOpenPlik }: Props) {
  const [tech, setTech] = useState(false)
  const wpisy = useMemo(() => zbudujHistorie(zdarzenia, rozmowy, maile, names), [zdarzenia, rozmowy, maile, names])
  const pokazTech = mode === 'pelny' && tech
  const widoczne = useMemo(() => wpisy.filter((w) => pokazTech || !w.techniczny), [wpisy, pokazTech])
  const dni = useMemo(() => grupujPoDniach(widoczne), [widoczne])
  const pasek = useMemo(() => najwazniejsze(wpisy), [wpisy])
  const nTech = useMemo(() => wpisy.reduce((s, w) => s + w.doklejone.length + (w.techniczny ? 1 : 0), 0), [wpisy])

  if (wpisy.length === 0) return <p className="crm-muted">Jeszcze nic się nie wydarzyło.</p>
  const nieodebrane = rozmowy.filter((r) => r.odebrana === false).length

  return (
    <div className="crm-hist">
      {pasek.length > 0 && (
        <div className="crm-hist-pasek" aria-label="Najważniejsze">
          <ol className="crm-hist-kroki">
            {pasek.map((k, i) => (
              <li key={i} className={`crm-hist-krok crm-hist-krok--${k.ton}`}>
                {i > 0 && <span className="crm-hist-krok-sep" aria-hidden="true">›</span>}
                <span className="crm-hist-krok-col">
                  <span className="crm-hist-krok-t">{k.tekst}</span>
                  <span className="crm-hist-krok-k">{k.kiedy}</span>
                </span>
              </li>
            ))}
          </ol>
          <span className="crm-hist-liczniki">
            {ileOdm(rozmowy.length, 'rozmowa', 'rozmowy', 'rozmów')}
            {nieodebrane > 0 ? ` (${nieodebrane} nieodebr.)` : ''} · {ileOdm(maile.length, 'mail', 'maile', 'maili')}
          </span>
        </div>
      )}

      {dni.map((d) => (
        <section key={d.dzien} className="crm-hist-dzien" aria-label={d.dzien}>
          <h4 className="crm-hist-dzien-t">{d.dzien}</h4>
          <ul className="crm-hist-lista">
            {d.wpisy.map((w) => (
              <Wiersz key={w.key} w={w} tech={pokazTech} onOpenMail={onOpenMail} onOpenOferta={onOpenOferta} onOpenPlik={onOpenPlik} />
            ))}
          </ul>
        </section>
      ))}

      {mode === 'pelny' && nTech > 0 && (
        <button type="button" className="crm-link crm-hist-tech" aria-pressed={tech} onClick={() => setTech((t) => !t)}>
          {tech ? 'schowaj szczegóły techniczne' : `pokaż szczegóły techniczne (${nTech})`}
        </button>
      )}
    </div>
  )
}

function Wiersz({ w, tech, onOpenMail, onOpenOferta, onOpenPlik }: {
  w: WpisHistorii
  tech: boolean
  onOpenMail: (id: string) => void
  onOpenOferta: (id: string) => void
  onOpenPlik?: (sciezka: string) => void
}) {
  const plik = w.plikPdf
  return (
    <li className={`crm-hist-wpis crm-hist-wpis--${w.rodzaj}${w.techniczny ? ' crm-hist-wpis--tech' : ''}`}>
      <span className="crm-hist-godz">{godzina(w.at)}</span>
      <span className="crm-hist-ikona" aria-hidden="true"><Ikona rodzaj={w.rodzaj} /></span>
      <div className="crm-hist-tresc">
        <div className="crm-hist-glowa">
          <span className="crm-hist-typ">{w.typ}</span>
          {w.meta && <span className="crm-hist-meta" title={w.meta}>{w.meta}</span>}
          <span className="crm-hist-akcje">
            {w.mailId && <button type="button" className="crm-link" onClick={() => onOpenMail(w.mailId as string)}>otwórz</button>}
            {plik && onOpenPlik && <button type="button" className="crm-link" onClick={() => onOpenPlik(plik)}>otwórz</button>}
            {w.ofertaId && <button type="button" className="crm-link" onClick={() => onOpenOferta(w.ofertaId as string)}>oferta</button>}
          </span>
        </div>
        {w.opis && <p className="crm-hist-opis"><OpisRozwijany tekst={w.opis} /></p>}
        {w.plakietki.length > 0 && (
          <div className="crm-hist-plakietki">
            {w.plakietki.map((p, i) => <span key={i} className={`crm-hist-plakietka crm-hist-plakietka--${p.ton}`}>{p.tekst}</span>)}
          </div>
        )}
        {tech && w.doklejone.length > 0 && (
          <ul className="crm-hist-dokl">
            {w.doklejone.map((d, i) => (
              <li key={i}>{godzina(d.at)} · {d.typ}{d.opis ? `: ${d.opis}` : ''}</li>
            ))}
          </ul>
        )}
      </div>
    </li>
  )
}

const OPIS_KROTKI_MAX = 160

/** Długi opis: pierwsza linia + „więcej” (zgłoszenie 15.11). */
export function OpisRozwijany({ tekst }: { tekst: string }) {
  const [open, setOpen] = useState(false)
  const t = tekst.trim()
  const nl = t.indexOf('\n')
  const pierwsza = nl >= 0 ? t.slice(0, nl) : t
  const dlugi = nl >= 0 || t.length > OPIS_KROTKI_MAX
  if (!t) return null
  if (!dlugi) return <>{t}</>
  if (open) {
    return (
      <>
        <span className="crm-timeline-opis-pelny">{t}</span>
        <button type="button" className="crm-link crm-timeline-open" onClick={() => setOpen(false)}>zwiń</button>
      </>
    )
  }
  const skrot = pierwsza.length > OPIS_KROTKI_MAX ? `${pierwsza.slice(0, OPIS_KROTKI_MAX).trimEnd()}…` : nl >= 0 ? `${pierwsza} …` : pierwsza
  return (
    <>
      {skrot}
      <button type="button" className="crm-link crm-timeline-open" onClick={() => setOpen(true)}>więcej</button>
    </>
  )
}

const SLUCHAWKA = 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z'

function Ikona({ rodzaj }: { rodzaj: RodzajWpisu }) {
  const p = { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  if (rodzaj === 'rozmowa_przych') return <svg {...p}><path d={SLUCHAWKA} /><polyline points="16 2 16 8 22 8" /><line x1="22" y1="2" x2="16" y2="8" /></svg>
  if (rodzaj === 'rozmowa_wych') return <svg {...p}><path d={SLUCHAWKA} /><polyline points="16 2 22 2 22 8" /><line x1="16" y1="8" x2="22" y2="2" /></svg>
  if (rodzaj === 'nieodebrana') return <svg {...p}><path d={SLUCHAWKA} /><line x1="23" y1="1" x2="17" y2="7" /><line x1="17" y1="1" x2="23" y2="7" /></svg>
  if (rodzaj === 'mail_od_nas' || rodzaj === 'mail_od_klienta') return <svg {...p}><rect x="2" y="4" width="20" height="16" rx="2" /><polyline points="22 6 12 13 2 6" /></svg>
  if (rodzaj === 'kamien') return <svg {...p}><line x1="5" y1="22" x2="5" y2="3" /><path d="M5 3h12l-2.5 4.5L17 12H5" /></svg>
  if (rodzaj === 'blad') return <svg {...p}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12" y2="17" /></svg>
  return <svg {...p}><circle cx="12" cy="12" r="3" /></svg>
}
