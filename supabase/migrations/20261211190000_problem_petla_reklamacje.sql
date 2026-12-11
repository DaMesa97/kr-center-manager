-- 11.12.2026 (audyt UX iteracja 3, Paczka 3 „Pętla problemu z hali”, migracja B).
-- Poprzednie wersje: 20261209100000_station_problem_flag.sql, 20261211120000_station_problem_petla.sql,
-- 20261211150000_korekta_mm_rezerwacje.sql (correct_warehouse_document).
--
-- 1) notifications.link_complaint_id — powiadomienie o problemie przy REKLAMACJI prowadzi do reklamacji
--    (dotąd link_order_id = zlecenie pierwotne, a w treści numer zlecenia zamiast numeru reklamacji).
-- 2) set_station_problem(p_target, p_id, p_problem, p_co_zrobiono default null):
--    * zdjęcie flagi (p_problem = null) tylko kierownik (w swoim zakresie) albo zgłaszający (by_id = auth.uid()),
--      inni — błąd 42501;
--    * przed zdjęciem dopisuje wpis do extra_fields.problem_historia (powód, kto/kiedy zgłosił, kto/kiedy przyjął,
--      kto/kiedy zamknął, „co zrobiono”, odwołane);
--    * zdjęcie oznacza jako przeczytane powiadomienia „Problem z hali” tej pozycji u wszystkich odbiorców.
--    Stara sygnatura (text, bigint, jsonb) jest usuwana — nowa z domyślnym p_co_zrobiono przyjmuje te same
--    wywołania z trzema argumentami (bez dwóch wersji PostgREST zgłaszałby niejednoznaczność).
-- 3) ack_station_problem: kierownik tylko w swoim zakresie (can_write_* + zakres kierownika działu);
--    „Przyjąłem” oznacza jako przeczytane powiadomienia „Problem z hali” innych kierowników tej pozycji.
-- 4) notify_station_problem: odbiorcy według powodu — „Brak szyby / okuć / materiału” także kierownik magazynu
--    i magazynierzy, pozostałe powody bez kierownika magazynu; reklamacja: numer reklamacji w treści
--    i link_complaint_id; zgłaszający (nie kierownik) odwołał → kierownicy dostają „Zgłoszenie odwołane”;
--    „Problem załatwiony” do zgłaszającego z tym, co zrobiono.
-- 5) correct_warehouse_document: wynik zd_statusy = [{zd, status_przed, status_po}] dla każdego ZD ruszonego
--    korektą (okno pisze właściwy status: „częściowo przyjęte” albo „wysłane — nic nie przyjęte”);
--    rezerwacje_zlecen = liczba RÓŻNYCH zleceń w całym dokumencie (dotąd suma po pozycjach). zd_otwarte zostaje.
-- 6) Audyt worker_stages (przypisania ludzi do etapów) — ten sam trigger audit_trigger_fn co inne tabele.
-- DO WDROŻENIA (uruchamia właściciel). Plik można uruchamiać wielokrotnie.

-- ── 1) Powiadomienie → reklamacja ─────────────────────────────────────────────
alter table public.notifications add column if not exists link_complaint_id bigint;
comment on column public.notifications.link_complaint_id is
  'Reklamacja, której dotyczy powiadomienie (problem z hali przy reklamacji) — klik otwiera podzakładkę Reklamacje.';

-- ── Pomocnicze (wewnętrzne, bez prawa wywołania dla klientów) ───────────────────

-- Powody „brak materiału” — te same napisy co PROBLEM_POWODY w src/lib/orderProblem.ts
create or replace function public._station_problem_material(p_reason text)
 returns boolean
 language sql
 immutable
 set search_path to 'public'
as $function$
  select lower(btrim(coalesce(p_reason, ''))) in ('brak szyby', 'brak okuć', 'brak materiału');
$function$;

revoke all on function public._station_problem_material(text) from public, anon, authenticated;
grant execute on function public._station_problem_material(text) to service_role;

-- Kto dostaje powiadomienie o problemie (i o odwołaniu): kierownicy jak dotąd (kierownik działu tylko w swoim
-- zakresie), kierownik magazynu i magazynierzy tylko przy braku materiału.
create or replace function public._station_problem_odbiorcy(
  p_is_complaint boolean, p_id bigint, p_category text, p_linked bigint, p_extra jsonb,
  p_material boolean, p_pomin uuid)
 returns setof uuid
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select p.id
    from profiles p
   where public.notify_user_active(p.id)
     and p.id is distinct from p_pomin
     and (p.role in ('superadmin', 'admin', 'manager', 'kierownik_dzialu', 'kierownik_produkcji', 'kierownik_firmowy')
          or (p_material and p.role in ('kierownik_magazynu', 'magazynier')))
     and (p.role <> 'kierownik_dzialu'
          or p_category = any(coalesce(p.categories, '{}'::text[]))
          or (not p_is_complaint
              and public.profile_order_in_scope(p.id, p_id, p_category, p_linked, p_extra)));
