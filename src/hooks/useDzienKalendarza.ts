import { useEffect, useState } from 'react'

const dzisIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Dzisiejsza data (lokalnie, YYYY-MM-DD), która PRZESUWA SIĘ o północy — aplikacja na biurku bywa otwarta
 * przez noc, a „dziś” policzone raz przy otwarciu ekranu zostawało wczoraj (zwiad 11.12, Plan produkcji).
 * Sprawdza co minutę i przy powrocie do okna.
 */
export function useDzienKalendarza(): string {
  const [dzien, setDzien] = useState(dzisIso)
  useEffect(() => {
    const sprawdz = () => setDzien((poprz) => {
      const teraz = dzisIso()
      return teraz === poprz ? poprz : teraz
    })
    const t = window.setInterval(sprawdz, 60_000)
    document.addEventListener('visibilitychange', sprawdz)
    window.addEventListener('focus', sprawdz)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', sprawdz)
      window.removeEventListener('focus', sprawdz)
    }
  }, [])
  return dzien
}
