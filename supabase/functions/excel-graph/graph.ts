// Microsoft Graph: token aplikacji (Entra „KR Center excel sync”) i proste wywołanie. Wspólne dla excel-graph i orders-intake.
// Sekrety: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET.

export const G = 'https://graph.microsoft.com/v1.0'

export async function token(): Promise<string> {
  const tenant = Deno.env.get('MS_TENANT_ID') ?? ''
  const body = new URLSearchParams({
    client_id: Deno.env.get('MS_CLIENT_ID') ?? '',
    client_secret: Deno.env.get('MS_CLIENT_SECRET') ?? '',
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  })
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, { method: 'POST', body })
  const j = await r.json()
  if (!r.ok) throw new Error(`token ${r.status}: ${j.error ?? ''} ${String(j.error_description ?? '').split('\r')[0]}`)
  return j.access_token as string
}

export async function g(t: string, path: string, init: RequestInit = {}): Promise<{ status: number; json: Record<string, unknown> }> {
  const r = await fetch(path.startsWith('http') ? path : G + path, { ...init, headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } })
  const txt = await r.text()
  let json: Record<string, unknown> = {}
  try { json = JSON.parse(txt) } catch { json = { raw: txt.slice(0, 300) } }
  return { status: r.status, json }
}

export const blad = (j: Record<string, unknown>) => {
  const e = j.error as { code?: string; message?: string } | undefined
  return e ? `${e.code}: ${e.message}` : null
}
