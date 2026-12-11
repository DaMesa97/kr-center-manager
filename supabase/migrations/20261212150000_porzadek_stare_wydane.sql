-- 12.12.2026 — porządek (ustalenia z właścicielem): stare zlecenia bez ruchu w aplikacji oznaczamy jako WYDANE,
-- „niech nie brużdżą w innych miejscach”. Wydanie przyjęte = data zamówienia + 14 dni, z adnotacją porządku.
-- Kryterium (jak lib/halaStare.ts w 1.1.58): STA / Disting / ST / Bastion, otwarte, nieanulowane, zamówione ponad
-- 60 dni temu, bez problemu z hali, bez wstrzymania i bez inicjałów z aplikacji w etapach (same jednoliterowe kody
-- z Excela: S, P, C, U, Z, K…). Stan 12.12: 130 zleceń (Disting 46, ST 55, Bastion 28, STA 1), zamówione 8.06–9.10.
-- Rezerwacje: wszystkie zlecenia sprzed spisu 6.11 → tylko zamknięcie rezerwacji (cancel_reason 'manual'), bez WZ —
-- jak oznacz_wydane_wysylki (D30, 28.11). excel-sync nie zeruje release_date, więc wydanie zostaje.
-- Data ≤ 06.11 + release_date_szacunkowa = statystyki czasu realizacji je pomijają (companyStats.dataWydaniaSzacunkowa).
-- Kopia przed zmianą: porzadek_20261212_stare_zlecenia / porzadek_20261212_stare_rezerwacje (RLS bez polityk).

create table public.porzadek_20261212_stare_zlecenia as
select o.id, o.order_number, o.category, o.order_date, o.release_date, o.extra_fields, now() as zapisano
from public.orders o
where o.release_date is null and coalesce(o.extra_fields->>'cancelled','') <> 'true'
  and o.category in ('STA','Disting','ST','Bastion')
  and o.order_date < (now() at time zone 'Europe/Warsaw')::date - 60
  and not (o.extra_fields ? 'problem')
  and not exists (
    select 1 from jsonb_each_text(coalesce(o.production_stages,'{}'::jsonb)) e
     where trim(e.value) like '#WS%'
        or (trim(e.value) !~ '^(#|-)' and (length(trim(e.value)) >= 2 or trim(e.value) = chr(321)))
  );
alter table public.porzadek_20261212_stare_zlecenia enable row level security;

create table public.porzadek_20261212_stare_rezerwacje as
select r.* from public.stock_reservations r
where r.order_id in (select id from public.porzadek_20261212_stare_zlecenia)
  and r.status in ('reserved', 'partially_released');
alter table public.porzadek_20261212_stare_rezerwacje enable row level security;

do $$
declare
  v record;
  v_rez int := 0;
  v_zl int := 0;
begin
  for v in select id, order_date from public.porzadek_20261212_stare_zlecenia order by id loop
    v_rez := v_rez + public.cancel_order_reservations__impl(v.id, 'manual');
    update public.orders
       set release_date = v.order_date::date + 14,
           extra_fields = coalesce(extra_fields, '{}'::jsonb) || jsonb_build_object(
             'release_date_szacunkowa', true,
             'release_date_zrodlo', 'porządek 12.12: stare bez ruchu w aplikacji — wydanie przyjęte jako data zamówienia + 14 dni',
             'porzadek', '2026-12-12 stare bez ruchu (ponad 60 dni)')
     where id = v.id and release_date is null;
    v_zl := v_zl + 1;
  end loop;
  raise notice 'Oznaczono wydane: % zleceń, zamknięto rezerwacji: %', v_zl, v_rez;
end $$;
