import { describe, expect, it } from 'vitest'
import { najblizszyOkres } from '../lib/okresStatystyk'

describe('Wspólny okres Statystyk — dopasowanie do opcji zakładki', () => {
  it('dokładne trafienie i najbliższa opcja (remis → dłuższy)', () => {
    expect(najblizszyOkres(12, [6, 12, 24])).toBe(12)
    expect(najblizszyOkres(3, [6, 12, 24])).toBe(6)
    expect(najblizszyOkres(1, [3, 6, 12, 24])).toBe(3)
    expect(najblizszyOkres(9, [6, 12])).toBe(12)
    expect(najblizszyOkres(24, [1, 3, 6, 12])).toBe(12)
  })

  it('cała historia (0): zostaje tam, gdzie jest, gdzie indziej najdłuższy okres', () => {
    expect(najblizszyOkres(0, [0, 3, 6, 12, 24])).toBe(0)
    expect(najblizszyOkres(0, [6, 12, 24])).toBe(24)
    expect(najblizszyOkres(6, [0, 3, 6, 12, 24])).toBe(6)
  })
})
