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

/** Numery ZD z uwag pozycji PZ („Przyjęcie z ZD-…” — tak zapisuje przyjęcie z zamówienia). */
export function zdZUwag(uwagi: Array<string | null | undefined>): string[] {
  const out = new Set<string>()
  for (const u of uwagi) {
    const m = /Przyjęcie z (ZD-\S+)/.exec(String(u ?? ''))
    if (m) out.add(m[1])
  }
  return [...out].sort()
}

export type WynikKorektyZBazy = {
  rezerwacje_przeniesione?: number
  rezerwacje_zlecen?: number
  zd_otwarte?: string[]
  /** od migracji 20261211190000: każde ZD ruszone korektą — status przed i po */
  zd_statusy?: { zd: string; status_przed?: string | null; status_po?: string | null }[]
}

const STATUS_ZD_PO_KOREKCIE: Record<string, string> = {
  partial: 'wróciło do „częściowo przyjęte” — reszta znów w drodze',
  sent: 'wróciło do „wysłane” — nic nie jest przyjęte, cała ilość znów w drodze',
  completed: 'dalej zakończone',
}

/**
 * 11.12 (Paczka 3, U41/U101/T9): dopiski do komunikatu po korekcie. Dotąd każde otwarte ZD dostawało
 * „częściowo przyjęte”, także gdy korekta zdjęła całe przyjęcie (status „wysłane”), a liczba zleceń
 * z rezerwacjami była sumą po pozycjach (to samo zlecenie liczone kilka razy).
 */
export function dopiskiPoKorekcie(wynik: WynikKorektyZBazy): string[] {
  const dopiski: string[] = []
  const szt = Number(wynik.rezerwacje_przeniesione)
  if (szt > 0) {
    const zl = Number(wynik.rezerwacje_zlecen)
    const ile = Number.isFinite(zl) && zl > 0 ? (zl === 1 ? '1 zlecenia' : `${zl} zleceń`) : 'zleceń'
    dopiski.push(`rezerwacje ${ile} (${szt} szt.) wróciły na magazyn źródłowy`)
  }
  if (Array.isArray(wynik.zd_statusy)) {
    for (const z of wynik.zd_statusy) {
      const po = String(z.status_po ?? '')
      if (!z.zd || po === String(z.status_przed ?? '')) continue
      dopiski.push(`${z.zd} ${STATUS_ZD_PO_KOREKCIE[po] ?? `ma teraz status „${po || '?'}”`}`)
    }
  } else if (wynik.zd_otwarte?.length) {
    // przed migracją 20261211190000 — baza mówi tylko, które ZD przestało być zakończone
    dopiski.push(`${wynik.zd_otwarte.join(', ')} nie jest już zakończone — brakująca ilość znów w drodze`)
  }
  return dopiski
}
