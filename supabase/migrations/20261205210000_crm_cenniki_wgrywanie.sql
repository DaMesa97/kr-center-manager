-- CRM: wgrywanie cenników producentów z Ustawień (05.12.2026, Tymek: „ok działaj”).
-- Plik od producenta (PDF / Excel) → aplikacja tnie go na części (PDF po 1 stronie, Excel po ~120 wierszy) → kolejka
-- crm.cennik_import_czesci → funkcja crm-cennik (cron co minutę + start od razu) czyta część przez AI → wiersze w crm.cennik_pozycje
-- nowego źródła w stanie 'czyta' → 'do_zatwierdzenia' (podgląd, porównanie z poprzednią edycją, poprawki) → 'gotowy'.
-- Zatwierdzenie (crm.cennik_zatwierdz) archiwizuje edycję, którą nowa zastępuje. Wysłane oferty mają swoje ceny w pozycjach — bez zmian.
--
-- Stan źródła:
--   czyta / do_zatwierdzenia / blad — w trakcie wgrywania, nowe liczenie ofert go NIE bierze
--   gotowy   — w użyciu w nowym liczeniu ofert (crm-oferta-tabela: stan = 'gotowy' zamiast „wszystkie źródła”)
--   archiwum — zastąpiony nowszą edycją albo wyłączony ręcznie
-- `aktywny` zostaje tylko dla starego crm-oferta-pdf (bierze aktywne KR Center); nowa edycja dziedziczy go po zastępowanej.

alter table crm.cennik_zrodla
  add column if not exists stan text not null default 'gotowy',
  add column if not exists rodzaj_drzwi text,
  add column if not exists reguly text,
  add column if not exists plik text,
  add column if not exists plik_nazwa text,
  add column if not exists zastepuje_id bigint references crm.cennik_zrodla (id) on delete set null,
  add column if not exists postep jsonb not null default '{}'::jsonb,
  add column if not exists koszt_ai_usd numeric(10, 4) not null default 0,
  add column if not exists utworzyl uuid,
  add column if not exists zatwierdzono timestamptz;

alter table crm.cennik_zrodla drop constraint if exists cennik_zrodla_stan_check;
alter table crm.cennik_zrodla add constraint cennik_zrodla_stan_check check (stan in ('czyta', 'do_zatwierdzenia', 'blad', 'gotowy', 'archiwum'));
alter table crm.cennik_zrodla drop constraint if exists cennik_zrodla_rodzaj_drzwi_check;
alter table crm.cennik_zrodla add constraint cennik_zrodla_rodzaj_drzwi_check check (rodzaj_drzwi is null or rodzaj_drzwi in ('wewnetrzne', 'zewnetrzne'));
-- kolejne edycje mogą mieć tę samą nazwę („Ulotka — drzwi wewnętrzne”), różni je edycja
alter table crm.cennik_zrodla drop constraint if exists cennik_zrodla_producent_nazwa_key;

-- rodzaj drzwi zamiast nazw grup KR na sztywno (logika.ts grupyCennika): wewnętrzne / zewnętrzne; DRE = null (wszystkie)
update crm.cennik_zrodla set rodzaj_drzwi = 'wewnetrzne' where rodzaj_drzwi is null and grupa = 'wewnetrzne';
update crm.cennik_zrodla set rodzaj_drzwi = 'zewnetrzne' where rodzaj_drzwi is null and (grupa like 'zewnetrzne%' or grupa = 'bastion');

-- dopisek AI przy wierszu, który trzeba sprawdzić (nieczytelna cena, dziwny opis) — filtr w podglądzie
alter table crm.cennik_pozycje add column if not exists do_sprawdzenia boolean not null default false;
update crm.cennik_pozycje set do_sprawdzenia = true where not do_sprawdzenia and uwaga ilike '%DO SPRAWDZENIA%';

