-- 03.12 (Tymek: „dodajmy też osobę odpowiedzialną za leada, brakuje tego teraz”).
-- Decyzje: opiekun = kto pierwszy obsłużył klienta (telefon: kto odebrał w Ringostacie; mail: właściciel skrzynki — kontakt@ bez
-- właściciela; oferta: handlowiec; klient dodany ręcznie: kto dodał); zmiana ręczna na karcie klienta; w Do zrobienia i Klientach
-- filtr „Moje / Wszystkie” (aplikacja).
--   crm.leady.opiekun (auth.users) + wpis w historii przy ręcznej zmianie;
--   automat tylko USTAWIA brakującego opiekuna (nigdy nie przepina);
--   crm.uzytkownicy_crm() — lista osób z dostępem do CRM (superadmin + crm.dostep) do wyboru w aplikacji;
--   wstecz: opiekun z najwcześniejszego kontaktu (rozmowa / mail / oferta), który ma przypisaną osobę.

alter table crm.leady add column if not exists opiekun uuid references auth.users(id) on delete set null;
create index if not exists leady_opiekun_idx on crm.leady (opiekun);

-- osoba z dostępem do CRM (superadmin albo crm.dostep)
create or replace function crm.czy_uzytkownik_crm(p_user uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select p_user is not null and (
    exists (select 1 from public.profiles p where p.id = p_user and p.role = 'superadmin')
    or exists (select 1 from crm.dostep d where d.user_id = p_user))
$$;

create or replace function crm.uzytkownik_z_emaila(p_email text)
returns uuid language sql stable security definer set search_path to '' as $$
  select u.id from auth.users u
   where lower(u.email) = lower(btrim(coalesce(p_email, ''))) and btrim(coalesce(p_email, '')) <> ''
     and crm.czy_uzytkownik_crm(u.id)
   limit 1
$$;

create or replace function crm.uzytkownicy_crm()
returns table (id uuid, nazwa text)
language sql stable security definer set search_path to '' as $$
  select p.id, coalesce(nullif(btrim(p.full_name), ''), u.email) as nazwa
    from public.profiles p join auth.users u on u.id = p.id
   where public.current_user_has_crm() and crm.czy_uzytkownik_crm(p.id)
   order by 2
$$;

create or replace function crm.ustaw_opiekuna_jesli_brak(p_lead uuid, p_user uuid)
returns void language sql security definer set search_path to '' as $$
  update crm.leady set opiekun = p_user
   where id = p_lead and opiekun is null and p_user is not null and crm.czy_uzytkownik_crm(p_user)
$$;

-- nowy klient dodany ręcznie w aplikacji: opiekun = kto dodał
create or replace function crm.leady_opiekun_domyslny()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.opiekun is null and auth.uid() is not null and crm.czy_uzytkownik_crm(auth.uid()) then
    new.opiekun := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists leady_opiekun_domyslny on crm.leady;
create trigger leady_opiekun_domyslny before insert on crm.leady
  for each row execute function crm.leady_opiekun_domyslny();

-- ręczna zmiana opiekuna → wpis w historii
create or replace function crm.leady_opiekun_historia()
returns trigger language plpgsql security definer set search_path to '' as $$
declare kto_nowy text; kto_stary text;
begin
  if auth.uid() is null or new.opiekun is not distinct from old.opiekun then return new; end if;
  select coalesce(nullif(btrim(full_name), ''), 'ktoś') into kto_nowy from public.profiles where id = new.opiekun;
  select coalesce(nullif(btrim(full_name), ''), 'ktoś') into kto_stary from public.profiles where id = old.opiekun;
  insert into crm.zdarzenia (lead_id, typ, opis, kto, dane)
  values (new.id, 'opiekun',
    case when new.opiekun is null then 'Bez opiekuna' || coalesce(' (było: ' || kto_stary || ')', '') || '.'
         else 'Opiekun: ' || coalesce(kto_nowy, 'ktoś') || coalesce(' (było: ' || kto_stary || ')', '') || '.' end,
    auth.uid(), jsonb_build_object('opiekun', new.opiekun, 'poprzedni', old.opiekun));
  return new;
end $$;
drop trigger if exists leady_opiekun_historia on crm.leady;
create trigger leady_opiekun_historia after update of opiekun on crm.leady
  for each row execute function crm.leady_opiekun_historia();

-- rozmowa: kto odebrał / dzwonił (Ringostat employee_email)
create or replace function crm.rozmowy_opiekun()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.lead_id is not null then
    perform crm.ustaw_opiekuna_jesli_brak(new.lead_id, crm.uzytkownik_z_emaila(new.raw ->> 'employee_email'));
  end if;
  return new;
end $$;
drop trigger if exists rozmowy_opiekun on crm.rozmowy;
create trigger rozmowy_opiekun after insert or update of lead_id on crm.rozmowy
  for each row when (new.lead_id is not null) execute function crm.rozmowy_opiekun();

-- mail: właściciel skrzynki (wspólna kontakt@ nie ma właściciela → bez zmian)
create or replace function crm.maile_opiekun()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.lead_id is not null and new.skrzynka_id is not null then
    perform crm.ustaw_opiekuna_jesli_brak(new.lead_id, (select s.user_id from crm.skrzynki s where s.id = new.skrzynka_id));
  end if;
  return new;
end $$;
drop trigger if exists maile_opiekun on crm.maile;
create trigger maile_opiekun after insert or update of lead_id on crm.maile
  for each row when (new.lead_id is not null) execute function crm.maile_opiekun();

-- oferta: handlowiec, który ją zlecił
create or replace function crm.oferty_opiekun()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.lead_id is not null and new.handlowiec is not null then
    perform crm.ustaw_opiekuna_jesli_brak(new.lead_id, new.handlowiec);
  end if;
  return new;
end $$;
drop trigger if exists oferty_opiekun on crm.oferty;
create trigger oferty_opiekun after insert on crm.oferty
  for each row execute function crm.oferty_opiekun();

revoke all on function crm.czy_uzytkownik_crm(uuid) from public, anon;
revoke all on function crm.uzytkownik_z_emaila(text) from public, anon, authenticated;
revoke all on function crm.ustaw_opiekuna_jesli_brak(uuid, uuid) from public, anon, authenticated;
revoke all on function crm.uzytkownicy_crm() from public, anon;
grant execute on function crm.uzytkownicy_crm() to authenticated;
grant execute on function crm.czy_uzytkownik_crm(uuid) to authenticated;

-- wstecz: najwcześniejszy kontakt z przypisaną osobą
with kand as (
  select r.lead_id, coalesce(r.data_rozmowy, r.created_at) kiedy, crm.uzytkownik_z_emaila(r.raw ->> 'employee_email') kto
    from crm.rozmowy r where r.lead_id is not null
  union all
  select m.lead_id, coalesce(m.data, m.created_at), s.user_id
    from crm.maile m join crm.skrzynki s on s.id = m.skrzynka_id where m.lead_id is not null
  union all
  select o.lead_id, o.created_at, o.handlowiec from crm.oferty o where o.lead_id is not null
),
pierwszy as (
  select distinct on (lead_id) lead_id, kto from kand
   where kto is not null and crm.czy_uzytkownik_crm(kto)
   order by lead_id, kiedy
)
update crm.leady l set opiekun = p.kto from pierwszy p where l.id = p.lead_id and l.opiekun is null;
