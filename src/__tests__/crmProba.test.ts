import { describe, expect, it } from 'vitest'
import { kluczGrupy, podsumujProbe, rodzajPowodu, type ProbaRow } from '../lib/crmProba'

const r = (p: Partial<ProbaRow>): ProbaRow => ({ id: Math.random().toString(), kategoria: 'wewnetrzne', od_reki: false, wyslalbym: false, powody: [], wyslana: false, poprawek: 0, bez_zmian: false, w_toku: false, ...p })

describe('tryb próbny ofert bez obsługi', () => {
  it('grupy: wewnętrzne od ręki osobno', () => {
    expect(kluczGrupy({ kategoria: 'wewnetrzne', od_reki: true })).toBe('wewnetrzne_od_reki')
    expect(kluczGrupy({ kategoria: 'bastion', od_reki: true })).toBe('bastion')
    expect(kluczGrupy({ kategoria: '', od_reki: false })).toBe('nieznana')
  })

  it('powody bez szczegółów', () => {
    expect(rodzajPowodu('do sprawdzenia: „Dostawa kurierem 300 zł…” (+2)')).toBe('lista „sprawdź tylko to” niepusta')
    expect(rodzajPowodu('kwota 25300 zł powyżej limitu 20000 zł')).toBe('kwota powyżej limitu')
    expect(rodzajPowodu('pewność doboru: srednia')).toBe('pewność doboru: srednia')
  })

  it('trafność = trafione / (trafione + pomyłki); za ostrożny = wstrzymał się, a poszła bez poprawek', () => {
    const rows = [
      r({ wyslalbym: true, wyslana: true, bez_zmian: true }),
      r({ wyslalbym: true, wyslana: true, bez_zmian: true }),
      r({ wyslalbym: true, wyslana: true, poprawek: 2 }),
      r({ wyslalbym: true, w_toku: true }),
      r({ wyslalbym: false, wyslana: true, bez_zmian: true, powody: ['pewność doboru: srednia'] }),
      r({ kategoria: 'zewnetrzne', powody: ['do sprawdzenia: „x”', 'pewność doboru: niska'] }),
    ]
    const p = podsumujProbe(rows)
    const w = p.grupy.find((g) => g.klucz === 'wewnetrzne')!
    expect(w).toMatchObject({ policzone: 5, wyslalbym: 4, trafione: 2, pomylki: 1, czeka: 1, zaOstrozny: 1, trafnosc: 67 })
    expect(p.razem.policzone).toBe(6)
    expect(p.powody).toContainEqual({ powod: 'pewność doboru: srednia', n: 1 })
    expect(p.powody.map((x) => x.powod)).toContain('lista „sprawdź tylko to” niepusta')
    expect(podsumujProbe([r({ wyslalbym: true, w_toku: true })]).razem.trafnosc).toBeNull()
  })
})
