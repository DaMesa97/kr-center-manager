-- 11.12.2026 (Tymek): Disting Plus — wydanie oznacza się w STA (ościeżnicę z Distingu przywożą do nas,
-- drzwi składamy na STA i stamtąd wychodzą). Noga Disting pary nigdy nie dostawała daty wydania,
-- więc wisiała „w toku” i „po terminie” (192 zlecenia, Pulpit: Disting 92% po terminie).
--
-- 1) Trigger: STA dostaje datę wydania → noga Disting pary (linked_order_id w dowolną stronę) dostaje
--    tę samą datę (extra_fields.release_date_zrodlo) i wydanie końcowe pozostałych rezerwacji
--    (jak excel-sync przy zamknięciu: release_remaining_for_order z wymuszeniem). Błąd wydania
--    rezerwacji nie blokuje wydania STA (ostrzeżenie w logu, rezerwacje zostają do ręcznego wydania).
-- 2) Jednorazowo: nogi Disting, których STA jest już wydane. STA wydane przed 7.11 (inwentaryzacja 6.11)
--    → rezerwacje anulowane, bez WZ wstecz (zasada „rozchód od 7.11”); od 7.11 → wydanie końcowe (WZ).

create or replace function public.disting_plus_wydanie_z_sta()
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
       and d.release_date is null
       and coalesce(d.extra_fields->>'cancelled', '') <> 'true'
       and (d.id = new.linked_order_id or d.linked_order_id = new.id)
  loop
    update orders
       set release_date = new.release_date,
           extra_fields = coalesce(extra_fields, '{}'::jsonb)
             || jsonb_build_object('release_date_zrodlo', 'wydanie STA ' || coalesce(new.order_number, '') || ' (Disting Plus)')
     where id = v_id and release_date is null;
    begin
      perform 1 from public.release_remaining_for_order(v_id, true);
    exception when others then
      raise warning 'Disting Plus %: wydanie rezerwacji nogi Disting nie powiodło się: %', v_id, sqlerrm;
    end;
  end loop;
  return null;
end;
$function$;

revoke all on function public.disting_plus_wydanie_z_sta() from public, anon, authenticated;

drop trigger if exists trg_disting_plus_wydanie_z_sta on public.orders;
create trigger trg_disting_plus_wydanie_z_sta
  after update of release_date on public.orders
  for each row
  when (new.category = 'STA' and old.release_date is null and new.release_date is not null)
  execute function public.disting_plus_wydanie_z_sta();

-- ── 2) Jednorazowe domknięcie nóg Disting, których STA jest już wydane ─────────────────────
do $$
declare
  r record;
  v_przed int := 0;
  v_po int := 0;
begin
  -- wydanie końcowe (release_remaining_for_order) wymaga uprawnień magazynu — migracja działa jako service_role
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  for r in
    select d.id, s.release_date as rel, s.order_number as sta_nr
      from orders d
      join orders s on s.category = 'STA' and (s.id = d.linked_order_id or s.linked_order_id = d.id)
     where d.category = 'Disting'
       and d.release_date is null
       and coalesce(d.extra_fields->>'cancelled', '') <> 'true'
       and s.release_date is not null
  loop
    update orders
       set release_date = r.rel,
           extra_fields = coalesce(extra_fields, '{}'::jsonb)
             || jsonb_build_object('release_date_zrodlo', 'wydanie STA ' || coalesce(r.sta_nr, '') || ' (Disting Plus, domknięte 11.12)')
     where id = r.id and release_date is null;
    if r.rel < date '2026-11-07' then
      perform public.cancel_order_reservations__impl(r.id, 'manual');
      v_przed := v_przed + 1;
    else
      perform 1 from public.release_remaining_for_order(r.id, true);
      v_po := v_po + 1;
    end if;
  end loop;
  raise notice 'Disting Plus domknięte: % (STA przed 7.11, rezerwacje anulowane), % (od 7.11, wydanie końcowe)', v_przed, v_po;
end $$;
