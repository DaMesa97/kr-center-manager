// 01.12 (właściciel): „w reklamacjach wyłapywać to, co dotyczy uszkodzeń w transporcie … SUUS nam bezpośrednio wysłał maila”.
// Mail od przewoźnika nie zakłada klienta; reklamację przypina baza do klienta przesyłki.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { PRZEWOZNICY, parsujListePrzewoznikow, przewoznikZAdresu } from '../../supabase/functions/crm-call-ingest/przewoznik'
import { PRZEWOZNIK_INSTRUKCJA, userAnalizyMaila, type KontekstMaila } from '../../supabase/functions/crm-call-ingest/prompt'

describe('przewoźnik po adresie nadawcy', () => {
  it('SUUS i inni po domenie oraz subdomenie; zwykłe adresy nie', () => {
    expect(przewoznikZAdresu('dok2.ldz@suus.com')).toBe('SUUS')
    expect(przewoznikZAdresu('Biuro@Mail.InPost.pl')).toBe('InPost')
    expect(przewoznikZAdresu('reklamacje@dpd.com.pl')).toBe('DPD')
    expect(przewoznikZAdresu('klient@gmail.com')).toBeNull()
    expect(przewoznikZAdresu('ktos@nie-suus.com.pl')).toBeNull()
    expect(przewoznikZAdresu('ups@example.com')).toBeNull()
    expect(przewoznikZAdresu('')).toBeNull()
    expect(przewoznikZAdresu(null)).toBeNull()
  })

  it('lista z ustawień (crm.ustawienia przewoznicy) ma pierwszeństwo', () => {
    const dod = parsujListePrzewoznikow('spedycja-kowalski.pl=Kowalski Transport; suus.com = Rohlig SUUS\nzle;=x')
    expect(dod).toEqual([['spedycja-kowalski.pl', 'Kowalski Transport'], ['suus.com', 'Rohlig SUUS']])
    expect(przewoznikZAdresu('biuro@spedycja-kowalski.pl', dod)).toBe('Kowalski Transport')
    expect(przewoznikZAdresu('dok2.ldz@suus.com', dod)).toBe('Rohlig SUUS')
    expect(parsujListePrzewoznikow(null)).toEqual([])
  })

  it('lista w Edge = lista w bazie (migracja 20261201190000)', () => {
    const sql = readFileSync(path.resolve(__dirname, '../../supabase/migrations/20261201190000_crm_reklamacje_przewoznik.sql'), 'utf8')
    const blok = sql.slice(sql.indexOf('from (values'), sql.indexOf(') v(wzor, nazwa)'))
    const zSql = [...blok.matchAll(/\('([^']+)', '([^']+)'\)/g)].map((m) => [m[1], m[2]])
    expect(zSql).toEqual(PRZEWOZNICY)
  })

  it('prompt: przy mailu przewoźnika instrukcja (odbiorca w `nazwa`, szkoda = reklamacja) zamiast danych klienta', () => {
    const k: KontekstMaila = {
      od: 'dok2.ldz@suus.com', kanal: 'mail', do: ['kontakt@podrzwi.pl'], temat: 'MKRI260131552', data: '2026-11-19',
      zalaczniki: [], tresc_ucieta: false, lead: null, poprzednie: [], oferta: null, przewoznik: 'SUUS',
    }
    const u = userAnalizyMaila('Odbiorca odmówił przyjęcia z powodu uszkodzenia.', k)
    expect(u).toContain(PRZEWOZNIK_INSTRUKCJA('SUUS'))
    expect(u).not.toContain('nowy kontakt')
    expect(PRZEWOZNIK_INSTRUKCJA('SUUS')).toMatch(/ODBIORCY/)
    expect(userAnalizyMaila('x', { ...k, przewoznik: undefined })).toContain('nowy kontakt')
  })
})
