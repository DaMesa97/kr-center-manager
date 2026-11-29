-- 29.11 (Tymek: „brakuje WZ reklamacyjnego na drzwi wewnętrzne — w zakładce zamówień drzwi wewnętrznych, do zlecenia
-- z Optimy, wybieramy, które pozycje są na WZ; komplet statystyk; dokument z logo KR Center dla klientów”).
-- Uruchamiane konektorem (apply_migration wzr_drzwi_wewnetrzne).
--
-- 1) wz_reklamacyjne: powiązanie ze zleceniem (order_id), kategoria powodu (statystyki), adres klienta (dokument).
-- 2) wz_reklamacyjne_pozycje: nazwa z RO (zostaje po imporcie, który kasuje pozycje zlecenia) i bez_ruchu
--    (kartoteka „na zamówienie”, is_stocked = false — pozycja na dokumencie bez zdejmowania stanu).
-- 3) create_wz_reklamacyjny_wew — WZ reklamacyjny do zlecenia drzwi wewnętrznych (pozycje tylko ze zlecenia,
--    ilość ≤ zamówiona). Ruchy jak w create_wz_reklamacyjny (reference_doc = numer, bez order_id — nie miesza się
--    z rozliczeniem wydania issue_internal_door_stock).
-- 4) cancel_wz_reklamacyjny: pozycje bez_ruchu nie wracają na stan.
-- 5) dane firmy i logo na dokumencie dla klienta: company_settings (logo_url = ścieżka w buckecie order-documents).

alter table public.wz_reklamacyjne add column if not exists order_id bigint references public.orders(id) on delete set null;
alter table public.wz_reklamacyjne add column if not exists powod_kategoria text;
alter table public.wz_reklamacyjne add column if not exists klient_adres text;
create index if not exists wz_reklamacyjne_order_idx on public.wz_reklamacyjne(order_id);

alter table public.wz_reklamacyjne_pozycje add column if not exists nazwa text;
alter table public.wz_reklamacyjne_pozycje add column if not exists bez_ruchu boolean not null default false;

create or replace function public.create_wz_reklamacyjny_wew(
  p_order_id bigint,
  p_warehouse_id bigint,
  p_items jsonb,
  p_powod_kategoria text,
  p_powod text default null,
  p_uwagi text default null
)
returns table(r_id bigint, r_numer text)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_order record;
  v_id bigint;
  v_numer text;
  v_rok text := to_char(now() at time zone 'Europe/Warsaw', 'YYYY');
  v_nr int;
  v_item jsonb;
  v_comp bigint;
  v_qty numeric;
  v_zam numeric;
  v_stocked boolean;
  v_nazwa text;
  v_wh_code text;
  v_count int := 0;
  v_rec jsonb;
  v_adres text;
  v_firma text;
