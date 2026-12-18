import { describe, expect, it, vi } from 'vitest'
import { sciezkaZdjecia, utworzCacheUrl, ZDJECIE_URL_WAZNOSC_S, ZDJECIE_URL_ZAPAS_MS } from '../lib/zdjeciaZlecen'

describe('sciezkaZdjecia (#114 — bucket order-photos prywatny)', () => {
  it('storage_path ma pierwszeństwo', () => {
    expect(sciezkaZdjecia({ storage_path: '12/a.jpg', public_url: 'https://x/storage/v1/object/public/order-photos/99/b.jpg' })).toBe('12/a.jpg')
  })
  it('stary pełny publiczny URL → ścieżka', () => {
    expect(sciezkaZdjecia({ storage_path: '', public_url: 'https://vw.supabase.co/storage/v1/object/public/order-photos/12/2026-12-01T10-00-00-000Z_5.jpg' }))
      .toBe('12/2026-12-01T10-00-00-000Z_5.jpg')
  })
  it('podpisany URL z tokenem i zakodowane znaki → ścieżka', () => {
    expect(sciezkaZdjecia({ public_url: 'https://vw.supabase.co/storage/v1/object/sign/order-photos/12/z%20spacj%C4%85.jpg?token=abc' }))
      .toBe('12/z spacją.jpg')
  })
  it('nowy format: sama ścieżka w public_url', () => {
    expect(sciezkaZdjecia({ storage_path: null, public_url: '/12/x.webp' })).toBe('12/x.webp')
  })
  it('obcy URL albo brak danych → null', () => {
    expect(sciezkaZdjecia({ public_url: 'https://example.com/foto.jpg' })).toBeNull()
    expect(sciezkaZdjecia({})).toBeNull()
  })
})

describe('utworzCacheUrl', () => {
  const podpisywacz = () =>
    vi.fn(async (sciezki: string[], _waznoscS: number) => sciezki.map((s) => ({ path: s, signedUrl: `https://sig/${s}?t=${Math.random()}`, error: null })))

  it('podpisuje raz i trzyma w cache do zapasu przed wygaśnięciem', async () => {
    let t = 1_000_000
    const podpisz = podpisywacz()
    const c = utworzCacheUrl(podpisz, () => t)
    const a = await c.pobierz(['1/a.jpg', '1/b.jpg', '1/a.jpg'])
    expect(Object.keys(a).sort()).toEqual(['1/a.jpg', '1/b.jpg'])
    expect(podpisz).toHaveBeenCalledTimes(1)
    expect(podpisz.mock.calls[0][1]).toBe(ZDJECIE_URL_WAZNOSC_S)

    t += 30 * 60 * 1000
    const b = await c.pobierz(['1/a.jpg'])
    expect(b['1/a.jpg']).toBe(a['1/a.jpg'])
    expect(podpisz).toHaveBeenCalledTimes(1)

    t = 1_000_000 + ZDJECIE_URL_WAZNOSC_S * 1000 - ZDJECIE_URL_ZAPAS_MS + 1
    const d = await c.pobierz(['1/a.jpg'])
    expect(podpisz).toHaveBeenCalledTimes(2)
    expect(d['1/a.jpg']).not.toBe(a['1/a.jpg'])
  })

  it('równoległe wywołania dla tego samego pliku — jedno podpisanie', async () => {
    const podpisz = podpisywacz()
    const c = utworzCacheUrl(podpisz)
    const [x, y] = await Promise.all([c.pobierz(['2/a.jpg']), c.pobierz(['2/a.jpg'])])
    expect(podpisz).toHaveBeenCalledTimes(1)
    expect(x['2/a.jpg']).toBe(y['2/a.jpg'])
  })

  it('brak uprawnień / błąd sieci → brak URL-a, kolejna próba podpisuje ponownie', async () => {
    const podpisz = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([{ path: '3/a.jpg', signedUrl: null, error: 'Object not found' }])
      .mockResolvedValueOnce([{ path: '3/a.jpg', signedUrl: 'https://sig/3/a.jpg', error: null }])
    const c = utworzCacheUrl(podpisz)
    expect(await c.pobierz(['3/a.jpg'])).toEqual({})
    expect(await c.pobierz(['3/a.jpg'])).toEqual({})
    expect(await c.pobierz(['3/a.jpg'])).toEqual({ '3/a.jpg': 'https://sig/3/a.jpg' })
  })

  it('zapomnij usuwa wpis, zaIleOdswiezyc liczy do zapasu', async () => {
    const t = 5_000_000
    const podpisz = podpisywacz()
    const c = utworzCacheUrl(podpisz, () => t)
    await c.pobierz(['4/a.jpg'])
    expect(c.zaIleOdswiezyc(['4/a.jpg'])).toBe(ZDJECIE_URL_WAZNOSC_S * 1000 - ZDJECIE_URL_ZAPAS_MS)
    c.zapomnij('4/a.jpg')
    expect(c.zaIleOdswiezyc(['4/a.jpg'])).toBeNull()
    await c.pobierz(['4/a.jpg'])
    expect(podpisz).toHaveBeenCalledTimes(2)
  })

  it('dzieli na paczki po 100', async () => {
    const podpisz = podpisywacz()
    const c = utworzCacheUrl(podpisz)
    const sciezki = Array.from({ length: 230 }, (_, i) => `5/${i}.jpg`)
    const wynik = await c.pobierz(sciezki)
    expect(Object.keys(wynik)).toHaveLength(230)
    expect(podpisz.mock.calls.map((k) => k[0].length)).toEqual([100, 100, 30])
  })
})
