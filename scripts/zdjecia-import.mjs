#!/usr/bin/env node
// Zdjęcia modeli drzwi ze skilla wycena-drzwi (zdjecia.csv + zdjecia/ + zdjecia-dre/) → bucket crm-dokumenty/modele/… i tabela crm.zdjecia_modeli
// (Etap 3 nowego liczenia ofert, 04.12.2026: sekcja „Wizualizacja” w PDF).
//   node scripts/zdjecia-import.mjs <katalog skilla wycena-drzwi>            podsumowanie, nic nie zapisuje
//   node scripts/zdjecia-import.mjs <katalog skilla wycena-drzwi> --wgraj    wgrywa pliki (upsert) i podmienia wiersze tabeli
// Klucz serwisowy z .env (SUPABASE_SERVICE_ROLE_KEY). Ponowny import nadpisuje pliki i wiersze tego samego producenta.

import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const [katalog, flaga] = process.argv.slice(2)
if (!katalog) { console.error('Podaj katalog skilla wycena-drzwi'); process.exit(1) }
const wgraj = flaga === '--wgraj'

/** Prosty CSV (pola bez cudzysłowów z przecinkami — tak wygląda zdjecia.csv; obsługa "…" na wszelki wypadek). */
function csv(tekst) {
  const wiersze = []
  for (const linia of tekst.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean)) {
    const pola = []; let akt = ''; let wCudz = false
    for (const ch of linia) {
      if (ch === '"') wCudz = !wCudz
      else if (ch === ',' && !wCudz) { pola.push(akt); akt = '' }
      else akt += ch
    }
    pola.push(akt)
    wiersze.push(pola)
  }
  const [nag, ...dane] = wiersze
  return dane.map((p) => Object.fromEntries(nag.map((k, i) => [k.trim(), (p[i] ?? '').trim()])))
}

const PRODUCENT_KAT = { 'KR Center': 'kr', DRE: 'dre' }
const rekordy = csv(readFileSync(join(katalog, 'zdjecia.csv'), 'utf8')).map((r) => {
  const [szer, wys] = (r.rozmiar_px ?? '').split('x').map(Number)
  const plikLok = join(katalog, r.plik)
  const nazwa = r.plik.split('/').pop()
  return {
    lok: plikLok, istnieje: existsSync(plikLok),
    wiersz: {
      producent: r.producent, model: r.model, okleina_kolor: r.okleina_kolor || null, grupa: r.grupa || null,
      strona: Number(r.strona) || null, plik: `modele/${PRODUCENT_KAT[r.producent] ?? 'inne'}/${nazwa}`,
      szer: Number.isFinite(szer) ? szer : null, wys: Number.isFinite(wys) ? wys : null,
    },
  }
})
const brak = rekordy.filter((r) => !r.istnieje)
const poProd = rekordy.reduce((a, r) => ({ ...a, [r.wiersz.producent]: (a[r.wiersz.producent] ?? 0) + 1 }), {})
console.log(`Zdjęć w CSV: ${rekordy.length} (${Object.entries(poProd).map(([k, v]) => `${k}: ${v}`).join(', ')}); brak plików: ${brak.length}`)
for (const b of brak.slice(0, 10)) console.log('  brak:', b.lok)
const zdubl = rekordy.length - new Set(rekordy.map((r) => r.wiersz.plik)).size
if (zdubl) console.log(`Uwaga: ${zdubl} wierszy wskazuje ten sam plik — zostanie jeden wiersz na plik`)
if (!wgraj) { console.log('Podgląd. Dodaj --wgraj, żeby zapisać.'); process.exit(0) }

const env = Object.fromEntries(readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')] }))
const db = createClient('https://vwlabgmilckfhtuerzio.supabase.co', env.SUPABASE_SERVICE_ROLE_KEY, { db: { schema: 'crm' } })

let ok = 0
const doWgrania = rekordy.filter((r) => r.istnieje)
for (let i = 0; i < doWgrania.length; i += 8) {
  await Promise.all(doWgrania.slice(i, i + 8).map(async (r) => {
    const { error } = await db.storage.from('crm-dokumenty').upload(r.wiersz.plik, readFileSync(r.lok), { contentType: 'image/png', upsert: true })
    if (error) console.error('  błąd pliku', r.wiersz.plik, error.message)
    else ok++
  }))
}
console.log(`Wgrano plików: ${ok}/${doWgrania.length}`)

const unikalne = [...new Map(doWgrania.map((r) => [r.wiersz.plik, r.wiersz])).values()]
for (const prod of Object.keys(poProd)) {
  const { error } = await db.from('zdjecia_modeli').delete().eq('producent', prod)
  if (error) { console.error('Nie usunięto starych wierszy', prod, error.message); process.exit(1) }
}
for (let i = 0; i < unikalne.length; i += 200) {
  const { error } = await db.from('zdjecia_modeli').insert(unikalne.slice(i, i + 200))
  if (error) { console.error('Błąd zapisu wierszy:', error.message); process.exit(1) }
}
console.log(`Wierszy w crm.zdjecia_modeli: ${unikalne.length}`)
