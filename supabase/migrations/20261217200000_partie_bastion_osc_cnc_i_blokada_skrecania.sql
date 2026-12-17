-- #181 / #182 (17.12.2026): partia ościeżnic Bastion robiona w całości.
--
-- 1) Komplet etapów partii (5× panele + 2× opaski) = etap OŚĆ CNC (oscieznica_cnc) na każdym zleceniu
--    partii — wpis z inicjałami osoby, która odhaczyła ostatni etap partii. Cofnięcie etapu partii
--    zdejmuje OŚĆ CNC tam, gdzie wpis pochodził z partii, a zlecenie nie jest jeszcze skręcone.
-- 2) Skręcanie ościeżnicy (oscieznica_skrecanie) zlecenia w OTWARTEJ partii czeka na komplet etapów
--    partii — trigger BEFORE UPDATE na orders. service_role / postgres (synchronizacja Excela) bez blokady.
-- 3) Partie, które komplet mają już dziś (partia 34) — OŚĆ CNC uzupełnione wstecz.

alter table public.bastion_batch_items
  add column if not exists osc_cnc_z_partii boolean not null default false;

comment on column public.bastion_batch_items.osc_cnc_z_partii is
  '#181: etap OŚĆ CNC na zleceniu wpisany automatycznie z kompletu etapów partii (cofnięcie etapu partii go zdejmuje)';

create or replace function public.bastion_batch_stages_complete(p_stages jsonb)
returns boolean
language sql
immutable
as $$
  select coalesce(bool_and(coalesce(trim(p_stages -> k ->> 'v'), '') <> ''), false)
  from unnest(public.bastion_batch_stage_keys()) as k;
$$;

