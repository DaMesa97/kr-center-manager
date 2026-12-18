-- 20.12.2026 (#64): zlecenia ST z Excela nie dostają receptury skrzydła ani ościeżnicy.
--
-- Przyczyna 1 — szerokość. Arkusz ST trzyma liczbę („80” / „90” / „100”), a receptury skrzydła i ościeżnicy,
-- słownik „rozmiar” ST i dimension_map mają kody: ST68 TERMO „80N” / „90E” / „100E”, ST55 „80 ST55” / „90 ST55”,
-- ST55E „80 ST55E” / „90 ST55E”. recipes_matching porównuje 1:1, więc „90” ≠ „90E”.
-- Dotyczy też zleceń z bota ST55/ST55E (zawsze „80” / „90”); bot ST68 TERMO wpisuje kod z literą i działa.
--
-- Przyczyna 2 — kolor ościeżnicy. Zlecenia ST z Excela mają puste frame_color (arkusz ST nie ma tej kolumny),
-- a receptury ościeżnicy ST wymagają frame_color. W zleceniach ST z bota frame_color = wing_color w 100% (208/208),
-- a ST nie ma osobnego słownika „kolor_oscieznicy” — kolor ościeżnicy = kolor skrzydła.
--
-- Poprawka: tylko dopasowanie (recipes_matching), bez zmian danych zleceń. Dla kategorii ST przed porównaniem:
--   * width: ST68 TERMO 80→80N, 90→90E, 100→100E (decyzja Tymka 17.12: „80 to 80N, 90 i 100 to E”);
--            ST55 / ST55E: 80/90 → „80 ST55” / „90 ST55E” itd. (system jest osobnym kryterium receptury, kod jednoznaczny);
--            inne systemy (CORE, GUARD — Titan) i wartości już z literą — bez zmian;
--   * frame_color: puste → wing_color.
-- recipes_matching to jedyne miejsce porównania kryteriów: wołają je match_recipes_for_order (rezerwacje,
-- _przelicz_rezerwacje_zlecenia, reserve_stock_for_order, consume_stock_for_order__impl, revalidate_orders_for_component)
-- i preview_order_stock (formularz) — obie drogi dostają poprawkę.
--
-- Na końcu przeliczenie rezerwacji otwartych zleceń ST tylko dla etapów niezrobionych (D15). Wgrane 18.12 po spisie #23.

-- ---------------------------------------------------------------------------
-- Szerokość zlecenia ST → kod szerokości z receptur / słownika
-- ---------------------------------------------------------------------------
create or replace function public._st_szerokosc_receptury(p_system text, p_width text)
returns text
language sql
immutable
set search_path to 'public'
as $function$
  select case
    when coalesce(p_width, '') !~ '^\s*[0-9]+\s*$' then p_width
    when public._recipe_norm(p_system) = 'ST68 TERMO' then
      case trim(p_width) when '80' then '80N' when '90' then '90E' when '100' then '100E' else p_width end
    when public._recipe_norm(p_system) in ('ST55', 'ST55E') and trim(p_width) in ('80', '90') then
      trim(p_width) || ' ' || public._recipe_norm(p_system)
    else p_width
  end
$function$;

comment on function public._st_szerokosc_receptury(text, text) is
  'ST: szerokość z Excela (80/90/100) → kod receptur wg systemu (80N/90E/100E, „80 ST55”, „90 ST55E”…). #64';

-- ---------------------------------------------------------------------------
-- recipes_matching — normalizacja ST przed porównaniem kryteriów
-- ---------------------------------------------------------------------------
create or replace function public.recipes_matching(p_category text, p_j jsonb)
 returns table(recipe_id bigint, part text)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with jj as materialized (
    -- 20.12 (#64): ST z Excela — szerokość bez litery i puste frame_color
    select case when p_category = 'ST' then
             p_j || jsonb_build_object(
               'width', public._st_szerokosc_receptury(p_j ->> 'system', p_j ->> 'width'),
               'frame_color', coalesce(nullif(trim(p_j ->> 'frame_color'), ''), p_j ->> 'wing_color'))
           else p_j end as j
  ),
  cand as (
    select
      r.id,
      r.part,
      (select count(*) from warehouse_recipe_criteria c where c.recipe_id = r.id) as crit_count,
      coalesce((select array_agg(distinct c.field) from warehouse_recipe_criteria c where c.recipe_id = r.id), '{}'::text[]) as fields
    from warehouse_recipes r, jj
    where r.is_active
      and r.category = p_category
      and exists (select 1 from warehouse_recipe_components rc where rc.recipe_id = r.id)
      and not exists (
        select 1
        from warehouse_recipe_criteria c
        where c.recipe_id = r.id
          and not exists (
            select 1 from unnest(c.allowed_values) v
            where public._recipe_norm(jj.j ->> c.field) = public._recipe_norm(v)
               or (
                 trim(v) ~ '^[0-9]+\s*-\s*[0-9]+$'
                 and coalesce(jj.j ->> c.field, '') ~ '^[0-9]+$'
                 and (jj.j ->> c.field)::numeric
                     between split_part(replace(trim(v), ' ', ''), '-', 1)::numeric
                         and split_part(replace(trim(v), ' ', ''), '-', 2)::numeric
               )
          )
      )
  )
  select c.id, c.part
  from cand c
  where not exists (
    select 1
    from cand d
    where d.part = c.part
      and d.id <> c.id
      and (d.crit_count > c.crit_count or (d.crit_count = c.crit_count and d.id > c.id))
      and (c.part <> 'other' or c.fields <@ d.fields or d.fields <@ c.fields)
  )
  order by c.part, c.id
$function$;

-- ---------------------------------------------------------------------------
-- Przeliczenie rezerwacji otwartych zleceń ST — z ZAMROŻONYMI etapami zrobionymi
-- ---------------------------------------------------------------------------
-- 18.12 (po spisie #23): próba na sucho z rebuild_reservations_for_category dała 9 zleceń ze skrzydłem
-- na etapie CNC, który w 8 z nich był już zrobiony — skrzydło fizycznie zeszło przed spisem, a wisząca
-- rezerwacja mogłaby je zdjąć ze stanu drugi raz. Dlatego każde otwarte zlecenie ST przeliczamy jak D15
-- (przelicz_niezrobione_etapy__impl): rezerwacje tylko dla etapów jeszcze niezrobionych; ilości na
-- magazynach bez zmian.
do $$
declare
  o record;
  v_n int := 0;
  v_failed text[] := array[]::text[];
begin
  for o in
    select id, order_number from public.orders
    where category = 'ST' and release_date is null
      and coalesce((extra_fields->>'cancelled')::boolean, false) = false
    order by id
  loop
    begin
      perform public.przelicz_niezrobione_etapy__impl(o.id);
      v_n := v_n + 1;
    exception when others then
      v_failed := array_append(v_failed, o.order_number || ': ' || sqlerrm);
    end;
  end loop;
  raise notice 'ST #64: przeliczono % zleceń (etapy zrobione zamrożone), błędy: %', v_n, v_failed;
end;
$$;
