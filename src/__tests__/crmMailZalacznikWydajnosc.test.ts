// 01.12: „25013.jpg 206 KB” w CRM → „Edge Function returned a non-2xx status code”. Log Supabase: crm-mail-sent, akcja
// zalacznik, 546 „CPU Time exceeded” (limit 2 s CPU). Mail był ucięty przy imporcie (300 KB), cały waży wiele MB.
// Odtworzenie: syntetyczny mail z kilkoma zdjęciami base64 czytany przez prawdziwy klient IMAP (imap.ts) z udawanego
// serwera, który oddaje dane porcjami 16 KB (tak jak rekordy TLS w Deno), i wycięcie załącznika (mime.ts).
import { describe, expect, it } from 'vitest'
import { Imap, type Polaczenie } from '../../supabase/functions/crm-mail-sent/imap.ts'
import { czesciMultipart, parsujWiadomosc, wyciagnijZalacznik, zalacznikiZeStruktury, zBase64, zdekodujCzesc } from '../../supabase/functions/crm-mail-sent/mime.ts'

const enc = new TextEncoder()

function losoweBajty(n: number, ziarno: number): Uint8Array {
  const out = new Uint8Array(n)
  let x = ziarno >>> 0 || 1
  for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; out[i] = x & 0xff }
  return out
}

function base64Liniami(b: Uint8Array): string {
  const s = Buffer.from(b).toString('base64')
  const linie: string[] = []
  for (let i = 0; i < s.length; i += 76) linie.push(s.slice(i, i + 76))
  return linie.join('\r\n')
}

type Czesc = { typ: string; nazwa?: string; tresc: string; cte: string; dyspozycja?: string; rozmiarBajtow: number; linie: number }
type Syntetyczny = { naglowki: string; cialo: Uint8Array; zdjecia: Uint8Array[]; czesci: Czesc[]; granica: string }

/** multipart/mixed: [multipart/alternative: text/plain + text/html z cytatem] + `ile` zdjęć jpg po `rozmiar` bajtów. */
function zbudujMail(ile: number, rozmiar: number): Syntetyczny {
  const granica = '----=_Part_123_456.789'
  const g2 = '----=_Alt_987'
  const tekst = 'Dzień dobry,\r\nw załączeniu zdjęcia uszkodzonych drzwi.\r\nPozdrawiam\r\n' + '> cytat poprzedniej wiadomości\r\n'.repeat(200)
  const html = '<html><body><p>Dzień dobry,</p><p>w załączeniu zdjęcia.</p>' + '<blockquote>cytat <b>poprzedniej</b> wiadomości</blockquote>\r\n'.repeat(300) + '</body></html>'
  const zdjecia: Uint8Array[] = []
  const czesci: Czesc[] = []
  let s = 'To jest wiadomość wieloczęściowa w formacie MIME.\r\n'
  s += `--${granica}\r\nContent-Type: multipart/alternative; boundary="${g2}"\r\n\r\n`
  s += `--${g2}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${tekst}\r\n`
  s += `--${g2}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${html}\r\n`
  s += `--${g2}--\r\n`
  for (let i = 0; i < ile; i++) {
    const b = losoweBajty(rozmiar, 1000 + i)
    zdjecia.push(b)
    const nazwa = `${25013 + i}.jpg`
    const t = base64Liniami(b)
    czesci.push({ typ: 'image/jpeg', nazwa, tresc: t, cte: 'base64', dyspozycja: 'attachment', rozmiarBajtow: t.length, linie: t.split('\r\n').length })
    s += `--${granica}\r\nContent-Type: image/jpeg; name="${nazwa}"\r\nContent-Disposition: attachment; filename="${nazwa}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${t}\r\n`
  }
  s += `--${granica}--\r\n`
  const naglowki = `From: Klient <klient@example.com>\r\nTo: sklep@example.com\r\nSubject: Re: Oferta drzwi\r\nMessage-ID: <abc@example.com>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${granica}"\r\n\r\n`
  return { naglowki, cialo: enc.encode(s), zdjecia, czesci, granica }
}

