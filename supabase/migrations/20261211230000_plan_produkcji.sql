-- 11.12.2026: Plan produkcji (makieta „Planer produkcji”, decyzje właściciela).
-- Kierownik produkcji w poniedziałek układa plan na cały tydzień: każdy dzień = zlecenia, które mają
-- być GOTOWE tego dnia. Potem w tygodniu dopisuje (plakietka DOPISANE). Hala: kolejność na „Moim
-- stanowisku” = kolejność planu. Logistyka widzi plan na biurku. Zastępuje PILNE i X/XX w kolejności.
--
-- Zlecenie jest w planie najwyżej raz (unique order_id): przeniesienie na inny dzień = zmiana dnia.
-- Co nie zdążyło (dzień minął, zlecenie niegotowe) program pokazuje na górze dzisiejszego planu
-- (liczone w aplikacji, bez zapisu). Przeniesienie takiego zlecenia zapamiętuje dzień, z którego
-- przyszło (przeniesione_z → plakietka „Z PT 11.12”).
--
-- Odczyt: każdy zalogowany z profilem. Zapis tylko przez RPC (security definer) — kierownik produkcji,
-- admin, superadmin, stary manager (i kierownik_firmowy, scalony z KP). Zmiana planu zatwierdzonego
-- tygodnia (dopisanie, usunięcie, przeniesienie na inny dzień) → powiadomienie dla kierowników magazynu.

create table if not exists public.plan_produkcji (
  id bigint generated always as identity primary key,
  dzien date not null,
  order_id bigint not null unique references public.orders(id) on delete cascade,
  pozycja int not null default 0,
  dopisane boolean not null default false,
  przeniesione_z date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint plan_produkcji_dzien_roboczy check (extract(isodow from dzien) between 1 and 5)
);
create index if not exists plan_produkcji_dzien on public.plan_produkcji (dzien, pozycja);

create table if not exists public.plan_produkcji_tydzien (
  poniedzialek date primary key check (extract(isodow from poniedzialek) = 1),
  zatwierdzony_at timestamptz,
  zatwierdzil uuid
);

alter table public.plan_produkcji enable row level security;
alter table public.plan_produkcji_tydzien enable row level security;

drop policy if exists plan_produkcji_odczyt on public.plan_produkcji;
create policy plan_produkcji_odczyt on public.plan_produkcji for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid()));
drop policy if exists plan_produkcji_tydzien_odczyt on public.plan_produkcji_tydzien;
create policy plan_produkcji_tydzien_odczyt on public.plan_produkcji_tydzien for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid()));

revoke all on public.plan_produkcji from anon;
revoke all on public.plan_produkcji_tydzien from anon;
revoke insert, update, delete on public.plan_produkcji from authenticated;
revoke insert, update, delete on public.plan_produkcji_tydzien from authenticated;
grant select on public.plan_produkcji to authenticated;
grant select on public.plan_produkcji_tydzien to authenticated;

-- realtime: hala i logistyka widzą dopiski od razu
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'plan_produkcji') then
    alter publication supabase_realtime add table public.plan_produkcji;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'plan_produkcji_tydzien') then
    alter publication supabase_realtime add table public.plan_produkcji_tydzien;
  end if;
end $$;

-- ── kto układa plan ──────────────────────────────────────────────────
create or replace function public.plan_moze_edytowac()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
     where id = auth.uid()
       and role in ('superadmin', 'admin', 'manager', 'kierownik_produkcji', 'kierownik_firmowy', 'kierownik_dzialu')
  );
$$;
revoke all on function public.plan_moze_edytowac() from public, anon;
grant execute on function public.plan_moze_edytowac() to authenticated;

