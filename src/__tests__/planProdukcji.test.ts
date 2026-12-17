import { describe, expect, it } from 'vitest'
import type { Order } from '../types'
import {
  dataDniaWTygodniu,
  dniTygodnia,
  dzienTrasyDlaProdukcji,
  dzisRoboczy,
  etykietaDnia,
  gotoweZPlanu,
  infoZlecenia,
  planDnia,
  planStanowiska,
  pilneZPodpowiedzi,
  podpowiedzDnia,
  poniedzialekTygodnia,
  postepZlecenia,
  przestaw,
  wstawPrzy,
  sortujKandydatow,
  stanProdukcji,
  trasaPasujeDoDnia,
  zakresTygodnia,
  type PlanWpis,
} from '../lib/planProdukcji'
import { isTaskShownByDefault, pozycjaWPlanie, sortTasks, zadaniePilne, type MyTask } from '../lib/stationLogic'
import type { CompanyShippingInfo } from '../lib/companyMatch'

const wpis = (order_id: number, dzien: string, pozycja: number, extra: Partial<PlanWpis> = {}): PlanWpis => ({
  order_id, dzien, pozycja, dopisane: false, przeniesione_z: null, ...extra,
})
const sta = (id: number, extra: Record<string, unknown> = {}): Order =>
  ({ id, order_number: String(id), category: 'STA', company: 'Salon Drzwi', order_date: '2026-12-01', production_stages: {}, release_date: null, extra_fields: {}, ...extra }) as unknown as Order

describe('plan produkcji — daty tygodnia', () => {
  it('dni robocze tygodnia bez świąt (Wigilia, Boże Narodzenie)', () => {
    expect(dniTygodnia(new Date(2026, 11, 14), [])).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'])
    expect(dniTygodnia(new Date(2026, 11, 21), [])).toEqual(['2026-12-21', '2026-12-22', '2026-12-23'])
    expect(zakresTygodnia(['2026-12-14', '2026-12-18'])).toBe('14–18.12.2026')
  })
  it('poniedziałek tygodnia i dzień odniesienia w weekend', () => {
    expect(poniedzialekTygodnia(new Date(2026, 11, 13)).getDate()).toBe(7)
    expect(dzisRoboczy(new Date(2026, 11, 12), [])).toBe('2026-12-14')
    expect(dzisRoboczy(new Date(2026, 11, 15), [])).toBe('2026-12-15')
  })
  it('trasa 2 dni robocze po dniu produkcji, z pominięciem świąt', () => {
    expect(dzienTrasyDlaProdukcji('2026-12-14')).toBe('2026-12-16')
    expect(dzienTrasyDlaProdukcji('2026-12-17')).toBe('2026-12-21')
    expect(dzienTrasyDlaProdukcji('2026-12-23')).toBe('2026-12-29')
    expect(trasaPasujeDoDnia('2026-12-14', 'ŚRODA')).toBe(true)
    expect(trasaPasujeDoDnia('2026-12-17', 'PONIEDZIAŁEK')).toBe(true)
    expect(trasaPasujeDoDnia('2026-12-14', 'CZWARTEK')).toBe(false)
  })
  it('dzień biurka → data w bieżącym tygodniu (weekend = następny)', () => {
    expect(dataDniaWTygodniu('ŚRODA', new Date(2026, 11, 14))).toBe('2026-12-16')
    expect(dataDniaWTygodniu('PONIEDZIAŁEK', new Date(2026, 11, 18))).toBe('2026-12-14')
    expect(dataDniaWTygodniu('PONIEDZIAŁEK', new Date(2026, 11, 12))).toBe('2026-12-14')
    expect(etykietaDnia('2026-12-11')).toBe('PT 11.12')
  })
})

