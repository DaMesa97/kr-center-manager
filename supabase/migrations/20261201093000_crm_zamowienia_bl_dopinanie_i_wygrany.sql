-- 01.12 (Tymek: „sprawdź czy są inne takie leady co wiszą a mają zamówienie”): dwie dziury w crm-bl-sync.
--  1. Zamówienie BL dopinało się do klienta tylko przy PIERWSZYM pobraniu i tylko do klienta, który już był w CRM.
--     Kto najpierw zamówił, a potem zadzwonił / napisał (Patryk, J. Kędzior, Bogdan, Świtała) → nowy lead bez zamówienia.
--     Teraz: nowy klient albo zmiana jego maila / telefonu → dopięcie niedopiętych zamówień z tym mailem / numerem.
--  2. Dopięcie zamówienia nie robiło klienta wygranym (FHU KATO: zamówienie 18 900 zł, klient „oferta” z follow-upem).
--     Teraz jak przy mailu sklepu (crm.zamowienie_sklepowe_wygrany): wygrany, zadanie znika — chyba że to pomiar / montaż /
--     reklamacja / dopytaj albo klient odezwał się dopiero PO zamówieniu (wtedy zwykle dzwoni w sprawie realizacji).
--     Zamówienia usunięte w BL się nie liczą.

create or replace function crm.zamowienie_bl_wygrany(p_bl_id bigint)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  z crm.zamowienia_sklep;
  l crm.leady;
  st text;
  zostaw boolean;
  notatka text;
begin
  select * into z from crm.zamowienia_sklep where bl_id = p_bl_id;
  if not found or z.lead_id is null then return 'brak klienta'; end if;
  select nazwa into st from crm.bl_statusy where id = z.status_id;
  if st ilike 'usuni%' or st ilike 'anul%' then return 'zamówienie usunięte w BL'; end if;
  select * into l from crm.leady where id = z.lead_id for update;
  if not found then return 'brak klienta'; end if;
  if l.status = 'wygrany' then return 'już wygrany'; end if;
  notatka := 'Zamówienie BL nr ' || z.bl_id || coalesce(', ' || round(z.kwota)::text || ' zł', '') || ' (automatycznie z Baselinkera)';
  zostaw := l.nastepna_akcja in ('pomiar', 'montaz', 'reklamacja', 'dopytaj') or l.created_at > coalesce(z.data_zlozenia, z.created_at);
  update crm.leady set status = 'wygrany', wynik_powod = null, wynik_notatka = notatka, wynik_at = now(), wynik_kto = auth.uid()
   where id = l.id;
  if l.nastepna_akcja is not null and not zostaw then
    update crm.leady set nastepna_akcja = null, nastepny_krok = null, akcja_opis = null, akcja_od = null where id = l.id;
  end if;
  insert into crm.zdarzenia (lead_id, typ, opis, kto, dane)
  values (l.id, 'wygrany', 'Klient zamówił: ' || notatka || '.', auth.uid(),
    jsonb_build_object('zrodlo', 'baselinker', 'bl_id', z.bl_id, 'oferta_id', null, 'notatka', notatka, 'zadanie_zostalo', zostaw and l.nastepna_akcja is not null));
  return 'wygrany';
end $$;

-- trigger zamówień: kontakty z zamówienia do klienta (01.12 rano) + wygrany przy dopięciu do nowego klienta
create or replace function crm.zamowienie_kontakty_do_leada()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  l crm.leady%rowtype;
  v_email text := lower(nullif(btrim(coalesce(new.email, '')), ''));
  v_tel text := nullif(regexp_replace(coalesce(new.telefon, ''), '\D', '', 'g'), '');
  v_kontakty text;
  nowy_email boolean;
  nowy_tel boolean;
begin
  if new.lead_id is null then return new; end if;
  select * into l from crm.leady where id = new.lead_id;
  if l.id is null then return new; end if;
  v_kontakty := lower(coalesce(l.inne_kontakty::text, ''));
  if v_email is not null and split_part(v_email, '@', 2) in ('podrzwi.pl', 'krcenter.pl', 'mrprofil.pl') then v_email := null; end if;
  if v_tel is not null and length(v_tel) < 9 then v_tel := null; end if;
  nowy_email := v_email is not null and v_email is distinct from lower(coalesce(l.email, '')) and v_kontakty not like '%"' || v_email || '"%';
  nowy_tel := v_tel is not null and v_tel is distinct from regexp_replace(coalesce(l.telefon, ''), '\D', '', 'g') and v_kontakty not like '%' || v_tel || '%';
  if nowy_email or nowy_tel then
    update crm.leady
       set inne_kontakty = coalesce(inne_kontakty, '[]'::jsonb) || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
             'email', case when nowy_email then v_email end,
             'telefon', case when nowy_tel then new.telefon end,
             'nazwa', coalesce(nullif(btrim(new.firma), ''), nullif(btrim(new.klient), '')),
             'zrodlo', 'zamówienie BL ' || new.bl_id,
             'dodano', now())))
     where id = new.lead_id;
  end if;
  if tg_op = 'INSERT' or old.lead_id is distinct from new.lead_id then
    perform crm.zamowienie_bl_wygrany(new.bl_id);
  end if;
  return new;
end $$;

-- niedopięte zamówienia BL z mailem / numerem klienta (także z jego inne_kontakty) → do tego klienta
create or replace function crm.dopnij_zamowienia_do_leada(p_lead uuid)
returns int
language plpgsql
security definer
set search_path to ''
as $$
declare
  l crm.leady;
  v_email text;
  v_tel text;
  v_kontakty text;
  n int;
begin
  select * into l from crm.leady where id = p_lead;
  if not found then return 0; end if;
  v_email := lower(nullif(btrim(coalesce(l.email, '')), ''));
  v_tel := right(regexp_replace(coalesce(l.telefon, ''), '\D', '', 'g'), 9);
  v_kontakty := lower(coalesce(l.inne_kontakty::text, ''));
  update crm.zamowienia_sklep z set lead_id = p_lead
   where z.lead_id is null
     and (
       (nullif(btrim(z.email), '') is not null and (lower(btrim(z.email)) = v_email or v_kontakty like '%"' || lower(btrim(z.email)) || '"%'))
       or (length(regexp_replace(coalesce(z.telefon, ''), '\D', '', 'g')) >= 9 and (
            (length(v_tel) = 9 and right(regexp_replace(z.telefon, '\D', '', 'g'), 9) = v_tel)
            or v_kontakty like '%' || right(regexp_replace(z.telefon, '\D', '', 'g'), 9) || '%'))
     );
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function crm.leady_dopnij_zamowienia()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  perform crm.dopnij_zamowienia_do_leada(new.id);
  return new;
end $$;

drop trigger if exists leady_dopnij_zamowienia on crm.leady;
create trigger leady_dopnij_zamowienia
  after insert or update of email, telefon on crm.leady
  for each row execute function crm.leady_dopnij_zamowienia();

-- wstecz: niedopięte zamówienia do istniejących klientów, potem wygrany przy zamówieniach dopiętych wcześniej (FHU KATO)
select crm.dopnij_zamowienia_do_leada(id) from crm.leady;
select crm.zamowienie_bl_wygrany(bl_id) from crm.zamowienia_sklep where lead_id is not null;