create table if not exists crm.cennik_import_czesci (
  id bigint generated always as identity primary key,
  zrodlo_id bigint not null references crm.cennik_zrodla (id) on delete cascade,
  nr integer not null,
  opis text not null,                -- „str. 3–4” / „Arkusz1, wiersze 121–240”
  plik text,                         -- część PDF w crm-dokumenty (cenniki/…/czesc-003.pdf)
  tekst text,                        -- część Excela jako CSV (z wierszem nagłówka)
  strona_od integer,
  stan text not null default 'czeka' check (stan in ('czeka', 'czyta', 'gotowe', 'blad')),
  proby integer not null default 0,
  pozycji integer,
  blad text,
  od timestamptz,
  updated_at timestamptz not null default now(),
  unique (zrodlo_id, nr)
);
create index if not exists cennik_import_czesci_stan_idx on crm.cennik_import_czesci (stan, od);

alter table crm.cennik_import_czesci enable row level security;
drop policy if exists cennik_import_czesci_select on crm.cennik_import_czesci;
create policy cennik_import_czesci_select on crm.cennik_import_czesci for select to authenticated using (public.current_user_has_crm());
grant select on crm.cennik_import_czesci to authenticated;
grant all on crm.cennik_import_czesci to service_role;

-- następna część do odczytu: czeka, albo „czyta” porzucona (> 8 min) i jeszcze z próbami; najwyżej 6 części naraz
create or replace function crm.cennik_czesc_pobierz()
returns setof crm.cennik_import_czesci
language plpgsql security definer set search_path = ''
as $$
declare
  v_id bigint;
begin
  if (select count(*) from crm.cennik_import_czesci where stan = 'czyta' and od > now() - interval '8 minutes') >= 6 then
    return;
  end if;
  select c.id into v_id
    from crm.cennik_import_czesci c
    join crm.cennik_zrodla z on z.id = c.zrodlo_id and z.stan = 'czyta'
   where (c.stan = 'czeka' or (c.stan = 'czyta' and c.od < now() - interval '8 minutes'))
     and c.proby < 3
   order by c.zrodlo_id, c.nr
   limit 1
   for update of c skip locked;
  if v_id is null then
    return;
  end if;
  return query
    update crm.cennik_import_czesci set stan = 'czyta', od = now(), proby = proby + 1, updated_at = now()
     where id = v_id returning *;
end;
$$;
revoke all on function crm.cennik_czesc_pobierz() from public, anon, authenticated;
grant execute on function crm.cennik_czesc_pobierz() to service_role;

