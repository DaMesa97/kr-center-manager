-- 12.12.2026 — porządek zleceń, część 2 (polecenie właściciela: „wyczyśćmy te zlecenia maksymalnie”).
-- Otwarte zlecenia STA / Disting / ST / Bastion / Techniczne, których NIE MA w Excelu (ostatni przebieg excel-sync
-- 11.12 20:00 nie dopasował ich do żadnego wiersza — synchronizacja nigdy ich nie zamknie):
-- A) 6 dubli: ten sam klient, nr klienta, model i ilość; w Excelu jest tylko bliźniak, już WYDANY →
--    anulowane jako duplikat: Bastion 14830 (=14833), 15123 (=15125), 15678 (=15682), 16107 (=16109),
--    ST 14849 (=14864), Disting 41659 (=41748; RO ZLEC/410/12/2026 jest na dublu — do sprawdzenia w Optimie).
-- B) 26 zleceń zamówionych przed 12.11 (ponad 30 dni), bez żadnego etapu w aplikacji, bez problemu / wstrzymania,
--    i bez otwartego partnera w Excelu → oznaczone jako WYDANE jak porządek „stare bez ruchu” z rana: data wydania =
--    data zamówienia + 14 dni, szacunkowa, z adnotacją; rezerwacje zamknięte bez WZ (reguła D30, powód 'manual').
--    Wśród nich nogi Titan z października (Bastion 14892, 14895, 15579, 15583, 15587, 15590; ST 15578, 15582, 15586,
--    15589), których Excel nie prowadzi (STA wydane 21.10 / 27.10).
-- Kopie: porzadek_20261212_brak_excel_zlecenia, porzadek_20261212_brak_excel_rezerwacje (RLS bez polityk).

create table public.porzadek_20261212_brak_excel_zlecenia as
select o.id, o.order_number, o.category, o.order_date, o.release_date, o.extra_fields, now() as zapisano
from public.orders o
where o.id in (14830, 15123, 15678, 16107, 14849, 41659,
               14892, 14895, 15197, 15224, 15385, 15579, 15583, 15587, 15590, 15625, 15668, 16204,
               15695, 15730, 16145,
               15133, 15485, 15578, 15582, 15586, 15589, 16259,
               15609, 16269,
               14170, 14171);
alter table public.porzadek_20261212_brak_excel_zlecenia enable row level security;

create table public.porzadek_20261212_brak_excel_rezerwacje as
select r.* from public.stock_reservations r
where r.order_id in (select id from public.porzadek_20261212_brak_excel_zlecenia)
  and r.status in ('reserved', 'partially_released');
alter table public.porzadek_20261212_brak_excel_rezerwacje enable row level security;

-- A) duble (rezerwacje zwalnia trigger trg_orders_cancel_reservations)
update public.orders o
set extra_fields = o.extra_fields || jsonb_build_object(
      'cancelled', true,
      'cancelled_at', now(),
      'cancelled_by', 'SYSTEM',
      'cancelled_reason', 'Duplikat — to samo zamówienie klienta zapisane dwa razy; w Excelu jeden wiersz = zlecenie '
        || case o.id when 14830 then '14833' when 15123 then '15125' when 15678 then '15682'
                     when 16107 then '16109' when 14849 then '14864' when 41659 then '41748' end
        || ' (wydane) — porządek 12.12')
where o.id in (14830, 15123, 15678, 16107, 14849, 41659)
  and o.release_date is null
  and coalesce(o.extra_fields ->> 'cancelled', '') <> 'true';

-- B) wydane szacunkowo
do $$
declare
  v record;
  v_rez int := 0;
  v_zl int := 0;
begin
  for v in
    select o.id, o.order_date from public.orders o
    where o.id in (14892, 14895, 15197, 15224, 15385, 15579, 15583, 15587, 15590, 15625, 15668, 16204,
                   15695, 15730, 16145,
                   15133, 15485, 15578, 15582, 15586, 15589, 16259,
                   15609, 16269,
                   14170, 14171)
      and o.release_date is null
      and coalesce(o.extra_fields ->> 'cancelled', '') <> 'true'
    order by o.id
  loop
    v_rez := v_rez + public.cancel_order_reservations__impl(v.id, 'manual');
    update public.orders
       set release_date = v.order_date::date + 14,
           extra_fields = coalesce(extra_fields, '{}'::jsonb) || jsonb_build_object(
             'release_date_szacunkowa', true,
             'release_date_zrodlo', 'porządek 12.12: brak w Excelu i bez ruchu w aplikacji — wydanie przyjęte jako data zamówienia + 14 dni',
             'porzadek', '2026-12-12 brak w Excelu (ponad 30 dni)')
     where id = v.id and release_date is null;
    v_zl := v_zl + 1;
  end loop;
  if v_zl <> 26 then
    raise exception 'porządek 12.12 (brak w Excelu): oznaczono % z 26', v_zl;
  end if;
  raise notice 'Oznaczono wydane: % zleceń, zamknięto rezerwacji: %', v_zl, v_rez;
end $$;

do $$
declare r int;
begin
  select count(*) into r from public.stock_reservations
  where order_id in (select id from public.porzadek_20261212_brak_excel_zlecenia)
    and status in ('reserved', 'partially_released');
  if r <> 0 then raise exception 'porządek 12.12 (brak w Excelu): zostało % aktywnych rezerwacji', r; end if;
end $$;
