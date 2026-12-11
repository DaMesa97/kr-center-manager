-- 11.12.2026 (noc), ustalenia: plan produkcji układa INNA osoba w każdej kategorii (STA — Paweł Popek, ST — Michał,
-- Bastion — Andrzej…). Pierwsza wersja (20261211230000) miała jeden plan na firmę: „Zatwierdź tydzień” zamykał
-- wszystkie kategorie naraz, a kierownik działu STA mógł przestawiać Bastion. Teraz:
--  • zatwierdzenie tygodnia per kategoria (plan_produkcji_tydzien: klucz poniedziałek + kategoria),
--  • kierownik działu edytuje tylko zlecenia ze swojego zakresu (current_user_order_in_scope — z partnerami
--    Disting Plus / Titan), zatwierdza tylko swoje kategorie; admin / KP / superadmin — wszystko,
--  • powiadomienie o zmianie zatwierdzonego planu sprawdza zatwierdzenie kategorii zlecenia.
-- Tabela tygodni była pusta (nikt jeszcze nie planował) — zmiana klucza bez przenoszenia danych.

do $$
begin
  if exists (select 1 from public.plan_produkcji_tydzien) then
    raise exception 'plan_produkcji_tydzien nie jest pusta — migracja zakłada pustą tabelę';
  end if;
end $$;

alter table public.plan_produkcji_tydzien drop constraint if exists plan_produkcji_tydzien_pkey;
alter table public.plan_produkcji_tydzien add column if not exists kategoria text not null;
alter table public.plan_produkcji_tydzien add primary key (poniedzialek, kategoria);

-- ── kto może: kategoria (zatwierdzanie) i konkretne zlecenie (dopisywanie, przestawianie, usuwanie) ──
create or replace function public.plan_moze_edytowac_kategorie(p_kategoria text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid()
       and p.role in ('superadmin', 'admin', 'manager', 'kierownik_produkcji', 'kierownik_firmowy', 'kierownik_dzialu')
       and (p.role <> 'kierownik_dzialu' or p_kategoria = any(coalesce(p.categories, '{}'::text[])))
  );
$$;
revoke all on function public.plan_moze_edytowac_kategorie(text) from public, anon;
grant execute on function public.plan_moze_edytowac_kategorie(text) to authenticated;

