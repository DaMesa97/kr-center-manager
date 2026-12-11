-- 11.12.2026 TOP 4 (audyt iteracja 3): nową reklamację zakłada także biuro (obsługa klienta).
-- 1) complaints_insert: kierownik albo obsluga_klienta.
-- 2) Disting Plus: reklamacja STA wstawiana z linked_complaint_id → noga Disting dostaje link zwrotny
--    w triggerze (security definer). Dotąd robił to osobny UPDATE z aplikacji, który RLS wpuszcza
--    tylko kierownikowi — dla biura link zwrotny by nie powstał.

drop policy if exists complaints_insert on public.complaints;
create policy complaints_insert on public.complaints
  for insert to authenticated
  with check (
    public.current_user_is_manager()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'obsluga_klienta')
  );

create or replace function public.complaints_link_zwrotny()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  update complaints
     set linked_complaint_id = new.id
   where id = new.linked_complaint_id
     and linked_complaint_id is null;
  return null;
end;
$function$;

revoke all on function public.complaints_link_zwrotny() from public, anon, authenticated;

drop trigger if exists trg_complaints_link_zwrotny on public.complaints;
create trigger trg_complaints_link_zwrotny
  after insert on public.complaints
  for each row
  when (new.linked_complaint_id is not null)
  execute function public.complaints_link_zwrotny();
