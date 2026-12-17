-- 17.12 (#176, Paweł Popek): „7312 uszczelka pobierana na Bukowej nie marklowickiej”.
-- Magazyn pobrania komponentu z receptury ustala resolve_warehouse_for_part(kategoria, system, część)
-- z warehouse_assignment — dla Disting / ST okucia i inne idą z Bukowej, a materiały eksploatacyjne
-- (uszczelki, wkręty, kartony, blokady, zaczepy) leżą fizycznie na Marklowickiej.
--
-- Nowe: warehouse_components.pull_warehouse_id — magazyn pobrania ustawiony na komponencie.
--   null = jak dotąd, wg przypisania części (warehouse_assignment).
-- Magazyn komponentu = coalesce(c.pull_warehouse_id, magazyn części) w czterech miejscach, gdzie z receptury
-- powstaje rezerwacja, podgląd albo zdjęcie ze stanu:
--   preview_order_stock, reserve_stock_for_order, _przelicz_rezerwacje_zlecenia, consume_stock_for_order__impl.
-- Reszta (wydania etapów, release_remaining, zwroty, MM, revalidate) bierze magazyn z rezerwacji — bez zmian.
--
-- Część bez przypisania magazynu: jeśli WSZYSTKIE komponenty receptury mają magazyn pobrania,
-- receptura jest liczona normalnie; w przeciwnym razie jak dotąd (ten sam komunikat / wyjątek),
-- a komponenty z ustawionym magazynem i tak są liczone.
-- Przy pustej kolumnie działanie identyczne jak przed zmianą (sprawdzone testem z ROLLBACK).

alter table public.warehouse_components
  add column if not exists pull_warehouse_id bigint null references public.warehouses(id);

comment on column public.warehouse_components.pull_warehouse_id is
  'Magazyn pobrania komponentu z receptury (rezerwacja / WZ). null = wg przypisania części (warehouse_assignment). #176';

-- ---------------------------------------------------------------------------
-- preview_order_stock
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.preview_order_stock(p_payload jsonb)
 RETURNS TABLE(r_part text, r_component_id bigint, r_component_name text, r_component_code text, r_required numeric, r_available numeric, r_shortage numeric, r_incoming_qty numeric, r_earliest_eta date, r_status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_p jsonb;
  v_category text := p_payload ->> 'category';
  v_system text := p_payload ->> 'system';
  v_qty numeric := coalesce(nullif(p_payload ->> 'quantity', '')::numeric, 1);
  v_match record;
  v_rec_comp record;
  v_wh_id bigint;
  v_comp_wh bigint;
  v_stock record;
  v_incoming record;
  v_available numeric;
  v_any_recipe boolean := false;
  v_matched_parts text[] := array[]::text[];
  v_expected_parts text[];
  v_missing_part text;
begin
  if coalesce(trim(v_category), '') = '' then
    return;
  end if;
  v_expected_parts := public.expected_parts_for_category(v_category);

  -- pochodne pola wymiarowe (jak w match_recipes_for_order) + fallback
  -- na surowe pola formularza przy tworzeniu zamówienia
  v_p := p_payload || jsonb_build_object(
    'side_panel_a_w', coalesce(nullif(p_payload->>'side_panel_a_w_mm',''),
      substring(coalesce(nullif(p_payload->>'side_panel_a',''), p_payload->>'side_panel') from '^[0-9]+')),
    'side_panel_a_h', coalesce(nullif(p_payload->>'side_panel_h_mm',''),
      substring(coalesce(nullif(p_payload->>'side_panel_a',''), p_payload->>'side_panel') from '[×xX]([0-9]+)')),
    'side_panel_b_w', coalesce(nullif(p_payload->>'side_panel_b_w_mm',''),
      substring(p_payload->>'side_panel_b' from '^[0-9]+')),
    'side_panel_b_h', coalesce(nullif(p_payload->>'side_panel_h_mm',''),
      substring(p_payload->>'side_panel_b' from '[×xX]([0-9]+)')),
    'top_light_w', coalesce(nullif(p_payload->>'top_light_w_mm',''),
      substring(p_payload->>'top_light' from '^[0-9]+')),
    'top_light_h', coalesce(nullif(p_payload->>'top_light_h_mm',''),
      substring(p_payload->>'top_light' from '[×xX]([0-9]+)'))
  );

  -- 27.11: wspólne dopasowanie z rezerwacjami (recipes_matching) — w sekcji INNE kilka receptur naraz
  for v_match in
    select m.recipe_id, m.part from public.recipes_matching(v_category, v_p) m
  loop
    v_any_recipe := true;
    v_matched_parts := array_append(v_matched_parts, v_match.part);

    v_wh_id := resolve_warehouse_for_part(v_category, v_system, v_match.part);

    for v_rec_comp in
      select rc.component_id as comp_id, rc.quantity as per_unit,
             c.name, c.code as comp_code, c.pull_warehouse_id as pull_wh
      from warehouse_recipe_components rc
      join warehouse_components c on c.id = rc.component_id
      where rc.recipe_id = v_match.recipe_id
    loop
      -- 17.12 (#176): magazyn pobrania z komponentu, inaczej wg części
      v_comp_wh := coalesce(v_rec_comp.pull_wh, v_wh_id);

      r_part := v_match.part;
      r_component_id := v_rec_comp.comp_id;
      r_component_name := v_rec_comp.name;
      r_component_code := v_rec_comp.comp_code;
      r_required := v_rec_comp.per_unit * v_qty;

      if v_comp_wh is null then
        r_available := null;
        r_shortage := 0;
        r_incoming_qty := 0;
        r_earliest_eta := null;
        r_status := 'no_warehouse';
        return next;
        continue;
      end if;

      select ws.quantity, ws.reserved_quantity into v_stock
      from warehouse_stock ws
      where ws.warehouse_id = v_comp_wh and ws.component_id = v_rec_comp.comp_id;

      v_available := coalesce(v_stock.quantity, 0) - coalesce(v_stock.reserved_quantity, 0);

      select i.r_incoming_qty, i.r_earliest_eta into v_incoming
      from get_incoming_stock_per_component() i
      where i.r_component_id = v_rec_comp.comp_id;

      r_available := v_available;
      r_shortage := least(r_required, greatest(0, r_required - v_available));
      r_incoming_qty := coalesce(v_incoming.r_incoming_qty, 0);
      r_earliest_eta := v_incoming.r_earliest_eta;
      r_status := case when r_shortage > 0 then 'insufficient' else 'ok' end;
      return next;
    end loop;
  end loop;

  foreach v_missing_part in array v_expected_parts loop
    if not (v_missing_part = any(v_matched_parts)) then
      r_part := v_missing_part;
      r_component_id := null;
      r_component_name := null;
      r_component_code := null;
      r_required := 0;
      r_available := null;
      r_shortage := 0;
      r_incoming_qty := 0;
      r_earliest_eta := null;
      r_status := 'missing_recipe';
      return next;
    end if;
  end loop;

  if not v_any_recipe then
    r_part := null;
    r_component_id := null;
    r_component_name := null;
    r_component_code := null;
    r_required := 0;
    r_available := null;
    r_shortage := 0;
    r_incoming_qty := 0;
    r_earliest_eta := null;
    r_status := 'no_recipe';
    return next;
  end if;

  return;
end;
$function$;

-- ---------------------------------------------------------------------------
-- reserve_stock_for_order
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reserve_stock_for_order(p_order_id bigint)
 RETURNS TABLE(r_component_id bigint, r_component_name text, r_component_code text, r_quantity_reserved numeric, r_warehouse_code text, r_part text, r_stage_key text, r_available_after numeric, r_incoming_qty numeric, r_earliest_eta date, r_insufficient boolean, r_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_order record;
  v_match record;
  v_rec_comp record;
  v_wh_id bigint;
  v_wh_code text;
  v_comp_wh bigint;
  v_comp_wh_code text;
  v_total numeric;
  v_stock record;
  v_available_after numeric;
  v_any_recipe boolean := false;
  v_matched_parts text[] := array[]::text[];
  v_expected_parts text[];
  v_missing_part text;
  v_issues jsonb := '[]'::jsonb;
  v_final_status text;
  v_incoming record;
  v_stage_na boolean;
begin
  -- tylko kierownik / service_role (testy 27.11 (runda 3), uprawnienia)
  if not (coalesce(auth.role(), '') = 'service_role' or session_user = 'postgres'
          or public.current_user_is_manager()) then
    raise exception 'Brak uprawnień — rezerwacje zleceń zakłada kierownik.' using errcode = '42501';
  end if;

  select o.id, o.category, o.system, o.quantity, o.order_number, o.production_stages
  into v_order
  from orders o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Zamówienie % nie istnieje', p_order_id;
  end if;
  -- zlecenie wydane: nowych rezerwacji nikt by nie zdjął (testy 27.11 (runda 6), wydane)
  if exists (select 1 from orders o where o.id = p_order_id and o.release_date is not null) then
    return;
  end if;
  -- zlecenie anulowane: nic nie rezerwujemy (testy 27.11, runda 3)
  if exists (select 1 from orders o where o.id = p_order_id and o.extra_fields->>'cancelled' = 'true') then
    return;
  end if;
  v_expected_parts := public.expected_parts_for_category(v_order.category);

  if exists (select 1 from stock_reservations sr where sr.order_id = p_order_id and sr.status <> 'cancelled') then
    r_component_id := null; r_component_name := 'Zamówienie ma już rezerwacje — pominięto'; r_component_code := '';
    r_quantity_reserved := 0; r_warehouse_code := ''; r_part := ''; r_stage_key := null; r_available_after := 0;
    r_incoming_qty := 0; r_earliest_eta := null; r_insufficient := false; r_status := 'already_reserved';
    return next;
    return;
  end if;

  update stock_reservations sr
  set cancel_reason = 'superseded', updated_at = now()
  where sr.order_id = p_order_id and sr.status = 'cancelled'
    -- świeże rezerwacje zastępują też stare anulowania zlecenia (testy 27.11, runda 3)
    and (sr.cancel_reason in ('stage_na', 'order_cancelled') or sr.cancel_reason is null);

  for v_match in
    select m.recipe_id, m.part from match_recipes_for_order(p_order_id) m
  loop
    v_any_recipe := true;
    v_matched_parts := array_append(v_matched_parts, v_match.part);

    v_wh_id := resolve_warehouse_for_part(v_order.category, v_order.system, v_match.part);
    if v_wh_id is null then
      -- 17.12 (#176): brak przypisania części — komunikat, chyba że wszystkie komponenty mają magazyn pobrania
      if not exists (select 1 from warehouse_recipe_components rc join warehouse_components c on c.id = rc.component_id
                     where rc.recipe_id = v_match.recipe_id and c.pull_warehouse_id is not null)
         or exists (select 1 from warehouse_recipe_components rc join warehouse_components c on c.id = rc.component_id
                    where rc.recipe_id = v_match.recipe_id and c.pull_warehouse_id is null) then
        v_issues := v_issues || jsonb_build_object(
          'type', 'missing_warehouse', 'part', v_match.part,
          'message', 'Brak przypisania magazynu dla części: ' || v_match.part
            || ' (kategoria ' || v_order.category || ', system ' || coalesce(v_order.system, '—') || ')');
      end if;
      if not exists (select 1 from warehouse_recipe_components rc join warehouse_components c on c.id = rc.component_id
                     where rc.recipe_id = v_match.recipe_id and c.pull_warehouse_id is not null) then
        continue;
      end if;
    end if;
    select w.code into v_wh_code from warehouses w where w.id = v_wh_id;

    for v_rec_comp in
      select rc.component_id as comp_id, rc.quantity as per_unit, rc.stage_key,
             c.name, c.code as comp_code, c.is_active, c.pull_warehouse_id as pull_wh
      from warehouse_recipe_components rc
      join warehouse_components c on c.id = rc.component_id
      where rc.recipe_id = v_match.recipe_id
    loop
      -- 17.12 (#176): magazyn pobrania z komponentu, inaczej wg części
      v_comp_wh := coalesce(v_rec_comp.pull_wh, v_wh_id);
      if v_comp_wh is null then
        continue;
      end if;
      if v_comp_wh is not distinct from v_wh_id then
        v_comp_wh_code := v_wh_code;
      else
        select w.code into v_comp_wh_code from warehouses w where w.id = v_comp_wh;
      end if;

      if not v_rec_comp.is_active then
        v_issues := v_issues || jsonb_build_object(
          'type', 'inactive_component', 'part', v_match.part,
          'component_code', v_rec_comp.comp_code, 'component_name', v_rec_comp.name,
          'message', 'Receptura (' || v_match.part || ') używa komponentu usuniętego z kartoteki: ' || v_rec_comp.name);
        continue;
      end if;

      v_total := v_rec_comp.per_unit * coalesce(v_order.quantity, 1);
      if v_total <= 0 then
        continue;
      end if;

      v_stage_na := v_rec_comp.stage_key is not null
        and upper(coalesce(v_order.production_stages->>v_rec_comp.stage_key, '')) = '#ND';
      if v_stage_na then
        insert into stock_reservations (order_id, warehouse_id, component_id, stage_key, quantity_reserved, status, cancel_reason)
        values (p_order_id, v_comp_wh, v_rec_comp.comp_id, v_rec_comp.stage_key, v_total, 'cancelled', 'stage_na');
        continue;
      end if;

      insert into warehouse_stock as ws (warehouse_id, component_id, quantity, reserved_quantity)
      values (v_comp_wh, v_rec_comp.comp_id, 0, v_total)
      on conflict (warehouse_id, component_id)
      do update set reserved_quantity = ws.reserved_quantity + v_total, updated_at = now();

      insert into stock_reservations (order_id, warehouse_id, component_id, stage_key, quantity_reserved)
      values (p_order_id, v_comp_wh, v_rec_comp.comp_id, v_rec_comp.stage_key, v_total);

      select ws.quantity, ws.reserved_quantity into v_stock
      from warehouse_stock ws where ws.warehouse_id = v_comp_wh and ws.component_id = v_rec_comp.comp_id;
      v_available_after := coalesce(v_stock.quantity, 0) - coalesce(v_stock.reserved_quantity, 0);

      select i.r_incoming_qty, i.r_earliest_eta into v_incoming
      from get_incoming_stock_per_component() i where i.r_component_id = v_rec_comp.comp_id;

      if v_available_after < 0 then
        v_issues := v_issues || jsonb_build_object(
          'type', 'shortage', 'component_code', v_rec_comp.comp_code, 'component_name', v_rec_comp.name,
          'shortage', -v_available_after, 'warehouse', v_comp_wh_code, 'part', v_match.part,
          'incoming_qty', coalesce(v_incoming.r_incoming_qty, 0), 'earliest_eta', v_incoming.r_earliest_eta);
      end if;

      r_component_id := v_rec_comp.comp_id; r_component_name := v_rec_comp.name; r_component_code := v_rec_comp.comp_code;
      r_quantity_reserved := v_total; r_warehouse_code := v_comp_wh_code; r_part := v_match.part; r_stage_key := v_rec_comp.stage_key;
      r_available_after := v_available_after; r_incoming_qty := coalesce(v_incoming.r_incoming_qty, 0);
      r_earliest_eta := v_incoming.r_earliest_eta; r_insufficient := v_available_after < 0;
      r_status := case when v_available_after < 0 then 'insufficient' else 'ok' end;
      return next;
    end loop;
  end loop;

  foreach v_missing_part in array v_expected_parts loop
    if not (v_missing_part = any(v_matched_parts)) then
      v_issues := v_issues || jsonb_build_object('type', 'missing_recipe', 'part', v_missing_part,
                                                 'message', 'Brak receptury dla części: ' || v_missing_part);
    end if;
  end loop;

  if not v_any_recipe then
    v_final_status := 'no_recipe';
    update orders set stock_status = v_final_status, stock_issues = v_issues where id = p_order_id;
    r_component_id := null; r_component_name := 'Brak pasujących receptur'; r_component_code := ''; r_quantity_reserved := 0;
    r_warehouse_code := ''; r_part := ''; r_stage_key := null; r_available_after := 0; r_incoming_qty := 0;
    r_earliest_eta := null; r_insufficient := false; r_status := 'no_recipe';
    return next;
  elsif jsonb_array_length(v_issues) > 0 then
    if exists (select 1 from jsonb_array_elements(v_issues) el where el->>'type' in ('missing_recipe', 'missing_warehouse', 'inactive_component')) then
      v_final_status := 'partial_recipe';
    else
      v_final_status := 'insufficient';
    end if;
    update orders set stock_status = v_final_status, stock_issues = v_issues where id = p_order_id;
  else
    update orders set stock_status = 'ok', stock_issues = null where id = p_order_id;
  end if;
  return;
end;
$function$;

-- ---------------------------------------------------------------------------
-- _przelicz_rezerwacje_zlecenia
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._przelicz_rezerwacje_zlecenia(p_order_id bigint, p_zamroz_zrobione boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_order record;
  v_frozen text[] := array[]::text[];
  v_frozen_null boolean := false;
  v_match record;
  v_rec_comp record;
  v_wh_id bigint;
  v_comp_wh bigint;
  v_total numeric;
  v_any_recipe boolean := false;
  v_matched_parts text[] := array[]::text[];
  v_expected_parts text[];
  v_missing_part text;
  v_issues jsonb := '[]'::jsonb;
  v_want jsonb := '[]'::jsonb;
  v_keep bigint[];
  v_cancel bigint[];
  v_ins jsonb;
  v_na_keep bigint[];
  v_na_ins jsonb;
  v_cancelled integer := 0;
  v_reserved integer := 0;
  v_kept integer := 0;
  v_status text;
  v_new_issues jsonb;
  v_n integer;
begin
  select o.id, o.category, o.system, o.quantity, o.order_number, o.production_stages, o.release_date, o.extra_fields,
         o.stock_status, o.stock_issues
  into v_order
  from orders o where o.id = p_order_id
  for update;
  if not found then raise exception 'Zamówienie % nie istnieje', p_order_id; end if;
  if v_order.release_date is not null or v_order.extra_fields->>'cancelled' = 'true' then
    return jsonb_build_object('status', 'pominiete');
  end if;

  if p_zamroz_zrobione then
    -- D15: etapy zamrożone — zrobione albo z czymkolwiek wydanym z magazynu
    select coalesce(array_agg(distinct s.k), array[]::text[]) into v_frozen
    from (
      select e.key as k
      from jsonb_each_text(case when jsonb_typeof(v_order.production_stages) = 'object'
                                then v_order.production_stages else '{}'::jsonb end) e
      where nullif(trim(e.value), '') is not null and left(trim(e.value), 1) <> '#'
      union
      select sr.stage_key from stock_reservations sr
      where sr.order_id = p_order_id and sr.stage_key is not null and sr.status in ('released', 'partially_released')
    ) s;
    v_frozen_null := exists (
      select 1 from stock_reservations sr
      where sr.order_id = p_order_id and sr.stage_key is null and sr.status in ('released', 'partially_released'));
  end if;

  -- 1) docelowe rezerwacje z aktualnej receptury (te same reguły co reserve_stock_for_order / D15)
  v_expected_parts := public.expected_parts_for_category(v_order.category);
  for v_match in select m.recipe_id, m.part from match_recipes_for_order(p_order_id) m loop
    v_any_recipe := true;
    v_matched_parts := array_append(v_matched_parts, v_match.part);
    v_wh_id := resolve_warehouse_for_part(v_order.category, v_order.system, v_match.part);
    if v_wh_id is null then
      -- 17.12 (#176): brak przypisania części — komunikat, chyba że wszystkie komponenty mają magazyn pobrania
      if not exists (select 1 from warehouse_recipe_components rc join warehouse_components c on c.id = rc.component_id
                     where rc.recipe_id = v_match.recipe_id and c.pull_warehouse_id is not null)
         or exists (select 1 from warehouse_recipe_components rc join warehouse_components c on c.id = rc.component_id
                    where rc.recipe_id = v_match.recipe_id and c.pull_warehouse_id is null) then
        v_issues := v_issues || jsonb_build_object(
          'type', 'missing_warehouse', 'part', v_match.part,
          'message', 'Brak przypisania magazynu dla części: ' || v_match.part
            || ' (kategoria ' || v_order.category || ', system ' || coalesce(v_order.system, '—') || ')');
      end if;
      if not exists (select 1 from warehouse_recipe_components rc join warehouse_components c on c.id = rc.component_id
                     where rc.recipe_id = v_match.recipe_id and c.pull_warehouse_id is not null) then
        continue;
      end if;
    end if;

    for v_rec_comp in
      select rc.component_id as comp_id, rc.quantity as per_unit, rc.stage_key, c.name, c.code as comp_code, c.is_active,
             c.pull_warehouse_id as pull_wh
      from warehouse_recipe_components rc
      join warehouse_components c on c.id = rc.component_id
      where rc.recipe_id = v_match.recipe_id
    loop
      -- 17.12 (#176): magazyn pobrania z komponentu, inaczej wg części
      v_comp_wh := coalesce(v_rec_comp.pull_wh, v_wh_id);
      if v_comp_wh is null then
        continue;
      end if;
      if not v_rec_comp.is_active then
        v_issues := v_issues || jsonb_build_object(
          'type', 'inactive_component', 'part', v_match.part,
          'component_code', v_rec_comp.comp_code, 'component_name', v_rec_comp.name,
          'message', 'Receptura (' || v_match.part || ') używa komponentu usuniętego z kartoteki: ' || v_rec_comp.name);
        continue;
      end if;
      -- (w nawiasie: IF w plpgsql kończy warunek na pierwszym THEN)
      if (case when v_rec_comp.stage_key is null then v_frozen_null else v_rec_comp.stage_key = any(v_frozen) end) then
        continue;
      end if;
      v_total := v_rec_comp.per_unit * coalesce(v_order.quantity, 1);
      if v_total <= 0 then continue; end if;

      v_want := v_want || jsonb_build_object(
        'w', v_comp_wh, 'c', v_rec_comp.comp_id, 's', v_rec_comp.stage_key, 'q', v_total, 'p', v_match.part,
        'na', v_rec_comp.stage_key is not null
              and upper(coalesce(v_order.production_stages->>v_rec_comp.stage_key, '')) = '#ND');
    end loop;
  end loop;

  foreach v_missing_part in array coalesce(v_expected_parts, array[]::text[]) loop
    if not (v_missing_part = any(v_matched_parts)) then
      v_issues := v_issues || jsonb_build_object('type', 'missing_recipe', 'part', v_missing_part,
                                                 'message', 'Brak receptury dla części: ' || v_missing_part);
    end if;
  end loop;

  -- 2) porównanie z otwartymi rezerwacjami niezamrożonych etapów (pary dobierane po magazyn/komponent/etap/ilość)
  with want as (
    select x.w, x.c, x.s, x.q, x.p, x.na, row_number() over () as rn
    from jsonb_to_recordset(v_want) as x(w bigint, c bigint, s text, q numeric, p text, na boolean)
  ),
  want_k as (
    select want.*, row_number() over (partition by w, c, coalesce(s, ''), q order by rn) as k
    from want where not na
  ),
  have as (
    select sr.id, sr.warehouse_id as w, sr.component_id as c, sr.stage_key as s, sr.quantity_reserved as q,
           coalesce(sr.quantity_released, 0) as rel,
           row_number() over (partition by sr.warehouse_id, sr.component_id, coalesce(sr.stage_key, ''),
                                           sr.quantity_reserved, coalesce(sr.quantity_released, 0) = 0
                              order by sr.id) as k
    from stock_reservations sr
    where sr.order_id = p_order_id
      and (sr.status = 'reserved' or (not p_zamroz_zrobione and sr.status = 'partially_released'))
      and case when sr.stage_key is null then not v_frozen_null else not (sr.stage_key = any(v_frozen)) end
  ),
  pairs as (
    select h.id as have_id, wk.rn
    from have h
    join want_k wk on wk.w = h.w and wk.c = h.c and coalesce(wk.s, '') = coalesce(h.s, '') and wk.q = h.q
                  and wk.k = h.k and h.rel = 0
  )
  select
    coalesce((select array_agg(have_id) from pairs), array[]::bigint[]),
    coalesce((select array_agg(h.id) from have h where h.id not in (select have_id from pairs)), array[]::bigint[]),
    coalesce((select jsonb_agg(jsonb_build_object('w', wk.w, 'c', wk.c, 's', wk.s, 'q', wk.q) order by wk.rn)
              from want_k wk where wk.rn not in (select rn from pairs)), '[]'::jsonb)
  into v_keep, v_cancel, v_ins;

  -- #ND: anulowane 'stage_na' bez zmian zostają, brakujące dopisane
  with want_na as (
    select x.w, x.c, x.s, x.q, row_number() over (partition by x.w, x.c, coalesce(x.s, ''), x.q) as k
    from jsonb_to_recordset(v_want) as x(w bigint, c bigint, s text, q numeric, na boolean)
    where x.na
  ),
  have_na as (
    select sr.id, sr.warehouse_id as w, sr.component_id as c, sr.stage_key as s, sr.quantity_reserved as q,
           row_number() over (partition by sr.warehouse_id, sr.component_id, coalesce(sr.stage_key, ''), sr.quantity_reserved
                              order by sr.id desc) as k
    from stock_reservations sr
    where sr.order_id = p_order_id and sr.status = 'cancelled' and sr.cancel_reason = 'stage_na'
      and case when sr.stage_key is null then not v_frozen_null else not (sr.stage_key = any(v_frozen)) end
  ),
  pairs_na as (
    select h.id as have_id, wn.w, wn.c, wn.s, wn.q, wn.k
    from have_na h
    join want_na wn on wn.w = h.w and wn.c = h.c and coalesce(wn.s, '') = coalesce(h.s, '') and wn.q = h.q and wn.k = h.k
  )
  select
    coalesce((select array_agg(have_id) from pairs_na), array[]::bigint[]),
    coalesce((select jsonb_agg(jsonb_build_object('w', wn.w, 'c', wn.c, 's', wn.s, 'q', wn.q))
              from want_na wn
              where not exists (select 1 from pairs_na pn where pn.w = wn.w and pn.c = wn.c
                                  and coalesce(pn.s, '') = coalesce(wn.s, '') and pn.q = wn.q and pn.k = wn.k)), '[]'::jsonb)
  into v_na_keep, v_na_ins;

  -- 3) stan: jedna zmiana reserved_quantity na parę magazyn × komponent (suma różnic; zero = bez zapisu)
  insert into warehouse_stock as ws (warehouse_id, component_id, quantity, reserved_quantity)
  select d.w, d.c, 0, d.delta
  from (
    select x.w, x.c, sum(x.delta) as delta
    from (
      select sr.warehouse_id as w, sr.component_id as c, -(sr.quantity_reserved - coalesce(sr.quantity_released, 0)) as delta
      from stock_reservations sr where sr.id = any (v_cancel)
      union all
      select i.w, i.c, i.q from jsonb_to_recordset(v_ins) as i(w bigint, c bigint, q numeric)
    ) x
    group by x.w, x.c
  ) d
  where d.delta <> 0
  on conflict (warehouse_id, component_id)
  do update set reserved_quantity = ws.reserved_quantity + excluded.reserved_quantity, updated_at = now();

  -- 4) rezerwacje: anulowane zbędne, dopisane brakujące
  update stock_reservations sr
     set status = 'cancelled', cancel_reason = 'superseded', updated_at = now()
   where sr.id = any (v_cancel);
  get diagnostics v_cancelled = row_count;

  -- stare anulowania (stage_na niedopasowane, order_cancelled, bez powodu) niezamrożonych etapów → superseded (jak dotąd)
  update stock_reservations sr
     set cancel_reason = 'superseded', updated_at = now()
   where sr.order_id = p_order_id and sr.status = 'cancelled'
     and (sr.cancel_reason in ('stage_na', 'order_cancelled') or sr.cancel_reason is null)
     and not (sr.id = any (v_na_keep))
     and case when sr.stage_key is null then not v_frozen_null else not (sr.stage_key = any(v_frozen)) end;

  insert into stock_reservations (order_id, warehouse_id, component_id, stage_key, quantity_reserved)
  select p_order_id, i.w, i.c, i.s, i.q
  from jsonb_to_recordset(v_ins) as i(w bigint, c bigint, s text, q numeric);
  get diagnostics v_reserved = row_count;

  insert into stock_reservations (order_id, warehouse_id, component_id, stage_key, quantity_reserved, status, cancel_reason)
  select p_order_id, i.w, i.c, i.s, i.q, 'cancelled', 'stage_na'
  from jsonb_to_recordset(v_na_ins) as i(w bigint, c bigint, s text, q numeric);

  v_kept := coalesce(array_length(v_keep, 1), 0);

  -- 5) status magazynowy zlecenia — zapis tylko przy zmianie
  if not v_any_recipe then
    v_status := 'no_recipe';
    v_new_issues := v_issues;
  elsif p_zamroz_zrobione then
    -- jak przelicz_niezrobione_etapy__impl (D15) + recompute_order_stock_status
    if jsonb_array_length(v_issues) > 0 then
      v_status := 'partial_recipe';
      v_new_issues := v_issues;
    else
      select coalesce(jsonb_agg(jsonb_build_object(
               'type', 'shortage', 'component_code', c.code, 'component_name', c.name,
               'shortage', least(x.own, ws.reserved_quantity - ws.quantity), 'warehouse', w.code, 'part', 'other')), '[]'::jsonb),
             count(*)
      into v_new_issues, v_n
      from (
        select sr.component_id, sr.warehouse_id, sum(sr.quantity_reserved - sr.quantity_released) as own
        from stock_reservations sr
        where sr.order_id = p_order_id and sr.status in ('reserved', 'partially_released')
        group by 1, 2
      ) x
      join warehouse_stock ws on ws.component_id = x.component_id and ws.warehouse_id = x.warehouse_id
      join warehouse_components c on c.id = x.component_id
      join warehouses w on w.id = x.warehouse_id
      where ws.quantity - ws.reserved_quantity < 0 and x.own > 0;
      v_status := case when v_n > 0 then 'insufficient' else 'ok' end;
      if v_n = 0 then v_new_issues := null; end if;
    end if;
  else
    -- jak reserve_stock_for_order: braki na półkach docelowych rezerwacji
    select v_issues || coalesce(jsonb_agg(jsonb_build_object(
             'type', 'shortage', 'component_code', c.code, 'component_name', c.name,
             'shortage', -(ws.quantity - ws.reserved_quantity), 'warehouse', w.code, 'part', x.p,
             'incoming_qty', coalesce(inc.r_incoming_qty, 0), 'earliest_eta', inc.r_earliest_eta) order by x.rn), '[]'::jsonb)
    into v_new_issues
    from (
      select y.w, y.c, y.p, row_number() over () as rn
      from jsonb_to_recordset(v_want) as y(w bigint, c bigint, p text, na boolean)
      where not y.na
    ) x
    join warehouse_stock ws on ws.warehouse_id = x.w and ws.component_id = x.c
    join warehouse_components c on c.id = x.c
    join warehouses w on w.id = x.w
    left join get_incoming_stock_per_component() inc on inc.r_component_id = x.c
    where ws.quantity - ws.reserved_quantity < 0;
    if jsonb_array_length(v_new_issues) = 0 then
      v_status := 'ok';
      v_new_issues := null;
    elsif exists (select 1 from jsonb_array_elements(v_new_issues) el
                  where el->>'type' in ('missing_recipe', 'missing_warehouse', 'inactive_component')) then
      v_status := 'partial_recipe';
    else
      v_status := 'insufficient';
    end if;
  end if;

  update orders
     set stock_status = v_status, stock_issues = v_new_issues
   where id = p_order_id
     and (stock_status is distinct from v_status or stock_issues is distinct from v_new_issues);

  return jsonb_build_object('status', 'przeliczone', 'anulowano', v_cancelled, 'zarezerwowano', v_reserved,
                            'bez_zmian', v_kept,
                            'etapy_zamrozone', to_jsonb(v_frozen), 'bez_etapu_zamrozone', v_frozen_null);
end;
$function$;

-- ---------------------------------------------------------------------------
-- consume_stock_for_order__impl
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consume_stock_for_order__impl(p_order_id bigint)
 RETURNS TABLE(r_component_id bigint, r_component_name text, r_component_code text, r_quantity_consumed numeric, r_warehouse_code text, r_part text, r_status text, r_shortage numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order record;
  v_match record;
  v_rec_comp record;
  v_wh_id bigint;
  v_comp_wh bigint;
  v_current_stock numeric;
  v_total_qty numeric;
  v_any_recipe boolean := false;
  v_matched_parts text[] := ARRAY[]::text[];
  v_expected_parts text[];
  v_missing_part text;
  v_issues jsonb := '[]'::jsonb;
  v_final_status text;
  v_shortage numeric;
  v_wh_code text;
  v_comp_wh_code text;
  v_row_status text;
  v_part_label text;
BEGIN
  SELECT o.id, o.category, o.system, o.quantity, o.order_number
  INTO v_order
  FROM orders o
  WHERE o.id = p_order_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Zamówienie % nie istnieje', p_order_id;
  END IF;

  v_expected_parts := CASE v_order.category
    WHEN 'STA' THEN ARRAY['wing','frame','hardware']
    WHEN 'Disting' THEN ARRAY['wing','frame','hardware']
    WHEN 'ST' THEN ARRAY['wing','frame','hardware']
    WHEN 'Techniczne' THEN ARRAY['wing','frame','hardware']
    WHEN 'Bastion' THEN ARRAY['wing','frame','hardware']
    ELSE ARRAY['wing','frame','hardware']
  END;

  FOR v_match IN
    SELECT m.recipe_id, m.part FROM match_recipes_for_order(p_order_id) m
  LOOP
    v_any_recipe := true;
    v_matched_parts := array_append(v_matched_parts, v_match.part);

    v_wh_id := resolve_warehouse_for_part(
      v_order.category, v_order.system, v_match.part
    );

    -- 17.12 (#176): bez przypisania części przechodzi tylko receptura, w której każdy komponent ma magazyn pobrania
    IF v_wh_id IS NULL AND (
         NOT EXISTS (SELECT 1 FROM warehouse_recipe_components rc JOIN warehouse_components c ON c.id = rc.component_id
                     WHERE rc.recipe_id = v_match.recipe_id AND c.pull_warehouse_id IS NOT NULL)
         OR EXISTS (SELECT 1 FROM warehouse_recipe_components rc JOIN warehouse_components c ON c.id = rc.component_id
                    WHERE rc.recipe_id = v_match.recipe_id AND c.pull_warehouse_id IS NULL)) THEN
      RAISE EXCEPTION 'Brak przypisania magazynu dla kategorii % systemu % i part %',
        v_order.category, v_order.system, v_match.part;
    END IF;

    SELECT w.code INTO v_wh_code FROM warehouses w WHERE w.id = v_wh_id;

    -- Czytelna etykieta części
    v_part_label := CASE v_match.part
      WHEN 'wing' THEN 'skrzydło'
      WHEN 'frame' THEN 'ościeżnica'
      WHEN 'hardware' THEN 'okucia'
      WHEN 'fittings' THEN 'akcesoria'
      WHEN 'handle' THEN 'klamka'
      WHEN 'peephole' THEN 'wizjer'
      WHEN 'electric_strike' THEN 'elektrozaczep'
      WHEN 'glazing' THEN 'szyba'
      WHEN 'decorative_panel' THEN 'panel dekoracyjny'
      ELSE v_match.part
    END;

    FOR v_rec_comp IN
      SELECT rc.component_id AS comp_id, rc.quantity as per_unit,
             c.name, c.code AS comp_code, c.pull_warehouse_id AS pull_wh
      FROM warehouse_recipe_components rc
      JOIN warehouse_components c ON c.id = rc.component_id
      WHERE rc.recipe_id = v_match.recipe_id
    LOOP
      -- 17.12 (#176): magazyn pobrania z komponentu, inaczej wg części
      v_comp_wh := COALESCE(v_rec_comp.pull_wh, v_wh_id);
      IF v_comp_wh IS NOT DISTINCT FROM v_wh_id THEN
        v_comp_wh_code := v_wh_code;
      ELSE
        SELECT w.code INTO v_comp_wh_code FROM warehouses w WHERE w.id = v_comp_wh;
      END IF;

      v_total_qty := v_rec_comp.per_unit * COALESCE(v_order.quantity, 1);

      SELECT COALESCE(ws.quantity, 0) INTO v_current_stock
      FROM warehouse_stock ws
      WHERE ws.warehouse_id = v_comp_wh
        AND ws.component_id = v_rec_comp.comp_id;

      v_current_stock := COALESCE(v_current_stock, 0);

      INSERT INTO warehouse_stock AS ws (warehouse_id, component_id, quantity)
      VALUES (v_comp_wh, v_rec_comp.comp_id, -v_total_qty)
      ON CONFLICT (warehouse_id, component_id)
      DO UPDATE SET
        quantity = ws.quantity - v_total_qty,
        updated_at = now();

      INSERT INTO warehouse_movements(
        movement_type, warehouse_from_id, component_id, quantity,
        order_id, reference_doc, notes, created_by
      )
      VALUES (
        'WZ', v_comp_wh, v_rec_comp.comp_id, v_total_qty,
        p_order_id,
        'WZ-ORDER-' || p_order_id || '-' || v_match.part,
        'Konsumpcja stocku — zamówienie ' || v_order.category
          || ' #' || COALESCE(v_order.order_number, p_order_id::text)
          || ' (' || v_part_label || ')',
        auth.uid()
      );

      IF v_current_stock >= v_total_qty THEN
        v_row_status := 'ok';
        v_shortage := 0;
      ELSE
        v_row_status := 'insufficient';
        v_shortage := v_total_qty - v_current_stock;
        v_issues := v_issues || jsonb_build_object(
          'type', 'shortage',
          'component_code', v_rec_comp.comp_code,
          'component_name', v_rec_comp.name,
          'shortage', v_shortage,
          'warehouse', v_comp_wh_code,
          'part', v_match.part
        );
      END IF;

      r_component_id := v_rec_comp.comp_id;
      r_component_name := v_rec_comp.name;
      r_component_code := v_rec_comp.comp_code;
      r_quantity_consumed := v_total_qty;
      r_warehouse_code := v_comp_wh_code;
      r_part := v_match.part;
      r_status := v_row_status;
      r_shortage := v_shortage;
      RETURN NEXT;
    END LOOP;
  END LOOP;

  FOREACH v_missing_part IN ARRAY v_expected_parts
  LOOP
    IF NOT (v_missing_part = ANY(v_matched_parts)) THEN
      v_issues := v_issues || jsonb_build_object(
        'type', 'missing_recipe',
        'part', v_missing_part,
        'message', 'Brak receptury dla części: ' || v_missing_part
      );
    END IF;
  END LOOP;

  IF NOT v_any_recipe THEN
    v_final_status := 'no_recipe';
    UPDATE orders SET stock_status = v_final_status, stock_issues = v_issues
    WHERE id = p_order_id;

    r_component_id := NULL;
    r_component_name := 'Brak pasujących receptur';
    r_component_code := '';
    r_quantity_consumed := 0;
    r_warehouse_code := '';
    r_part := '';
    r_status := 'no_recipe';
    r_shortage := 0;
    RETURN NEXT;
  ELSIF jsonb_array_length(v_issues) > 0 THEN
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_issues) el
      WHERE el->>'type' = 'missing_recipe'
    ) THEN
      v_final_status := 'partial_recipe';
    ELSE
      v_final_status := 'insufficient';
    END IF;
    UPDATE orders SET stock_status = v_final_status, stock_issues = v_issues
    WHERE id = p_order_id;
  ELSE
    v_final_status := 'ok';
    UPDATE orders SET stock_status = v_final_status, stock_issues = NULL
    WHERE id = p_order_id;
  END IF;

  RETURN;
END;
$function$;
