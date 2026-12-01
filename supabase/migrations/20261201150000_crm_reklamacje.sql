-- 01.12 (Tymek: „osobna zakładka reklamacje, gdzie będziemy z maili wyławiać reklamacje i tam to wszystko trzymać”).
-- Decyzje (01.12):
--   * reklamacja = osobna sprawa (crm.reklamacje); karta klienta zostaje, ale bez zadania „Reklamacja” w Do zrobienia
--     i klient założony tylko z powodu reklamacji (status „nowy”, bez oferty) nie liczy się do lejka sprzedaży
--     (crm.leady.tylko_reklamacja);
--   * statusy: nowa → w_toku → czeka_klient → czeka_dostawca → zamknieta (wynik: uznana / odrzucona / czesciowo);
--   * szkody transportowe (np. SUUS) też tu, jako rodzaj „transport”.
-- Automat (bez zmian w crm-call-ingest):
--   * mail / rozmowa z typem „reklamacja” i klientem → do otwartej reklamacji tego klienta, a jak jej nie ma — nowa;
--   * dalsze maile w tym samym wątku (ten sam temat bez Re:/Odp:) u tego klienta → do tej samej reklamacji,
--     także nasze odpowiedzi; odpowiedź klienta przy „czeka na klienta” → „w toku”;
--   * zadanie „reklamacja” na kliencie nie powstaje (jak „oddzwoń”): poprzednie zadanie zostaje;
--   * mail z reklamacją od przegranego nie przywraca go do gry.

create table if not exists crm.reklamacje (
  id uuid primary key default gen_random_uuid(),
  numer int generated always as identity unique,
  lead_id uuid references crm.leady(id) on delete set null,
  status text not null default 'nowa'
    check (status in ('nowa', 'w_toku', 'czeka_klient', 'czeka_dostawca', 'zamknieta')),
  rodzaj text not null default 'inne'
    check (rodzaj in ('uszkodzenie', 'brak', 'wada', 'montaz', 'transport', 'inne')),
  wynik text check (wynik is null or wynik in ('uznana', 'odrzucona', 'czesciowo')),
  opis text,
  notatka text,
  nr_zamowienia text,
  bl_id bigint,
  termin date,
  zrodlo text not null default 'reczna' check (zrodlo in ('mail', 'telefon', 'reczna')),
  ostatnia_aktywnosc_at timestamptz not null default now(),
  zamknieta_at timestamptz,
  zamknieta_kto uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists reklamacje_lead_idx on crm.reklamacje (lead_id);
create index if not exists reklamacje_status_idx on crm.reklamacje (status);

alter table crm.reklamacje enable row level security;
drop policy if exists reklamacje_crm_all on crm.reklamacje;
create policy reklamacje_crm_all on crm.reklamacje for all to authenticated
  using (public.current_user_has_crm()) with check (public.current_user_has_crm());
grant select, insert, update, delete on crm.reklamacje to authenticated;
grant all on crm.reklamacje to service_role;

alter table crm.maile add column if not exists reklamacja_id uuid references crm.reklamacje(id) on delete set null;
alter table crm.rozmowy add column if not exists reklamacja_id uuid references crm.reklamacje(id) on delete set null;
create index if not exists maile_reklamacja_idx on crm.maile (reklamacja_id) where reklamacja_id is not null;
create index if not exists rozmowy_reklamacja_idx on crm.rozmowy (reklamacja_id) where reklamacja_id is not null;

alter table crm.leady add column if not exists tylko_reklamacja boolean not null default false;

-- realtime: lista reklamacji odświeża się sama
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'crm' and tablename = 'reklamacje') then
    alter publication supabase_realtime add table crm.reklamacje;
  end if;
end $$;

create or replace function crm.reklamacje_updated_at()
returns trigger language plpgsql set search_path to '' as $$
begin
  new.updated_at := now();
  if new.status = 'zamknieta' and old.status is distinct from 'zamknieta' then
    new.zamknieta_at := coalesce(new.zamknieta_at, now());
    new.zamknieta_kto := coalesce(new.zamknieta_kto, auth.uid());
  elsif new.status <> 'zamknieta' then
    new.zamknieta_at := null;
    new.zamknieta_kto := null;
    new.wynik := null;
  end if;
  return new;
