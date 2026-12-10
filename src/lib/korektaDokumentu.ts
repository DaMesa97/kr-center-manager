// Audyt UX (sesje ról, 09.12), etap 1 / #8 „nieodwracalne akcje”: przyjęcia PZ i przesunięcia MM nie dało się
// poprawić — błędnie wpisana ilość zostawała na stanie na zawsze. Korektę robi funkcja bazy
// correct_warehouse_document (migracja korekta_pz_mm): tylko w dół, z powodem, ruch KOR w historii.
// Tu: liczenie, ile zostało na dokumencie po wcześniejszych korektach, i sprawdzenie wpisanych ilości.

export type PozycjaDokumentu = {
  component_id: number
  quantity: number
  etykieta: string
  jednostka: string | null
}

export type RuchKorekty = { component_id: number; quantity: number }

export type PozycjaKorekty = {
  component_id: number
  etykieta: string
  jednostka: string | null
  /** ilość z dokumentu */
  przyjeto: number
  /** suma wcześniejszych korekt KOR tego dokumentu */
  skorygowano: number
  /** ile jest teraz (przyjęto − skorygowano) — górna granica nowej ilości */
  teraz: number
}

const zaokr = (n: number) => Math.round(n * 1000) / 1000

/** Pozycje dokumentu zsumowane po komponencie, pomniejszone o wcześniejsze korekty KOR. */
export function pozycjeDoKorekty(pozycje: PozycjaDokumentu[], korekty: RuchKorekty[]): PozycjaKorekty[] {
  const mapa = new Map<number, PozycjaKorekty>()
  for (const p of pozycje) {
    const q = Number(p.quantity)
    if (!Number.isFinite(q)) continue
    const ist = mapa.get(p.component_id)
    if (ist) ist.przyjeto = zaokr(ist.przyjeto + q)
    else mapa.set(p.component_id, { component_id: p.component_id, etykieta: p.etykieta, jednostka: p.jednostka, przyjeto: zaokr(q), skorygowano: 0, teraz: 0 })
  }
  for (const k of korekty) {
    const poz = mapa.get(k.component_id)
    const q = Number(k.quantity)
    if (poz && Number.isFinite(q)) poz.skorygowano = zaokr(poz.skorygowano + q)
  }
  return [...mapa.values()].map((p) => ({ ...p, teraz: zaokr(Math.max(0, p.przyjeto - p.skorygowano)) }))
}

/** Liczba z pola (przecinek albo kropka); null = puste albo nie liczba. */
export function liczbaZPola(s: string): number | null {
  const t = s.trim().replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

export type WynikKorekty = {
  /** pozycje do wysłania: tylko zmienione */
  pozycje: { component_id: number; quantity_new: number }[]
  /** opis zmian do potwierdzenia: „Zawias X: 10 → 8 szt.” */
  opis: string[]
  bledy: string[]
}

/** Sprawdza wpisane nowe ilości. Brak wpisu = bez zmian. Wolno tylko zmniejszyć, nie poniżej zera. */
export function sprawdzKorekte(pozycje: PozycjaKorekty[], wpisane: Record<number, string>): WynikKorekty {
  const wynik: WynikKorekty = { pozycje: [], opis: [], bledy: [] }
  for (const p of pozycje) {
    const surowe = wpisane[p.component_id]
    if (surowe == null || surowe.trim() === '') continue
    const n = liczbaZPola(surowe)
    if (n == null) { wynik.bledy.push(`${p.etykieta}: „${surowe}” to nie liczba`); continue }
    if (n < 0) { wynik.bledy.push(`${p.etykieta}: ilość nie może być ujemna`); continue }
    const nowa = zaokr(n)
    if (nowa > p.teraz) {
      wynik.bledy.push(`${p.etykieta}: korekta tylko w dół (na dokumencie jest ${p.teraz}) — brakujący towar przyjmij nowym PZ`)
      continue
    }
    if (nowa === p.teraz) continue
    wynik.pozycje.push({ component_id: p.component_id, quantity_new: nowa })
    wynik.opis.push(`${p.etykieta}: ${p.teraz} → ${nowa}${p.jednostka ? ` ${p.jednostka}` : ''}`)
  }
  return wynik
}