describe('plan dnia — zaległe na górze', () => {
  const wpisy = [
    wpis(1, '2026-12-14', 2),
    wpis(2, '2026-12-14', 1, { dopisane: true }),
    wpis(3, '2026-12-11', 1), // nie zdążyło w piątek
    wpis(4, '2026-12-11', 2), // zrobione w piątek
    wpis(5, '2026-12-15', 1, { przeniesione_z: '2026-12-10' }),
  ]
  const gotowe = (id: number) => id === 4

  it('dziś: zaległe niegotowe z plakietką dnia, potem plan wg pozycji, numeracja ciągła', () => {
    const l = planDnia(wpisy, '2026-12-14', '2026-12-14', gotowe)
    expect(l.map((w) => w.wpis.order_id)).toEqual([3, 2, 1])
    expect(l.map((w) => w.lp)).toEqual([1, 2, 3])
    expect(l[0]).toMatchObject({ zalegle: true, zDnia: '2026-12-11' })
    expect(l[1]).toMatchObject({ zalegle: false, zDnia: null })
  })
  it('inny dzień: bez zaległych; przeniesione ma plakietkę dnia, z którego przyszło', () => {
    const l = planDnia(wpisy, '2026-12-15', '2026-12-14', gotowe)
    expect(l.map((w) => w.wpis.order_id)).toEqual([5])
    expect(l[0].zDnia).toBe('2026-12-10')
  })
  it('▲▼ zamienia sąsiadów, na brzegu nic', () => {
    expect(przestaw([3, 2, 1], 2, -1)).toEqual([2, 3, 1])
    expect(przestaw([3, 2, 1], 2, 1)).toEqual([3, 1, 2])
    expect(przestaw([3, 2, 1], 3, -1)).toBeNull()
    expect(przestaw([3, 2, 1], 9, 1)).toBeNull()
  })

  // #179 (17.12): przeciąganie wiersza na inny wiersz / kandydata do dnia
  it('wstawPrzy: przed albo za celem, kandydat spoza listy jest dopisywany, bez zmiany → null', () => {
    expect(wstawPrzy([1, 2, 3, 4], 4, 2, false)).toEqual([1, 4, 2, 3])
    expect(wstawPrzy([1, 2, 3, 4], 1, 3, true)).toEqual([2, 3, 1, 4])
    expect(wstawPrzy([1, 2, 3], 9, 2, false)).toEqual([1, 9, 2, 3])
    expect(wstawPrzy([1, 2, 3], 9, 3, true)).toEqual([1, 2, 3, 9])
    expect(wstawPrzy([1, 2, 3], 2, 2, true)).toBeNull()
    expect(wstawPrzy([1, 2, 3], 1, 9, true)).toBeNull()
    expect(wstawPrzy([1, 2, 3], 1, 2, false)).toBeNull()
    expect(wstawPrzy([1, 2, 3], 2, 1, true)).toBeNull()
  })
  it('plan stanowiska: pozycje i licznik; brak planu = null', () => {
    const p = planStanowiska(wpisy, '2026-12-14', gotowe)!
    expect(p.razem).toBe(3)
    expect(p.pozycja.get(3)).toBe(1)
    expect(p.pozycja.get(1)).toBe(3)
    expect(p.zDnia.get(3)).toBe('2026-12-11')
    expect(planStanowiska([], '2026-12-14', gotowe)).toBeNull()
    expect(planStanowiska([wpis(4, '2026-12-11', 1)], '2026-12-14', gotowe)).toBeNull()
  })
  it('kafel biurka: ile gotowe z planu dnia (nieznane = gotowe)', () => {
    const l = planDnia(wpisy, '2026-12-14', '2026-12-14', gotowe)
    const zl = new Map<number, Order>([
      [1, sta(1, { release_date: '2026-12-14' })],
      [2, sta(2)],
    ])
    expect(gotoweZPlanu(l, zl)).toEqual({ gotowe: 2, razem: 3 })
  })
})