end $$;
drop trigger if exists reklamacje_updated_at on crm.reklamacje;
create trigger reklamacje_updated_at before update on crm.reklamacje
  for each row execute function crm.reklamacje_updated_at();

-- ---- pomocnicze ----

-- temat wątku: bez Re:/Odp:/Fwd:, małe litery
create or replace function crm.temat_watku(p text)
returns text language sql immutable set search_path to '' as $$
  select nullif(btrim(lower(regexp_replace(coalesce(p, ''), '^(\s*(re|odp|fwd?|aw|wg|tr)\s*(\[\d+\])?\s*:\s*)+', '', 'i'))), '')
$$;

-- rodzaj z treści (do poprawienia ręcznie): przewoźnik → transport, braki, uszkodzenia, montaż, reszta = wada
create or replace function crm.reklamacja_rodzaj(p_tekst text, p_adres text)
returns text language sql immutable set search_path to '' as $$
  select case
    when split_part(lower(coalesce(p_adres, '')), '@', 2) ~ '(suus|inpost|dpd|dhl|gls|raben|geodis|ups|fedex|pocztex|poczta-polska|schenker|kuehne|pekaes)'
      then 'transport'
    when coalesce(p_tekst, '') ~* '(brak(uje|u)?\M|niekomplet|nie dosz|nie przysz)' then 'brak'
    when coalesce(p_tekst, '') ~* '(uszkodz|porysow|rysa|wgnie|pękn|pekn|złaman|zlaman|zniszcz|obtłu|obtlu)' then 'uszkodzenie'
    when coalesce(p_tekst, '') ~* '(wad|nie działa|nie dziala|ciężko|ciezko|krzyw|za krótk|za krotk|za dług|za dlug|odkleja|odpada)' then 'wada'
    when coalesce(p_tekst, '') ~* 'monta[żz]' then 'montaz'
    else 'inne'
  end
$$;

-- numer zamówienia / umowy z tematu i podsumowania
create or replace function crm.reklamacja_nr_zamowienia(p_tekst text)
returns text language sql immutable set search_path to '' as $$
  select coalesce(
    (regexp_match(coalesce(p_tekst, ''), 'zam[oó]wieni[ae]\s*(?:nr\.?|numer)?\s*:?\s*#?\s*(\d{4,})', 'i'))[1],
    (regexp_match(coalesce(p_tekst, ''), 'umow[ayie]\s*(?:nr\.?|numer)?\s*:?\s*(\d{1,4}/\d{1,2}/\d{4})', 'i'))[1],
    (regexp_match(coalesce(p_tekst, ''), '\m(MKR[A-Z]?\d{6,})\M'))[1]
  )
$$;

-- zamówienie BL: po numerze, a jak go nie ma — ostatnie zamówienie klienta
create or replace function crm.reklamacja_bl_id(p_lead uuid, p_nr text)
returns bigint language sql stable security definer set search_path to '' as $$
  select coalesce(
    (select z.bl_id from crm.zamowienia_sklep z where p_nr is not null and (z.shop_order_id::text = p_nr or z.bl_id::text = p_nr) limit 1),
    (select z.bl_id from crm.zamowienia_sklep z where p_lead is not null and z.lead_id = p_lead
      order by coalesce(z.data_zlozenia, z.created_at) desc limit 1)
  )
$$;

-- klient założony tylko z powodu reklamacji: „nowy”, bez ofert, bez zamówień
create or replace function crm.oznacz_tylko_reklamacja(p_lead uuid)
returns void language sql security definer set search_path to '' as $$
  update crm.leady l set tylko_reklamacja = true
   where l.id = p_lead and l.status = 'nowy' and not l.tylko_reklamacja
     and not exists (select 1 from crm.oferty o where o.lead_id = l.id)
     and not exists (select 1 from crm.zamowienia_sklep z where z.lead_id = l.id)
