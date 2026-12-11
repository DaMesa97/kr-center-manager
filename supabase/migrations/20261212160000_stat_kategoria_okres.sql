-- 12.12.2026 — Statystyki kategorii z wyborem okresu (jak „Cała firma”; uwaga właściciela: „kategorie również powinny
-- mieć takie coś — teraz brakuje”).
-- stat_kategoria_okres(p_kategoria, p_od, p_do) → jsonb w kształcie jednej kategorii z stat_zlecenia_podsumowanie
-- (status, bez_daty, realizacja, produkcja, systemy, firmy, dni, modele, kolory) + liczby okresu, ale tylko z okresu
-- (oba dni włącznie):
--   PRZYJĘTE w okresie (data zamówienia; bez order_date: created_at w czasie polskim) → status, top firm, dzień tygodnia,
--                                                                                       modele, kolory, przyjete(_szt);
--   WYDANE w okresie (release_date) → czas realizacji, produkcja w czasie, systemy, wydane(_szt), bez_daty.
-- Wykresy w czasie: 'krok' = 'dzien' dla okresu do 63 dni (p_do - p_od <= 62) (klucz 'YYYY-MM-DD'), dłuższy — 'miesiac' ('YYYY-MM').
-- Reguły jak stat_zlecenia_podsumowanie (wydane / zamknięte RO, przeniesienie z Excela 06.11 pomijane w czasach
-- i produkcji, bez RO bazy MR Profil). Liczby przyjete / wydane bez anulowanych i bez drugich „nóg” par (Disting Plus,
-- Titan) — tak samo jak kafle „Cała firma”, żeby się zgadzały.
-- Uprawnienia: jak inne stat_* — security definer, tylko kierownik (current_user_is_manager()).

create or replace function public.stat_kategoria_okres(p_kategoria text, p_od date, p_do date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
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
           (coalesce(o.extra_fields -> 'titan_group' is not null and o.extra_fields -> 'titan_group' <> 'null'::jsonb
                     and o.category is distinct from 'Bastion', false)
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
    from public.orders o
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

revoke all on function public.stat_kategoria_okres(text, date, date) from public, anon;
grant execute on function public.stat_kategoria_okres(text, date, date) to authenticated, service_role;