/** BODYSTRUCTURE dla zbudujMail (RFC 3501 §7.4.2), tak jak podałby ją serwer. */
function strukturaMaila(m: Syntetyczny, tekstB: number, htmlB: number): string {
  const tekst = `("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "8BIT" ${tekstB} 10 NIL NIL NIL NIL)`
  const html = `("TEXT" "HTML" ("CHARSET" "utf-8") NIL NIL "8BIT" ${htmlB} 10 NIL NIL NIL NIL)`
  const alt = `(${tekst}${html} "ALTERNATIVE" ("BOUNDARY" "----=_Alt_987") NIL NIL NIL)`
  const zal = m.czesci.map((c) => `("IMAGE" "JPEG" ("NAME" "${c.nazwa}") NIL NIL "BASE64" ${c.rozmiarBajtow} NIL ("ATTACHMENT" ("FILENAME" "${c.nazwa}")) NIL NIL)`).join('')
  return `(${alt}${zal} "MIXED" ("BOUNDARY" "${m.granica}") NIL NIL NIL)`
}

/** Udawany serwer IMAP: odpowiada na komendy klienta i oddaje dane porcjami `porcja` bajtów. */
function serwer(m: Syntetyczny, porcja = 16 * 1024, opcje: { struktura?: boolean; bs?: string } = {}): Polaczenie & { pobrano: number } {
  const kolejka: Uint8Array[] = []
  const wyslij = (...czesci: (string | Uint8Array)[]) => {
    const bajty = czesci.map((c) => (typeof c === 'string' ? enc.encode(c) : c))
    const dl = bajty.reduce((a, b) => a + b.length, 0)
    const caly = new Uint8Array(dl)
    let o = 0
    for (const b of bajty) { caly.set(b, o); o += b.length }
    for (let i = 0; i < caly.length; i += porcja) kolejka.push(caly.slice(i, i + porcja))
    stan.pobrano += dl
  }
  const stan = { pobrano: 0 }
  wyslij('* OK IMAP gotowy\r\n')
  const h = enc.encode(m.naglowki)
  return {
    get pobrano() { return stan.pobrano },
    async czytaj() { return kolejka.shift() ?? null },
    async pisz(dane: Uint8Array) {
      const linia = new TextDecoder().decode(dane).trim()
      const [tag, ...reszta] = linia.split(' ')
      const cmd = reszta.join(' ')
      if (/^LOGIN/i.test(cmd)) return wyslij(`${tag} OK zalogowano\r\n`)
      if (/^EXAMINE/i.test(cmd)) return wyslij('* 5 EXISTS\r\n* OK [UIDVALIDITY 77] ok\r\n* OK [UIDNEXT 950] ok\r\n', `${tag} OK [READ-ONLY] ok\r\n`)
      if (/^LOGOUT/i.test(cmd)) return wyslij('* BYE\r\n', `${tag} OK\r\n`)
      if (/BODYSTRUCTURE/i.test(cmd)) {
        if (!opcje.struktura) return wyslij(`${tag} BAD nie umiem\r\n`)
        const mid = enc.encode('Message-ID: <abc@example.com>\r\n\r\n')
        return wyslij(`* 1 FETCH (UID 946 RFC822.SIZE ${h.length + m.cialo.length} BODYSTRUCTURE ${opcje.bs ?? strukturaMaila(m, 100, 200)} BODY[HEADER.FIELDS (MESSAGE-ID)] {${mid.length}}\r\n`, mid, ')\r\n', `${tag} OK FETCH\r\n`)
      }
      const czesc = /BODY\.PEEK\[(\d+(?:\.\d+)*)\]/i.exec(cmd)
      if (czesc) {
        // 1 = alternative, 2.. = zdjęcia (w tym udawanym serwerze tylko załączniki)
        const nr = Number(czesc[1]) - 2
        const c = m.czesci[nr]
        if (!c) return wyslij(`${tag} OK FETCH (brak)\r\n`)
        const b = enc.encode(c.tresc)
        return wyslij(`* 1 FETCH (UID 946 BODY[${czesc[1]}] {${b.length}}\r\n`, b, ')\r\n', `${tag} OK FETCH\r\n`)
      }
      if (/UID FETCH/i.test(cmd)) {
        return wyslij(
          `* 1 FETCH (UID 946 INTERNALDATE "01-Dec-2026 12:42:49 +0100" RFC822.SIZE ${h.length + m.cialo.length} BODY[HEADER] {${h.length}}\r\n`, h,
          ` BODY[TEXT]<0> {${m.cialo.length}}\r\n`, m.cialo, ')\r\n', `${tag} OK FETCH zrobione\r\n`)
      }
      return wyslij(`${tag} BAD ?\r\n`)
    },
    zamknij() { /* nic */ },
  }
}