$$;

-- otwarta reklamacja klienta albo nowa; zwraca id
create or replace function crm.reklamacja_dla(p_lead uuid, p_opis text, p_adres text, p_temat text, p_zrodlo text, p_kiedy timestamptz)
returns uuid language plpgsql security definer set search_path to '' as $$
declare
  v_id uuid;
  v_nr text;
  v_tekst text := concat_ws(' ', p_temat, p_opis);
begin
  select id into v_id from crm.reklamacje
   where lead_id = p_lead and status <> 'zamknieta'
   order by created_at desc limit 1;
  if v_id is not null then
    update crm.reklamacje set ostatnia_aktywnosc_at = greatest(ostatnia_aktywnosc_at, coalesce(p_kiedy, now())),
           status = case when status = 'czeka_klient' then 'w_toku' else status end,
           nr_zamowienia = coalesce(nr_zamowienia, crm.reklamacja_nr_zamowienia(v_tekst))
     where id = v_id;
    return v_id;
  end if;
  v_nr := crm.reklamacja_nr_zamowienia(v_tekst);
  insert into crm.reklamacje (lead_id, opis, rodzaj, nr_zamowienia, bl_id, zrodlo, ostatnia_aktywnosc_at, created_at, created_by)
  values (p_lead, p_opis, crm.reklamacja_rodzaj(v_tekst, p_adres), v_nr, crm.reklamacja_bl_id(p_lead, v_nr), p_zrodlo,
          coalesce(p_kiedy, now()), coalesce(p_kiedy, now()), null)
  returning id into v_id;
  perform crm.oznacz_tylko_reklamacja(p_lead);
  insert into crm.zdarzenia (lead_id, typ, opis, dane)
  values (p_lead, 'reklamacja', 'Nowa reklamacja' || case p_zrodlo when 'telefon' then ' z rozmowy' when 'mail' then ' z maila' else '' end
            || coalesce(': ' || left(p_opis, 300), ''),
          jsonb_build_object('reklamacja_id', v_id, 'zrodlo', p_zrodlo));
  return v_id;
end $$;

-- ---- maile ----
create or replace function crm.maile_do_reklamacji()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  v_watek text;
  v_rekl uuid;
begin
  if new.reklamacja_id is not null or new.lead_id is null then return new; end if;
  if new.typ = 'reklamacja' then
    new.reklamacja_id := crm.reklamacja_dla(new.lead_id, coalesce(new.podsumowanie, new.temat), new.od_adres, new.temat, 'mail', new.data);
    return new;
  end if;
  -- ten sam wątek u tego klienta, reklamacja otwarta → też tutaj (nasze odpowiedzi i dalsze maile klienta)
  v_watek := crm.temat_watku(new.temat);
  if v_watek is null or length(v_watek) < 4 then return new; end if;
  select r.id into v_rekl
    from crm.reklamacje r
   where r.lead_id = new.lead_id and r.status <> 'zamknieta'
     -- starsza korespondencja w tym wątku (np. oferta sprzed reklamacji) zostaje przy kliencie
     and coalesce(new.data, now()) >= r.created_at - interval '1 hour'
     and exists (select 1 from crm.maile m where m.reklamacja_id = r.id and crm.temat_watku(m.temat) = v_watek)
   order by r.created_at desc limit 1;
  if v_rekl is not null then
    new.reklamacja_id := v_rekl;
    update crm.reklamacje
       set ostatnia_aktywnosc_at = greatest(ostatnia_aktywnosc_at, coalesce(new.data, now())),
           status = case when status = 'czeka_klient' and new.kierunek = 'przychodzacy' then 'w_toku' else status end
     where id = v_rekl;
  end if;
  return new;
end $$;
drop trigger if exists maile_do_reklamacji on crm.maile;
create trigger maile_do_reklamacji before insert or update of typ, lead_id on crm.maile
  for each row execute function crm.maile_do_reklamacji();

