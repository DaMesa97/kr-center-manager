// WZ reklamacyjny do zleceń drzwi wewnętrznych (29.11): odczyt, wystawienie (rpc create_wz_reklamacyjny_wew),
// anulowanie, dane firmy z logo na dokument dla klienta i dane do statystyk.
import { supabase } from '../supabaseClient'
import { fetchAllPages } from '../lib/fetchPaged'
import type { FirmaNaDokumencie } from '../utils/wzrKlientPdf'
import type { WzrStatRow } from '../lib/wzrWew'

export type WzrPozycjaRow = {
  id: number
  component_id: number
  quantity: number
  uwagi: string | null
  nazwa: string | null
  bez_ruchu: boolean
  warehouse_components: { code: string | null; name: string; unit: string | null } | null
}
export type WzrWewRow = {
  id: number
  numer: string
  warehouse_id: number
  firma: string | null
  klient_adres: string | null
  nr_zlecenia: string | null
  powod: string | null
  powod_kategoria: string | null
  uwagi: string | null
  created_at: string
  anulowany_at: string | null
  anulowany_powod: string | null
  wz_reklamacyjne_pozycje: WzrPozycjaRow[]
}

const KOLUMNY =
  'id, numer, warehouse_id, firma, klient_adres, nr_zlecenia, powod, powod_kategoria, uwagi, created_at, anulowany_at, anulowany_powod, wz_reklamacyjne_pozycje(id, component_id, quantity, uwagi, nazwa, bez_ruchu, warehouse_components(code, name, unit))'

export async function fetchWzrZlecenia(orderId: number): Promise<{ data: WzrWewRow[]; error: string | null }> {
  const { data, error } = await supabase.from('wz_reklamacyjne').select(KOLUMNY).eq('order_id', orderId).order('created_at', { ascending: false })
  return { data: (data ?? []) as unknown as WzrWewRow[], error: error?.message ?? null }
}

export async function utworzWzrWew(a: {
  orderId: number
  warehouseId: number
  pozycje: Array<{ component_id: number; quantity: number; uwagi: string }>
  powodKategoria: string
  powod: string
  uwagi: string
}): Promise<{ id: number; numer: string } | { blad: string }> {
  const { data, error } = await supabase.rpc('create_wz_reklamacyjny_wew', {
    p_order_id: a.orderId,
    p_warehouse_id: a.warehouseId,
    p_items: a.pozycje,
    p_powod_kategoria: a.powodKategoria,
    p_powod: a.powod.trim() || null,
    p_uwagi: a.uwagi.trim() || null,
  })
  if (error) return { blad: error.message }
  const r = (Array.isArray(data) ? data[0] : data) as { r_id: number; r_numer: string } | null
  if (!r) return { blad: 'Baza nie zwróciła numeru dokumentu — odśwież listę i sprawdź, czy WZ powstał' }
  return { id: r.r_id, numer: r.r_numer }
}

export async function anulujWzr(id: number, powod: string): Promise<string | null> {
  const { error } = await supabase.rpc('cancel_wz_reklamacyjny', { p_id: id, p_powod: powod.trim() || null })
  return error?.message ?? null
}

/** Plik (z bucketu order-documents) → data URL do pdfmake; null, gdy brak / błąd. */
async function obrazekDataUrl(sciezka: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('order-documents').download(sciezka)
  if (error || !data) return null
  return await new Promise<string | null>((resolve) => {
    const r = new FileReader()
    r.onload = () => resolve(typeof r.result === 'string' ? r.result : null)
    r.onerror = () => resolve(null)
    r.readAsDataURL(data)
  })
}

/** Dane firmy na dokument dla klienta (Ustawienia → Dane firmy; logo_url = ścieżka w order-documents). */
export async function firmaNaDokumencie(): Promise<FirmaNaDokumencie> {
  const { data } = await supabase.from('company_settings').select('*').limit(1).maybeSingle()
  const s = (data ?? {}) as Record<string, string | null>
  const miasto = [s.postal_code, s.city].filter(Boolean).join(' ')
  const logo = s.logo_url && !/^https?:/i.test(s.logo_url) ? await obrazekDataUrl(s.logo_url) : null
  return {
    nazwa: (s.company_name || 'KR Center').trim(),
    adres: [s.address_line1, s.address_line2, miasto].map((x) => (x ?? '').trim()).filter(Boolean),
    nip: s.nip?.trim() || null,
    telefon: s.phone?.trim() || null,
    email: s.email?.trim() || null,
    logo,
  }
}

/** Wgrywa logo do order-documents/firma/ i zwraca ścieżkę (do company_settings.logo_url). */
export async function wgrajLogo(plik: File): Promise<{ sciezka: string } | { blad: string }> {
  const ext = (plik.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!['png', 'jpg', 'jpeg'].includes(ext)) return { blad: 'Logo musi być plikiem PNG albo JPG' }
  if (plik.size > 2_000_000) return { blad: 'Logo jest za duże (maks. 2 MB)' }
  const sciezka = `firma/logo-${Date.now()}.${ext}`
  const { error } = await supabase.storage.from('order-documents').upload(sciezka, plik, { contentType: plik.type || `image/${ext}`, upsert: false })
  return error ? { blad: error.message } : { sciezka }
}

/** Dane do statystyk reklamacji drzwi wewnętrznych od podanej daty (ISO). */
export async function fetchWzrStat(odIso: string): Promise<{ data: WzrStatRow[]; zlecen: number | null; error: string | null }> {
  type Raw = {
    id: number; numer: string; created_at: string; anulowany_at: string | null; firma: string | null; powod_kategoria: string | null; order_id: number | null
    orders: { release_date: string | null } | null
    wz_reklamacyjne_pozycje: Array<{ component_id: number; quantity: number; nazwa: string | null; warehouse_components: { name: string; door_model: string | null; door_color: string | null; product_category: string | null } | null }>
  }
  const [{ data, error }, zl] = await Promise.all([
    fetchAllPages<Raw>(
      (from, to) => supabase.from('wz_reklamacyjne')
        .select('id, numer, created_at, anulowany_at, firma, powod_kategoria, order_id, orders(release_date), wz_reklamacyjne_pozycje(component_id, quantity, nazwa, warehouse_components(name, door_model, door_color, product_category))')
        .not('order_id', 'is', null).gte('created_at', odIso).order('created_at').order('id').range(from, to).returns<Raw[]>(),
      { max: 10_000 },
    ),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('category', 'DrzwiWewnetrzne').gte('created_at', odIso),
  ])
  const rows: WzrStatRow[] = ((data ?? []) as Raw[]).map((r) => ({
    id: r.id, numer: r.numer, created_at: r.created_at, anulowany_at: r.anulowany_at, firma: r.firma, powod_kategoria: r.powod_kategoria, order_id: r.order_id,
    order_release_date: r.orders?.release_date ?? null,
    pozycje: (r.wz_reklamacyjne_pozycje ?? []).map((p) => ({
      component_id: p.component_id, quantity: Number(p.quantity) || 0, nazwa: p.nazwa ?? p.warehouse_components?.name ?? null,
      door_model: p.warehouse_components?.door_model ?? null, door_color: p.warehouse_components?.door_color ?? null, product_category: p.warehouse_components?.product_category ?? null,
    })),
  }))
  return { data: rows, zlecen: zl.count ?? null, error: error?.message ?? zl.error?.message ?? null }
}
