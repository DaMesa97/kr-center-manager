// WZ reklamacyjny drzwi wewnętrznych — dokument dla klienta (29.11, Tymek: „dokument z logo KR Center, który będzie
// trafiał do klientów”). Logo i dane firmy z Ustawienia → Dane firmy (company_settings). Bez logo: nazwa firmy tekstem.
import pdfMake from 'pdfmake/build/pdfmake'
import type { TDocumentDefinitions } from 'pdfmake/interfaces'
import pdfFonts from 'pdfmake/build/vfs_fonts'
import { formatIlosc } from '../lib/magazynFormat'

type PdfMakeRuntime = typeof pdfMake & {
  vfs?: Record<string, string>
  createPdf: (definition: TDocumentDefinitions) => { download: (fileName?: string) => void }
}
type PdfFontsRuntime = { pdfMake?: { vfs?: Record<string, string> }; vfs?: Record<string, string> }
const pdfMakeRuntime = pdfMake as unknown as PdfMakeRuntime
const pdfFontsRuntime = pdfFonts as unknown as PdfFontsRuntime
pdfMakeRuntime.vfs = pdfFontsRuntime.pdfMake?.vfs ?? pdfFontsRuntime.vfs

export type FirmaNaDokumencie = {
  nazwa: string
  adres: string[]
  nip: string | null
  telefon: string | null
  email: string | null
  /** data URL obrazka (png/jpg) albo null */
  logo: string | null
}

export type WzrKlientData = {
  numer: string
  data: string
  klient: string | null
  klientAdres: string | null
  nrZlecenia: string | null
  powod: string | null
  powodOpis: string | null
  uwagi: string | null
  anulowany?: string | null
  pozycje: Array<{ nazwa: string; kod: string | null; ilosc: number; jm: string; uwagi: string | null }>
}

const KOLOR = '#1b304a'

export function generateWzrKlientPdf(d: WzrKlientData, firma: FirmaNaDokumencie): void {
  const fmt = formatIlosc
  const daneFirmy = [
    firma.nazwa,
    ...firma.adres,
    firma.nip ? `NIP: ${firma.nip}` : null,
    [firma.telefon ? `tel. ${firma.telefon}` : null, firma.email].filter(Boolean).join(' · ') || null,
  ].filter((x): x is string => !!x)

  const naglowekLewy = firma.logo
    ? { stack: [{ image: firma.logo, fit: [170, 60] }, { text: daneFirmy.join('\n'), fontSize: 8, color: '#475569', marginTop: 6 }] }
    : { stack: [{ text: firma.nazwa, fontSize: 18, bold: true, color: KOLOR }, { text: daneFirmy.slice(1).join('\n'), fontSize: 8, color: '#475569', marginTop: 4 }] }

  const ramka = (tytul: string, linie: Array<string | null>) => ({
    stack: [
      { text: tytul, fontSize: 8, bold: true, color: '#64748b', marginBottom: 3 },
      ...linie.filter((l): l is string => !!l).map((l, i) => ({ text: l, fontSize: i === 0 ? 10.5 : 9.5, bold: i === 0 })),
    ],
  })

  const doc = {
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 50],
    content: [
      {
        columns: [
          { width: '*', ...naglowekLewy },
          {
            width: 200,
            stack: [
              { text: 'WZ REKLAMACYJNY', fontSize: 16, bold: true, color: KOLOR, alignment: 'right' },
              { text: d.numer, fontSize: 12, bold: true, alignment: 'right', marginTop: 2 },
              { text: `Data wystawienia: ${d.data}`, fontSize: 9, color: '#475569', alignment: 'right', marginTop: 6 },
              ...(d.nrZlecenia ? [{ text: `Dotyczy zamówienia: ${d.nrZlecenia}`, fontSize: 9, color: '#475569', alignment: 'right' }] : []),
            ],
          },
        ],
      },
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1, lineColor: KOLOR }], marginTop: 12, marginBottom: 12 },
      ...(d.anulowany ? [{ text: `DOKUMENT ANULOWANY — ${d.anulowany}`, color: '#b3261e', bold: true, alignment: 'center', marginBottom: 10 }] : []),
      {
        columns: [
          { width: '50%', ...ramka('ODBIORCA', [d.klient, d.klientAdres]) },
          { width: '50%', ...ramka('POWÓD REKLAMACJI', [d.powod, d.powodOpis]) },
        ],
        columnGap: 20,
        marginBottom: 16,
      },
      {
        table: {
          headerRows: 1,
          widths: [22, '*', 70, 46, 34, 110],
          body: [
            ['Lp.', 'Nazwa', 'Kod', 'Ilość', 'J.m.', 'Uwagi'].map((h) => ({ text: h, bold: true, fontSize: 9, color: '#fff', fillColor: KOLOR, margin: [3, 4, 3, 4] })),
            ...d.pozycje.map((p, i) => [
              { text: String(i + 1), alignment: 'center', fontSize: 9, margin: [0, 3, 0, 3] },
              { text: p.nazwa, fontSize: 9, margin: [2, 3, 2, 3] },
              { text: p.kod ?? '', fontSize: 8, color: '#475569', margin: [2, 3, 2, 3] },
              { text: fmt(p.ilosc), alignment: 'center', bold: true, fontSize: 10, margin: [0, 3, 0, 3] },
              { text: p.jm, alignment: 'center', fontSize: 9, margin: [0, 3, 0, 3] },
              { text: p.uwagi ?? '', fontSize: 8.5, margin: [2, 3, 2, 3] },
            ]),
          ],
        },
        layout: {
          hLineWidth: () => 0.5,
          vLineWidth: () => 0,
          hLineColor: () => '#cbd5e1',
          fillColor: (row: number) => (row > 0 && row % 2 === 0 ? '#f5f7fa' : null),
        },
      },
      ...(d.uwagi ? [{ text: [{ text: 'Uwagi: ', bold: true }, d.uwagi], fontSize: 9.5, marginTop: 12 }] : []),
      {
        marginTop: 56,
        columns: [`Wystawił/a (${firma.nazwa})`, 'Odebrał/a (podpis i pieczątka)'].map((t) => ({
          width: '50%',
          stack: [
            { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 200, y2: 0, lineWidth: 0.5, lineColor: '#64748b' }] },
            { text: t, fontSize: 8.5, color: '#64748b', marginTop: 3 },
          ],
        })),
      },
    ],
    footer: (currentPage: number, pageCount: number) => ({
      columns: [
        { text: [firma.nazwa, firma.nip ? ` · NIP ${firma.nip}` : ''].join(''), fontSize: 7.5, color: '#94a3b8', margin: [40, 16, 0, 0] },
        { text: `${d.numer} · strona ${currentPage} z ${pageCount}`, fontSize: 7.5, color: '#94a3b8', alignment: 'right', margin: [0, 16, 40, 0] },
      ],
    }),
    defaultStyle: { font: 'Roboto' },
  }
  pdfMakeRuntime.createPdf(doc as unknown as TDocumentDefinitions).download(`${d.numer.replace(/\//g, '-')}${d.klient ? ` ${d.klient.slice(0, 40).replace(/[\\/:*?"<>|]/g, '')}` : ''}.pdf`)
}