$function$;

revoke all on function public._station_problem_odbiorcy(boolean, bigint, text, bigint, jsonb, boolean, uuid) from public, anon, authenticated;
grant execute on function public._station_problem_odbiorcy(boolean, bigint, text, bigint, jsonb, boolean, uuid) to service_role;

-- Czy pozycja jest w zakresie zalogowanego (kierownik działu — swoje kategorie i zlecenia z nimi spięte)
create or replace function public._station_problem_w_zakresie(p_target text, p_id bigint)
 returns boolean
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_o record;
  v_cats text[];
  v_role text;
begin
  if p_target = 'order' then
    select o.id, o.category, o.linked_order_id, o.extra_fields into v_o from orders o where o.id = p_id;
    if not found then
      return false;
    end if;
    return public.current_user_order_in_scope(v_o.id, v_o.category, v_o.linked_order_id, v_o.extra_fields);
  elsif p_target = 'complaint' then
    select p.role, coalesce(p.categories, '{}'::text[]) into v_role, v_cats from profiles p where p.id = auth.uid();
    if v_role is distinct from 'kierownik_dzialu' then
      return true;
    end if;
    return exists (
      select 1 from complaints c
       where c.id = p_id
         and (c.category = any(v_cats)
              or exists (select 1 from complaints x
                          where x.category = any(v_cats)
                            and (x.id = c.linked_complaint_id or x.linked_complaint_id = c.id)))
    );
  end if;
  return false;
end;
$function$;

revoke all on function public._station_problem_w_zakresie(text, bigint) from public, anon, authenticated;
grant execute on function public._station_problem_w_zakresie(text, bigint) to service_role;

-- „Problem z hali” / „Zgłoszenie odwołane” tej pozycji → przeczytane (sprawa przyjęta albo zamknięta)
create or replace function public._station_problem_przeczytane(p_target text, p_id bigint)
 returns void
 language sql
 security definer
 set search_path to 'public'
as $function$
  update notifications n
     set is_read = true
   where n.type = 'station_problem'
     and not n.is_read
     and n.title in ('Problem z hali', 'Zgłoszenie odwołane')
     and case when p_target = 'complaint'
              then n.link_complaint_id = p_id
              else n.link_complaint_id is null and n.link_order_id = p_id end;
$function$;

revoke all on function public._station_problem_przeczytane(text, bigint) from public, anon, authenticated;
grant execute on function public._station_problem_przeczytane(text, bigint) to service_role;

-- ── 2) set_station_problem ──────────────────────────────────────────────────────
drop function if exists public.set_station_problem(text, bigint, jsonb);