-- zatwierdzenie nowej edycji: zastępowana → archiwum (i bez `aktywny` dla starego PDF), nowa → gotowy z jej `aktywny`
create or replace function crm.cennik_zatwierdz(p_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_stan text;
  v_zast bigint;
  v_aktywny boolean := false;
begin
  select stan, zastepuje_id into v_stan, v_zast from crm.cennik_zrodla where id = p_id for update;
  if v_stan is null then
    raise exception 'Nie ma takiego cennika';
  end if;
  if v_stan <> 'do_zatwierdzenia' then
    raise exception 'Cennik nie czeka na zatwierdzenie (stan: %)', v_stan;
  end if;
  if not exists (select 1 from crm.cennik_pozycje where zrodlo_id = p_id) then
    raise exception 'Cennik nie ma żadnej pozycji';
  end if;
  if v_zast is not null then
    select aktywny into v_aktywny from crm.cennik_zrodla where id = v_zast for update;
    update crm.cennik_zrodla set stan = 'archiwum', aktywny = false where id = v_zast;
  end if;
  update crm.cennik_zrodla set stan = 'gotowy', aktywny = coalesce(v_aktywny, false), zatwierdzono = now() where id = p_id;
end;
$$;
revoke all on function crm.cennik_zatwierdz(bigint) from public, anon, authenticated;
grant execute on function crm.cennik_zatwierdz(bigint) to service_role;

-- porównanie z zastępowaną edycją: ten sam wiersz = kategoria + symbol + okleina + kolor + wariant + dostępność + szerokości + mur
create or replace function crm.cennik_porownanie(p_id bigint)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with z as (select zastepuje_id from crm.cennik_zrodla where id = p_id),
  k as (
    select p.zrodlo_id, p.id, p.kategoria, p.symbol, p.okleina, p.kolor, p.wariant, p.netto,
           lower(concat_ws('|', p.kategoria, regexp_replace(trim(p.symbol), '\s+', ' ', 'g'), coalesce(trim(p.okleina), ''), coalesce(trim(p.kolor), ''),
                 coalesce(trim(p.wariant), ''), coalesce(trim(p.dostepnosc), ''), coalesce(trim(p.szerokosci), ''),
                 coalesce(p.mur_od_mm::text, ''), coalesce(p.mur_do_mm::text, ''))) as klucz
      from crm.cennik_pozycje p
     where p.zrodlo_id = p_id or p.zrodlo_id = (select zastepuje_id from z)
  ),
  n as (select distinct on (klucz) * from k where zrodlo_id = p_id order by klucz, id),
  s as (select distinct on (klucz) * from k where zrodlo_id = (select zastepuje_id from z) order by klucz, id),
  para as (
    select n.kategoria, n.symbol, n.okleina, n.kolor, n.wariant, s.netto as bylo, n.netto as jest
      from n join s using (klucz)
     where n.netto is not null and s.netto is not null and s.netto > 0
  )
  select case when (select zastepuje_id from z) is null then jsonb_build_object('jest_poprzednia', false)
  else jsonb_build_object(
    'jest_poprzednia', true,
    'nowe', (select count(*) from n where klucz not in (select klucz from s)),
    'usuniete', (select count(*) from s where klucz not in (select klucz from n)),
    'wspolne', (select count(*) from para),
    'zmienione', (select count(*) from para where jest <> bylo),
    'srednia_zmiana_proc', (select round(avg((jest - bylo) / bylo * 100), 1) from para),
    'najwieksze', coalesce((select jsonb_agg(x) from (
        select kategoria, symbol, okleina, kolor, wariant, bylo, jest, round((jest - bylo) / bylo * 100, 1) as proc
          from para where jest <> bylo order by abs(jest - bylo) / bylo desc limit 15) x), '[]'::jsonb),
    'przyklady_nowych', coalesce((select jsonb_agg(x) from (
        select kategoria, symbol, okleina, kolor, wariant, netto from n where klucz not in (select klucz from s) order by kategoria, symbol limit 15) x), '[]'::jsonb),
    'przyklady_usunietych', coalesce((select jsonb_agg(x) from (
        select kategoria, symbol, okleina, kolor, wariant, netto from s where klucz not in (select klucz from n) order by kategoria, symbol limit 15) x), '[]'::jsonb)
  ) end;
$$;
grant execute on function crm.cennik_porownanie(bigint) to authenticated, service_role;

-- odczyt kolejnych części co minutę — funkcję wołamy tylko, gdy jakaś część czeka albo utknęła
select cron.unschedule('crm_cennik_import') where exists (select 1 from cron.job where jobname = 'crm_cennik_import');
select cron.schedule('crm_cennik_import', '* * * * *', $cron$
  select crm.wolaj_funkcje('crm-cennik', '{"akcja":"krok"}'::jsonb)
   where exists (select 1 from crm.cennik_import_czesci c join crm.cennik_zrodla z on z.id = c.zrodlo_id and z.stan = 'czyta'
                  where c.stan in ('czeka', 'czyta'))
$cron$);

comment on table crm.cennik_import_czesci is 'Części wgrywanego cennika (PDF po 1 stronie / Excel po ~120 wierszy) — kolejka odczytu przez AI w funkcji crm-cennik';
comment on column crm.cennik_zrodla.stan is 'czyta / do_zatwierdzenia / blad = w trakcie wgrywania; gotowy = w użyciu w nowym liczeniu ofert; archiwum = zastąpiony albo wyłączony';
comment on column crm.cennik_zrodla.reguly is 'Reguły producenta (np. ościeżnica regulowana: zawsze wyższy przedział) — idą do AI przy dobieraniu wierszy cennika w ofercie';

-- (osobna migracja crm_cenniki_wgrywanie_koszt) koszt AI odczytu części — suma trafia do cennik_zrodla.koszt_ai_usd
alter table crm.cennik_import_czesci add column if not exists koszt_usd numeric(10, 4) not null default 0;