describe('stan zlecenia z etapów', () => {
  it('etapy 4/6, dalej E4 (bez dostawki E2.2 liczy się jako zrobione)', () => {
    const o = sta(1, { production_stages: { e1: 'JK', e2_1: 'JK', e3: 'AB' } })
    const p = postepZlecenia(o)
    expect(p).toMatchObject({ gotowe: false, wydane: false, zrobione: 4, razem: 6, dalej: 'E4' })
    expect(p.dalejOpis).toBe('E4 okuwanie i szklenie skrzydła')
    expect(stanProdukcji(o)).toEqual({ tekst: 'W PRODUKCJI · E4', ok: false })
  })
  it('wszystkie etapy = GOTOWE, wydane = NA MAGAZYNIE, bez etapów = brak stanu', () => {
    const wszystkie = { e1: 'A', e2_1: 'A', e3: 'A', e4: 'A', e5: 'A' }
    expect(stanProdukcji(sta(1, { production_stages: wszystkie }))).toEqual({ tekst: 'GOTOWE', ok: true })
    expect(stanProdukcji(sta(1, { release_date: '2026-12-10' }))).toEqual({ tekst: 'NA MAGAZYNIE', ok: true })
    expect(stanProdukcji(sta(1, { category: 'Techniczne' }))).toBeNull()
    expect(postepZlecenia(sta(1, { extra_fields: { cancelled: true } })).gotowe).toBe(true)
  })
})

describe('podpowiedź szkicu', () => {
  const firmy = new Map<string, CompanyShippingInfo>([['salon drzwi', { production_day: '', route_day: 'ŚRODA' }]])
  const dzis = new Date(2026, 11, 14)

  it('trasa środa przed terminem → gotowe w poniedziałek (2 dni robocze wcześniej)', () => {
    // 14 dni roboczych od 1.12 → po terminie od 21.12; ostatnia środa przed = 16.12 → gotowe 14.12
    const i = infoZlecenia(sta(1), [], firmy, dzis, [])
    expect(i).toMatchObject({ termin: '2026-12-21', poTerminie: false, trasa: 'ŚRODA', gotoweDo: '2026-12-14' })
    expect(podpowiedzDnia('2026-12-14', [i])).toHaveLength(1)
    expect(podpowiedzDnia('2026-12-15', [i])).toHaveLength(0)
  })
  it('12.12: trasa środa = produkcja poniedziałek — także przy przerwie świątecznej (nie piątek)', () => {
    // termin w przerwie → trasa 13.01, gotowe liczone przez przerwę = pt 18.12; podpowiedź i tak w pn (trasa środa)
    const k = { order: sta(9), termin: '2027-01-14', poTerminie: false, trasa: 'ŚRODA' as const, gotoweDo: '2026-12-18' }
    expect(podpowiedzDnia('2026-12-14', [k])).toHaveLength(1)
    expect(podpowiedzDnia('2026-12-18', [k])).toHaveLength(0)
    // termin daleko — i tak w podpowiedzi (jak jest moc, robimy szybciej), ale nie liczy się do pilnych
    expect(podpowiedzDnia('2026-12-14', [{ ...k, gotoweDo: '2027-02-15' }])).toHaveLength(1)
    expect(pilneZPodpowiedzi('2026-12-14', [k, { ...k, gotoweDo: '2027-02-15' }])).toBe(1)
    // bez trasy (odbiór osobisty) — dzień „gotowe do”
    expect(podpowiedzDnia('2026-12-16', [{ ...k, trasa: null, gotoweDo: '2026-12-16' }])).toHaveLength(1)
  })
  it('po terminie → najbliższa możliwa trasa', () => {
    const i = infoZlecenia(sta(2, { order_date: '2026-11-02' }), [], firmy, dzis, [])
    expect(i.poTerminie).toBe(true)
    expect(i.gotoweDo).toBe('2026-12-14')
  })
  it('bez trasy (odbiór osobisty): dzień roboczy przed terminem', () => {
    const i = infoZlecenia(sta(3, { notes: 'ODBIÓR OSOBISTY' }), [], firmy, dzis, [])
    expect(i.trasa).toBeNull()
    expect(i.gotoweDo).toBe('2026-12-18')
  })
  it('kandydaci wg terminu, bez terminu na końcu', () => {
    const a = { order: sta(1), termin: '2026-12-21', poTerminie: false, trasa: null, gotoweDo: null }
    const b = { order: sta(2), termin: '2026-12-10', poTerminie: true, trasa: null, gotoweDo: null }
    const c = { order: sta(3), termin: null, poTerminie: false, trasa: null, gotoweDo: null }
    expect(sortujKandydatow([c, a, b]).map((k) => k.order.id)).toEqual([2, 1, 3])
  })
})

