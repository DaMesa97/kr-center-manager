import { SZYBKIE_FILTRY, type SzybkiFiltr, type ZapisanyWidok } from '../lib/szybkieFiltry'

type Props = {
  liczniki: Record<SzybkiFiltr, number>
  wybrane: SzybkiFiltr[]
  onToggle: (f: SzybkiFiltr) => void
  /** liczniki terminów mają sens tylko z regułami terminów — bez nich pigułki chowamy */
  maTerminy: boolean
  widoki: ZapisanyWidok[]
  /** widok, którego filtry są teraz ustawione (podświetlony) */
  aktywnyWidokId: string | null
  onZastosuj: (w: ZapisanyWidok) => void
  onUsun: (w: ZapisanyWidok) => void
  onZapisz: () => void
  /** jakikolwiek filtr ustawiony (szukaj, dzień, data, szybkie…) */
  saFiltry: boolean
  onWyczysc: () => void
}

/**
 * Audyt UX etap 5: pigułki szybkich filtrów z licznikami + zapisane widoki nad listą zleceń.
 * Kolory jak w makiecie: aktywne = granat, problem/wstrzymane = pomarańcz, po terminie = czerwień.
 */
export default function SzybkieFiltryPasek({
  liczniki,
  wybrane,
  onToggle,
  maTerminy,
  widoki,
  aktywnyWidokId,
  onZastosuj,
  onUsun,
  onZapisz,
  saFiltry,
  onWyczysc,
}: Props) {
  const filtry = SZYBKIE_FILTRY.filter((f) => maTerminy || (f.id !== 'po_terminie' && f.id !== 'zbliza'))
  return (
    <div className="szybkie-pasek">
      <div className="szybkie-filtry" role="group" aria-label="Szybkie filtry">
        <span className="szybkie-etykieta">Pokaż tylko:</span>
        {filtry.map((f) => {
          const on = wybrane.includes(f.id)
          const n = liczniki[f.id]
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={on}
              className={`szybki-filtr szybki-filtr--${f.id} ${on ? 'szybki-filtr--on' : ''}`}
              disabled={!on && n === 0}
              title={on ? 'Kliknij, żeby zdjąć filtr' : n === 0 ? 'Na tej liście nie ma takich zleceń' : 'Kilka zaznaczonych = pokaż zlecenia z dowolnym z nich'}
              onClick={() => onToggle(f.id)}
            >
              {f.label} <span className="szybki-filtr-n">{n}</span>
            </button>
          )
        })}
        {saFiltry && (
          <button type="button" className="szybkie-wyczysc" onClick={onWyczysc}>
            Wyczyść wszystko
          </button>
        )}
      </div>
      <div className="szybkie-widoki" role="group" aria-label="Zapisane widoki">
        {widoki.length > 0 && <span className="szybkie-etykieta">Moje widoki:</span>}
        {widoki.map((w) => (
          <span key={w.id} className={`szybki-widok ${w.id === aktywnyWidokId ? 'szybki-widok--on' : ''}`}>
            <button type="button" className="szybki-widok-nazwa" onClick={() => onZastosuj(w)} title="Ustaw filtry z tego widoku">
              {w.nazwa}
            </button>
            <button type="button" className="szybki-widok-usun" aria-label={`Usuń widok ${w.nazwa}`} title="Usuń widok" onClick={() => onUsun(w)}>
              ✕
            </button>
          </span>
        ))}
        <button
          type="button"
          className="szybki-widok-zapisz"
          onClick={onZapisz}
          disabled={!saFiltry}
          title={saFiltry ? 'Zapisz obecne filtry pod nazwą — wrócisz do nich jednym kliknięciem' : 'Najpierw ustaw filtry, które chcesz zapisać'}
        >
          + Zapisz widok
        </button>
      </div>
    </div>
  )
}