create or replace function public.set_station_problem(p_target text, p_id bigint, p_problem jsonb, p_co_zrobiono text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_extra jsonb;
  v_cur jsonb;
  v_old jsonb;
  v_problem jsonb := p_problem;
  v_clear boolean := p_problem is null or jsonb_typeof(p_problem) = 'null';
  v_patch jsonb;
  v_reporter uuid;
  v_manager boolean := public.current_user_is_manager();
  v_who text;
  v_wpis jsonb;
  v_hist jsonb;
begin
  if not v_clear then
    if jsonb_typeof(v_problem) <> 'object'
       or coalesce(trim(v_problem->>'reason'), '') = ''
       or exists (select 1 from jsonb_object_keys(v_problem) k where k not in ('reason', 'at', 'by')) then
      raise exception 'Nieprawidłowa flaga problemu';
    end if;
    -- kto zgłosił — z sesji, nie od klienta
    v_problem := v_problem || jsonb_build_object('by_id', auth.uid());
  end if;

  if p_target = 'order' then
    if not public.can_write_order_stage(p_id) then
      raise exception 'Brak uprawnień do zgłoszenia problemu na tym zleceniu' using errcode = '42501';
    end if;
    select extra_fields into v_cur from orders where id = p_id for update;
  elsif p_target = 'complaint' then
    if not public.can_write_complaint_stage(p_id) then
      raise exception 'Brak uprawnień do zgłoszenia problemu na tej reklamacji' using errcode = '42501';
    end if;
    select extra_fields into v_cur from complaints where id = p_id for update;
  else
    raise exception 'Nieznany cel flagi problemu: %', p_target;
  end if;
  if not found then
    raise exception 'Nie znaleziono pozycji (id %)', p_id;
  end if;

  v_old := case when jsonb_typeof(v_cur->'problem') = 'object' then v_cur->'problem' end;

  if v_clear then
    if v_old is null then
      return coalesce(v_cur, '{}'::jsonb); -- nic do zdjęcia (ktoś już zdjął)
    end if;
    v_reporter := nullif(coalesce(v_old->>'by_id', ''), '')::uuid;
    if auth.uid() is not null then
      if v_manager then
        if v_reporter is distinct from auth.uid() and not public._station_problem_w_zakresie(p_target, p_id) then
          raise exception 'Ten problem jest poza Twoim zakresem' using errcode = '42501';
        end if;
      elsif v_reporter is null or v_reporter <> auth.uid() then
        raise exception 'Problem zdejmuje kierownik albo osoba, która go zgłosiła' using errcode = '42501';
      end if;
    end if;

    select coalesce(nullif(trim(initials), ''), full_name, '') into v_who from profiles where id = auth.uid();
    v_wpis := jsonb_strip_nulls(jsonb_build_object(
      'powod', v_old->>'reason',
      'zgloszono_at', nullif(v_old->>'at', ''),
      'zglosil', nullif(v_old->>'by', ''),
      'przyjeto_at', nullif(v_old->>'seen_at', ''),
      'przyjal', nullif(v_old->>'seen_by', ''),
      'zamknieto_at', now(),
      'zamknal', nullif(v_who, ''),
      'co_zrobiono', nullif(left(btrim(coalesce(p_co_zrobiono, '')), 500), ''),
      'odwolane', case when not v_manager and v_reporter = auth.uid() then true end
    ));
    v_hist := case when jsonb_typeof(v_cur->'problem_historia') = 'array' then v_cur->'problem_historia' else '[]'::jsonb end;
    v_patch := jsonb_build_object('problem', 'null'::jsonb, 'problem_historia', v_hist || jsonb_build_array(v_wpis));
    -- powiadomienia „Problem z hali” tej pozycji — sprawa zamknięta (przed zapisem: trigger doda nowe)
    perform public._station_problem_przeczytane(p_target, p_id);
  else
    v_patch := jsonb_build_object('problem', v_problem);
  end if;

  if p_target = 'order' then
    update orders set extra_fields = coalesce(extra_fields, '{}'::jsonb) || v_patch
     where id = p_id returning extra_fields into v_extra;
  else
    update complaints set extra_fields = coalesce(extra_fields, '{}'::jsonb) || v_patch
     where id = p_id returning extra_fields into v_extra;
  end if;
  return v_extra;
end;
$function$;

revoke all on function public.set_station_problem(text, bigint, jsonb, text) from public, anon;
grant execute on function public.set_station_problem(text, bigint, jsonb, text) to authenticated;

-- ── 3) ack_station_problem ──────────────────────────────────────────────────────
create or replace function public.ack_station_problem(p_target text, p_id bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_extra jsonb;
  v_who text;
begin
  if not public.current_user_is_manager() then
    raise exception 'Problem przyjmuje kierownik' using errcode = '42501';
  end if;
  if p_target = 'order' then
    if not public.can_write_order_stage(p_id) or not public._station_problem_w_zakresie('order', p_id) then
      raise exception 'Ten problem jest poza Twoim zakresem' using errcode = '42501';
    end if;
  elsif p_target = 'complaint' then
    if not public.can_write_complaint_stage(p_id) or not public._station_problem_w_zakresie('complaint', p_id) then
      raise exception 'Ten problem jest poza Twoim zakresem' using errcode = '42501';
    end if;
  else
    raise exception 'Nieznany cel flagi problemu: %', p_target;
  end if;
  select coalesce(nullif(trim(initials), ''), full_name, '') into v_who from profiles where id = auth.uid();

  -- inni kierownicy nie muszą już reagować na to zgłoszenie
  perform public._station_problem_przeczytane(p_target, p_id);

  if p_target = 'order' then
    update orders
       set extra_fields = jsonb_set(extra_fields, '{problem}',
             (extra_fields->'problem') || jsonb_build_object('seen_at', now(), 'seen_by', v_who))
     where id = p_id and jsonb_typeof(extra_fields->'problem') = 'object'
     returning extra_fields into v_extra;
  else
    update complaints
       set extra_fields = jsonb_set(extra_fields, '{problem}',
             (extra_fields->'problem') || jsonb_build_object('seen_at', now(), 'seen_by', v_who))
     where id = p_id and jsonb_typeof(extra_fields->'problem') = 'object'
     returning extra_fields into v_extra;
  end if;

  if not found then
    raise exception 'Na tej pozycji nie ma już zgłoszonego problemu';
  end if;
  return v_extra;
end;
$function$;

revoke all on function public.ack_station_problem(text, bigint) from public, anon;
grant execute on function public.ack_station_problem(text, bigint) to authenticated;

-- ── 4) notify_station_problem ───────────────────────────────────────────────────
create or replace function public.notify_station_problem()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_old jsonb := case when jsonb_typeof(old.extra_fields->'problem') = 'object' then old.extra_fields->'problem' end;
  v_new jsonb := case when jsonb_typeof(new.extra_fields->'problem') = 'object' then new.extra_fields->'problem' end;
  v_row jsonb := to_jsonb(new);
  v_is_complaint boolean := tg_table_name = 'complaints';
  v_what text;
  v_order_id bigint;
  v_complaint_id bigint;
  v_linked bigint;
  v_reporter uuid;
  v_ostatni jsonb;
  v_co text;
