-- 12.12: Titan jako osobna kategoria w Statystykach (Tymek: „TITAN się powiela między STA, ST i Bastion”).
-- Zestaw Titan = trzy zlecenia (skrzydło STA, ST, Bastion) z tym samym extra_fields.titan_group (= id zlecenia STA).
-- W statystykach liczony RAZ, w kategorii „Titan”, i NIE pokazywany w STA, ST ani Bastionie:
--  * rekordem zestawu jest zlecenie Bastion (jak dotąd w „Cała firma” i w Firmach — isLinkedSecondary),
--    nogi STA i ST odpadają;
--  * zestaw jest wydany, gdy wydane są wszystkie jego zlecenia — data = najpóźniejsza z nich;
--  * Titan bez grupy (system CORE / GUARD RC2 / GUARD RC3 w STA, ST albo Bastionie) też idzie do „Titan”.
-- Widok public.stat_zlecenia_v = zlecenia „po statystycznemu”; funkcje stat_* czytają z niego zamiast z orders.
-- Produkcja (hala, Pulpit, plan) bez zmian — tam Titan dalej jest w swoich działach.

-- id grupy Titan (extra_fields.titan_group) albo null — jak titanGroupValue w aplikacji (dodatnia liczba całkowita)
create or replace function public.stat_titan_grupa(p_extra jsonb)
returns text
language sql
immutable
parallel safe
-- bez SET search_path: inaczej Postgres nie wkleja funkcji w zapytanie (3 s zamiast ułamka)
as $$
  select case
    when jsonb_typeof(p_extra) = 'object'
     and jsonb_typeof(p_extra -> 'titan_group') in ('number', 'string')
     and btrim(p_extra ->> 'titan_group') ~ '^[0-9]+$'
     and ltrim(btrim(p_extra ->> 'titan_group'), '0') <> ''
    then ltrim(btrim(p_extra ->> 'titan_group'), '0')
  end
$$;

create or replace function public.stat_titan(p_category text, p_extra jsonb, p_system text)
returns boolean
language sql
immutable
parallel safe
-- bez SET search_path: inaczej Postgres nie wkleja funkcji w zapytanie (3 s zamiast ułamka)
as $$
  select coalesce(p_category in ('STA', 'ST', 'Bastion'), false)
     and (public.stat_titan_grupa(p_extra) is not null
          or upper(coalesce(p_system, '')) ~ 'CORE|GUARD RC2|GUARD RC3')
$$;

create or replace function public.stat_kategoria(p_category text, p_extra jsonb, p_system text)
returns text
language sql
immutable
parallel safe
-- bez SET search_path: inaczej Postgres nie wkleja funkcji w zapytanie (3 s zamiast ułamka)
as $$
  select case when public.stat_titan(p_category, p_extra, p_system) then 'Titan' else p_category end
$$;

create or replace view public.stat_zlecenia_v
with (security_invoker = true) as
with zestawy as (
  select public.stat_titan_grupa(z.extra_fields) as grupa,
         bool_and(z.release_date is not null) as komplet,
         max(z.release_date) as ostatnie,
         -- 21.11: jednorazowe dopisanie wydań ST Titana po poprawce synchronizacji Excela (ETAP 4) — 46 zleceń jedną datą
         bool_or(z.category = 'ST' and z.release_date = date '2026-11-21'
                 and coalesce(z.extra_fields -> 'release_date_szacunkowa' = 'true'::jsonb, false)) as hurt
  from public.orders z
  where public.stat_titan_grupa(z.extra_fields) is not null
    and not coalesce(z.extra_fields -> 'cancelled' = 'true'::jsonb, false)
  group by 1
)
select o.id,
       o.order_number,
       public.stat_kategoria(o.category, o.extra_fields, o.system) as category,
       o.category as kategoria_produkcji,
       o.quantity,
       case when t.grupa is not null then case when t.komplet then t.ostatnie end
            else o.release_date end as release_date,
       -- zestaw wydany hurtową datą 21.11: liczy się jako wydany, ale nie do czasów realizacji (jak przeniesienie z 06.11)
       case when t.komplet and t.hurt and t.ostatnie = date '2026-11-21'
            then coalesce(case when jsonb_typeof(o.extra_fields) = 'object' then o.extra_fields end, '{}'::jsonb)
                 || '{"wydanie_hurtowe": true}'::jsonb
            else o.extra_fields end as extra_fields,
       o.source,
       o.source_metadata,
       o.company,
       o.system,
       o.model,
       o.wing_color,
       o.order_date,
       o.created_at,
       o.linked_order_id
