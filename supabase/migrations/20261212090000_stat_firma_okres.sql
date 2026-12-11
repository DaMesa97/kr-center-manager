-- 12.12.2026 — audyt UX etap 6 (makieta Statystyki): zakładka „Cała firma” z jednym okresem.
-- stat_firma_okres(p_od, p_do) → jsonb: per kategoria liczby w okresie (oba dni włącznie):
--   przyjete / przyjete_szt — zlecenia z datą zamówienia w okresie (bez order_date: created_at w czasie polskim),
--   wydane / wydane_szt     — zlecenia z datą wydania w okresie,
--   wydane_szac             — wydania z dnia masowego przeniesienia z Excela (06.11: ~4200 zleceń z jedną datą
--                             „szacunkową”) — data nieprawdziwa, pokazywane osobno, nie liczone w wydanych ani czasie;
--                             dzień masowy = co najmniej 300 dat szacunkowych jednego dnia. Codzienna synchronizacja
--                             Excela (release_date_szacunkowa = dzień synchronizacji, 30–40 dziennie) to prawdziwe
--                             wydania Bastionu / ST / Distingu — liczone normalnie,
--   czas_suma / czas_n      — dni od zamówienia do wydania (wydane w okresie, z order_date, bez ujemnych),
--   reklamacje              — reklamacje z complaint_date w okresie (bez anulowanych).
-- Wykluczenia jak stat_zlecenia_podsumowanie (D47): anulowane, RO bazy MR Profil, nogi rekordów łączonych
-- (Titan poza Bastionem, skrzydło STA pary Disting Plus) — zlecenie logiczne liczy się raz.
-- „Po terminie” liczy aplikacja (reguły terminów + kalendarz dni roboczych) — to stan na teraz, nie okres.
-- Uprawnienia: jak inne stat_* — security definer, tylko kierownik (current_user_is_manager()).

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

  with masowe as materialized (
    select o.release_date as dzien
    from public.orders o
    where o.release_date between p_od and p_do
      and coalesce(o.extra_fields -> 'release_date_szacunkowa' = 'true'::jsonb, false)
    group by o.release_date
    having count(*) >= 300
  ),
  z as materialized (
    select o.category,
           coalesce(o.quantity, 0) as q0,
           o.release_date,
           coalesce(o.order_date, (o.created_at at time zone 'Europe/Warsaw')::date) as zam,
           o.order_date,
           (coalesce(o.extra_fields -> 'release_date_szacunkowa' = 'true'::jsonb, false)
            and o.release_date in (select dzien from masowe)) as przeniesione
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
