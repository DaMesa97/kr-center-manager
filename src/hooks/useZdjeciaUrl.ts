import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { ORDER_PHOTOS_BUCKET, sciezkaZdjecia, utworzCacheUrl } from '../lib/zdjeciaZlecen'

// Jeden cache na całą aplikację (okno zlecenia otwierane ponownie nie podpisuje plików od nowa).
const cacheZdjec = utworzCacheUrl(async (sciezki, waznoscS) => {
  const { data, error } = await supabase.storage.from(ORDER_PHOTOS_BUCKET).createSignedUrls(sciezki, waznoscS)
  if (error) throw error
  return data ?? []
})

export function zapomnijUrlZdjecia(sciezka: string) {
  cacheZdjec.zapomnij(sciezka)
}

type ZdjecieWiersz = { storage_path?: string | null; public_url?: string | null }

/**
 * Podpisane URL-e (1 h) dla zdjęć z bucketu order-photos. Zwraca funkcję: wiersz zdjęcia → URL albo null
 * (jeszcze się podpisuje / brak uprawnień). URL-e odświeżają się same przed wygaśnięciem.
 */
export function useZdjeciaUrl(zdjecia: ZdjecieWiersz[]) {
  const klucz = useMemo(
    () => zdjecia.map((z) => sciezkaZdjecia(z)).filter((s): s is string => !!s).join('\n'),
    [zdjecia],
  )
  const [urle, setUrle] = useState<Record<string, string>>({})

  useEffect(() => {
    const sciezki = klucz ? klucz.split('\n') : []
    if (sciezki.length === 0) return
    let aktywny = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const odswiez = async () => {
      const wynik = await cacheZdjec.pobierz(sciezki)
      if (!aktywny) return
      setUrle((prev) => ({ ...prev, ...wynik }))
      const za = cacheZdjec.zaIleOdswiezyc(sciezki)
      if (za !== null) timer = setTimeout(() => void odswiez(), Math.max(za, 30_000))
    }
    void odswiez()
    return () => {
      aktywny = false
      if (timer) clearTimeout(timer)
    }
  }, [klucz])

  return (z: ZdjecieWiersz): string | null => {
    const s = sciezkaZdjecia(z)
    return s ? urle[s] ?? null : null
  }
}
