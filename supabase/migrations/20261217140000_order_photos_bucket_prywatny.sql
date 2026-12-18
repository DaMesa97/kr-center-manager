-- 17.12.2026 — zgłoszenie #114: bucket order-photos (zdjęcia zleceń / pakowania / reklamacji) był PUBLICZNY.
-- Każdy, kto miał link (…/storage/v1/object/public/order-photos/…), widział zdjęcia klientów bez logowania.
--
-- Zmiana:
--   1) storage.buckets.public = false — publiczne URL-e przestają działać; aplikacja (wersje po 1.1.70) wyświetla zdjęcia
--      przez createSignedUrls (1 h, cache w kliencie — src/lib/zdjeciaZlecen.ts, src/hooks/useZdjeciaUrl.ts).
--   2) Odczyt (SELECT, potrzebny do podpisania URL-a i do remove()) — zalogowani, zgodnie z RLS tabeli order_photos:
--      plik ma wiersz w order_photos widoczny dla użytkownika (podzapytanie działa z RLS wołającego; dziś
--      order_photos_read = wszyscy zalogowani, tak jak orders_read), albo to własny plik (zaraz po wysłaniu, zanim
--      powstał wiersz), albo kierownik. Anon nie ma żadnej polityki.
--   3) Zapis (INSERT) — zalogowani, tylko do katalogu istniejącego zlecenia widocznego dla użytkownika
--      (ścieżka <orders.id>/<plik>, tak wysyłają OrderPhotos i MobilePackingView).
--   4) DELETE bez zmian (kierownik). sprzatanie-zdjec działa na service_role — polityk nie dotyczy.
--   5) order_photos.public_url: od wersji po 1.1.70 trzyma samą ścieżkę w buckecie (kolumna NOT NULL i wymagana przy
--      przywracaniu z archiwum — restore_from_archive__impl). Stare wiersze mogą mieć pełny publiczny URL —
--      klient liczy ścieżkę ze storage_path (zapas: parsuje URL), więc oba formaty działają.
--      Stan 17.12: 0 plików w buckecie, 0 wierszy order_photos, 0 zdjęć w orders_archive — nic do przeliczenia.
--   6) Indeks na order_photos.storage_path pod podzapytanie z polityki SELECT.
-- Wersje aplikacji ≤ 1.1.70 nadal wyślą zdjęcie, ale nie wyświetlą go (biorą public_url wprost) — do aktualizacji.

update storage.buckets set public = false where id = 'order-photos';

create index if not exists idx_order_photos_storage_path on public.order_photos (storage_path);

drop policy if exists order_photos_read on storage.objects;
create policy order_photos_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'order-photos'
    and (
      owner = (select auth.uid())
      or (select public.current_user_is_manager())
      or exists (select 1 from public.order_photos p where p.storage_path = objects.name)
    )
  );

drop policy if exists order_photos_insert on storage.objects;
create policy order_photos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'order-photos'
    and exists (
      select 1 from public.orders o
      where o.id = case when (storage.foldername(objects.name))[1] ~ '^[0-9]{1,18}$'
                        then ((storage.foldername(objects.name))[1])::bigint end
    )
  );

comment on column public.order_photos.public_url is
  'Od wersji po 1.1.70 (17.12.2026, #114): ścieżka w prywatnym buckecie order-photos (jak storage_path). Starsze wiersze: pełny publiczny URL (już nie działa). Wyświetlanie: createSignedUrls po storage_path.';
