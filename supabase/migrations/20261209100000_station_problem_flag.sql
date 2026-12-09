-- 09.12 (sesje ról, uwaga krytyczna hala): „⚠ Problem” z Mojego stanowiska.
-- 1) Pracownik hali nie mógł zapisać flagi: merge_order_extra_fields działa z prawami
--    wywołującego, a orders_update wpuszcza tylko kierowników → błąd „brak uprawnień”.
-- 2) Przy zadaniu z reklamacji flaga szła do orders z id REKLAMACJI (inne zlecenie).
-- Funkcja zmienia WYŁĄCZNIE klucz extra_fields.problem, na zleceniu albo reklamacji,
-- i tylko gdy osoba może oznaczać etapy tej pozycji (te same reguły co przy etapach).
create or replace function public.set_station_problem(p_target text, p_id bigint, p_problem jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_extra jsonb;
  v_patch jsonb := jsonb_build_object('problem', coalesce(p_problem, 'null'::jsonb));
begin
  if p_problem is not null and jsonb_typeof(p_problem) <> 'null' and (
       jsonb_typeof(p_problem) <> 'object'
       or coalesce(trim(p_problem->>'reason'), '') = ''
       or exists (select 1 from jsonb_object_keys(p_problem) k where k not in ('reason', 'at', 'by'))
     ) then
    raise exception 'Nieprawidłowa flaga problemu';
  end if;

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

revoke all on function public.set_station_problem(text, bigint, jsonb) from public, anon;
grant execute on function public.set_station_problem(text, bigint, jsonb) to authenticated;
