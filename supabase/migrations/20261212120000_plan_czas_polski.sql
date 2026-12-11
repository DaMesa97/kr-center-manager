-- Zwiad 11.12: plan produkcji — „dziś” w czasie polskim (baza chodzi w UTC: 00:00–01:00/02:00 to był jeszcze wczoraj),
-- blokada kolejności przy dopisywaniu na ten sam dzień (dwa szybkie „Dodaj” dawały tę samą pozycję),
-- przeniesienie do zatwierdzonego tygodnia z innego tygodnia oznacza wpis jako dopisany.

CREATE OR REPLACE FUNCTION public.plan_powiadom(p_dzien date, p_tresc text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if p_dzien is null or p_dzien < (now() at time zone 'Europe/Warsaw')::date then
    return;
  end if;
  if not exists (
    select 1 from plan_produkcji_tydzien t
     where t.poniedzialek = date_trunc('week', p_dzien)::date and t.zatwierdzony_at is not null
  ) then
    return;
  end if;
  insert into notifications (user_id, type, title, body, link_tab)
  select p.id, 'plan_produkcji', 'Zmiana planu produkcji', p_tresc, 'Wysyłka'
    from profiles p
   where p.role = 'kierownik_magazynu'
     and p.id is distinct from auth.uid()
     and public.notify_user_active(p.id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.plan_przestaw(p_dzien date, p_order_ids bigint[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  i int;
begin
  if not public.plan_moze_edytowac() then
    raise exception 'Plan produkcji układa kierownik produkcji' using errcode = '42501';
  end if;
  if p_dzien is null or extract(isodow from p_dzien) not between 1 and 5 then
    raise exception 'Plan tylko na dni od poniedziałku do piątku';
  end if;
  for i in 1 .. coalesce(array_length(p_order_ids, 1), 0) loop
    update plan_produkcji
       set pozycja = i,
           przeniesione_z = case when dzien <> p_dzien and dzien < (now() at time zone 'Europe/Warsaw')::date then coalesce(przeniesione_z, dzien) else przeniesione_z end,
           dzien = p_dzien,
           updated_at = now()
     where order_id = p_order_ids[i];
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.plan_ustaw_dzien(p_order_id bigint, p_dzien date, p_pozycja integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_stary record;
  v_poz int;
  v_zatwierdzony boolean;
  v_opis text;
begin
  if not public.plan_moze_edytowac() then
    raise exception 'Plan produkcji układa kierownik produkcji' using errcode = '42501';
  end if;
  if p_dzien is null or extract(isodow from p_dzien) not between 1 and 5 then
    raise exception 'Plan tylko na dni od poniedziałku do piątku';
  end if;
  if not exists (select 1 from orders where id = p_order_id) then
    raise exception 'Nie znaleziono zlecenia (id %)', p_order_id;
  end if;

  -- jedna transakcja naraz na dany dzień — max(pozycja)+1 bez dubli
  perform pg_advisory_xact_lock(hashtext('plan_produkcji:' || p_dzien::text));
  v_poz := coalesce(p_pozycja, (select coalesce(max(pozycja), 0) + 1 from plan_produkcji where dzien = p_dzien));
  v_opis := public.plan_opis_zlecenia(p_order_id);
  select * into v_stary from plan_produkcji where order_id = p_order_id for update;

  if not found then
    select exists (
      select 1 from plan_produkcji_tydzien t
       where t.poniedzialek = date_trunc('week', p_dzien)::date and t.zatwierdzony_at is not null
    ) into v_zatwierdzony;
    insert into plan_produkcji (dzien, order_id, pozycja, dopisane, created_by)
    values (p_dzien, p_order_id, v_poz, v_zatwierdzony, auth.uid());
    perform public.plan_powiadom(p_dzien, 'Dopisano ' || v_opis || ' na ' || to_char(p_dzien, 'DD.MM'));
    return;
  end if;

  if v_stary.dzien = p_dzien then
    if p_pozycja is not null then
      update plan_produkcji set pozycja = p_pozycja, updated_at = now() where id = v_stary.id;
    end if;
    return;
  end if;

  update plan_produkcji
     set dzien = p_dzien,
         pozycja = v_poz,
         dopisane = dopisane or (
           date_trunc('week', v_stary.dzien) <> date_trunc('week', p_dzien)
           and exists (select 1 from plan_produkcji_tydzien t
                        where t.poniedzialek = date_trunc('week', p_dzien)::date and t.zatwierdzony_at is not null)),
         przeniesione_z = case when v_stary.dzien < (now() at time zone 'Europe/Warsaw')::date then coalesce(przeniesione_z, v_stary.dzien) else przeniesione_z end,
         updated_at = now()
   where id = v_stary.id;
  perform public.plan_powiadom(v_stary.dzien, 'Przeniesiono ' || v_opis || ' z ' || to_char(v_stary.dzien, 'DD.MM') || ' na ' || to_char(p_dzien, 'DD.MM'));
  if date_trunc('week', v_stary.dzien) <> date_trunc('week', p_dzien) then
    perform public.plan_powiadom(p_dzien, 'Przeniesiono ' || v_opis || ' z ' || to_char(v_stary.dzien, 'DD.MM') || ' na ' || to_char(p_dzien, 'DD.MM'));
  end if;
end;
$function$;
