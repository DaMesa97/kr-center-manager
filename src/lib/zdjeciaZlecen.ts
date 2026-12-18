// Zdjęcia zleceń (bucket order-photos) — od 17.12.2026 bucket jest PRYWATNY (zgłoszenie #114: publiczny link
// pokazywał zdjęcia klientów każdemu). Wyświetlamy przez podpisane URL-e (createSignedUrls, ważne 1 h) z cache
// w kliencie, żeby nie podpisywać tych samych plików przy każdym renderze.
//
// Formaty w bazie (order_photos.public_url / orders_archive.photos[*].public_url):
//   - stare wiersze (do 1.1.70): pełny publiczny URL …/storage/v1/object/public/order-photos/<ścieżka>
//   - od wersji po 1.1.70: sama ścieżka w buckecie (kolumna jest NOT NULL i wymagana przy przywracaniu z archiwum)
// Źródłem prawdy jest storage_path; public_url to tylko zapas, gdy ścieżki brak.

export const ORDER_PHOTOS_BUCKET = 'order-photos'
/** Ważność podpisanego URL-a (sekundy). */
export const ZDJECIE_URL_WAZNOSC_S = 3600
/** Odświeżamy wcześniej, żeby URL nie wygasł w trakcie oglądania / otwierania podglądu. */
export const ZDJECIE_URL_ZAPAS_MS = 5 * 60 * 1000
const PACZKA = 100

const ZNACZNIK_URL = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/order-photos\/([^?#]+)/

/** Ścieżka pliku w buckecie order-photos z wiersza zdjęcia (storage_path albo stary pełny URL / sama ścieżka). */
export function sciezkaZdjecia(p: { storage_path?: string | null; public_url?: string | null }): string | null {
  const sp = (p.storage_path ?? '').trim()
  if (sp) return sp.replace(/^\/+/, '')
  const u = (p.public_url ?? '').trim()
  if (!u) return null
  const m = ZNACZNIK_URL.exec(u)
  if (m) {
    try { return decodeURIComponent(m[1]) } catch { return m[1] }
  }
  if (/^[a-z]+:\/\//i.test(u)) return null // obcy URL — nie zgadujemy
  return u.replace(/^\/+/, '')
}

export type Podpisywacz = (
  sciezki: string[],
  waznoscS: number,
) => Promise<Array<{ path: string | null; signedUrl: string | null; error?: string | null }>>

type Wpis = { url: string; wygasa: number }

/**
 * Cache podpisanych URL-i. `pobierz` zwraca mapę ścieżka → URL (brak klucza = nie udało się podpisać,
 * np. brak uprawnień albo plik usunięty). Ten sam plik w locie podpisujemy raz.
 */
export function utworzCacheUrl(podpisz: Podpisywacz, teraz: () => number = Date.now) {
  const cache = new Map<string, Wpis>()
  const wLocie = new Map<string, Promise<void>>()

  const swiezy = (s: string) => {
    const w = cache.get(s)
    return w && w.wygasa - ZDJECIE_URL_ZAPAS_MS > teraz() ? w : null
  }

  async function podpiszPaczke(sciezki: string[]) {
    const start = teraz()
    try {
      const wynik = await podpisz(sciezki, ZDJECIE_URL_WAZNOSC_S)
      for (const r of wynik ?? []) {
        if (r.path && r.signedUrl && !r.error) {
          cache.set(r.path, { url: r.signedUrl, wygasa: start + ZDJECIE_URL_WAZNOSC_S * 1000 })
        }
      }
    } catch {
      // brak sieci — zwrócimy to, co mamy; następne pobierz spróbuje ponownie
    }
  }

  async function pobierz(sciezki: string[]): Promise<Record<string, string>> {
    const unikalne = [...new Set(sciezki.filter(Boolean))]
    const brak = unikalne.filter((s) => !swiezy(s) && !wLocie.has(s))
    for (let i = 0; i < brak.length; i += PACZKA) {
      const paczka = brak.slice(i, i + PACZKA)
      const obietnica = podpiszPaczke(paczka).finally(() => {
        for (const s of paczka) wLocie.delete(s)
      })
      for (const s of paczka) wLocie.set(s, obietnica)
    }
    await Promise.all(unikalne.map((s) => wLocie.get(s)).filter(Boolean))
    const out: Record<string, string> = {}
    for (const s of unikalne) {
      const w = cache.get(s)
      if (w && w.wygasa > teraz()) out[s] = w.url
    }
    return out
  }

  /** Najbliższy moment, w którym trzeba odświeżyć któryś z podanych URL-i (ms od teraz), albo null. */
  function zaIleOdswiezyc(sciezki: string[]): number | null {
    let min: number | null = null
    for (const s of sciezki) {
      const w = cache.get(s)
      if (!w) continue
      const za = Math.max(0, w.wygasa - ZDJECIE_URL_ZAPAS_MS - teraz())
      if (min === null || za < min) min = za
    }
    return min
  }

  function zapomnij(sciezka: string) {
    cache.delete(sciezka)
  }

  return { pobierz, zaIleOdswiezyc, zapomnij }
}