-- ---- rozmowy ----
create or replace function crm.rozmowy_do_reklamacji()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.reklamacja_id is not null or new.lead_id is null or new.typ is distinct from 'reklamacja' then return new; end if;
  new.reklamacja_id := crm.reklamacja_dla(new.lead_id, new.podsumowanie, null, null, 'telefon', coalesce(new.data_rozmowy, new.created_at));
  return new;
end $$;
drop trigger if exists rozmowy_do_reklamacji on crm.rozmowy;
create trigger rozmowy_do_reklamacji before insert or update of typ, lead_id on crm.rozmowy
  for each row execute function crm.rozmowy_do_reklamacji();

-- ---- zadanie „reklamacja” na kliencie już nie powstaje (jak „oddzwoń”) ----
create or replace function crm.leady_bez_oddzwon()
returns trigger language plpgsql set search_path to '' as $$
begin
  if new.nastepna_akcja in ('oddzwon', 'reklamacja') then
    if tg_op = 'UPDATE' and old.nastepna_akcja is not null and old.nastepna_akcja not in ('oddzwon', 'reklamacja') then
      new.nastepna_akcja := old.nastepna_akcja;
      new.nastepny_krok := old.nastepny_krok;
      new.akcja_opis := old.akcja_opis;
      new.akcja_od := old.akcja_od;
    else
      new.nastepna_akcja := null;
      new.nastepny_krok := null;
      new.akcja_opis := null;
      new.akcja_od := null;
    end if;
  end if;
  return new;
end $$;

-- klient „tylko z reklamacji” wraca do lejka, gdy dostanie ofertę albo zmieni status
create or replace function crm.leady_tylko_reklamacja_reset()
returns trigger language plpgsql set search_path to '' as $$
begin
  if new.tylko_reklamacja and new.status is distinct from 'nowy' then new.tylko_reklamacja := false; end if;
  return new;
end $$;
drop trigger if exists leady_tylko_reklamacja_reset on crm.leady;
create trigger leady_tylko_reklamacja_reset before update of status, tylko_reklamacja on crm.leady
  for each row execute function crm.leady_tylko_reklamacja_reset();

create or replace function crm.oferty_reset_tylko_reklamacja()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.lead_id is not null then
    update crm.leady set tylko_reklamacja = false where id = new.lead_id and tylko_reklamacja;
  end if;
  return new;
end $$;
drop trigger if exists oferty_reset_tylko_reklamacja on crm.oferty;
create trigger oferty_reset_tylko_reklamacja after insert on crm.oferty
  for each row execute function crm.oferty_reset_tylko_reklamacja();

-- ---- mail z reklamacją nie przywraca przegranego do gry ----
create or replace function crm.przywroc_po_kontakcie()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.lead_id is null then return new; end if;
  if tg_op = 'UPDATE' and old.lead_id is not distinct from new.lead_id then return new; end if;
  if new.kierunek is not distinct from 'wychodzacy' then return new; end if;
  if new.typ is not distinct from 'reklamacja' then return new; end if;
  if exists (select 1 from crm.leady where id = new.lead_id and status = 'przegrany') then
    perform crm.przywroc_do_gry(new.lead_id, case tg_table_name when 'rozmowy' then 'klient zadzwonił' else 'klient napisał' end, false, null);
  end if;
  return new;
end $$;

-- ---- ręcznie: „to reklamacja” z maila (mail źle rozpoznany) ----
create or replace function crm.reklamacja_z_maila(p_mail uuid)
returns uuid language plpgsql security definer set search_path to '' as $$
declare
  m crm.maile;
  v_id uuid;
begin
  if not public.current_user_has_crm() then raise exception 'Brak dostępu do CRM'; end if;
  select * into m from crm.maile where id = p_mail for update;
  if not found then raise exception 'Nie ma takiego maila'; end if;
  if m.reklamacja_id is not null then return m.reklamacja_id; end if;
  if m.lead_id is null then raise exception 'Mail nie jest przypięty do klienta — najpierw załóż albo wskaż klienta'; end if;
  v_id := crm.reklamacja_dla(m.lead_id, coalesce(m.podsumowanie, m.temat), m.od_adres, m.temat, 'mail', m.data);
  update crm.maile set reklamacja_id = v_id, typ = 'reklamacja' where id = p_mail;
  return v_id;
