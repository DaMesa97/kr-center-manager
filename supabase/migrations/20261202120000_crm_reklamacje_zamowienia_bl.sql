-- 02.12 (Tymek: „rób przycisk”): w sprawie reklamacji przycisk „Utwórz zamówienie w BL”.
-- Ręczne zakładanie zamówienia reklamacyjnego w BL kopią starego przenosiło pola RO / FPF / FS (58652941 → R-5).
-- Teraz: UI → rpc crm.utworz_zamowienie_reklamacyjne → wiersz zlecenia (crm.reklamacje_zamowienia_bl) → crm-bl-sync
-- akcja 'zamowienie_reklamacyjne' (pg_net, w tle): addOrder w BL za 0 zł, status „Reklamacja”, pole „Reklamacja” = R-n,
-- adres i dane klienta z zamówienia pierwotnego, wybrane pozycje; wynik (bl_id albo błąd) w tym samym wierszu.
-- Podwójne kliknięcie nie zakłada dwóch zamówień: funkcja bierze wiersz tylko ze statusu 'oczekuje' (→ 'w_toku'),
-- a rpc nie przyjmie drugiego zlecenia, gdy poprzednie dla tej sprawy jeszcze się nie skończyło.

create table if not exists crm.reklamacje_zamowienia_bl (
  id bigint generated always as identity primary key,
  reklamacja_id uuid not null references crm.reklamacje(id) on delete cascade,
  zrodlo_bl_id bigint not null,
  pozycje jsonb not null,
  uwagi text,
  status text not null default 'oczekuje' check (status in ('oczekuje', 'w_toku', 'utworzone', 'blad')),
  bl_id bigint,
  blad text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists reklamacje_zamowienia_bl_rek_idx on crm.reklamacje_zamowienia_bl (reklamacja_id, created_at desc);

alter table crm.reklamacje_zamowienia_bl enable row level security;
drop policy if exists reklamacje_zamowienia_bl_crm on crm.reklamacje_zamowienia_bl;
create policy reklamacje_zamowienia_bl_crm on crm.reklamacje_zamowienia_bl
  for select to authenticated using (public.current_user_has_crm());
grant select on crm.reklamacje_zamowienia_bl to authenticated;
grant all on crm.reklamacje_zamowienia_bl to service_role;

create or replace function crm.utworz_zamowienie_reklamacyjne(p_reklamacja uuid, p_zrodlo bigint, p_pozycje jsonb, p_uwagi text default null)
returns bigint
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id bigint;
begin
  if not public.current_user_has_crm() then raise exception 'Brak dostępu do CRM.'; end if;
  if not exists (select 1 from crm.reklamacje where id = p_reklamacja) then raise exception 'Nie ma takiej reklamacji.'; end if;
  if p_zrodlo is null or p_zrodlo <= 0 then raise exception 'Podaj numer zamówienia pierwotnego w Baselinkerze.'; end if;
  if p_pozycje is null or jsonb_typeof(p_pozycje) <> 'array' or jsonb_array_length(p_pozycje) = 0 then
    raise exception 'Wybierz co najmniej jedną pozycję.';
  end if;
  if exists (select 1 from crm.reklamacje_zamowienia_bl
              where reklamacja_id = p_reklamacja and status in ('oczekuje', 'w_toku') and created_at > now() - interval '10 minutes') then
    raise exception 'Zamówienie dla tej reklamacji właśnie się zakłada — poczekaj chwilę.';
  end if;
  insert into crm.reklamacje_zamowienia_bl (reklamacja_id, zrodlo_bl_id, pozycje, uwagi)
  values (p_reklamacja, p_zrodlo, p_pozycje, nullif(btrim(coalesce(p_uwagi, '')), ''))
  returning id into v_id;
  perform crm.wolaj_funkcje('crm-bl-sync', jsonb_build_object('akcja', 'zamowienie_reklamacyjne', 'zlecenie_id', v_id));
  return v_id;
end $$;
revoke all on function crm.utworz_zamowienie_reklamacyjne(uuid, bigint, jsonb, text) from public, anon;
grant execute on function crm.utworz_zamowienie_reklamacyjne(uuid, bigint, jsonb, text) to authenticated;