from public.orders o
left join zestawy t
  on o.category = 'Bastion' and t.grupa = public.stat_titan_grupa(o.extra_fields)
-- nogi STA i ST zestawu Titan — zestaw liczy się przez zlecenie Bastion
where not (public.stat_titan_grupa(o.extra_fields) is not null and o.category is distinct from 'Bastion');

comment on view public.stat_zlecenia_v is
  'Zlecenia do Statystyk: Titan (trójka STA+ST+Bastion) = jedno zlecenie kategorii Titan (rekord Bastion, wydany gdy wydane wszystkie nogi). 12.12.';

revoke all on public.stat_zlecenia_v from public, anon;
grant select on public.stat_zlecenia_v to authenticated, service_role;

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

            and o.release_date <= date '2026-11-06'
            or coalesce(o.extra_fields -> 'wydanie_hurtowe' = 'true'::jsonb, false)) as szac,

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

                     and o.kategoria_produkcji is distinct from 'Bastion', false)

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

    from public.stat_zlecenia_v o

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

CREATE OR REPLACE FUNCTION public.stat_kategoria_okres(p_kategoria text, p_od date, p_do date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v jsonb;
  v_krok text;
  v_fmt text;
begin
  if not public.current_user_is_manager() then return null; end if;
  if p_kategoria is null or p_od is null or p_do is null or p_do < p_od then return null; end if;
  v_krok := case when p_do - p_od <= 62 then 'dzien' else 'miesiac' end;
  v_fmt := case when v_krok = 'dzien' then 'YYYY-MM-DD' else 'YYYY-MM' end;

  with z as materialized (
    select o.id,
           coalesce(o.quantity, 0) as q0,
           case when coalesce(o.quantity, 0) = 0 then 1 else o.quantity end as q1,
           o.release_date,
           o.release_date is not null as wydane,
           o.release_date between p_od and p_do as wyd_okres,
           coalesce(o.order_date, (o.created_at at time zone 'Europe/Warsaw')::date) between p_od and p_do as przyj_okres,
           coalesce(o.extra_fields -> 'cancelled' = 'true'::jsonb, false) as anul,
           (coalesce(o.extra_fields -> 'release_date_szacunkowa' = 'true'::jsonb, false)
            and o.release_date <= date '2026-11-06'
            or coalesce(o.extra_fields -> 'wydanie_hurtowe' = 'true'::jsonb, false)) as szac,
           coalesce(o.source = 'optima_ro' and (
             (coalesce(o.extra_fields -> 'closed_by' = '"optima_ro"'::jsonb, false) and o.release_date is not null)
             or case jsonb_typeof(o.source_metadata -> 'state')
                  when 'number' then (o.source_metadata ->> 'state')::numeric in (3, 4)
                  when 'string' then case when btrim(o.source_metadata ->> 'state') ~ '^[0-9]+(\.[0-9]+)?$'
                                          then btrim(o.source_metadata ->> 'state')::numeric in (3, 4) else false end
                  else false
                end
           ), false) as optima_zamkniete,
           (coalesce(o.extra_fields -> 'titan_group' is not null and o.extra_fields -> 'titan_group' <> 'null'::jsonb
                     and o.kategoria_produkcji is distinct from 'Bastion', false)
            or coalesce(o.linked_order_id is not null and o.category = 'STA'
                and coalesce(o.system, '') ~* 'DISTING[[:space:]]*PLUS', false)) as noga,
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
    from public.stat_zlecenia_v o
    where o.category = p_kategoria
      and not (o.source = 'optima_ro' and coalesce(o.source_metadata ->> 'optima_key', '') like 'MR:%')
      and (
        coalesce(o.order_date, (o.created_at at time zone 'Europe/Warsaw')::date) between p_od and p_do
        or o.release_date between p_od and p_do
      )
  )
  select jsonb_build_object(
    'od', p_od,
    'do', p_do,
    'krok', v_krok,
    'przyjete', (select count(*) from z where przyj_okres and not anul and not noga),
    'przyjete_szt', (select coalesce(sum(q0), 0) from z where przyj_okres and not anul and not noga),
    'wydane', (select count(*) from z where wyd_okres and not anul and not noga and not szac),
    'wydane_szt', (select coalesce(sum(q0), 0) from z where wyd_okres and not anul and not noga and not szac),
    'status', (
      select jsonb_build_object(
        'zrealizowane', coalesce(sum(q0) filter (where not anul and (wydane or optima_zamkniete)), 0),
        'w_produkcji', coalesce(sum(q0) filter (where not anul and not (wydane or optima_zamkniete)), 0),
        'anulowane', coalesce(sum(q0) filter (where anul), 0))
      from z where przyj_okres),
    'bez_daty', (select count(*) from z where wyd_okres and not anul and szac),
    'realizacja', (
      select coalesce(jsonb_agg(jsonb_build_object('m', r.m, 'suma', r.suma, 'n', r.n, 'min', r.mn, 'max', r.mx) order by r.m), '[]'::jsonb)
      from (select to_char(release_date, v_fmt) as m, sum(dni) as suma, count(*) as n, min(dni) as mn, max(dni) as mx
            from z where wyd_okres and not anul and not szac and ma_date and dni >= 0
            group by 1) r),
    'produkcja', (
      select coalesce(jsonb_agg(jsonb_build_object('m', p.m, 'szt', p.szt) order by p.m), '[]'::jsonb)
      from (select to_char(release_date, v_fmt) as m, sum(q0) as szt
            from z where wyd_okres and not anul and not szac
            group by 1) p),
    'systemy', (
      select coalesce(jsonb_agg(jsonb_build_object('name', s.n, 'value', s.v) order by s.v desc, s.f), '[]'::jsonb)
      from (select system_t as n, sum(q0) as v, min(id) as f
            from z where wyd_okres and not anul and not szac
            group by 1) s),
    'firmy', (
      select coalesce(jsonb_agg(jsonb_build_object('name', f.n, 'value', f.v, 'first', f.f) order by f.f), '[]'::jsonb)
      from (select firma as n, sum(q0) as v, min(id) as f
            from z where przyj_okres and not anul
            group by 1) f),
    'dni', (
      select jsonb_build_array(
        coalesce(sum(q1) filter (where dzien = 0), 0), coalesce(sum(q1) filter (where dzien = 1), 0),
        coalesce(sum(q1) filter (where dzien = 2), 0), coalesce(sum(q1) filter (where dzien = 3), 0),
        coalesce(sum(q1) filter (where dzien = 4), 0), coalesce(sum(q1) filter (where dzien = 5), 0),
        coalesce(sum(q1) filter (where dzien = 6), 0))
      from z where przyj_okres and not anul and ma_date),
    'modele', (
      select coalesce(jsonb_agg(jsonb_build_object('name', t.n, 'value', t.v) order by t.v desc, t.f), '[]'::jsonb)
      from (select model_t as n, sum(q1) as v, min(id) as f
            from z where przyj_okres and not anul
            group by 1 order by 2 desc, 3 limit 15) t),
    'kolory', (
      select coalesce(jsonb_agg(jsonb_build_object('name', t.n, 'value', t.v) order by t.v desc, t.f), '[]'::jsonb)
      from (select kolor_t as n, sum(q1) as v, min(id) as f
            from z where przyj_okres and not anul
            group by 1 order by 2 desc, 3 limit 15) t)
  ) into v;
  return v;
end;
$function$;

CREATE OR REPLACE FUNCTION public.stat_firma_okres(p_od date, p_do date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$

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

            and o.release_date <= date '2026-11-06'
            or coalesce(o.extra_fields -> 'wydanie_hurtowe' = 'true'::jsonb, false)) as przeniesione

    from public.stat_zlecenia_v o

    where not (o.source = 'optima_ro' and coalesce(o.source_metadata ->> 'optima_key', '') like 'MR:%')

      and not coalesce(o.extra_fields -> 'cancelled' = 'true'::jsonb, false)

      and not (

        coalesce(o.extra_fields -> 'titan_group' is not null and o.extra_fields -> 'titan_group' <> 'null'::jsonb

                 and o.kategoria_produkcji is distinct from 'Bastion', false)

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

    select public.stat_kategoria(c.category, c.extra_fields, c.system) from public.complaints c
    where c.complaint_date between p_od and p_do and c.category is not null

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

                          where public.stat_kategoria(c.category, c.extra_fields, c.system) = k.category and c.complaint_date between p_od and p_do

                            and not coalesce(c.extra_fields -> 'cancelled' = 'true'::jsonb, false))

         ) order by k.category), '[]'::jsonb)

  into v

  from k;

  return v;