begin
  if not (
    current_user_is_manager()
    or exists (select 1 from profiles pr where pr.id = auth.uid() and pr.role in ('magazynier', 'obsluga_klienta'))
  ) then
    raise exception 'Brak uprawnień do wystawienia WZ reklamacyjnego';
  end if;

  select id, order_number, company, category, source_metadata into v_order from orders where id = p_order_id;
  if not found then raise exception 'Zlecenie % nie istnieje', p_order_id; end if;
  if v_order.category is distinct from 'DrzwiWewnetrzne' then
    raise exception 'WZ reklamacyjny z tego miejsca jest tylko dla zleceń drzwi wewnętrznych';
  end if;

  select code into v_wh_code from warehouses where id = p_warehouse_id and is_active;
  if v_wh_code is null or not (v_wh_code ilike 'WEW%' or v_wh_code = 'MR_WEW') then
    raise exception 'Wybierz magazyn drzwi wewnętrznych';
  end if;
  if coalesce(p_powod_kategoria, '') not in ('uszkodzenie_transport', 'wada_produkcyjna', 'zly_wymiar', 'blad_zamowienia', 'brak_elementu', 'inne') then
    raise exception 'Wybierz powód reklamacji';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Zaznacz przynajmniej jedną pozycję';
  end if;

  v_rec := v_order.source_metadata->'recipient';
  v_firma := coalesce(nullif(trim(v_rec->>'name'), ''), nullif(trim(v_order.company), ''));
  v_adres := nullif(trim(concat_ws(', ', nullif(trim(v_rec->>'street'), ''),
                                  nullif(trim(concat_ws(' ', nullif(trim(v_rec->>'post_code'), ''), nullif(trim(v_rec->>'city'), ''))), ''))), '');

  perform pg_advisory_xact_lock(hashtext('wz_reklamacyjne_numer'));
  select coalesce(max(split_part(numer, '/', 3)::int), 0) + 1 into v_nr
  from wz_reklamacyjne where numer like 'WZR/' || v_rok || '/%';
  v_numer := 'WZR/' || v_rok || '/' || lpad(v_nr::text, greatest(3, length(v_nr::text)), '0');

  insert into wz_reklamacyjne (numer, warehouse_id, firma, nr_zlecenia, powod, uwagi, order_id, powod_kategoria, klient_adres, created_by)
  values (v_numer, p_warehouse_id, v_firma, v_order.order_number, nullif(trim(p_powod), ''), nullif(trim(p_uwagi), ''),
          p_order_id, p_powod_kategoria, v_adres, auth.uid())
  returning id into v_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_comp := (v_item->>'component_id')::bigint;
    v_qty := (v_item->>'quantity')::numeric;
    if v_comp is null or v_qty is null or v_qty = 'NaN' or v_qty = 'Infinity' or v_qty <= 0 then continue; end if;
    select sum(i.quantity), max(coalesce(nullif(trim(i.optima_name), ''), c.name))
      into v_zam, v_nazwa
    from order_internal_door_items i
    left join warehouse_components c on c.id = i.component_id
    where i.order_id = p_order_id and i.component_id = v_comp;
    if v_zam is null then
      raise exception 'Pozycja (komponent %) nie należy do zlecenia %', v_comp, v_order.order_number;
    end if;
    if v_qty > v_zam then
      raise exception 'Na WZ reklamacyjnym jest więcej sztuk (%) niż w zleceniu (%): %', v_qty, v_zam, v_nazwa;
    end if;
    select coalesce(is_stocked, false), coalesce(v_nazwa, name) into v_stocked, v_nazwa from warehouse_components where id = v_comp;

    insert into wz_reklamacyjne_pozycje (wz_id, component_id, quantity, uwagi, nazwa, bez_ruchu)
    values (v_id, v_comp, v_qty, nullif(trim(v_item->>'uwagi'), ''), v_nazwa, not v_stocked);

    if v_stocked then
      insert into warehouse_movements (movement_type, warehouse_from_id, component_id, quantity, reference_doc, notes, created_by)
      values ('WZ', p_warehouse_id, v_comp, v_qty, v_numer,
              'WZ reklamacyjny ' || v_numer || coalesce(' — ' || v_firma, '') || ' — zlec. ' || v_order.order_number
                || coalesce(' — ' || nullif(trim(p_powod), ''), ''),
              auth.uid());
      insert into warehouse_stock as ws (warehouse_id, component_id, quantity)
      values (p_warehouse_id, v_comp, -v_qty)
      on conflict (warehouse_id, component_id)
      do update set quantity = ws.quantity - v_qty, updated_at = now();
      perform revalidate_orders_for_component(v_comp, p_warehouse_id);
    end if;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    raise exception 'WZ reklamacyjny bez poprawnych pozycji (ilość > 0)';
  end if;

  r_id := v_id;
  r_numer := v_numer;
  return next;
end;
$function$;

revoke all on function public.create_wz_reklamacyjny_wew(bigint, bigint, jsonb, text, text, text) from public, anon;
grant execute on function public.create_wz_reklamacyjny_wew(bigint, bigint, jsonb, text, text, text) to authenticated;

-- anulowanie: pozycje bez ruchu magazynowego (kartoteki „na zamówienie”) nie wracają na stan
create or replace function public.cancel_wz_reklamacyjny(p_id bigint, p_powod text default null::text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_wz record;
  v_p record;
begin
  -- WZ do zlecenia drzwi wewnętrznych może anulować też obsługa klienta / magazynier (jak wystawić)
  if not (
    exists (select 1 from wz_reklamacyjne w where w.id = p_id and w.order_id is not null)
    and (current_user_is_manager()
         or exists (select 1 from profiles pr where pr.id = auth.uid() and pr.role in ('magazynier', 'obsluga_klienta')))
  ) then
    perform public.assert_warehouse_perm('movements');
  end if;
  select * into v_wz from wz_reklamacyjne where id = p_id for update;
  if not found then raise exception 'WZ reklamacyjny % nie istnieje', p_id; end if;
  if v_wz.anulowany_at is not null then raise exception 'WZ % jest już anulowany', v_wz.numer; end if;

  for v_p in select * from wz_reklamacyjne_pozycje where wz_id = p_id and not coalesce(bez_ruchu, false) loop
    insert into warehouse_movements (movement_type, warehouse_to_id, component_id, quantity, reference_doc, notes, created_by)
    values ('ZWR', v_wz.warehouse_id, v_p.component_id, v_p.quantity, v_wz.numer,
            'Anulowanie WZ reklamacyjnego ' || v_wz.numer || coalesce(' — ' || nullif(trim(p_powod), ''), ''),
            auth.uid());
    insert into warehouse_stock as ws (warehouse_id, component_id, quantity)
    values (v_wz.warehouse_id, v_p.component_id, v_p.quantity)
    on conflict (warehouse_id, component_id)
    do update set quantity = ws.quantity + v_p.quantity, updated_at = now();
    perform revalidate_orders_for_component(v_p.component_id, v_wz.warehouse_id);
  end loop;

  update wz_reklamacyjne
  set anulowany_at = now(), anulowany_by = auth.uid(), anulowany_powod = nullif(trim(p_powod), '')
  where id = p_id;
end;
$function$;

-- (dokumenty_firma usunięte w wzr_drzwi_wewnetrzne_bez_dokumenty_firma: dane i logo firmy są w company_settings.logo_url)
