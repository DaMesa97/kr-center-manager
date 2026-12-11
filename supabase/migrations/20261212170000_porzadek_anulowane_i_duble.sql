-- 12.12.2026 — porządek zleceń (polecenie właściciela: „zamknij 7”, „ogarnij duplikaty”).
-- A) 7 zleceń oznaczonych w Excelu jako ANULOWANE (excel-sync co przebieg zgłasza je jako anulowane_w_excelu, ale ich
--    nie zamyka): ST 10600, 11919, 14683 (rano oznaczone jako wydane porządkiem „stare bez ruchu” — wydanie cofnięte,
--    bo zlecenie anulowane), STA 15656, 16255, Disting 16008, Techniczne 11521.
-- B) 4 duble (para zleceń tego samego klienta, ten sam towar; w Excelu jest tylko drugie zlecenie z pary — wydane
--    albo w produkcji): Bastion 16488 (dubel 16489, wydane 21.11), Bastion 41076 (dubel 41077, wydane 07.12),
--    Bastion 17444 (dubel 17445, w produkcji; RO ZLEC/1542/11/2026 z 17444 do sprawdzenia w Optimie),
--    STA 41778 (dubel 41779, w produkcji).
-- Anulowanie = extra_fields.cancelled = true (+ cancelled_at / cancelled_by = SYSTEM / cancelled_reason); rezerwacje
-- zwalnia trigger trg_orders_cancel_reservations (orders_cancel_reservations_on_cancel). Kopia przed zmianą:
-- porzadek_20261212_anulowane (RLS bez polityk).

create table if not exists public.porzadek_20261212_anulowane as
  select o.id, o.release_date, o.extra_fields, now() as skopiowano
  from public.orders o
  where o.id in (10600, 11919, 14683, 15656, 16255, 16008, 11521, 16488, 41076, 17444, 41778);
alter table public.porzadek_20261212_anulowane enable row level security;

-- A) wydanie z porządku „stare bez ruchu” cofnięte (anulowanego nie wydajemy)
update public.orders o
set release_date = null,
    extra_fields = o.extra_fields - 'release_date_szacunkowa' - 'release_date_zrodlo' - 'porzadek'
where o.id in (10600, 11919, 14683)
  and o.extra_fields ->> 'porzadek' like '2026-12-12 stare bez ruchu%';

update public.orders o
set extra_fields = o.extra_fields || jsonb_build_object(
      'cancelled', true,
      'cancelled_at', now(),
      'cancelled_by', 'SYSTEM',
      'cancelled_reason', 'Anulowane w Excelu (arkusz: ANULOWANE) — porządek 12.12')
where o.id in (10600, 11919, 14683, 15656, 16255, 16008, 11521)
  and o.release_date is null
  and coalesce(o.extra_fields ->> 'cancelled', '') <> 'true';

update public.orders o
set extra_fields = o.extra_fields || jsonb_build_object(
      'cancelled', true,
      'cancelled_at', now(),
      'cancelled_by', 'SYSTEM',
      'cancelled_reason', 'Duplikat — to samo zamówienie klienta zapisane dwa razy; w Excelu jeden wiersz = zlecenie '
        || case o.id when 16488 then '16489 (wydane)' when 41076 then '41077 (wydane)'
                     when 17444 then '17445 (w produkcji)' when 41778 then '41779 (w produkcji)' end
        || ' — porządek 12.12')
where o.id in (16488, 41076, 17444, 41778)
  and o.release_date is null
  and coalesce(o.extra_fields ->> 'cancelled', '') <> 'true';

-- kontrola: wszystkie 11 anulowane, bez daty wydania, bez aktywnych rezerwacji
do $$
declare n int; r int;
begin
  select count(*) into n from public.orders
  where id in (10600, 11919, 14683, 15656, 16255, 16008, 11521, 16488, 41076, 17444, 41778)
    and extra_fields ->> 'cancelled' = 'true' and release_date is null;
  select count(*) into r from public.stock_reservations
  where order_id in (10600, 11919, 14683, 15656, 16255, 16008, 11521, 16488, 41076, 17444, 41778)
    and status in ('reserved', 'partially_released');
  if n <> 11 or r <> 0 then
    raise exception 'porządek 12.12: anulowanych % z 11, aktywnych rezerwacji %', n, r;
  end if;
end $$;
