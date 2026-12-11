-- 11.12.2026 — data wydania „szacunkowa” (release_date_szacunkowa) nie jest już w całości wycinana ze statystyk.
-- Masowe przeniesienie z Excela dało 4210 zleceniom JEDNĄ wspólną datę 06.11.2026 — ta zostaje pominięta (bez_daty,
-- czasy realizacji, produkcja). Późniejsze daty szacunkowe (1124 do 11.12, 30–40 dziennie) to codzienna synchronizacja
-- Excela: data = dzień, w którym w arkuszu pojawił się „X” — prawdziwe wydania Bastionu / ST / Distingu, liczone normalnie.
-- Wcześniej czas realizacji Bastionu w listopadzie liczył się z 50 zleceń zamiast z 510.
-- Ta sama stała w aplikacji: PRZENIESIENIE_Z_EXCELA (lib/companyStats.ts).

CREATE OR REPLACE FUNCTION public.stat_zlecenia_podsumowanie()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v jsonb;
begin
  if not public.current_user_is_manager() then return null; end if;

  with z as materialized (
    select o.id,
           o.category,
           coalesce(o.quantity, 0) as q0,
           case when coalesce(o.quantity, 0) = 0 then 1 else o.quantity end as q1,
           o.release_date,
           o.release_date is not null as wydane,
           coalesce(o.extra_fields -> 'cancelled' = 'true'::jsonb, false) as anul,
           (coalesce(o.extra_fields -> 'release_date_szacunkowa' = 'true'::jsonb, false)
            and o.release_date <= date '2026-11-06') as szac,
           coalesce(o.source = 'optima_ro' and (
             (coalesce(o.extra_fields -> 'closed_by' = '"optima_ro"'::jsonb, false) and o.release_date is not null)
             or case jsonb_typeof(o.source_metadata -> 'state')
                  when 'number' then (o.source_metadata ->> 'state')::numeric in (3, 4)
                  when 'string' then case when btrim(o.source_metadata ->> 'state') ~ '^[0-9]+(\.[0-9]+)?$'
                                          then btrim(o.source_metadata ->> 'state')::numeric in (3, 4) else false end
                  else false
                end
           ), false) as optima_zamkniete,
           -- nogi rekordów łączonych (isLinkedSecondary): Titan poza rekordem Bastion, skrzydło STA pary Disting Plus
           (coalesce(o.extra_fields -> 'titan_group' is not null and o.extra_fields -> 'titan_group' <> 'null'::jsonb
                     and o.category is distinct from 'Bastion', false)
            or coalesce(o.linked_order_id is not null and o.category = 'STA'
                and coalesce(o.system, '') ~* 'DISTING[\t\n\v\f\r    -     　﻿]*PLUS', false)) as noga,
           public.stat_js_trim(o.company) as firma,
           coalesce(nullif(public.stat_js_trim(o.system), ''), '(brak)') as system_t,
           coalesce(nullif(public.stat_js_trim(o.model), ''), '(brak)') as model_t,
           coalesce(nullif(public.stat_js_trim(o.wing_color), ''), '(brak)') as kolor_t,
           (o.order_date is not null or o.created_at is not null) as ma_date,
           case when o.order_date is not null then o.release_date - o.order_date
                else floor(extract(epoch from ((o.release_date::timestamp at time zone 'UTC') - o.created_at)) / 86400 + 0.5)::integer
           end as dni,
           case when o.order_date is not null then extract(dow from o.order_date)::integer
                else extract(dow from (o.created_at at time zone 'Europe/Warsaw'))::integer
           end as dzien
    from public.orders o
    where not (o.source = 'optima_ro' and coalesce(o.source_metadata ->> 'optima_key', '') like 'MR:%')
  )
  select jsonb_build_object(
    'wersja', 1,
    'liczba', (select count(*) from z),
    'firmy', (
      select coalesce(jsonb_agg(jsonb_build_object('name', f.firma, 'count', f.c) order by f.pierwsze), '[]'::jsonb)
      from (select firma, count(*) as c, min(id) as pierwsze from z
            where not anul and not noga and firma <> '' group by firma) f),
    'kategorie', (
      select coalesce(jsonb_object_agg(k.category, jsonb_build_object(
        'status', (
          select jsonb_build_object(
            'zrealizowane', coalesce(sum(q0) filter (where not anul and (wydane or optima_zamkniete)), 0),
            'w_produkcji', coalesce(sum(q0) filter (where not anul and not (wydane or optima_zamkniete)), 0),
            'anulowane', coalesce(sum(q0) filter (where anul), 0))
          from z where z.category = k.category),
        'bez_daty', (select count(*) from z where z.category = k.category and not anul and wydane and szac),
        'realizacja', (
          select coalesce(jsonb_agg(jsonb_build_object('m', r.m, 'suma', r.suma, 'n', r.n, 'min', r.mn, 'max', r.mx) order by r.m), '[]'::jsonb)
          from (select to_char(release_date, 'YYYY-MM') as m, sum(dni) as suma, count(*) as n, min(dni) as mn, max(dni) as mx
                from z where z.category = k.category and not anul and wydane and not szac and ma_date and dni >= 0
                group by 1) r),
        'produkcja', (
          select coalesce(jsonb_agg(jsonb_build_object('m', p.m, 'szt', p.szt) order by p.m), '[]'::jsonb)
          from (select to_char(release_date, 'YYYY-MM') as m, sum(q0) as szt
                from z where z.category = k.category and not anul and wydane and not szac
                group by 1) p),
        'systemy', (
          select coalesce(jsonb_agg(jsonb_build_object('name', s.n, 'value', s.v) order by s.v desc, s.f), '[]'::jsonb)
          from (select system_t as n, sum(q0) as v, min(id) as f
                from z where z.category = k.category and not anul and wydane
                group by 1) s),
        'firmy', (
          select coalesce(jsonb_agg(jsonb_build_object('name', f.n, 'value', f.v, 'first', f.f) order by f.f), '[]'::jsonb)
          from (select firma as n, sum(q0) as v, min(id) as f
                from z where z.category = k.category and not anul
                group by 1) f),
        'dni', (
          select jsonb_build_array(
            coalesce(sum(q1) filter (where dzien = 0), 0), coalesce(sum(q1) filter (where dzien = 1), 0),
            coalesce(sum(q1) filter (where dzien = 2), 0), coalesce(sum(q1) filter (where dzien = 3), 0),
            coalesce(sum(q1) filter (where dzien = 4), 0), coalesce(sum(q1) filter (where dzien = 5), 0),
            coalesce(sum(q1) filter (where dzien = 6), 0))
          from z where z.category = k.category and not anul and ma_date),
        'modele', (
          select coalesce(jsonb_agg(jsonb_build_object('name', t.n, 'value', t.v) order by t.v desc, t.f), '[]'::jsonb)
          from (select model_t as n, sum(q1) as v, min(id) as f
                from z where z.category = k.category and not anul
                group by 1 order by 2 desc, 3 limit 15) t),
        'kolory', (
          select coalesce(jsonb_agg(jsonb_build_object('name', t.n, 'value', t.v) order by t.v desc, t.f), '[]'::jsonb)
          from (select kolor_t as n, sum(q1) as v, min(id) as f
                from z where z.category = k.category and not anul
                group by 1 order by 2 desc, 3 limit 15) t)
      )), '{}'::jsonb)
      from (select distinct category from z where category is not null) k)
  ) into v;
  return v;
