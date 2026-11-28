-- 28.11 (Tymek: „wykorzystywać wiedzę o korektach w ofertach, żeby system popełniał mniej błędów”).
-- crm-oferta po poprawce handlowca / odpowiedziach na pytania systemu wyciąga ogólną zasadę i zapisuje ją jako PROPOZYCJĘ
-- (aktywna=false, propozycja=true). Superadmin w Ustawienia → Zasady klika „Dodaj” (aktywna=true, propozycja=false) albo „Odrzuć”.
-- Do promptów idą tylko aktywne (zaladujZasady: aktywna=true), więc propozycja nic nie zmienia, dopóki nikt jej nie zatwierdzi.
-- Uruchamiane konektorem (apply_migration crm_zasady_propozycje).
alter table crm.zasady add column if not exists propozycja boolean not null default false;
alter table crm.zasady add column if not exists zrodlo_oferta_id uuid references crm.oferty(id) on delete set null;
alter table crm.zasady add column if not exists zrodlo_tekst text;
alter table crm.zasady add column if not exists uzasadnienie text;
create index if not exists zasady_propozycja_idx on crm.zasady (propozycja) where propozycja;

-- które teksty poprawek już oceniono (także „jednorazowe”), żeby ponowne przeliczenie tej samej oferty nie płaciło drugi raz za AI
create table if not exists crm.zasady_ocenione (
  id bigint generated always as identity primary key,
  oferta_id uuid references crm.oferty(id) on delete cascade,
  tekst text not null,
  ogolna boolean,
  koszt_usd numeric,
  created_at timestamptz not null default now()
);
create index if not exists zasady_ocenione_oferta_idx on crm.zasady_ocenione (oferta_id);
alter table crm.zasady_ocenione enable row level security;
-- bez polityk: pisze i czyta tylko crm-oferta (klucz serwisowy)
revoke all on crm.zasady_ocenione from anon, authenticated;