describe('stanowisko: kolejność z planu (wspólna logika desktop / telefon)', () => {
  const t = (id: number, over: Record<string, unknown> = {}, order: Record<string, unknown> = {}): MyTask =>
    ({ readyToWork: true, category: 'STA', stageKey: 'e4', actualStageKey: 'e4', stageHeader: 'E4', order: { ...sta(id), ...order }, ...over }) as unknown as MyTask
  const plan = planStanowiska([wpis(10, '2026-12-14', 1), wpis(20, '2026-12-14', 2)], '2026-12-14', () => false)!

  it('bez planu: gotowe → pilne → termin/data', () => {
    const zwykle = t(1, {}, { order_date: '2026-11-01' })
    const pilne = t(2, {}, { order_date: '2026-12-01', sequence: 'X' })
    const czeka = t(3, { readyToWork: false }, { sequence: 'X' })
    expect(sortTasks([czeka, zwykle, pilne])).toEqual([pilne, zwykle, czeka])
    expect(zadaniePilne(pilne, null)).toBe(true)
  })
  it('bez planu: w tej samej pilności wg terminu, nie daty zamówienia', () => {
    const starszeZam = t(1, {}, { order_date: '2026-11-01' })
    const wczesniejszyTermin = t(2, {}, { order_date: '2026-12-01' })
    const termin = (o: Order) => (o.id === 2 ? '2026-12-15' : '2026-12-20')
    expect(sortTasks([starszeZam, wczesniejszyTermin], null, termin)).toEqual([wczesniejszyTermin, starszeZam])
    expect(sortTasks([wczesniejszyTermin, starszeZam])).toEqual([starszeZam, wczesniejszyTermin])
  })
  it('z planem: najpierw plan (także niegotowe), PILNE bez znaczenia, reszta wg terminu', () => {
    const p2 = t(20)
    const p1czeka = t(10, { readyToWork: false })
    const pilnePoza = t(3, {}, { sequence: 'X', order_date: '2026-11-01' })
    const pozaWczesniej = t(4, {}, { order_date: '2026-12-05' })
    const termin = (o: Order) => (o.id === 4 ? '2026-12-15' : '2026-12-20')
    const out = sortTasks([pilnePoza, pozaWczesniej, p2, p1czeka], plan, termin)
    expect(out).toEqual([p1czeka, p2, pozaWczesniej, pilnePoza])
    expect(zadaniePilne(pilnePoza, plan)).toBe(false)
  })
  it('domyślnie widoczne: gotowe albo z planu; reklamacja o tym samym id nie jest z planu', () => {
    expect(isTaskShownByDefault(t(10, { readyToWork: false }), plan)).toBe(true)
    expect(isTaskShownByDefault(t(5, { readyToWork: false }), plan)).toBe(false)
    expect(isTaskShownByDefault(t(10, { readyToWork: false }), null)).toBe(false)
    const rekl = t(10, { isComplaint: true, readyToWork: false })
    expect(pozycjaWPlanie(rekl, plan)).toBeNull()
    expect(isTaskShownByDefault(rekl, plan)).toBe(false)
  })
})

