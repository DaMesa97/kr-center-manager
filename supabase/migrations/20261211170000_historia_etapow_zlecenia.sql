-- 11.12.2026 (audyt UX iteracja 3, Paczka 1, U1/U69): historia etapów na karcie zlecenia.
-- Karta (KartaZlecenia.tsx) czytała audit_log wprost, a polityka audit_log_select_manager wpuszcza tylko
-- kierowników — biuro i hala widziały „Brak zapisanych zmian etapów”, choć zmiany były.
-- Teraz: funkcja zwraca WYŁĄCZNIE zmiany etapów (production_stages) jednego zlecenia, po jednym wierszu
-- na zmieniony etap: kiedy, kto (inicjały z profilu, inaczej imię i nazwisko / e-mail), etap, było → jest.
-- Reszta audit_log (inne pola, inne tabele) dalej tylko dla kierowników.
-- Dostęp: zalogowany z profilem, zlecenie istnieje i jest w zakresie (kierownik działu — swoje kategorie
-- i zlecenia z nimi spięte; pozostałe role jak lista zleceń) — current_user_order_in_scope.
-- Aplikacja do czasu wgrania woła starą drogę (błąd PGRST202 = brak funkcji).
-- DO WDROŻENIA (uruchamia właściciel).

-- production_stages w audit_log bywa obiektem; na wszelki wypadek obsługa tekstu z JSON-em
create or replace function public._historia_etapy_obiekt(p jsonb)
 returns jsonb
 language plpgsql
 immutable
 set search_path to 'public'
as $function$
begin
  if p is null then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p) = 'object' then
    return p;
  end if;
  if jsonb_typeof(p) = 'string' then
    begin
      p := (p #>> '{}')::jsonb;
      if jsonb_typeof(p) = 'object' then
        return p;
      end if;
    exception when others then
      return '{}'::jsonb;
    end;
  end if;
  return '{}'::jsonb;
end;
$function$;

revoke all on function public._historia_etapy_obiekt(jsonb) from public, anon, authenticated;
grant execute on function public._historia_etapy_obiekt(jsonb) to service_role;

create or replace function public.historia_etapow_zlecenia(p_order_id bigint)
 returns table (kiedy timestamptz, kto text, etap text, bylo text, jest text)
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_order record;
begin
  if auth.uid() is null then
    raise exception 'Brak zalogowanego użytkownika' using errcode = '42501';
  end if;
  if not exists (select 1 from profiles p where p.id = auth.uid()) then
    raise exception 'Brak profilu użytkownika' using errcode = '42501';
  end if;

  select o.id, o.category, o.linked_order_id, o.extra_fields
    into v_order
    from orders o
   where o.id = p_order_id;
  if not found then
    return; -- zlecenia nie ma (archiwum / usunięte) — pusta historia
  end if;
  if not public.current_user_order_in_scope(v_order.id, v_order.category, v_order.linked_order_id, v_order.extra_fields) then
    raise exception 'Brak dostępu do tego zlecenia' using errcode = '42501';
  end if;

  return query
  with wpisy as (
    select a.id,
           a.created_at,
           a.user_id,
           a.user_email,
           public._historia_etapy_obiekt(a.old_data -> 'production_stages') as stare,
           public._historia_etapy_obiekt(a.new_data -> 'production_stages') as nowe
      from audit_log a
     where a.table_name = 'orders'
       and a.record_id = p_order_id::text
       and 'production_stages' = any(a.changed_fields)
     order by a.created_at desc, a.id desc
     limit 500
  ),
  zmiany as (
    select w.id,
           w.created_at,
           w.user_id,
           w.user_email,
           k.klucz,
           coalesce(btrim(w.stare ->> k.klucz), '') as bylo,
           coalesce(btrim(w.nowe ->> k.klucz), '') as jest
      from wpisy w
      cross join lateral (
        select jsonb_object_keys(w.stare) as klucz
        union
        select jsonb_object_keys(w.nowe)
      ) k
  )
  select z.created_at as kiedy,
         coalesce(nullif(btrim(pr.initials), ''), nullif(btrim(pr.full_name), ''), z.user_email) as kto,
         z.klucz as etap,
         z.bylo,
         z.jest
    from zmiany z
    left join profiles pr on pr.id = z.user_id
   where z.bylo is distinct from z.jest
   order by z.created_at asc, z.id asc, z.klucz asc;
end;
$function$;

comment on function public.historia_etapow_zlecenia(bigint) is
  'Karta zlecenia: zmiany etapów (production_stages) jednego zlecenia z audit_log — kiedy, kto, etap, było → jest. Dla każdej roli z dostępem do zlecenia.';

revoke all on function public.historia_etapow_zlecenia(bigint) from public, anon;
grant execute on function public.historia_etapow_zlecenia(bigint) to authenticated, service_role;
