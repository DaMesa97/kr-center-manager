// Wywołanie Claude API z wymuszonym JSON-em wg schematu, z opcjonalnymi załącznikami (PDF/obraz z konfiguratora producenta).
// Kopia crm-oferta/ai.ts rozszerzona o `dokumenty` (funkcje Edge nie dzielą plików przy wdrażaniu).

export const MODEL = 'claude-opus-5-5'
const CENA_USD_MTOK: [number, number] = [4.0, 20.0]

export type Zuzycie = { input_tokens: number; output_tokens: number; model: string; krok?: string }
export type WynikAI<T> = { dane: T; zuzycie: Zuzycie; koszt_usd: number }
export type Dokument = { typ: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; base64: string; nazwa?: string }

export function kosztUsd(z: Zuzycie): number {
  return (z.input_tokens * CENA_USD_MTOK[0] + z.output_tokens * CENA_USD_MTOK[1]) / 1_000_000
}

export async function claudeJson<T>(system: string, user: string, schema: unknown, effort: 'low' | 'medium' | 'high' = 'high', krok = '', dokumenty: Dokument[] = []): Promise<WynikAI<T>> {
  const klucz = Deno.env.get('ANTHROPIC_API_KEY')
  if (!klucz) throw new Error('Brak sekretu ANTHROPIC_API_KEY')
  const naglowki: Record<string, string> = {
    'content-type': 'application/json',
    'x-api-key': klucz,
    'anthropic-version': '2026-10-21',
    'anthropic-beta': 'server-side-fallback-2026-07-01',
  }
  const ws = Deno.env.get('ANTHROPIC_WORKSPACE_ID')
  if (ws) naglowki['anthropic-workspace-id'] = ws

  const content: unknown[] = []
  for (const d of dokumenty) {
    if (d.typ === 'application/pdf') content.push({ type: 'document', source: { type: 'base64', media_type: d.typ, data: d.base64 }, title: d.nazwa ?? 'konfiguracja.pdf' })
    else content.push({ type: 'image', source: { type: 'base64', media_type: d.typ, data: d.base64 } })
  }
  content.push({ type: 'text', text: user })

  const body = {
    model: MODEL,
    max_tokens: 16000,
    fallbacks: 'default',
    output_config: { effort, format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content }],
  }

  let ostatniBlad = ''
  for (let proba = 1; proba <= 3; proba++) {
    const resp = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: naglowki, body: JSON.stringify(body) })
    if (resp.status === 429 || resp.status === 529 || resp.status >= 500) {
      ostatniBlad = `Claude API ${resp.status}: ${(await resp.text()).slice(0, 300)}`
      await new Promise((r) => setTimeout(r, 3000 * proba))
      continue
    }
    if (!resp.ok) throw new Error(`Claude API ${resp.status} (${krok}): ${(await resp.text()).slice(0, 500)}`)
    const j = await resp.json()
    if (j.stop_reason === 'refusal') throw new Error(`Model odmówił (${krok}): ` + JSON.stringify(j.stop_details ?? {}))
    const blok = (j.content as { type: string; text?: string }[]).find((b) => b.type === 'text')
    if (!blok?.text) throw new Error(`Claude API (${krok}): brak bloku tekstowego w odpowiedzi`)
    const zuzycie: Zuzycie = { input_tokens: j.usage?.input_tokens ?? 0, output_tokens: j.usage?.output_tokens ?? 0, model: j.model ?? MODEL, krok }
    return { dane: JSON.parse(blok.text) as T, zuzycie, koszt_usd: kosztUsd(zuzycie) }
  }
  throw new Error(ostatniBlad || `Claude API (${krok}): nieznany błąd`)
}

export function naBase64(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
