-- 18.12 (Tymek): ostrzeżenie „Brak receptury” dla naświetla / dostawki A / dostawki B.
-- Zlecenie STA z naświetlem (lub dostawką A/B), dla którego żadna AKTYWNA receptura tej części nie pasuje
-- (np. kolor SONOMA, rozmiar 90N/Titan, wymiar poza przedziałami) dostaje missing_recipe jak brak skrzydła/ościeżnicy.
-- Działa tylko, gdy dana część ma w STA choć jedną aktywną recepturę (przed włączeniem receptur — cisza).
-- Nogi STA par DISTING PLUS pominięte (receptury są na nodze Disting).
-- Wpięte w: _przelicz_rezerwacje_zlecenia, reserve_stock_for_order, preview_order_stock (podmiana jednej linii).
-- Nie zmienia stanów ani rezerwacji; statusy zleceń zmienią się przy najbliższym przeliczeniu.

create or replace function public._naswietle_pola(p_j jsonb)
returns jsonb
language sql
immutable
as $$
  with v as (
    select
      (case when coalesce(p_j->>'top_light_w', '') ~ '^\s*[0-9]+([.,][0-9]+)?\s*$'
            then replace(trim(p_j->>'top_light_w'), ',', '.')::numeric else 0 end) as tlw,
      (case when coalesce(p_j->>'top_light_h', '') ~ '^\s*[0-9]+([.,][0-9]+)?\s*$'
            then replace(trim(p_j->>'top_light_h'), ',', '.')::numeric else 0 end) as tlh,
      (case when coalesce(p_j->>'side_panel_a_w', '') ~ '^\s*[0-9]+([.,][0-9]+)?\s*$'
            then replace(trim(p_j->>'side_panel_a_w'), ',', '.')::numeric else 0 end) as aw,
      (case when coalesce(p_j->>'side_panel_a_h', '') ~ '^\s*[0-9]+([.,][0-9]+)?\s*$'
            then replace(trim(p_j->>'side_panel_a_h'), ',', '.')::numeric else 0 end) as ah,
      (case when coalesce(p_j->>'side_panel_b_w', '') ~ '^\s*[0-9]+([.,][0-9]+)?\s*$'
            then replace(trim(p_j->>'side_panel_b_w'), ',', '.')::numeric else 0 end) as bw,
      (case when coalesce(p_j->>'side_panel_b_h', '') ~ '^\s*[0-9]+([.,][0-9]+)?\s*$'
            then replace(trim(p_j->>'side_panel_b_h'), ',', '.')::numeric else 0 end) as bh
  ),
  e as (
    select (tlw > 0 and tlh > 0) as n,
           (aw > 0 and greatest(ah, bh) > 0) as a,
           (bw > 0 and greatest(ah, bh) > 0) as b
    from v
  )
  select jsonb_build_object(
    'ma_naswietle', case when n then 'TAK' else 'NIE' end,
    'liczba_dostawek', ((case when a then 1 else 0 end) + (case when b then 1 else 0 end))::text,
    'naswietle_lub_dostawka', case when n or a or b then 'TAK' else 'NIE' end,
    'ma_dostawke_a', case when a then 'TAK' else 'NIE' end,
    'ma_dostawke_b', case when b then 'TAK' else 'NIE' end)
  from e
$$;

-- części naświetla/dostawek, których receptura jest wymagana dla danego zlecenia (json jak w recipes_matching)
create or replace function public._naswietle_oczekiwane(p_category text, p_j jsonb)
returns text[]
language sql
stable
security definer
set search_path to 'public'
as $$
  with f as (select public._naswietle_pola(p_j) as x)
  select coalesce(array_agg(t.part order by t.part), array[]::text[])
  from f, (values ('naswietle', 'ma_naswietle'), ('dostawka', 'ma_dostawke_a'), ('dostawka_b', 'ma_dostawke_b')) as t(part, flaga)
  where p_category = 'STA'
    and f.x->>t.flaga = 'TAK'
    and exists (select 1 from warehouse_recipes r where r.is_active and r.category = p_category and r.part = t.part)
$$;

create or replace function public._naswietle_oczekiwane_zlecenia(p_order_id bigint)
returns text[]
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce((
    select public._naswietle_oczekiwane(o.category, jsonb_build_object(
      'side_panel_a_w', substring(coalesce(nullif(o.side_panel_a, ''), o.side_panel) from '^[0-9]+'),
      'side_panel_a_h', substring(coalesce(nullif(o.side_panel_a, ''), o.side_panel) from '[×xX]([0-9]+)'),
      'side_panel_b_w', substring(o.side_panel_b from '^[0-9]+'),
      'side_panel_b_h', substring(o.side_panel_b from '[×xX]([0-9]+)'),
      'top_light_w', substring(o.top_light from '^[0-9]+'),
      'top_light_h', substring(o.top_light from '[×xX]([0-9]+)')))
    from orders o
    where o.id = p_order_id
      and not (o.category = 'STA' and public.disting_plus_noga_disting(o.id) is not null)
  ), array[]::text[])
$$;

-- wpięcie w trzy funkcje (podmiana jednej linii; błąd, jeśli linii nie ma)
do $$
declare
  v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public._przelicz_rezerwacje_zlecenia(bigint,boolean)'::regprocedure);
  v_new := replace(v_def,
    'v_expected_parts := public.expected_parts_for_category(v_order.category);',
    'v_expected_parts := public.expected_parts_for_category(v_order.category) || public._naswietle_oczekiwane_zlecenia(p_order_id);');
  if v_new = v_def then raise exception '_przelicz_rezerwacje_zlecenia: brak linii do podmiany'; end if;
  execute v_new;

  v_def := pg_get_functiondef('public.reserve_stock_for_order(bigint)'::regprocedure);
  v_new := replace(v_def,
    'v_expected_parts := public.expected_parts_for_category(v_order.category);',
    'v_expected_parts := public.expected_parts_for_category(v_order.category) || public._naswietle_oczekiwane_zlecenia(p_order_id);');
  if v_new = v_def then raise exception 'reserve_stock_for_order: brak linii do podmiany'; end if;
  execute v_new;

  v_def := pg_get_functiondef('public.preview_order_stock(jsonb)'::regprocedure);
  v_new := replace(v_def,
    '  -- 27.11: wspólne dopasowanie z rezerwacjami (recipes_matching)',
    '  -- 18.12: naświetle / dostawki STA — wymagana receptura, gdy element jest w zleceniu
  v_expected_parts := v_expected_parts || public._naswietle_oczekiwane(v_category, v_p);

  -- 27.11: wspólne dopasowanie z rezerwacjami (recipes_matching)');
  if v_new = v_def then raise exception 'preview_order_stock: brak linii do podmiany'; end if;
  execute v_new;
end $$;