describe('plan na stanowisku — tylko własne zlecenia (zwiad 11.12)', () => {
  it('plan innej kategorii nie daje „PLAN DNIA · 0”, numeracja tylko z moich', () => {
    const wpisy = [wpis(10, '2026-12-14', 1), wpis(20, '2026-12-14', 2), wpis(30, '2026-12-14', 3)]
    expect(planStanowiska(wpisy, '2026-12-14', () => false, new Set([99]))).toBeNull()
    const p = planStanowiska(wpisy, '2026-12-14', () => false, new Set([30, 10]))!
    expect(p.razem).toBe(2)
    expect(p.pozycja.get(10)).toBe(1)
    expect(p.pozycja.get(30)).toBe(2)
    expect(p.pozycja.has(20)).toBe(false)
  })
})

describe('plan per kategoria i gotowość nóg Titan / Disting Plus (11.12)', () => {
  it('zatwierdzenie tygodnia liczone osobno dla każdej kategorii', async () => {
    const { kluczTygodnia, zatwierdzenieTygodnia } = await import('../lib/planProdukcji')
    const tyg = new Map([
      [kluczTygodnia('2026-12-14', 'STA'), { poniedzialek: '2026-12-14', kategoria: 'STA', zatwierdzony_at: '2026-12-11T10:00:00Z', zatwierdzil: null }],
      [kluczTygodnia('2026-12-14', 'ST'), { poniedzialek: '2026-12-14', kategoria: 'ST', zatwierdzony_at: '2026-12-12T08:00:00Z', zatwierdzil: null }],
    ])
    expect(zatwierdzenieTygodnia(tyg, '2026-12-14', ['Bastion'])).toBeNull()
    expect(zatwierdzenieTygodnia(tyg, '2026-12-14', ['STA'])).toBe('2026-12-11T10:00:00Z')
    expect(zatwierdzenieTygodnia(tyg, '2026-12-14', ['STA', 'ST'])).toBe('2026-12-12T08:00:00Z')
    expect(zatwierdzenieTygodnia(tyg, '2026-12-21', ['STA'])).toBeNull()
  })
  it('STA w Titanie gotowe po swoich etapach (E1/E2.1/E4 robią ST i Bastion)', () => {
    const o = sta(1, { extra_fields: { titan_group: 1 }, production_stages: { e2_2: 'AB', e3: 'AB', e5: 'AB' } })
    const p = postepZlecenia(o)
    expect(p.gotowe).toBe(true)
    expect(p.zrobione).toBe(p.razem)
  })
  it('STA w Titanie bez skrzydła — nie gotowe, dalej = etap STA', () => {
    const p = postepZlecenia(sta(1, { extra_fields: { titan_group: 1 }, production_stages: { e5: 'AB' } }))
    expect(p.gotowe).toBe(false)
    expect(p.dalej).not.toMatch(/E1|E4/)
  })
  it('zwykłe STA nadal wymaga wszystkich etapów', () => {
    expect(postepZlecenia(sta(1, { production_stages: { e2_2: 'AB', e3: 'AB', e5: 'AB' } })).gotowe).toBe(false)
  })
})

describe('etapy partnera bez listy zleceń (przegląd 12.12)', () => {
  it('STA z linkiem bez titan_group i bez partnera: E2.2 i E4 nadal po stronie STA', async () => {
    const { etapyPartnera } = await import('../lib/stationLogic')
    const o = sta(5, { linked_order_id: 6 })
    expect([...etapyPartnera(o)].sort()).toEqual(['e1', 'e2_1'])
    expect(postepZlecenia(sta(5, { linked_order_id: 6, production_stages: { e3: 'A', e5: 'A' } })).gotowe).toBe(false)
    expect(postepZlecenia(sta(5, { linked_order_id: 6, production_stages: { e3: 'A', e4: 'A', e5: 'A' } })).gotowe).toBe(true)
  })
  it('partner znany: Disting Plus blokuje E2.2, Titan (ST) blokuje E4', async () => {
    const { etapyPartnera } = await import('../lib/stationLogic')
    const o = sta(5, { linked_order_id: 6 })
    const disting = new Map([[6, sta(6, { category: 'Disting' })]])
    const st = new Map([[6, sta(6, { category: 'ST' })]])
    expect(etapyPartnera(o, disting).has('e2_2')).toBe(true)
    expect(etapyPartnera(o, st).has('e4')).toBe(true)
    expect(etapyPartnera(o, st).has('e2_2')).toBe(false)
  })
})

