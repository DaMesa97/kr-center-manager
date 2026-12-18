-- 11.12.2026 próba generalna dnia — poprawki w bazie
-- 1) Wspólne konto hali oznacza etap inicjałami wybranego pracownika (np. MK), a potem nie mogło go cofnąć
--    (P0403 „To wpis innej osoby”). Teraz cofnąć może też konto, które ten wpis zapisało (ślad w audit_log).
-- 2) Cofnięcie wydania STA cofa też wydanie Distingu z pary Disting Plus, jeśli ustawił je trigger
--    disting_plus_wydanie_z_sta (ta sama data + release_date_zrodlo „wydanie STA …”), i oddaje towar na stan.

create or replace function public.stage_value_written_by_caller(p_order_id bigint, p_stage_key text, p_value text)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select auth.uid() is not null and coalesce((
    select a.user_id = auth.uid()
           and upper(trim(coalesce(a.new_data->'production_stages'->>p_stage_key, ''))) = upper(trim(coalesce(p_value, '')))
      from public.audit_log a
     where a.table_name = 'orders'
       and a.record_id = p_order_id::text
       and 'production_stages' = any(a.changed_fields)
       and (a.old_data->'production_stages'->>p_stage_key) is distinct from (a.new_data->'production_stages'->>p_stage_key)
     order by a.id desc
     limit 1), false);
$function$;
revoke all on function public.stage_value_written_by_caller(bigint, text, text) from public, anon;
grant execute on function public.stage_value_written_by_caller(bigint, text, text) to authenticated;

create or replace function public.revert_order_stage(p_order_id bigint, p_stage_key text)
 returns table(r_component_id bigint, r_component_name text, r_component_code text, r_quantity numeric, r_warehouse_code text)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_cur text;
  v_wydane text;
begin
  if not public.can_write_order_stage(p_order_id) then
    raise exception 'Brak uprawnień do cofania etapów tego zlecenia';
  end if;
  select coalesce(trim(production_stages->>p_stage_key), ''), nullif(trim(coalesce(release_date::text, '')), '') into v_cur, v_wydane
  from orders where id = p_order_id for update;
  if not found then
    raise exception 'Zlecenie % nie istnieje', p_order_id;
  end if;
  if v_wydane is not null then
    raise exception 'Zlecenie jest już wydane (%) — najpierw cofnij wydanie, potem etap (inaczej towar wróci na stan, a rezerwacja zostanie na zawsze).', v_wydane
      using errcode = 'P0409';
  end if;
  if v_cur <> ''
     and not public.stage_value_owned_by_caller(v_cur)
     and not public.stage_value_written_by_caller(p_order_id, p_stage_key, v_cur) then
    raise exception 'To wpis innej osoby (%). Cofnąć może % albo kierownik.', v_cur, v_cur using errcode = 'P0403';
  end if;
  return query select * from public.return_stock_for_stage__impl(p_order_id, p_stage_key);
  update orders
  set production_stages = coalesce(production_stages, '{}'::jsonb) || jsonb_build_object(p_stage_key, '')
  where id = p_order_id;
end;
$function$;

create or replace function public.update_order_stage(p_order_id bigint, p_stage_key text, p_stage_value text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_cur text;
  v_new text := coalesce(trim(p_stage_value), '');
  v_mirror boolean := p_stage_key like 'sta\_%' or p_stage_key like 'dist\_%';
  v_special boolean;
  v_freed integer := 0;
  v_restored integer := 0;
begin
  if not public.can_write_order_stage(p_order_id) then
    raise exception 'Brak uprawnień do oznaczania etapów tego zlecenia (etap nie jest przypisany do Twojego stanowiska)';
  end if;
  select coalesce(trim(production_stages->>p_stage_key), '') into v_cur
  from orders where id = p_order_id for update;
  if not found then
    raise exception 'Zlecenie % nie istnieje', p_order_id;
  end if;
  v_special := v_new like '#%' or v_cur like '#%';
  if v_special
     and not (coalesce(auth.role(), '') = 'service_role' or session_user = 'postgres' or public.current_user_is_manager()) then
    raise exception 'Stan „nie dotyczy" / „wstrzymane" ustawia i zdejmuje kierownik.' using errcode = 'P0404';
  end if;
  if v_new <> '' and v_cur <> '' and upper(v_cur) <> upper(v_new) and not v_mirror
     and v_cur not like '#%' and v_new not like '#%' then
    raise exception 'Ten etap jest już oznaczony (%). Lista się odświeży.', v_cur using errcode = 'P0402';
  end if;
  if v_new = '' and v_cur <> '' and v_cur not like '#%'
     and not public.stage_value_owned_by_caller(v_cur)
     and not public.stage_value_written_by_caller(p_order_id, p_stage_key, v_cur) then
    raise exception 'To wpis innej osoby (%). Cofnąć może % albo kierownik.', v_cur, v_cur using errcode = 'P0403';
  end if;
  update orders
  set production_stages = coalesce(production_stages, '{}'::jsonb)
    || jsonb_build_object(p_stage_key, p_stage_value)
  where id = p_order_id;
  if not v_mirror then
    if upper(v_new) = '#ND' and upper(v_cur) <> '#ND' then
      v_freed := public.cancel_stage_reservations__impl(p_order_id, p_stage_key);
    elsif upper(v_cur) = '#ND' and upper(v_new) <> '#ND' then
      if exists (select 1 from orders o where o.id = p_order_id and o.release_date is not null) then
        raise exception 'Zlecenie jest już wydane (%) — najpierw cofnij wydanie, potem zmień etap.',
          (select o.release_date::text from orders o where o.id = p_order_id)
          using errcode = 'P0409';
      end if;
      v_restored := public.restore_stage_reservations__impl(p_order_id, p_stage_key);
    end if;
  end if;
  return jsonb_build_object('freed', v_freed, 'restored', v_restored);
end;
$function$;

-- 2) cofnięcie wydania STA → cofnięcie wydania Distingu z pary
create or replace function public.disting_plus_cofniecie_wydania_sta()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_id bigint;
begin
  for v_id in
    select d.id from orders d
     where d.category = 'Disting'
       and d.release_date = old.release_date
       and coalesce(d.extra_fields->>'release_date_zrodlo', '') like 'wydanie STA %'
       and (d.id = new.linked_order_id or d.linked_order_id = new.id)
  loop
    update orders
       set release_date = null,
           extra_fields = coalesce(extra_fields, '{}'::jsonb) - 'release_date_zrodlo'
     where id = v_id;
    begin
      perform 1 from public.return_remaining_for_order__impl(v_id);
    exception when others then
      raise warning 'Disting Plus %: zwrot na magazyn nogi Disting nie powiódł się: %', v_id, sqlerrm;
    end;
  end loop;
  return null;
end;
$function$;

drop trigger if exists trg_disting_plus_cofniecie_wydania_sta on public.orders;
create trigger trg_disting_plus_cofniecie_wydania_sta
  after update of release_date on public.orders
  for each row
  when (new.category = 'STA' and old.release_date is not null and new.release_date is null)
  execute function public.disting_plus_cofniecie_wydania_sta();