end;
$function$;

create or replace function public.stat_firma_okres(p_od date, p_do date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v jsonb;
begin
  if not public.current_user_is_manager() then return null; end if;
  if p_od is null or p_do is null or p_do < p_od then return '[]'::jsonb; end if;

  with z as materialized (
    select o.category,
           coalesce(o.quantity, 0) as q0,
           o.release_date,
           coalesce(o.order_date, (o.created_at at time zone 'Europe/Warsaw')::date) as zam,
           o.order_date,
           (coalesce(o.extra_fields -> 'release_date_szacunkowa' = 'true'::jsonb, false)
            and o.release_date <= date '2026-11-06') as przeniesione
    from public.orders o
    where not (o.source = 'optima_ro' and coalesce(o.source_metadata ->> 'optima_key', '') like 'MR:%')
      and not coalesce(o.extra_fields -> 'cancelled' = 'true'::jsonb, false)
      and not (
        coalesce(o.extra_fields -> 'titan_group' is not null and o.extra_fields -> 'titan_group' <> 'null'::jsonb
                 and o.category is distinct from 'Bastion', false)
        or coalesce(o.linked_order_id is not null and o.category = 'STA'
                    and coalesce(o.system, '') ~* 'DISTING[[:space:]]*PLUS', false)
      )
      and (
        coalesce(o.order_date, (o.created_at at time zone 'Europe/Warsaw')::date) between p_od and p_do
        or o.release_date between p_od and p_do
      )
  ),
  k as (
    select category from z where category is not null
    union
    select c.category from public.complaints c where c.complaint_date between p_od and p_do and c.category is not null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'kategoria', k.category,
           'przyjete', (select count(*) from z where z.category = k.category and z.zam between p_od and p_do),
           'przyjete_szt', (select coalesce(sum(q0), 0) from z where z.category = k.category and z.zam between p_od and p_do),
           'wydane', (select count(*) from z where z.category = k.category and z.release_date between p_od and p_do and not z.przeniesione),
           'wydane_szt', (select coalesce(sum(q0), 0) from z where z.category = k.category and z.release_date between p_od and p_do and not z.przeniesione),
           'wydane_szac', (select count(*) from z where z.category = k.category and z.release_date between p_od and p_do and z.przeniesione),
           'czas_suma', (select coalesce(sum(z.release_date - z.order_date), 0) from z
                         where z.category = k.category and z.release_date between p_od and p_do and not z.przeniesione
                           and z.order_date is not null and z.release_date >= z.order_date),
           'czas_n', (select count(*) from z
                      where z.category = k.category and z.release_date between p_od and p_do and not z.przeniesione
                        and z.order_date is not null and z.release_date >= z.order_date),
           'reklamacje', (select count(*) from public.complaints c
                          where c.category = k.category and c.complaint_date between p_od and p_do
                            and not coalesce(c.extra_fields -> 'cancelled' = 'true'::jsonb, false))
         ) order by k.category), '[]'::jsonb)
  into v
  from k;
  return v;
end;
$function$;

revoke all on function public.stat_firma_okres(date, date) from public, anon;
grant execute on function public.stat_firma_okres(date, date) to authenticated, service_role;