async function pobierzCaly(m: Syntetyczny, nr: number) {
  const imap = new Imap(serwer(m), 5000)
  await imap.powitanie()
  await imap.login('a', 'b')
  await imap.wybierz('INBOX')
  const w = await imap.wiadomosc(946, 40_000_000)
  if (!w) throw new Error('brak wiadomości')
  return wyciagnijZalacznik(w.naglowki, w.cialo, nr)
}

describe('crm-mail-sent: załącznik z dużego maila (CPU)', () => {
  it('poprawnie wycina zdjęcie nr 0 i nr 2 (bajt w bajt)', async () => {
    const m = zbudujMail(3, 50_000)
    for (const nr of [0, 2]) {
      const x = await pobierzCaly(m, nr)
      expect(x?.nazwa).toBe(`${25013 + nr}.jpg`)
      expect(x?.typ).toBe('image/jpeg')
      expect(Buffer.from(x!.bajty).equals(Buffer.from(m.zdjecia[nr]))).toBe(true)
    }
    const t = parsujWiadomosc(m.naglowki, m.cialo)
    expect(t.zalaczniki.map((z) => z.nazwa)).toEqual(['25013.jpg', '25014.jpg', '25015.jpg'])
    expect(t.zalaczniki[0].rozmiar).toBe(50_000)
    expect(t.tekst).toContain('zdjęcia uszkodzonych drzwi')
  })

  for (const [ile, rozmiar] of [[3, 700_000], [8, 1_000_000], [16, 1_000_000]] as const) {
    it(`mail ~${Math.round(ile * rozmiar * 1.37 / 1e6)} MB (${ile} zdjęć): pobranie całości + wycięcie mieści się w czasie`, async () => {
      const m = zbudujMail(ile, rozmiar)
      const t0 = performance.now()
      const x = await pobierzCaly(m, ile - 1)
      const ms = performance.now() - t0
      console.log(`[wydajnosc] cały mail ${(m.cialo.length / 1e6).toFixed(1)} MB, porcje 16 KB: ${ms.toFixed(0)} ms`)
      expect(Buffer.from(x!.bajty).equals(Buffer.from(m.zdjecia[ile - 1]))).toBe(true)
      expect(ms).toBeLessThan(1500)
    }, 120_000)
  }

  it('BODYSTRUCTURE: ta sama lista co rozbiór całości, pobrana tylko jedna część (bajt w bajt)', async () => {
    const m = zbudujMail(8, 1_000_000)
    const pol = serwer(m, 16 * 1024, { struktura: true })
    const imap = new Imap(pol, 5000)
    await imap.powitanie()
    await imap.login('a', 'b')
    await imap.wybierz('INBOX')
    const t0 = performance.now()
    const st = await imap.struktura(946)
    expect(st?.message_id).toBe('<abc@example.com>')
    const lista = zalacznikiZeStruktury(st!.korzen)
    const zImportu = parsujWiadomosc(m.naglowki, m.cialo.subarray(0, 300_000), true).zalaczniki
    expect(zImportu.length).toBeGreaterThan(0)
    zImportu.forEach((z, i) => { expect(lista[i].nazwa).toBe(z.nazwa); expect(lista[i].typ).toBe(z.typ) })
    expect(lista.map((z) => z.sciezka)).toEqual(['2', '3', '4', '5', '6', '7', '8', '9'])
    const przed = pol.pobrano
    const surowa = await imap.czesc(946, lista[0].sciezka)
    const bajty = zdekodujCzesc(surowa!, lista[0].cte)
    const ms = performance.now() - t0
    console.log(`[wydajnosc] BODYSTRUCTURE + jedna część z maila ${(m.cialo.length / 1e6).toFixed(1)} MB: ${ms.toFixed(0)} ms, pobrano ${((pol.pobrano - przed) / 1e6).toFixed(2)} MB`)
    expect(Buffer.from(bajty).equals(Buffer.from(m.zdjecia[0]))).toBe(true)
    expect(pol.pobrano - przed).toBeLessThan(1_500_000)
  })

  it('BODYSTRUCTURE: numeracja części (pojedyncza część w korzeniu, message/rfc822 w środku, nazwa w RFC 2047/2231)', async () => {
    const pusty = zbudujMail(0, 0)
    const st1 = async (bs: string) => {
      const imap = new Imap(serwer(pusty, 1024, { struktura: true, bs }), 5000)
      await imap.powitanie()
      return zalacznikiZeStruktury((await imap.struktura(946))!.korzen)
    }
    // sam PDF jako cała wiadomość → część „1”
    expect(await st1('("APPLICATION" "PDF" ("NAME" "oferta.pdf") NIL NIL "BASE64" 4000 NIL ("ATTACHMENT" ("FILENAME" "oferta.pdf")) NIL NIL)'))
      .toEqual([{ nazwa: 'oferta.pdf', typ: 'application/pdf', rozmiar: 3000, sciezka: '1', cte: 'base64' }])
    // mixed: tekst, przekazany mail (inline) z obrazkiem, zdjęcie z nazwą =?utf-8?…?= i name*=
    const tekst = '("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "7BIT" 10 1 NIL NIL NIL NIL)'
    const wnetrze = `(${tekst}("IMAGE" "PNG" ("NAME" "a.png") NIL NIL "BASE64" 400 NIL ("INLINE" ("FILENAME" "a.png")) NIL NIL) "MIXED" ("BOUNDARY" "w") NIL NIL NIL)`
    const fwd = `("MESSAGE" "RFC822" NIL NIL NIL "7BIT" 900 (NIL "t" NIL NIL NIL NIL NIL NIL NIL NIL) ${wnetrze} 20 NIL NIL NIL NIL)`
    const zdj1 = `("IMAGE" "JPEG" ("NAME" "=?utf-8?B?xbzDs8WCdy5qcGc=?=") NIL NIL "BASE64" 800 NIL ("ATTACHMENT" ("FILENAME*" "utf-8''%C5%BC%C3%B3%C5%82w.jpg")) NIL NIL)`
    const lista = await st1(`(${tekst}${fwd}${zdj1} "MIXED" ("BOUNDARY" "z") NIL NIL NIL)`)
    expect(lista.map((z) => [z.sciezka, z.nazwa, z.typ])).toEqual([['2.2', 'a.png', 'image/png'], ['3', 'żółw.jpg', 'image/jpeg']])
  })

  it('base64: pliki o rozmiarze niepodzielnym przez 3 nie tracą ostatnich bajtów; ucięte ciało też się dekoduje', () => {
    for (const n of [1, 2, 3, 4, 5, 50_000, 50_001]) {
      const b = losoweBajty(n, n)
      expect(Buffer.from(zBase64(base64Liniami(b))).equals(Buffer.from(b))).toBe(true)
    }
    expect(Array.from(zBase64('QUJD\r\nRA'))).toEqual([65, 66, 67, 68])   // „ABCD” bez '=' (ucięte)
  })

  it('multipart z samymi \\n i granicą o wspólnym początku: części jak dawniej (CRLF w środku)', () => {
    const c = 'pre\n--g\nContent-Type: text/plain\n\nab\n--gX\ncd\n--g\nContent-Type: image/png; name=x.png\nContent-Transfer-Encoding: base64\n\nAAEC\n--g--\nepilog'
    expect(czesciMultipart(c, 'g')).toEqual(['Content-Type: text/plain\r\n\r\nab\r\n--gX\r\ncd', 'Content-Type: image/png; name=x.png\r\nContent-Transfer-Encoding: base64\r\n\r\nAAEC'])
    expect(czesciMultipart('--g\r\nA\r\n--g\r\nB', 'g')).toEqual(['A', 'B'])   // ucięte bez granicy końcowej
    const t = parsujWiadomosc('Content-Type: multipart/mixed; boundary="g"\n', new TextEncoder().encode(c))
    expect(t.tekst).toContain('ab')
    expect(t.zalaczniki).toEqual([{ nazwa: 'x.png', typ: 'image/png', rozmiar: 3 }])
  })
})