end;

$function$;

CREATE OR REPLACE FUNCTION public.stat_zew_miesiace(p_category text, p_months integer DEFAULT 13)
 RETURNS TABLE(miesiac date, wymiar text, wartosc text, zlecenia bigint, szt bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.current_user_is_manager() then return; end if;
  return query
    with o as (
      select date_trunc('month', ord.order_date)::date as mies,
             nullif(trim(ord.system), '') as sys, nullif(trim(ord.model), '') as mod, nullif(trim(ord.wing_color), '') as kol,
             greatest(coalesce(ord.quantity, 1), 1) as q
      from public.stat_zlecenia_v ord
      where ord.category = p_category
        and ord.order_date >= (date_trunc('month', now()) - make_interval(months => greatest(coalesce(p_months, 13), 1) - 1))::date
        and coalesce(ord.extra_fields->>'cancelled', '') <> 'true'
    )
    select o.mies, 'system'::text, coalesce(o.sys, '(brak)'), count(*)::bigint, sum(o.q)::bigint from o group by 1, 3
    union all
    select o.mies, 'model'::text, coalesce(o.mod, '(brak)'), count(*)::bigint, sum(o.q)::bigint from o group by 1, 3
    union all
    select o.mies, 'kolor'::text, coalesce(o.kol, '(brak)'), count(*)::bigint, sum(o.q)::bigint from o group by 1, 3;
end;
$function$;

CREATE OR REPLACE FUNCTION public.stat_zew_braki(p_category text, p_days integer DEFAULT 90)
 RETURNS TABLE(component_id bigint, kod text, nazwa text, kategoria text, zlecenia bigint, wydania bigint, brak_szt numeric, pierwsze date, ostatnie date, sr_realizacja numeric, sr_realizacja_kat numeric, stan numeric, rezerwacje numeric, dostepne numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_od timestamptz := now() - make_interval(days => greatest(coalesce(p_days, 90), 1));
  -- testy 27.11 (runda 3): tylko prawdziwe daty wydania i poprawna kolejność dat
  v_kat numeric := (
    select round(avg(o.release_date - o.order_date), 1) from public.stat_zlecenia_v o
    where o.category = p_category and o.release_date is not null and o.order_date >= v_od::date
      and o.release_date >= o.order_date
      and coalesce(o.extra_fields->>'release_date_szacunkowa', '') <> 'true'
      and coalesce(o.extra_fields->>'wydanie_hurtowe', '') <> 'true'
      and coalesce(o.extra_fields->>'cancelled', '') <> 'true');
begin
  if not public.current_user_is_manager() then return; end if;
  return query
    with w as (
      select m.component_id, m.order_id, m.created_at,
             (regexp_match(coalesce(m.notes, ''), '\[WYMUSZONE brak ([0-9]+(?:[.,][0-9]+)?)\]'))[1] as brak_txt,
             case when o.release_date >= o.order_date
                   and coalesce(o.extra_fields->>'release_date_szacunkowa', '') <> 'true'
                  then o.release_date - o.order_date end as dni
      from public.warehouse_movements m
      join public.orders o on o.id = m.order_id
      where m.movement_type = 'WZ' and m.notes ilike '%WYMUSZONE%' and m.created_at >= v_od
        and public.stat_kategoria(o.category, o.extra_fields, o.system) = p_category
    )
    select w.component_id, c.code, c.name, c.category,
           count(distinct w.order_id)::bigint, count(*)::bigint,
           sum(replace(coalesce(w.brak_txt, '0'), ',', '.')::numeric),
           min(w.created_at)::date, max(w.created_at)::date,
           round(avg(w.dni), 1), v_kat,
           s.stan, s.rez, s.dost
    from w
    join public.warehouse_components c on c.id = w.component_id
    left join lateral (
      select sum(v.quantity) as stan, sum(v.reserved_quantity) as rez, sum(v.available_quantity) as dost
      from public.v_stock_levels v where v.component_id = w.component_id
    ) s on true
    group by w.component_id, c.code, c.name, c.category, s.stan, s.rez, s.dost;
end;
$function$;

CREATE OR REPLACE FUNCTION public.stat_zlecenia_firm(p_nazwy text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.current_user_is_manager() then return null; end if;
  if p_nazwy is null or cardinality(p_nazwy) = 0 then return '[]'::jsonb; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', o.id, 'category', o.category, 'order_number', o.order_number, 'company', o.company,
             'model', o.model, 'system', o.system, 'wing_color', o.wing_color, 'quantity', o.quantity,
             'order_date', o.order_date, 'release_date', o.release_date, 'created_at', o.created_at,
             'source', o.source, 'linked_order_id', o.linked_order_id,
             -- tylko klucze czytane przez kartę firmy (anulowanie, data szacunkowa, trójka Titan)
             'extra_fields', case when jsonb_typeof(o.extra_fields) = 'object' then jsonb_strip_nulls(jsonb_build_object(
                 'cancelled', o.extra_fields -> 'cancelled',
                 'release_date_szacunkowa', o.extra_fields -> 'release_date_szacunkowa',
                 'titan_group', o.extra_fields -> 'titan_group')) end
           ) order by o.id), '[]'::jsonb)
    from public.stat_zlecenia_v o
    where public.stat_js_trim(o.company) = any(p_nazwy)
      and not (o.source = 'optima_ro' and coalesce(o.source_metadata ->> 'optima_key', '') like 'MR:%')
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.konfigurator_udzial(p_months integer DEFAULT 12)
 RETURNS TABLE(r_month date, r_category text, r_total integer, r_konfigurator integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    date_trunc('month', o.order_date)::date as r_month,
    o.category as r_category,
    count(*)::integer as r_total,
    count(*) filter (where o.source = 'bot')::integer as r_konfigurator
  from public.stat_zlecenia_v o
  where public.current_user_is_manager()
    and o.order_date >= (date_trunc('month', now()) - make_interval(months => greatest(coalesce(p_months, 12), 1) - 1))::date
    and coalesce(o.extra_fields->>'cancelled', '') <> 'true'
  group by 1, 2
  order by 1, 2;
$function$;

revoke all on function public.stat_titan_grupa(jsonb) from public, anon;
revoke all on function public.stat_titan(text, jsonb, text) from public, anon;
revoke all on function public.stat_kategoria(text, jsonb, text) from public, anon;
grant execute on function public.stat_titan_grupa(jsonb) to authenticated, service_role;
grant execute on function public.stat_titan(text, jsonb, text) to authenticated, service_role;
grant execute on function public.stat_kategoria(text, jsonb, text) to authenticated, service_role;
