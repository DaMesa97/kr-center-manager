// #172 (1.12, Dawid: historia „Karton 2095 z otworem” w Komponentach → React #185 „Maximum update depth exceeded”).
// Symulacja układu tabeli: szerokość tabeli zależy od tego, ile kolumn jest schowanych; suma szerokości nagłówków
// może być mniejsza niż scrollWidth (ramki, padding, szeroka treść) — to wywoływało pętlę schowaj ↔ rozłóż.
import { describe, expect, it } from 'vitest'
import { krokPietrowania, type StanPietrowania } from '../lib/pietrowanieKolumn'

type Uklad = { kolumny: Record<string, number>; nadwyzka: number; stackable: string[]; zysk: Record<string, number> }

/** Ile kroków do stabilnego stanu (null = nie ustabilizowało się w 50 krokach — w React to błąd #185). */
function symuluj(u: Uklad, avail: number, start?: StanPietrowania): { kroki: number | null; stan: StanPietrowania } {
  let stan: StanPietrowania = start ?? { stacked: [], widths: null, noUnstackBelow: 0 }
  for (let i = 0; i < 50; i++) {
    const suma = Object.values(u.kolumny).reduce((s, v) => s + v, 0)
    const scrollWidth = suma + u.nadwyzka - stan.stacked.reduce((s, k) => s + (u.zysk[k] ?? 0), 0)
    const nowy = krokPietrowania(stan, u.stackable, { avail, scrollWidth, zmierzKolumny: () => new Map(Object.entries(u.kolumny)) })
    if (nowy === stan) return { kroki: i, stan }
    stan = nowy
  }
  return { kroki: null, stan }
}

const historia: Uklad = {
  // kolumny okna historii komponentu: Data, Typ, Kierunek (pod Typ), Ilość, Dokument, Zamówienie, Notatka, Kto (pod Data)
  kolumny: { date: 130, type: 60, direction: 110, qty: 60, doc: 120, order: 100, notes: 300, actor: 80 },
  nadwyzka: 30,                       // scrollWidth większy niż suma nagłówków
  stackable: ['direction', 'actor'],
  zysk: { direction: 70, actor: 40 }, // schowanie kolumny zmniejsza tabelę mniej niż jej pełna szerokość
}

describe('DataTable: piętrowanie kolumn bez pętli (#172)', () => {
  it('przypadek z historii komponentu stabilizuje się', () => {
    // suma nagłówków 960, tabela 990; kontener 975 → bez schowania się nie mieści, „rozłóż” myślał, że się zmieści
    const r = symuluj(historia, 975)
    expect(r.kroki).not.toBeNull()
    expect(r.stan.stacked.length).toBeGreaterThan(0)
  })

  it('każda szerokość ekranu i nadwyżka 0–120 px kończy się stabilnie', () => {
    for (let nadwyzka = 0; nadwyzka <= 120; nadwyzka += 6) {
      for (let avail = 500; avail <= 1300; avail += 5) {
        const r = symuluj({ ...historia, nadwyzka }, avail)
        expect(r.kroki, `avail ${avail}, nadwyżka ${nadwyzka}`).not.toBeNull()
      }
    }
  })

  it('po poszerzeniu okna (z już schowanymi kolumnami) też bez pętli', () => {
    for (let avail = 500; avail <= 1300; avail += 5) {
      const waski = symuluj(historia, 600).stan
      const r = symuluj(historia, avail, waski)
      expect(r.kroki, `avail ${avail}`).not.toBeNull()
    }
  })

  it('szeroki ekran: nic nie chowa', () => {
    expect(symuluj(historia, 1400).stan.stacked).toEqual([])
  })
})