describe('plan: dni wolne, pary, reklamacje wstrzymane (12.12)', () => {
  it('wpis na dzień, który stał się wolny, idzie na najbliższy dzień roboczy z plakietką', async () => {
    const { naDniRobocze } = await import('../lib/planProdukcji')
    const przerwy = [{ od: '2026-12-16', do: '2026-12-17', nazwa: 'inwentaryzacja' }]
    const w = [wpis(1, '2026-12-16', 1), wpis(2, '2026-12-18', 1), wpis(3, '2026-12-25', 2), wpis(4, '2026-12-10', 1)]
    const out = naDniRobocze(w, '2026-12-14', przerwy)
    expect(out[0]).toMatchObject({ dzien: '2026-12-18', przeniesione_z: '2026-12-16', pozycja: 1001 })
    expect(out[1]).toBe(w[1])
    expect(out[2].dzien).toBe('2026-12-28') // 25–26.12 święta, weekend → pn 28.12
    expect(out[3]).toBe(w[3]) // przeszłe — obsługują zaległe
    // plan dnia: przeniesiony po własnych wpisach dnia
    expect(planDnia(out, '2026-12-18', '2026-12-14', () => false).map((x) => x.wpis.order_id)).toEqual([2, 1])
  })
  it('bez dni wolnych — ta sama tablica (bez zbędnych renderów)', async () => {
    const { naDniRobocze } = await import('../lib/planProdukcji')
    const w = [wpis(1, '2026-12-15', 1)]
    expect(naDniRobocze(w, '2026-12-14', [])).toBe(w)
  })
  it('para Disting Plus i zestaw Titan: plakietka z dniem partnera w planie', async () => {
    const { indeksPartnerow, opisPartnerow } = await import('../lib/planProdukcji')
    const zl = new Map<number, Order>([
      [1, sta(1, { order_number: '100', linked_order_id: 2 })],
      [2, sta(2, { order_number: '200', category: 'Disting' })],
      [3, sta(3, { order_number: '300', extra_fields: { titan_group: 3 } })],
      [4, sta(4, { order_number: '400', category: 'ST', extra_fields: { titan_group: 3 } })],
      [5, sta(5, { order_number: '500', category: 'Bastion', extra_fields: { titan_group: 3 }, release_date: '2026-12-01' })],
      [6, sta(6, { order_number: '600' })],
    ])
    const idx = indeksPartnerow(zl)
    const dni = new Map([[1, '2026-12-18']])
    expect(opisPartnerow(idx.get(2) ?? [], dni)).toBe('STA 100 · pt 18.12')
    expect(opisPartnerow(idx.get(1) ?? [], dni)).toBe('Disting 200 · bez planu')
    expect(opisPartnerow(idx.get(3) ?? [], dni)).toBe('ST 400 · bez planu, Bastion 500 · wydane')
    expect(idx.has(6)).toBe(false)
  })
  it('wstrzymany etap reklamacji: zadanie nie jest „do zrobienia” i ma powód', async () => {
    const { buildComplaintTasks } = await import('../lib/stationLogic')
    const c = { id: 77, complaint_number: 'R/1', category: 'ST', production_stages: { cnc: '#WS:brak listwy' }, release_date: null, extra_fields: {}, what_complained: '', linked_complaint_id: null }
    const t = buildComplaintTasks([c] as never, [{ category: 'ST', stage_key: 'cnc' }] as never)
    const e1 = t.find((x) => x.actualStageKey === 'cnc')!
    expect(e1.readyToWork).toBe(false)
    expect(e1.holdReason).toBe('brak listwy')
  })
})