begin
  if v_is_complaint then
    v_what := 'Reklamacja ' || coalesce(nullif(v_row->>'complaint_number', ''), '?')
              || coalesce(' (zlecenie ' || nullif(v_row->>'order_number', '') || ')', '');
    v_order_id := (v_row->>'order_id')::bigint;
    v_complaint_id := new.id;
    v_linked := null;
  else
    v_what := 'Zlecenie ' || coalesce(nullif(v_row->>'order_number', ''), '?');
    v_order_id := new.id;
    v_complaint_id := null;
    v_linked := (v_row->>'linked_order_id')::bigint;
  end if;

  -- nowy problem albo zmieniony powód → kierownicy (przy braku materiału także magazyn)
  if v_new is not null and (v_old is null or coalesce(v_old->>'reason', '') <> coalesce(v_new->>'reason', '')) then
    insert into notifications (user_id, type, title, body, link_tab, link_order_id, link_complaint_id)
    select o.uid, 'station_problem', 'Problem z hali',
           v_what || ': ' || (v_new->>'reason') || coalesce(' — ' || nullif(v_new->>'by', ''), ''),
           new.category, v_order_id, v_complaint_id
      from public._station_problem_odbiorcy(v_is_complaint, new.id, new.category, v_linked, new.extra_fields,
                                            public._station_problem_material(v_new->>'reason'),
                                            nullif(coalesce(v_new->>'by_id', ''), '')::uuid) as o(uid);
    return new;
  end if;

  v_reporter := nullif(coalesce(v_old->>'by_id', ''), '')::uuid;

  -- zgłaszający (nie kierownik) sam zdjął flagę → kierownicy: „Zgłoszenie odwołane”
  if v_new is null and v_old is not null and v_reporter is not null and v_reporter = auth.uid()
     and not public.current_user_is_manager() then
    insert into notifications (user_id, type, title, body, link_tab, link_order_id, link_complaint_id)
    select o.uid, 'station_problem', 'Zgłoszenie odwołane',
           v_what || ': ' || (v_old->>'reason') || coalesce(' — ' || nullif(v_old->>'by', '') || ' odwołał(a) zgłoszenie', ' — zgłoszenie odwołane'),
           new.category, v_order_id, v_complaint_id
      from public._station_problem_odbiorcy(v_is_complaint, new.id, new.category, v_linked, new.extra_fields,
                                            public._station_problem_material(v_old->>'reason'), v_reporter) as o(uid);
    return new;
  end if;

  if v_reporter is null or v_reporter = auth.uid() then
    return new;
  end if;

  -- kierownik przyjął
  if v_new is not null and v_old is not null and v_old->>'seen_at' is null and v_new->>'seen_at' is not null then
    insert into notifications (user_id, type, title, body, link_tab, link_order_id, link_complaint_id)
    values (v_reporter, 'station_problem', 'Kierownik przyjął Twój problem',
            v_what || ': ' || (v_new->>'reason') || coalesce(' — przyjął ' || nullif(v_new->>'seen_by', ''), ''),
            new.category, v_order_id, v_complaint_id);
  -- flaga zdjęta (załatwione) — z tym, co zrobiono (ostatni wpis historii, dopisany przez set_station_problem)
  elsif v_new is null and v_old is not null then
    v_ostatni := case when jsonb_typeof(new.extra_fields->'problem_historia') = 'array'
                      then new.extra_fields->'problem_historia'->-1 end;
    if v_ostatni is not null and v_ostatni->>'powod' is not distinct from v_old->>'reason' then
      v_co := nullif(v_ostatni->>'co_zrobiono', '');
    end if;
    insert into notifications (user_id, type, title, body, link_tab, link_order_id, link_complaint_id)
    values (v_reporter, 'station_problem', 'Problem załatwiony',
            v_what || ': ' || (v_old->>'reason') || coalesce(' — ' || v_co, '') || ' — można pracować dalej',
            new.category, v_order_id, v_complaint_id);
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_notify_station_problem on public.orders;
create trigger trg_notify_station_problem
  after update of extra_fields on public.orders
  for each row
  when (old.extra_fields->'problem' is distinct from new.extra_fields->'problem')
  execute function public.notify_station_problem();

