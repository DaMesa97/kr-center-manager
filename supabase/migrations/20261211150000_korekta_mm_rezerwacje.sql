-- 11.12.2026 — korekta / storno PZ i MM, poprawki po testach ról (iteracja 2, pkt 3.2, 3.9, T2):
--   * MM: korekta zabiera towar z magazynu docelowego i oddaje na źródłowy. Rezerwacje, które po korekcie nie
--     zmieszczą się w stanie docelowego, wracają razem z towarem na źródło (ta sama reguła co przy MM z
--     rezerwacjami — mm_rezerwacje_do_przeniesienia, D16). Wcześniej storno MM „z rezerwacjami” zostawiało
--     rezerwacje na pustym magazynie docelowym, a towar leżał wolny na źródłowym.
--   * blokada dokumentu (advisory lock) — dwie korekty tego samego dokumentu naraz nie policzą netto dwa razy.
--   * wynik mówi więcej: rezerwacje przeniesione z powrotem, ZD, które wróciło do realizacji — okno pokazuje
--     to po zapisie.
-- Uprawnienia, walidacja i reszta logiki bez zmian (20261209105703_korekta_pz_mm.sql).

create or replace function public.correct_warehouse_document(p_kind text, p_ref text, p_items jsonb, p_powod text, p_force boolean default false)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_it jsonb;
  v_comp bigint;
  v_new numeric;
  v_orig record;
  v_net numeric;
  v_diff numeric;
  v_stock numeric;
  v_name text;
  v_count integer := 0;
  v_minus text[] := '{}';
  v_zd text;
  v_po_id bigint;
  v_left numeric;
  v_poi record;
  v_take numeric;
  v_powod text := nullif(trim(coalesce(p_powod, '')), '');
  v_note text;
  v_moved numeric;
  v_moved_total numeric := 0;
  v_moved_orders integer := 0;
  v_zd_reopened text[] := '{}';
  v_po_status_before text;
  v_po_status_after text;