end $$;
grant execute on function crm.reklamacja_z_maila(uuid) to authenticated;

-- funkcje wewnętrzne (security definer) tylko dla triggerów
revoke execute on function crm.reklamacja_dla(uuid, text, text, text, text, timestamptz) from public, anon, authenticated;
revoke execute on function crm.oznacz_tylko_reklamacja(uuid) from public, anon, authenticated;
revoke execute on function crm.reklamacja_bl_id(uuid, text) from public, anon, authenticated;

-- ---- ręcznie: nowa reklamacja z karty klienta ----
create or replace function crm.nowa_reklamacja(p_lead uuid, p_opis text, p_rodzaj text default null, p_nr text default null)
returns uuid language plpgsql security definer set search_path to '' as $$
declare
  v_id uuid;
  v_nr text := nullif(btrim(coalesce(p_nr, '')), '');
begin
  if not public.current_user_has_crm() then raise exception 'Brak dostępu do CRM'; end if;
  insert into crm.reklamacje (lead_id, opis, rodzaj, nr_zamowienia, bl_id, zrodlo, created_by)
  values (p_lead, nullif(btrim(coalesce(p_opis, '')), ''), coalesce(p_rodzaj, crm.reklamacja_rodzaj(p_opis, null)), v_nr,
          crm.reklamacja_bl_id(p_lead, v_nr), 'reczna', auth.uid())
  returning id into v_id;
  insert into crm.zdarzenia (lead_id, typ, opis, kto, dane)
  values (p_lead, 'reklamacja', 'Nowa reklamacja (dodana ręcznie)' || coalesce(': ' || left(p_opis, 300), ''), auth.uid(),
          jsonb_build_object('reklamacja_id', v_id, 'zrodlo', 'reczna'));
  return v_id;
end $$;
grant execute on function crm.nowa_reklamacja(uuid, text, text, text) to authenticated;

-- ---- przeniesienie tego, co już jest ----
-- 1) maile z typem reklamacja (po kolei, żeby wątki jednego klienta trafiły do jednej sprawy)
do $$
declare r record;
begin
  for r in select id from crm.maile where typ = 'reklamacja' and lead_id is not null and reklamacja_id is null order by data loop
    update crm.maile set lead_id = lead_id where id = r.id;
  end loop;
  for r in select id from crm.rozmowy where typ = 'reklamacja' and lead_id is not null and reklamacja_id is null order by created_at loop
    update crm.rozmowy set lead_id = lead_id where id = r.id;
  end loop;
  -- 2) reszta wątków (odpowiedzi nasze i klienta) — po kolei od najstarszych
  for r in select m.id from crm.maile m
            where m.reklamacja_id is null and m.lead_id in (select lead_id from crm.reklamacje where lead_id is not null)
            order by m.data loop
    update crm.maile set lead_id = lead_id where id = r.id;
  end loop;
end $$;

-- ostatnia aktywność = ostatni mail / rozmowa sprawy
update crm.reklamacje r set ostatnia_aktywnosc_at = greatest(r.ostatnia_aktywnosc_at,
  coalesce((select max(m.data) from crm.maile m where m.reklamacja_id = r.id), r.ostatnia_aktywnosc_at),
  coalesce((select max(coalesce(z.data_rozmowy, z.created_at)) from crm.rozmowy z where z.reklamacja_id = r.id), r.ostatnia_aktywnosc_at));

-- 3) zadania „reklamacja” z Do zrobienia → znikają (sprawa jest w zakładce Reklamacje)
update crm.leady set nastepna_akcja = null, nastepny_krok = null, akcja_opis = null, akcja_od = null
 where nastepna_akcja = 'reklamacja';