drop trigger if exists trg_notify_station_problem on public.complaints;
create trigger trg_notify_station_problem
  after update of extra_fields on public.complaints
  for each row
  when (old.extra_fields->'problem' is distinct from new.extra_fields->'problem')
  execute function public.notify_station_problem();

-- ── 5) correct_warehouse_document ───────────────────────────────────────────────
-- Logika jak w 20261211150000_korekta_mm_rezerwacje.sql; zmienione tylko liczenie wyniku
-- (zd_statusy, rezerwacje_zlecen jako liczba różnych zleceń w całym dokumencie).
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
  v_ids bigint[];
  v_order_ids bigint[] := '{}';
  v_zd_reopened text[] := '{}';
  v_zd_przed jsonb := '{}'::jsonb;
  v_zd_statusy jsonb;
  v_po_status_before text;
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
      select coalesce(sum(r_remaining), 0), array_agg(distinct r_order_id) filter (where r_order_id is not null)
        into v_moved, v_ids from upd;

      if v_moved > 0 then
        update warehouse_stock
           set reserved_quantity = greatest(coalesce(reserved_quantity, 0) - v_moved, 0), updated_at = now()
         where warehouse_id = v_orig.wt and component_id = v_comp;
        insert into warehouse_stock as ws (warehouse_id, component_id, quantity, reserved_quantity)
        values (v_orig.wf, v_comp, 0, v_moved)
        on conflict (warehouse_id, component_id)
        do update set reserved_quantity = coalesce(ws.reserved_quantity, 0) + v_moved, updated_at = now();
        v_moved_total := v_moved_total + v_moved;
        v_order_ids := v_order_ids || coalesce(v_ids, '{}'::bigint[]);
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
        -- status ZD sprzed PIERWSZEJ pozycji tej korekty (kolejne pozycje widzą już zmieniony)
        if not (v_zd_przed ? v_zd) then
          v_zd_przed := v_zd_przed || jsonb_build_object(v_zd, v_po_status_before);
        end if;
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
      end if;
    end if;

    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    raise exception 'Nic nie zmieniono — ilości po korekcie są takie same jak na dokumencie';
  end if;

  -- ZD ruszone korektą: status przed i po (po wszystkich pozycjach)
  select coalesce(jsonb_agg(jsonb_build_object('zd', k.key, 'status_przed', k.value #>> '{}', 'status_po', po.status) order by k.key), '[]'::jsonb),
         coalesce(array_agg(k.key order by k.key) filter (where k.value #>> '{}' = 'completed' and po.status is distinct from 'completed'), '{}'::text[])
    into v_zd_statusy, v_zd_reopened
    from jsonb_each(v_zd_przed) k
    left join purchase_orders po on po.zd_number = k.key;

  return jsonb_build_object(
    'pozycji', v_count,
    'dokument', p_ref,
    'rezerwacje_przeniesione', v_moved_total,
    'rezerwacje_zlecen', (select count(distinct x) from unnest(v_order_ids) as x),
    'zd_otwarte', to_jsonb(v_zd_reopened),
    'zd_statusy', v_zd_statusy
  );
end;
$function$;

revoke all on function public.correct_warehouse_document(text, text, jsonb, text, boolean) from public, anon;
grant execute on function public.correct_warehouse_document(text, text, jsonb, text, boolean) to authenticated, service_role;

-- ── 6) Audyt przypisań do etapów ────────────────────────────────────────────────
-- worker_stages ma kolumnę id (wymaga jej audit_trigger_fn) — przypisania zmienia Hala → Obsada i Użytkownicy.
drop trigger if exists audit_worker_stages on public.worker_stages;
create trigger audit_worker_stages
  after insert or update or delete on public.worker_stages
  for each row execute function public.audit_trigger_fn();