begin
  if not public.current_user_is_manager() then
    raise exception 'Korektę dokumentu magazynowego robi kierownik' using errcode = '42501';
  end if;
  if p_kind not in ('PZ', 'MM') then
    raise exception 'Korekta tylko dla PZ albo MM';
  end if;
  if v_powod is null or length(v_powod) < 3 then
    raise exception 'Wpisz powód korekty (co najmniej 3 znaki)';
  end if;
  if coalesce(trim(p_ref), '') = '' then
    raise exception 'Brak numeru dokumentu';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Brak pozycji do korekty';
  end if;

  -- jedna korekta danego dokumentu naraz (do końca transakcji)
  perform pg_advisory_xact_lock(hashtext('korekta|' || p_kind || '|' || p_ref));

  if (select count(distinct (warehouse_from_id, warehouse_to_id)) from warehouse_movements
       where movement_type = p_kind and reference_doc = p_ref) > 1 then
    raise exception 'Dokument % ma pozycje na kilku magazynach — skoryguj pozycje spisem z natury', p_ref;
  end if;

  for v_it in select * from jsonb_array_elements(p_items) loop
    v_comp := (v_it->>'component_id')::bigint;
    v_new := (v_it->>'quantity_new')::numeric;
    if v_comp is null or v_new is null or v_new = 'NaN' or v_new = 'Infinity' or v_new < 0 then
      raise exception 'Nieprawidłowa ilość po korekcie';
    end if;

    select m.warehouse_from_id as wf, m.warehouse_to_id as wt, sum(m.quantity) as q into v_orig
      from warehouse_movements m
     where m.movement_type = p_kind and m.reference_doc = p_ref and m.component_id = v_comp
     group by m.warehouse_from_id, m.warehouse_to_id;
    if not found then
      raise exception 'Pozycja (komponent #%) nie należy do dokumentu %', v_comp, p_ref;
    end if;
    select coalesce(sum(k.quantity), 0) into v_net from warehouse_movements k
     where k.movement_type = 'KOR' and k.reference_doc = p_ref and k.component_id = v_comp
       and k.warehouse_from_id is not distinct from v_orig.wt
       and k.warehouse_to_id is not distinct from (case when p_kind = 'MM' then v_orig.wf else null end);
    v_net := v_orig.q - v_net;
    select name into v_name from warehouse_components where id = v_comp;
    if v_new > v_net then
      raise exception 'Korekta tylko w dół: „%” na dokumencie jest % — brakujący towar przyjmij nowym PZ', coalesce(v_name, '#' || v_comp), v_net;
    end if;
    v_diff := v_net - v_new;
    if v_diff = 0 then continue; end if;

    perform public.assert_magazyn_bez_blokady_spisu(v_orig.wt);
    if p_kind = 'MM' then perform public.assert_magazyn_bez_blokady_spisu(v_orig.wf); end if;

    select coalesce(quantity, 0) into v_stock from warehouse_stock where warehouse_id = v_orig.wt and component_id = v_comp;
    if coalesce(v_stock, 0) - v_diff < 0 then
      v_minus := v_minus || format('%s: na stanie %s, korekta zdejmie %s', coalesce(v_name, '#' || v_comp), coalesce(v_stock, 0), v_diff);
    end if;
  end loop;

  if array_length(v_minus, 1) > 0 and not p_force then
    raise exception using errcode = 'P0402',
      message = 'Po korekcie stan zejdzie poniżej zera (towar już wydany?): ' || array_to_string(v_minus, '; ');
  end if;

  for v_it in select * from jsonb_array_elements(p_items) loop
    v_comp := (v_it->>'component_id')::bigint;
    v_new := (v_it->>'quantity_new')::numeric;
    select m.warehouse_from_id as wf, m.warehouse_to_id as wt, sum(m.quantity) as q,
           max(m.notes) filter (where m.notes like 'Przyjęcie z ZD-%') as zd_note
      into v_orig
      from warehouse_movements m
     where m.movement_type = p_kind and m.reference_doc = p_ref and m.component_id = v_comp
     group by m.warehouse_from_id, m.warehouse_to_id;
    select coalesce(sum(k.quantity), 0) into v_net from warehouse_movements k
     where k.movement_type = 'KOR' and k.reference_doc = p_ref and k.component_id = v_comp
       and k.warehouse_from_id is not distinct from v_orig.wt
       and k.warehouse_to_id is not distinct from (case when p_kind = 'MM' then v_orig.wf else null end);
    v_diff := (v_orig.q - v_net) - v_new;
    if v_diff <= 0 then continue; end if;

    v_note := format('Korekta %s %s (było %s, jest %s): %s', p_kind, p_ref, v_orig.q - v_net, v_new, v_powod);

    -- MM: rezerwacje, które nie zmieszczą się na docelowym po zabraniu v_diff, wracają z towarem na źródło
    -- (liczone PRZED zmianą stanu — funkcja patrzy na bieżący stan i rezerwacje docelowego).
    if p_kind = 'MM' and v_orig.wf is not null and v_orig.wt is not null and v_orig.wf <> v_orig.wt then
      with m as (
        select * from public.mm_rezerwacje_do_przeniesienia(v_orig.wt, v_comp, v_diff)
      ), upd as (
        update stock_reservations sr
           set warehouse_id = v_orig.wf, updated_at = now()
          from m
         where sr.id = m.r_reservation_id
        returning m.r_remaining, m.r_order_id
      )
      select coalesce(sum(r_remaining), 0), count(distinct r_order_id) into v_moved, v_take from upd;

      if v_moved > 0 then
        update warehouse_stock
           set reserved_quantity = greatest(coalesce(reserved_quantity, 0) - v_moved, 0), updated_at = now()
         where warehouse_id = v_orig.wt and component_id = v_comp;
        insert into warehouse_stock as ws (warehouse_id, component_id, quantity, reserved_quantity)
        values (v_orig.wf, v_comp, 0, v_moved)
        on conflict (warehouse_id, component_id)
        do update set reserved_quantity = coalesce(ws.reserved_quantity, 0) + v_moved, updated_at = now();
        v_moved_total := v_moved_total + v_moved;
        v_moved_orders := v_moved_orders + v_take::integer;
        v_note := v_note || format(' — rezerwacje %s szt. wróciły na magazyn źródłowy', v_moved);
      end if;
    end if;

    insert into warehouse_movements (movement_type, warehouse_from_id, warehouse_to_id, component_id, quantity, reference_doc, notes, created_by)
    values ('KOR', v_orig.wt, case when p_kind = 'MM' then v_orig.wf else null end, v_comp, v_diff, p_ref, v_note, auth.uid());

    insert into warehouse_stock as ws (warehouse_id, component_id, quantity)
    values (v_orig.wt, v_comp, -v_diff)
    on conflict (warehouse_id, component_id) do update set quantity = ws.quantity - v_diff, updated_at = now();
    perform revalidate_orders_for_component(v_comp, v_orig.wt);

    if p_kind = 'MM' then
      insert into warehouse_stock as ws (warehouse_id, component_id, quantity)
      values (v_orig.wf, v_comp, v_diff)
      on conflict (warehouse_id, component_id) do update set quantity = ws.quantity + v_diff, updated_at = now();
      perform revalidate_orders_for_component(v_comp, v_orig.wf);
    end if;

    if p_kind = 'PZ' and v_orig.zd_note is not null then
      perform set_config('app.zd_korekta', 'on', true);
      v_zd := substring(v_orig.zd_note from 'Przyjęcie z (.*)$');
      select id, status into v_po_id, v_po_status_before from purchase_orders where zd_number = v_zd;
      if v_po_id is not null then
        v_left := v_diff;
        for v_poi in select * from purchase_order_items
                      where purchase_order_id = v_po_id and component_id = v_comp and quantity_received > 0
                      order by id desc for update loop
          exit when v_left <= 0;
          v_take := least(v_left, v_poi.quantity_received);
          update purchase_order_items
             set quantity_received = quantity_received - v_take,
                 status_per_item = case
                   when status_per_item = 'cancelled' then status_per_item
                   when quantity_received - v_take <= 0 then 'pending'
                   when quantity_received - v_take >= quantity_ordered then 'completed'
                   else 'partial' end
           where id = v_poi.id;
          v_left := v_left - v_take;
        end loop;
        update purchase_orders po
           set status = case
                 when not exists (select 1 from purchase_order_items i where i.purchase_order_id = po.id and i.status_per_item in ('pending', 'partial')) then 'completed'
                 when exists (select 1 from purchase_order_items i where i.purchase_order_id = po.id and i.quantity_received > 0) then 'partial'
                 else 'sent' end,
               received_at = case
                 when not exists (select 1 from purchase_order_items i where i.purchase_order_id = po.id and i.status_per_item in ('pending', 'partial')) then received_at
                 else null end
         where po.id = v_po_id and po.status in ('partial', 'completed');
        select status into v_po_status_after from purchase_orders where id = v_po_id;
        if v_po_status_before = 'completed' and v_po_status_after <> 'completed' and not (v_zd = any(v_zd_reopened)) then
          v_zd_reopened := v_zd_reopened || v_zd;
        end if;
      end if;
    end if;

    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    raise exception 'Nic nie zmieniono — ilości po korekcie są takie same jak na dokumencie';
  end if;
  return jsonb_build_object(
    'pozycji', v_count,
    'dokument', p_ref,
    'rezerwacje_przeniesione', v_moved_total,
    'rezerwacje_zlecen', v_moved_orders,
    'zd_otwarte', to_jsonb(v_zd_reopened)
  );
end;
$function$;

revoke all on function public.correct_warehouse_document(text, text, jsonb, text, boolean) from public, anon;
grant execute on function public.correct_warehouse_document(text, text, jsonb, text, boolean) to authenticated, service_role;
