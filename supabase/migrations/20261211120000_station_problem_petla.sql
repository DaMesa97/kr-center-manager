-- 11.12 (audyt UX etap 4, problem #5): pętla „problem z hali”.
-- Dotąd flaga problemu tylko barwiła wiersz — nikt nie dostawał powiadomienia,
-- zgłaszający nie wiedział, czy ktoś ją widział.
-- 1) set_station_problem zapisuje by_id (kto zgłosił, z auth.uid()) — do powiadomień zwrotnych.
-- 2) ack_station_problem: kierownik „Przyjąłem” → seen_at / seen_by na fladze.
-- 3) Trigger na orders i complaints: nowy problem → powiadomienie kierowników
--    (jak przy reklamacjach: KD tylko w swoim zakresie), przyjęcie i zdjęcie flagi
--    → powiadomienie dla zgłaszającego.

create or replace function public.set_station_problem(p_target text, p_id bigint, p_problem jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_extra jsonb;
  v_problem jsonb := p_problem;
  v_patch jsonb;
begin
  if v_problem is not null and jsonb_typeof(v_problem) <> 'null' then
    if jsonb_typeof(v_problem) <> 'object'
       or coalesce(trim(v_problem->>'reason'), '') = ''
       or exists (select 1 from jsonb_object_keys(v_problem) k where k not in ('reason', 'at', 'by')) then
      raise exception 'Nieprawidłowa flaga problemu';
    end if;
    -- kto zgłosił — z sesji, nie od klienta
    v_problem := v_problem || jsonb_build_object('by_id', auth.uid());
  end if;
  v_patch := jsonb_build_object('problem', coalesce(v_problem, 'null'::jsonb));

  if p_target = 'order' then
    if not public.can_write_order_stage(p_id) then
      raise exception 'Brak uprawnień do zgłoszenia problemu na tym zleceniu' using errcode = '42501';
    end if;
    update orders set extra_fields = coalesce(extra_fields, '{}'::jsonb) || v_patch
     where id = p_id returning extra_fields into v_extra;
  elsif p_target = 'complaint' then
    if not public.can_write_complaint_stage(p_id) then
      raise exception 'Brak uprawnień do zgłoszenia problemu na tej reklamacji' using errcode = '42501';
    end if;
    update complaints set extra_fields = coalesce(extra_fields, '{}'::jsonb) || v_patch
     where id = p_id returning extra_fields into v_extra;
  else
    raise exception 'Nieznany cel flagi problemu: %', p_target;
  end if;

  if not found then
    raise exception 'Nie znaleziono pozycji (id %)', p_id;
  end if;
  return v_extra;
end;
$$;

-- Kierownik: „Przyjąłem” — zgłaszający widzi, że ktoś się tym zajął.
create or replace function public.ack_station_problem(p_target text, p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_extra jsonb;
  v_who text;
begin
  if not public.current_user_is_manager() then
    raise exception 'Problem przyjmuje kierownik' using errcode = '42501';
  end if;
  select coalesce(nullif(trim(initials), ''), full_name, '') into v_who from profiles where id = auth.uid();

  if p_target = 'order' then
    update orders
       set extra_fields = jsonb_set(extra_fields, '{problem}',
             (extra_fields->'problem') || jsonb_build_object('seen_at', now(), 'seen_by', v_who))
     where id = p_id and jsonb_typeof(extra_fields->'problem') = 'object'
     returning extra_fields into v_extra;
  elsif p_target = 'complaint' then
    update complaints
       set extra_fields = jsonb_set(extra_fields, '{problem}',
             (extra_fields->'problem') || jsonb_build_object('seen_at', now(), 'seen_by', v_who))
     where id = p_id and jsonb_typeof(extra_fields->'problem') = 'object'
     returning extra_fields into v_extra;
  else
    raise exception 'Nieznany cel flagi problemu: %', p_target;
  end if;

  if not found then
    raise exception 'Na tej pozycji nie ma już zgłoszonego problemu';
  end if;
  return v_extra;
end;
$$;

grant execute on function public.ack_station_problem(text, bigint) to authenticated;

create or replace function public.notify_station_problem()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_old jsonb := case when jsonb_typeof(old.extra_fields->'problem') = 'object' then old.extra_fields->'problem' end;
  v_new jsonb := case when jsonb_typeof(new.extra_fields->'problem') = 'object' then new.extra_fields->'problem' end;
  v_is_complaint boolean := tg_table_name = 'complaints';
  v_nr text := coalesce(new.order_number, '?');
  v_what text;
  v_order_id bigint;
  v_reporter uuid;
begin
  if v_is_complaint then
    v_what := 'reklamacja ' || v_nr;
    v_order_id := (to_jsonb(new)->>'order_id')::bigint;
  else
    v_what := 'zlecenie ' || v_nr;
    v_order_id := new.id;
  end if;

  -- nowy problem albo zmieniony powód → kierownicy
  if v_new is not null and (v_old is null or coalesce(v_old->>'reason', '') <> coalesce(v_new->>'reason', '')) then
    insert into notifications (user_id, type, title, body, link_tab, link_order_id)
    select p.id, 'station_problem', 'Problem z hali',
           initcap(v_what) || ': ' || (v_new->>'reason')
             || coalesce(' — ' || nullif(v_new->>'by', ''), ''),
           new.category, v_order_id
      from profiles p
     where public.notify_user_active(p.id)
       and p.id is distinct from nullif(coalesce(v_new->>'by_id', ''), '')::uuid
       and p.role in ('superadmin', 'admin', 'manager', 'kierownik_dzialu', 'kierownik_magazynu',
                      'kierownik_produkcji', 'kierownik_firmowy')
       and (p.role <> 'kierownik_dzialu'
            or new.category = any(coalesce(p.categories, '{}'::text[]))
            or (not v_is_complaint
                and public.profile_order_in_scope(p.id, new.id, new.category,
                                                  (to_jsonb(new)->>'linked_order_id')::bigint, new.extra_fields)));
    return new;
  end if;

  v_reporter := nullif(coalesce(v_old->>'by_id', ''), '')::uuid;
  if v_reporter is null or v_reporter = auth.uid() then
    return new;
  end if;

  -- kierownik przyjął
  if v_new is not null and v_old is not null and v_old->>'seen_at' is null and v_new->>'seen_at' is not null then
    insert into notifications (user_id, type, title, body, link_tab, link_order_id)
    values (v_reporter, 'station_problem', 'Kierownik przyjął Twój problem',
            initcap(v_what) || ': ' || (v_new->>'reason') || coalesce(' — przyjął ' || nullif(v_new->>'seen_by', ''), ''),
            new.category, v_order_id);
  -- flaga zdjęta (załatwione)
  elsif v_new is null and v_old is not null then
    insert into notifications (user_id, type, title, body, link_tab, link_order_id)
    values (v_reporter, 'station_problem', 'Problem załatwiony',
            initcap(v_what) || ': ' || (v_old->>'reason') || ' — można pracować dalej',
            new.category, v_order_id);
  end if;
  return new;
end;
$$;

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
