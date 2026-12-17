-- #186 (17.12.2026): noga STA pary Disting Plus pokazywała „brak receptury” (13 zleceń), choć receptura
-- całej pary — ościeżnica, okucia i skrzydło — leży na nodze Disting (D8: części skrzydła z MARKLOWICKIEJ
-- schodzą z etapem STA e3/e4). Noga STA sama nic nie dobiera i nie rezerwuje; status magazynowy ma
-- PRZEPISANY z nogi Disting (z dopiskiem skąd), żeby braki skrzydła było widać też w zakładce STA.
--
-- 1) match_recipes_for_order: noga STA pary Disting Plus → brak dopasowań (żadnych własnych rezerwacji;
--    przeliczenie po recepturze zdejmuje ewentualne stare podwójne rezerwacje).
-- 2) trigger BEFORE na nodze STA: cokolwiek wpisze do stock_status / stock_issues (reserve_stock_for_order,
--    _przelicz_rezerwacje_zlecenia, revalidate_*, ...) — i tak ląduje status nogi Disting.
-- 3) trigger AFTER na nodze Disting: zmiana jej statusu od razu przepisuje się na nogę STA.
-- 4) uzupełnienie wstecz dla istniejących par.

create or replace function public.disting_plus_noga_disting(p_sta_id bigint)
returns bigint
language sql
stable
security definer
set search_path to 'public'
as $$
  select d.id
    from orders s
    join orders d
      on d.category = 'Disting'
     and (d.linked_order_id = s.id or s.linked_order_id = d.id)
     and coalesce(d.extra_fields ->> 'cancelled', '') <> 'true'
   where s.id = p_sta_id
     and s.category = 'STA'
   order by (d.linked_order_id = s.id) desc, d.id desc
   limit 1;
$$;

comment on function public.disting_plus_noga_disting(bigint) is
  '#186: id nogi Disting pary Disting Plus dla nogi STA (null = zwykłe zlecenie STA)';

create or replace function public.disting_plus_issues_nogi_sta(p_disting_id bigint)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select case
           when d.stock_status is null or d.stock_status = 'ok' then null
           else coalesce(case when jsonb_typeof(d.stock_issues) = 'array' then d.stock_issues end, '[]'::jsonb)
                || jsonb_build_array(jsonb_build_object(
                     'type', 'disting_plus_info',
                     'part', 'other',
                     'message', 'Receptura i rezerwacje tej pary Disting Plus są na nodze Disting nr '
                                || coalesce(nullif(trim(d.order_number), ''), d.id::text)))
         end
    from orders d
   where d.id = p_disting_id;
$$;

-- 1) noga STA pary Disting Plus nie dobiera receptur
create or replace function public.match_recipes_for_order(p_order_id bigint)
returns table(recipe_id bigint, part text)
language sql
stable
security definer
set search_path to 'public'
as $$
  with o as materialized (
    select (to_jsonb(orders.*) || jsonb_build_object(
      'side_panel_a_w', substring(coalesce(nullif(orders.side_panel_a, ''), orders.side_panel) from '^[0-9]+'),
      'side_panel_a_h', substring(coalesce(nullif(orders.side_panel_a, ''), orders.side_panel) from '[×xX]([0-9]+)'),
      'side_panel_b_w', substring(orders.side_panel_b from '^[0-9]+'),
      'side_panel_b_h', substring(orders.side_panel_b from '[×xX]([0-9]+)'),
      'top_light_w', substring(orders.top_light from '^[0-9]+'),
      'top_light_h', substring(orders.top_light from '[×xX]([0-9]+)')
    )) as j, orders.category
    from orders
    where orders.id = p_order_id
      -- #186: noga STA pary Disting Plus — receptura jest na nodze Disting
      and not (orders.category = 'STA' and public.disting_plus_noga_disting(orders.id) is not null)
  )
  select m.recipe_id, m.part
  from o, lateral public.recipes_matching(o.category, o.j) m
$$;

-- 2) noga STA: status zawsze z nogi Disting
create or replace function public.disting_plus_status_nogi_sta_before()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_d bigint;
  v_status text;
begin
  if new.category is distinct from 'STA' then
    return new;
  end if;
  v_d := public.disting_plus_noga_disting(new.id);
  if v_d is null then
    return new;
  end if;
  select d.stock_status into v_status from orders d where d.id = v_d;
  new.stock_status := v_status;
  new.stock_issues := public.disting_plus_issues_nogi_sta(v_d);
  return new;
end;
$$;

drop trigger if exists trg_disting_plus_status_nogi_sta on public.orders;
create trigger trg_disting_plus_status_nogi_sta
  before insert or update of stock_status, stock_issues, linked_order_id on public.orders
  for each row
  execute function public.disting_plus_status_nogi_sta_before();

-- 3) noga Disting: zmiana statusu idzie na nogę STA
create or replace function public.disting_plus_status_nogi_sta_after()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.category is distinct from 'Disting' then
    return null;
  end if;
  if new.stock_status is not distinct from old.stock_status
     and new.stock_issues is not distinct from old.stock_issues then
    return null;
  end if;
  update orders s
     set stock_status = new.stock_status,
         stock_issues = public.disting_plus_issues_nogi_sta(new.id)
   where s.category = 'STA'
     and (s.id = new.linked_order_id or s.linked_order_id = new.id)
     and (s.stock_status is distinct from new.stock_status
          or s.stock_issues is distinct from public.disting_plus_issues_nogi_sta(new.id));
  return null;
end;
$$;

drop trigger if exists trg_disting_plus_status_nogi_sta_after on public.orders;
create trigger trg_disting_plus_status_nogi_sta_after
  after update of stock_status, stock_issues on public.orders
  for each row
  execute function public.disting_plus_status_nogi_sta_after();

-- 4) uzupełnienie wstecz: istniejące nogi STA par Disting Plus
do $$
declare
  s record;
begin
  for s in
    select o.id
      from orders o
     where o.category = 'STA'
       and o.release_date is null
       and coalesce(o.extra_fields ->> 'cancelled', '') <> 'true'
       and public.disting_plus_noga_disting(o.id) is not null
  loop
    -- stare własne rezerwacje nogi STA (podwójne z nogą Disting) — przeliczenie po recepturze je zdejmuje
    if exists (select 1 from stock_reservations sr where sr.order_id = s.id and sr.status in ('reserved', 'partially_released')) then
      perform public._przelicz_rezerwacje_zlecenia(s.id, true);
    end if;
    -- status z nogi Disting (trigger BEFORE)
    update orders set stock_status = stock_status where id = s.id;
  end loop;
end
$$;