create or replace function public.plan_moze_edytowac_zlecenie(p_order_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.plan_moze_edytowac()
     and exists (
       select 1 from public.orders o
        where o.id = p_order_id
          and public.current_user_order_in_scope(o.id, o.category, o.linked_order_id, o.extra_fields)
     );
$$;
revoke all on function public.plan_moze_edytowac_zlecenie(bigint) from public, anon;
grant execute on function public.plan_moze_edytowac_zlecenie(bigint) to authenticated;

-- ── czy tydzień kategorii zatwierdzony ──
create or replace function public.plan_tydzien_zatwierdzony(p_dzien date, p_kategoria text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.plan_produkcji_tydzien t
     where t.poniedzialek = date_trunc('week', p_dzien)::date
       and t.kategoria = p_kategoria
       and t.zatwierdzony_at is not null
  );
$$;
revoke all on function public.plan_tydzien_zatwierdzony(date, text) from public, anon;
grant execute on function public.plan_tydzien_zatwierdzony(date, text) to authenticated;

-- ── powiadomienie: tylko gdy tydzień TEJ kategorii zatwierdzony ──
drop function if exists public.plan_powiadom(date, text);
create or replace function public.plan_powiadom(p_dzien date, p_tresc text, p_kategoria text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_dzien is null or p_dzien < (now() at time zone 'Europe/Warsaw')::date then
    return;
  end if;
  if not public.plan_tydzien_zatwierdzony(p_dzien, p_kategoria) then
    return;
  end if;
  insert into notifications (user_id, type, title, body, link_tab)
  select p.id, 'plan_produkcji', 'Zmiana planu produkcji', p_tresc, 'Wysyłka'
    from profiles p
   where p.role = 'kierownik_magazynu'
     and p.id is distinct from auth.uid()
     and public.notify_user_active(p.id);
end;
$$;
revoke all on function public.plan_powiadom(date, text, text) from public, anon;

-- ── dopisz / przenieś ──
create or replace function public.plan_ustaw_dzien(p_order_id bigint, p_dzien date, p_pozycja int default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stary record;
  v_poz int;
  v_kat text;
  v_opis text;
begin
  if p_dzien is null or extract(isodow from p_dzien) not between 1 and 5 then
    raise exception 'Plan tylko na dni od poniedziałku do piątku';
  end if;
  select category into v_kat from orders where id = p_order_id;
  if not found then
    raise exception 'Nie znaleziono zlecenia (id %)', p_order_id;
  end if;
  if not public.plan_moze_edytowac_zlecenie(p_order_id) then
    raise exception 'Plan tej kategorii układa jej kierownik' using errcode = '42501';
  end if;

  -- jedna transakcja naraz na dany dzień — max(pozycja)+1 bez dubli
  perform pg_advisory_xact_lock(hashtext('plan_produkcji:' || p_dzien::text));
  v_poz := coalesce(p_pozycja, (select coalesce(max(pozycja), 0) + 1 from plan_produkcji where dzien = p_dzien));
  v_opis := public.plan_opis_zlecenia(p_order_id);
  select * into v_stary from plan_produkcji where order_id = p_order_id for update;

  if not found then
    insert into plan_produkcji (dzien, order_id, pozycja, dopisane, created_by)
    values (p_dzien, p_order_id, v_poz, public.plan_tydzien_zatwierdzony(p_dzien, v_kat), auth.uid());
    perform public.plan_powiadom(p_dzien, 'Dopisano ' || v_opis || ' na ' || to_char(p_dzien, 'DD.MM'), v_kat);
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
           and public.plan_tydzien_zatwierdzony(p_dzien, v_kat)),
         przeniesione_z = case when v_stary.dzien < (now() at time zone 'Europe/Warsaw')::date then coalesce(przeniesione_z, v_stary.dzien) else przeniesione_z end,
         updated_at = now()
   where id = v_stary.id;
  perform public.plan_powiadom(v_stary.dzien, 'Przeniesiono ' || v_opis || ' z ' || to_char(v_stary.dzien, 'DD.MM') || ' na ' || to_char(p_dzien, 'DD.MM'), v_kat);
  if date_trunc('week', v_stary.dzien) <> date_trunc('week', p_dzien) then
    perform public.plan_powiadom(p_dzien, 'Przeniesiono ' || v_opis || ' z ' || to_char(v_stary.dzien, 'DD.MM') || ' na ' || to_char(p_dzien, 'DD.MM'), v_kat);
  end if;
end;
$$;
revoke all on function public.plan_ustaw_dzien(bigint, date, int) from public, anon;
grant execute on function public.plan_ustaw_dzien(bigint, date, int) to authenticated;

-- ── usuń z planu ──
create or replace function public.plan_usun(p_order_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dzien date;
  v_kat text;
begin
  if not public.plan_moze_edytowac_zlecenie(p_order_id) then
    raise exception 'Plan tej kategorii układa jej kierownik' using errcode = '42501';
  end if;
  select category into v_kat from orders where id = p_order_id;
  delete from plan_produkcji where order_id = p_order_id returning dzien into v_dzien;
  if v_dzien is not null then
    perform public.plan_powiadom(v_dzien, 'Usunięto z planu ' || public.plan_opis_zlecenia(p_order_id) || ' (' || to_char(v_dzien, 'DD.MM') || ')', v_kat);
  end if;
end;
$$;
revoke all on function public.plan_usun(bigint) from public, anon;
grant execute on function public.plan_usun(bigint) to authenticated;

-- ── kolejność dnia (▲▼) — wszystkie zlecenia z listy muszą być w zakresie edytującego ──
create or replace function public.plan_przestaw(p_dzien date, p_order_ids bigint[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  i int;
begin
  if p_dzien is null or extract(isodow from p_dzien) not between 1 and 5 then
    raise exception 'Plan tylko na dni od poniedziałku do piątku';
  end if;
  if not public.plan_moze_edytowac()
     or exists (select 1 from unnest(p_order_ids) x where not public.plan_moze_edytowac_zlecenie(x)) then
    raise exception 'Plan tej kategorii układa jej kierownik' using errcode = '42501';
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
$$;
revoke all on function public.plan_przestaw(date, bigint[]) from public, anon;
grant execute on function public.plan_przestaw(date, bigint[]) to authenticated;

-- ── zatwierdź tydzień KATEGORII ──
drop function if exists public.plan_zatwierdz_tydzien(date);
create or replace function public.plan_zatwierdz_tydzien(p_poniedzialek date, p_kategoria text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_kategoria is null or p_kategoria = '' then
    raise exception 'Wybierz kategorię planu';
  end if;
  if not public.plan_moze_edytowac_kategorie(p_kategoria) then
    raise exception 'Plan tej kategorii zatwierdza jej kierownik' using errcode = '42501';
  end if;
  if p_poniedzialek is null or extract(isodow from p_poniedzialek) <> 1 then
    raise exception 'Tydzień planu zaczyna się w poniedziałek';
  end if;
  insert into plan_produkcji_tydzien (poniedzialek, kategoria, zatwierdzony_at, zatwierdzil)
  values (p_poniedzialek, p_kategoria, now(), auth.uid())
  on conflict (poniedzialek, kategoria) do update
    set zatwierdzony_at = coalesce(plan_produkcji_tydzien.zatwierdzony_at, excluded.zatwierdzony_at),
        zatwierdzil = coalesce(plan_produkcji_tydzien.zatwierdzil, excluded.zatwierdzil);
end;
$$;
revoke all on function public.plan_zatwierdz_tydzien(date, text) from public, anon;
grant execute on function public.plan_zatwierdz_tydzien(date, text) to authenticated;
