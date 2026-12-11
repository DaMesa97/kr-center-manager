import { describe, expect, it } from 'vitest'
import { domyslnyStart, moznaUstawicNaStart, startZalezyOdStanowiska, wybierzStart } from '../lib/ekranStartowy'

describe('ekran startowy według roli (audyt UX, etap 3)', () => {
  it('kierownicy i admin zaczynają od Pulpitu', () => {
    for (const r of ['admin', 'kierownik_dzialu', 'kierownik_produkcji', 'kierownik_firmowy', 'manager']) {
      expect(domyslnyStart(r, false)).toBe('Pulpit')
    }
  })

  it('magazyn zaczyna od stanów, magazynier z etapami od stanowiska', () => {
    expect(domyslnyStart('kierownik_magazynu', false)).toBe('Stany')
    expect(domyslnyStart('magazynier', false)).toBe('Stany')
    expect(domyslnyStart('magazynier', true)).toBe('Moje stanowisko')
  })

  it('pracownik produkcji z etapami — stanowisko; bez etapów — lista zleceń', () => {
    expect(domyslnyStart('pracownik_produkcji', true)).toBe('Moje stanowisko')
    expect(domyslnyStart('pracownik_produkcji', false)).toBeNull()
  })

  it('obsługa klienta zaczyna w CRM, a bez dostępu do CRM — od listy zleceń (P4, U11)', () => {
    expect(domyslnyStart('obsluga_klienta', false)).toBe('CRM')
    expect(wybierzStart(null, 'CRM', ['STA', 'Disting', 'CRM'])).toBe('CRM')
    expect(wybierzStart(null, 'CRM', ['STA', 'Disting'])).toBe('STA')
  })

  it('etapy sprawdzamy tylko dla ról stanowiskowych', () => {
    expect(startZalezyOdStanowiska('pracownik_produkcji')).toBe(true)
    expect(startZalezyOdStanowiska('magazynier')).toBe(true)
    expect(startZalezyOdStanowiska('admin')).toBe(false)
  })

  it('własny wybór wygrywa, ale tylko gdy zakładka jest widoczna', () => {
    const widoczne = ['Pulpit', 'STA', 'Stany']
    expect(wybierzStart('Stany', 'Pulpit', widoczne)).toBe('Stany')
    expect(wybierzStart('Audyt', 'Pulpit', widoczne)).toBe('Pulpit')
    expect(wybierzStart(null, null, widoczne)).toBe('STA')
    expect(wybierzStart(null, null, ['Moje stanowisko', 'ST', 'Etykiety'])).toBe('ST')
    expect(wybierzStart(null, 'Moje stanowisko', ['STA'])).toBe('STA')
    expect(wybierzStart(null, null, [])).toBeNull()
  })

  it('CRM może być ekranem startowym, skrót „Szkło” nie (P4, U11)', () => {
    expect(moznaUstawicNaStart('CRM')).toBe(true)
    expect(wybierzStart('CRM', 'Pulpit', ['Pulpit', 'CRM'])).toBe('CRM')
    expect(moznaUstawicNaStart('Szkło')).toBe(false)
    expect(wybierzStart('Szkło', 'Pulpit', ['Pulpit', 'Szkło'])).toBe('Pulpit')
  })
})