-- ── powiadomienie logistyki o zmianie zatwierdzonego tygodnia ────────
create or replace function public.plan_powiadom(p_dzien date, p_tresc text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- tylko zatwierdzony tydzień i dzień nie z przeszłości
  if p_dzien is null or p_dzien < current_date then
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
$$;
revoke all on function public.plan_powiadom(date, text) from public, anon, authenticated;

create or replace function public.plan_opis_zlecenia(p_order_id bigint)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(o.category || ' ' || o.order_number, 'zlecenie ' || p_order_id)
         || coalesce(' (' || nullif(trim(o.company), '') || ')', '')
    from orders o where o.id = p_order_id;
$$;
revoke all on function public.plan_opis_zlecenia(bigint) from public, anon, authenticated;

-- ── RPC: dodaj zlecenie na dzień / przenieś na inny dzień (na koniec listy dnia) ──
create or replace function public.plan_ustaw_dzien(p_order_id bigint, p_dzien date, p_pozycja int default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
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
         -- zaległe (dzień planu minął) pamięta, skąd przyszło
         przeniesione_z = case when v_stary.dzien < current_date then coalesce(przeniesione_z, v_stary.dzien) else przeniesione_z end,
         updated_at = now()
   where id = v_stary.id;
  perform public.plan_powiadom(v_stary.dzien, 'Przeniesiono ' || v_opis || ' z ' || to_char(v_stary.dzien, 'DD.MM') || ' na ' || to_char(p_dzien, 'DD.MM'));
  if date_trunc('week', v_stary.dzien) <> date_trunc('week', p_dzien) then
    perform public.plan_powiadom(p_dzien, 'Przeniesiono ' || v_opis || ' z ' || to_char(v_stary.dzien, 'DD.MM') || ' na ' || to_char(p_dzien, 'DD.MM'));
  end if;
end;
$$;
revoke all on function public.plan_ustaw_dzien(bigint, date, int) from public, anon;
grant execute on function public.plan_ustaw_dzien(bigint, date, int) to authenticated;

-- ── RPC: usuń z planu ──
create or replace function public.plan_usun(p_order_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dzien date;
begin
  if not public.plan_moze_edytowac() then
    raise exception 'Plan produkcji układa kierownik produkcji' using errcode = '42501';
  end if;
  delete from plan_produkcji where order_id = p_order_id returning dzien into v_dzien;
  if v_dzien is not null then
    perform public.plan_powiadom(v_dzien, 'Usunięto z planu ' || public.plan_opis_zlecenia(p_order_id) || ' (' || to_char(v_dzien, 'DD.MM') || ')');
  end if;
end;
$$;
revoke all on function public.plan_usun(bigint) from public, anon;
grant execute on function public.plan_usun(bigint) to authenticated;

-- ── RPC: kolejność listy dnia (▲▼). Zaległe z wcześniejszych dni przechodzą na ten dzień
--        i pamiętają dzień, z którego przyszły. Bez powiadomień (kolejność to sprawa hali). ──
create or replace function public.plan_przestaw(p_dzien date, p_order_ids bigint[])
returns void
language plpgsql
security definer
set search_path = public
as $$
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
           przeniesione_z = case when dzien <> p_dzien and dzien < current_date then coalesce(przeniesione_z, dzien) else przeniesione_z end,
           dzien = p_dzien,
           updated_at = now()
     where order_id = p_order_ids[i];
  end loop;
end;
$$;
revoke all on function public.plan_przestaw(date, bigint[]) from public, anon;
grant execute on function public.plan_przestaw(date, bigint[]) to authenticated;

-- ── RPC: zatwierdź tydzień ──
create or replace function public.plan_zatwierdz_tydzien(p_poniedzialek date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.plan_moze_edytowac() then
    raise exception 'Plan produkcji zatwierdza kierownik produkcji' using errcode = '42501';
  end if;
  if p_poniedzialek is null or extract(isodow from p_poniedzialek) <> 1 then
    raise exception 'Tydzień planu zaczyna się w poniedziałek';
  end if;
  insert into plan_produkcji_tydzien (poniedzialek, zatwierdzony_at, zatwierdzil)
  values (p_poniedzialek, now(), auth.uid())
  on conflict (poniedzialek) do update
    set zatwierdzony_at = coalesce(plan_produkcji_tydzien.zatwierdzony_at, excluded.zatwierdzony_at),
        zatwierdzil = coalesce(plan_produkcji_tydzien.zatwierdzil, excluded.zatwierdzil);
end;
$$;
revoke all on function public.plan_zatwierdz_tydzien(date) from public, anon;
grant execute on function public.plan_zatwierdz_tydzien(date) to authenticated;
