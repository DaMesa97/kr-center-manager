import { appConfirm } from '../lib/appDialogs'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Trash2, X } from 'lucide-react'
import { supabase } from '../supabaseClient'
import type { OrderPhoto, ToastVariant } from '../types'
import { przygotujZdjecie } from '../lib/zmniejszZdjecie'
import { ORDER_PHOTOS_BUCKET, sciezkaZdjecia } from '../lib/zdjeciaZlecen'
import { useZdjeciaUrl, zapomnijUrlZdjecia } from '../hooks/useZdjeciaUrl'

type Props = {
  orderId: number
  currentUserId: string
  currentUserInitials: string
  pushToast?: (msg: string, variant: ToastVariant) => void
}

// #114 (17.12.2026): bucket prywatny — zdjęcia przez podpisane URL-e (useZdjeciaUrl), nie getPublicUrl
const BUCKET = ORDER_PHOTOS_BUCKET

export default function OrderPhotos({ orderId, currentUserId, currentUserInitials, pushToast }: Props) {
  const [photos, setPhotos] = useState<OrderPhoto[]>([])
  const [uploading, setUploading] = useState(false)
  const [lightbox, setLightbox] = useState<OrderPhoto | null>(null)
  const urlZdjecia = useZdjeciaUrl(photos)
  const inputRef = useRef<HTMLInputElement>(null)

  const fetchPhotos = useCallback(async () => {
    const { data, error } = await supabase
      .from('order_photos')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: false })
    if (error) return // tabela może nie istnieć jeszcze
    setPhotos((data ?? []) as OrderPhoto[])
  }, [orderId])

  useEffect(() => { void fetchPhotos() }, [fetchPhotos])

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setUploading(true)
    let okCount = 0
    try {
      for (const file of Array.from(files)) {
        // bucket przyjmuje jpeg/png/webp/gif do 10 MB — D67: duże zdjęcia zmniejszamy do 1600 px (JPEG),
        // HEIC tylko jeśli przeglądarka umie go odczytać (Electron/Chromium nie umie — komunikat)
        const prep = await przygotujZdjecie(file)
        if (!prep.ok) {
          pushToast?.(`Pominięto ${file.name} — ${prep.blad}`, 'error')
          continue
        }
        // unikalna ścieżka — bez Date.now w nazwie polegamy na losowości czasu uploadu
        const stamp = new Date().toISOString().replace(/[:.]/g, '-')
        const path = `${orderId}/${stamp}_${Math.round(performance.now())}.${prep.rozszerzenie}`

        const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, prep.blob, {
          cacheControl: '3600',
          upsert: false,
          contentType: prep.typ,
        })
        if (upErr) {
          pushToast?.(`Błąd wysyłania zdjęcia: ${upErr.message}`, 'error')
          continue
        }

        const { data: inserted, error: insErr } = await supabase
          .from('order_photos')
          .insert({
            order_id: orderId,
            storage_path: path,
            // bucket prywatny: zamiast publicznego URL-a sama ścieżka (kolumna NOT NULL, wymagana przy przywracaniu z archiwum)
            public_url: path,
            uploaded_by: currentUserId || null,
            uploaded_by_initials: currentUserInitials || null,
          })
          .select('*')
          .single()

        if (insErr) {
          // D67: plik bez wpisu — sprzątnij (kierownik może; u pracownika usunie go nocne sprzątanie sierot)
          void supabase.storage.from(BUCKET).remove([path])
          pushToast?.(`Błąd zapisu zdjęcia: ${insErr.message}`, 'error')
          continue
        }
        setPhotos((prev) => [inserted as OrderPhoto, ...prev])
        okCount++
      }
      if (okCount > 0) pushToast?.(`Dodano ${okCount} zdjęć`, 'success')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const handleDelete = async (photo: OrderPhoto) => {
    if (!(await appConfirm('Usunąć to zdjęcie?'))) return
    // RLS blokujące DELETE nie zwraca błędu, tylko 0 wierszy — sprawdzamy
    // select(), żeby pracownik nie skasował PLIKU zostawiając martwy wiersz
    const { data: deleted, error: dbErr } = await supabase
      .from('order_photos')
      .delete()
      .eq('id', photo.id)
      .select('id')
    if (dbErr) {
      pushToast?.(`Błąd usuwania zdjęcia: ${dbErr.message}`, 'error')
      return
    }
    if (!deleted || deleted.length === 0) {
      pushToast?.('Zdjęcia może usuwać tylko kierownik', 'error')
      return
    }
    // Storage usuwamy best-effort — rekord w DB już skasowany
    const sciezka = sciezkaZdjecia(photo)
    if (sciezka) {
      await supabase.storage.from(BUCKET).remove([sciezka])
      zapomnijUrlZdjecia(sciezka)
    }
    setPhotos((prev) => prev.filter((p) => p.id !== photo.id))
  }

  return (
    <div className="order-photos">
      <div className="order-photos-header">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => void handleFiles(e.target.files)}
        />
        <button
          type="button"
          className="btn btn-sm btn-secondary"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
        >
          <Camera size={14} /> {uploading ? 'Wysyłanie…' : 'Dodaj zdjęcie'}
        </button>
        {photos.length > 0 && <span className="order-photos-count">{photos.length} zdjęć</span>}
      </div>

      {photos.length > 0 && (
        <div className="order-photos-grid">
          {photos.map((p) => (
            <div key={p.id} className="order-photo-thumb">
              {urlZdjecia(p) ? (
                <img
                  src={urlZdjecia(p) ?? undefined}
                  alt="Zdjęcie zamówienia"
                  onClick={() => setLightbox(p)}
                  loading="lazy"
                />
              ) : (
                <span className="order-photo-loading">…</span>
              )}
              <button
                type="button"
                className="order-photo-delete"
                onClick={() => void handleDelete(p)}
                title="Usuń"
              >
                <Trash2 size={13} />
              </button>
              {p.uploaded_by_initials && (
                <span className="order-photo-author">{p.uploaded_by_initials}</span>
              )}
            </div>
          ))}
        </div>
      )}

      {lightbox && urlZdjecia(lightbox) && (
        <div className="order-photo-lightbox" onClick={() => setLightbox(null)}>
          <button type="button" className="order-photo-lightbox-close" onClick={() => setLightbox(null)}>
            <X size={20} />
          </button>
          <img src={urlZdjecia(lightbox) ?? undefined} alt="Podgląd" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  )
}
