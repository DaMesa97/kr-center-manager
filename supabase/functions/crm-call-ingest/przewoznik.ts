// Przewoźnik po adresie nadawcy (01.12, właściciel: „w reklamacjach wyłapywać to, co dotyczy uszkodzeń w transporcie …
// SUUS nam bezpośrednio wysłał maila”). Ta sama lista co crm.przewoznik_z_adresu w bazie (migracja 20261201190000);
// baza dodatkowo czyta crm.ustawienia 'przewoznicy' („domena=Nazwa; …”), Edge dostaje ją jako `dodatkowe`.
// Mail od przewoźnika nie zakłada klienta i nie zmienia karty klienta-przewoźnika — reklamację przypina baza do klienta
// przesyłki (po numerze przesyłki / zamówienia / odbiorcy).

export const PRZEWOZNICY: Array<[string, string]> = [
  ['suus.com', 'SUUS'], ['rohlig-suus.com', 'SUUS'], ['rohlig.com', 'SUUS'],
  ['inpost.pl', 'InPost'], ['inpost.eu', 'InPost'],
  ['dpd.com.pl', 'DPD'], ['dpd.pl', 'DPD'],
  ['dhl.com', 'DHL'], ['dhl.pl', 'DHL'],
  ['gls-poland.com', 'GLS'], ['gls-group.eu', 'GLS'],
  ['raben-group.com', 'Raben'], ['geodis.com', 'Geodis'],
  ['ups.com', 'UPS'], ['fedex.com', 'FedEx'],
  ['poczta-polska.pl', 'Poczta Polska'], ['pocztex.pl', 'Poczta Polska'],
  ['dbschenker.com', 'DB Schenker'], ['kuehne-nagel.com', 'Kuehne+Nagel'],
  ['pekaes.pl', 'Pekaes'], ['ambroexpress.pl', 'Ambro Express'], ['hellmann.com', 'Hellmann'],
]

/** „suus.com=SUUS; inpost.pl=InPost” → pary (wartość crm.ustawienia 'przewoznicy'). */
export function parsujListePrzewoznikow(s: string | null | undefined): Array<[string, string]> {
  return String(s ?? '')
    .split(/[;,\n]+/)
    .map((x) => x.split('='))
    .filter((p) => p.length >= 2 && p[0].trim() && p[1].trim())
    .map((p) => [p[0].trim().toLowerCase(), p[1].trim()] as [string, string])
}

/** Nazwa przewoźnika dla adresu e-mail (domena albo jej subdomena), inaczej null. */
export function przewoznikZAdresu(adres: string | null | undefined, dodatkowe: Array<[string, string]> = []): string | null {
  const dom = String(adres ?? '').trim().toLowerCase().split('@')[1] ?? ''
  if (!dom) return null
  for (const [wzor, nazwa] of [...dodatkowe, ...PRZEWOZNICY]) {
    if (dom === wzor || dom.endsWith('.' + wzor)) return nazwa
  }
  return null
}