create or replace function public.bastion_batch_set_stage(p_batch_id bigint, p_stage_key text, p_value text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_stages jsonb;
  v_before boolean;
  v_after boolean;
  v_initials text;
begin
  if not public.bastion_batch_can_mark() then
    raise exception 'Brak uprawnień do oznaczania etapów partii (etapy Bastion nie są przypisane do Twojego stanowiska)';
  end if;
  if not (p_stage_key = any(public.bastion_batch_stage_keys())) then
    raise exception 'Nieznany etap partii: %', p_stage_key;
  end if;
  select stages into v_stages from bastion_batches where id = p_batch_id for update;
  if v_stages is null then
    raise exception 'Partia % nie istnieje', p_batch_id;
  end if;
  v_before := public.bastion_batch_stages_complete(v_stages);
  if coalesce(trim(p_value), '') = '' then
    v_stages := v_stages - p_stage_key;
  else
    v_stages := v_stages || jsonb_build_object(p_stage_key, jsonb_build_object('v', trim(p_value), 'at', now(), 'by', auth.uid()));
  end if;
  update bastion_batches set stages = v_stages, updated_at = now() where id = p_batch_id;
  v_after := public.bastion_batch_stages_complete(v_stages);

  if v_after and not v_before then
    -- #181: komplet etapów partii → OŚĆ CNC na zleceniach partii (tylko puste komórki; wydane / anulowane pomijamy)
    v_initials := upper(trim(p_value));
    with upd as (
      update orders o
         set production_stages = coalesce(o.production_stages, '{}'::jsonb)
                                 || jsonb_build_object('oscieznica_cnc', v_initials)
        from bastion_batch_items bi
       where bi.batch_id = p_batch_id
         and bi.order_id = o.id
         and coalesce(trim(o.production_stages ->> 'oscieznica_cnc'), '') = ''
         and o.release_date is null
         and coalesce(o.extra_fields ->> 'cancelled', '') <> 'true'
       returning o.id
    )
    update bastion_batch_items bi
       set osc_cnc_z_partii = true
     where bi.batch_id = p_batch_id
       and bi.order_id in (select id from upd);
  elsif v_before and not v_after then
    -- cofnięty etap partii → OŚĆ CNC wpisane z partii znika (tylko zlecenia jeszcze nieskręcone)
    with cof as (
      update orders o
         set production_stages = coalesce(o.production_stages, '{}'::jsonb)
                                 || jsonb_build_object('oscieznica_cnc', '')
        from bastion_batch_items bi
       where bi.batch_id = p_batch_id
         and bi.order_id = o.id
         and bi.osc_cnc_z_partii
         and coalesce(trim(o.production_stages ->> 'oscieznica_skrecanie'), '') = ''
         and o.release_date is null
       returning o.id
    )
    update bastion_batch_items bi
       set osc_cnc_z_partii = false
     where bi.batch_id = p_batch_id
       and bi.order_id in (select id from cof);
  end if;

  return v_stages;
end;
$$;

-- #182: skręcanie w otwartej partii dopiero po komplecie etapów partii
create or replace function public.bastion_blokada_skrecania_przed_partia()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_b record;
  v_nowe text := coalesce(trim(new.production_stages ->> 'oscieznica_skrecanie'), '');
  v_brak text;
begin
  if new.category is distinct from 'Bastion' then
    return new;
  end if;
  -- tylko przejście pusto → skręcone (cofanie i stany specjalne „#…” bez blokady)
  if coalesce(trim(old.production_stages ->> 'oscieznica_skrecanie'), '') <> '' or v_nowe = '' or left(v_nowe, 1) = '#' then
    return new;
  end if;
  if coalesce(auth.role(), '') = 'service_role' or session_user = 'postgres' then
    return new;
  end if;
  select b.batch_no, b.stages
    into v_b
    from bastion_batch_items bi
    join bastion_batches b on b.id = bi.batch_id
   where bi.order_id = new.id
     and b.status = 'open'
   order by b.id desc
   limit 1;
  if not found or public.bastion_batch_stages_complete(v_b.stages) then
    return new;
  end if;
  select string_agg(x.k, ', ' order by x.ord)
    into v_brak
    from unnest(public.bastion_batch_stage_keys()) with ordinality as x(k, ord)
   where coalesce(trim(v_b.stages -> x.k ->> 'v'), '') = '';
  raise exception 'Skręcanie ościeżnicy czeka na komplet etapów partii % (brakuje: %). Najpierw panele i opaski całej partii.',
    v_b.batch_no, v_brak
    using errcode = 'P0410';
end;
$$;

drop trigger if exists trg_bastion_blokada_skrecania on public.orders;
create trigger trg_bastion_blokada_skrecania
  before update of production_stages on public.orders
  for each row
  execute function public.bastion_blokada_skrecania_przed_partia();

-- 3) uzupełnienie wstecz: otwarte partie z kompletem etapów (dziś partia 34) → OŚĆ CNC na zleceniach bez wpisu,
--    inicjały osoby, która odhaczyła ostatni etap partii
do $$
declare
  b record;
  v_initials text;
begin
  for b in
    select id, stages from bastion_batches
     where status = 'open' and public.bastion_batch_stages_complete(stages)
  loop
    select coalesce(nullif(trim(p.initials), ''), upper(trim(s.value ->> 'v')), 'T')
      into v_initials
      from jsonb_each(b.stages) s
      left join profiles p on p.id = nullif(s.value ->> 'by', '')::uuid
     order by s.value ->> 'at' desc nulls last
     limit 1;
    with upd as (
      update orders o
         set production_stages = coalesce(o.production_stages, '{}'::jsonb)
                                 || jsonb_build_object('oscieznica_cnc', v_initials)
        from bastion_batch_items bi
       where bi.batch_id = b.id
         and bi.order_id = o.id
         and coalesce(trim(o.production_stages ->> 'oscieznica_cnc'), '') = ''
         and o.release_date is null
         and coalesce(o.extra_fields ->> 'cancelled', '') <> 'true'
       returning o.id
    )
    update bastion_batch_items bi
       set osc_cnc_z_partii = true
     where bi.batch_id = b.id
       and bi.order_id in (select id from upd);
  end loop;
end
$$;
