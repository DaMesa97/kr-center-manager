-- 02.12 (Tymek): zamówienia reklamacyjne w Baselinkerze.
-- Reklamacje wysyłamy jako zamówienie BL za 0 zł. Oznaczenie w BL (uzgodnione minimum, bez wielu statusów):
--   * status „Reklamacja” w grupie „Reklamacje” (crm-bl-sync akcja status_reklamacji → crm.ustawienia.bl_status_reklamacja),
--   * pole dodatkowe zamówienia „Reklamacja” = numer sprawy z CRM („R-5”) — zostaje także po przestawieniu na „Wysłane”.
-- Tu:
--  1) crm.zamowienia_sklep.reklamacyjne / reklamacja_id — liczone triggerem przy każdym zapisie z crm-bl-sync:
--     pole „Reklamacja” (id pola po NAZWIE z crm.ustawienia.bl_pola_dodatkowe) albo status „Reklamacja”;
--     sprawa po numerze z pola, a bez numeru — najnowsza otwarta sprawa klienta zamówienia.
--  2) Zamówienie reklamacyjne nie robi klienta „wygranym”, nie wchodzi do wartości klienta, nie zdejmuje flagi
--     „tylko reklamacja” i nie jest brane jako „zamówienie pierwotne” sprawy (crm.reklamacja_bl_id).
--  3) Pierwsze dopięcie do sprawy: zdarzenie u klienta, sprawa „Nowa” → „W toku”, ostatnia aktywność = teraz.

alter table crm.zamowienia_sklep
  add column if not exists reklamacyjne boolean not null default false,
  add column if not exists reklamacja_id uuid references crm.reklamacje(id) on delete set null;
create index if not exists zamowienia_sklep_reklamacja_idx on crm.zamowienia_sklep (reklamacja_id) where reklamacja_id is not null;

create or replace function crm.zamowienie_reklamacja_tg()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  v_pole text;
  v_wart text;
  v_status bigint;
  v_nr int;
  v_rek uuid;
begin
  begin
    select e.key into v_pole
      from crm.ustawienia u, jsonb_each_text(u.wartosc::jsonb) e
     where u.klucz = 'bl_pola_dodatkowe' and lower(btrim(e.value)) = 'reklamacja'
     limit 1;
  exception when others then v_pole := null;
  end;
  if v_pole is not null then v_wart := nullif(btrim(coalesce(new.pola_dodatkowe ->> v_pole, '')), ''); end if;
  select case when wartosc ~ '^\d+$' then wartosc::bigint end into v_status from crm.ustawienia where klucz = 'bl_status_reklamacja';

  new.reklamacyjne := v_wart is not null or (v_status is not null and new.status_id = v_status);
  if not new.reklamacyjne then
    new.reklamacja_id := null;
    return new;
  end if;
  v_nr := nullif(substring(coalesce(v_wart, '') from '(\d+)'), '')::int;
  if v_nr is not null then select id into v_rek from crm.reklamacje where numer = v_nr; end if;
  if v_rek is null and new.lead_id is not null then
    select id into v_rek from crm.reklamacje
     where lead_id = new.lead_id and status <> 'zamknieta'
     order by created_at desc limit 1;
  end if;
  new.reklamacja_id := coalesce(v_rek, new.reklamacja_id);
  return new;
end $$;

drop trigger if exists zamowienie_reklamacja on crm.zamowienia_sklep;
create trigger zamowienie_reklamacja
  before insert or update of pola_dodatkowe, status_id, lead_id on crm.zamowienia_sklep
  for each row execute function crm.zamowienie_reklamacja_tg();

create or replace function crm.zamowienie_reklamacja_dopiete_tg()
returns trigger language plpgsql security definer set search_path to '' as $$
declare r crm.reklamacje;
begin
  if new.reklamacja_id is null or (tg_op = 'UPDATE' and old.reklamacja_id is not distinct from new.reklamacja_id) then return new; end if;
  select * into r from crm.reklamacje where id = new.reklamacja_id;
  if not found then return new; end if;
  update crm.reklamacje
     set ostatnia_aktywnosc_at = now(),
         status = case when status = 'nowa' then 'w_toku' else status end
   where id = r.id;
  if r.lead_id is not null then
    insert into crm.zdarzenia (lead_id, typ, opis, kto, dane)
    values (r.lead_id, 'reklamacja', 'Zamówienie reklamacyjne w Baselinkerze nr ' || new.bl_id || ' → sprawa R-' || r.numer || '.', auth.uid(),
      jsonb_build_object('reklamacja_id', r.id, 'bl_id', new.bl_id, 'zrodlo', 'baselinker'));
  end if;
  return new;
end $$;

-- „update of reklamacja_id” nie zadziała: kolumnę zmienia trigger BEFORE, a nie SET z crm-bl-sync → warunek WHEN
drop trigger if exists zamowienie_reklamacja_dopiete on crm.zamowienia_sklep;
drop trigger if exists zamowienie_reklamacja_dopiete_ins on crm.zamowienia_sklep;
create trigger zamowienie_reklamacja_dopiete_ins
  after insert on crm.zamowienia_sklep
  for each row when (new.reklamacja_id is not null) execute function crm.zamowienie_reklamacja_dopiete_tg();
create trigger zamowienie_reklamacja_dopiete
  after update on crm.zamowienia_sklep
  for each row when (old.reklamacja_id is distinct from new.reklamacja_id) execute function crm.zamowienie_reklamacja_dopiete_tg();

-- „wygrany” z zamówienia BL: reklamacyjne się nie liczy
create or replace function crm.zamowienie_bl_wygrany(p_bl_id bigint)
returns text language plpgsql security definer set search_path to '' as $function$
declare z crm.zamowienia_sklep; l crm.leady; st text; zostaw boolean; notatka text;
begin
  select * into z from crm.zamowienia_sklep where bl_id = p_bl_id;
  if not found or z.lead_id is null then return 'brak klienta'; end if;
  if z.reklamacyjne then return 'zamówienie reklamacyjne'; end if;
  select nazwa into st from crm.bl_statusy where id = z.status_id;
  if st ilike 'usuni%' or st ilike 'anul%' then return 'zamówienie usunięte w BL'; end if;
  select * into l from crm.leady where id = z.lead_id for update;
  if not found then return 'brak klienta'; end if;
  if l.status = 'wygrany' then return 'już wygrany'; end if;
  notatka := 'Zamówienie BL nr ' || z.bl_id || coalesce(', ' || round(z.kwota)::text || ' zł', '') || ' (automatycznie z Baselinkera)';
  zostaw := l.nastepna_akcja in ('pomiar', 'montaz', 'reklamacja', 'dopytaj') or l.created_at > coalesce(z.data_zlozenia, z.created_at);
  update crm.leady set status = 'wygrany', wynik_powod = null, wynik_notatka = notatka, wynik_at = now(), wynik_kto = auth.uid() where id = l.id;
  if l.nastepna_akcja is not null and not zostaw then
    update crm.leady set nastepna_akcja = null, nastepny_krok = null, akcja_opis = null, akcja_od = null where id = l.id;
  end if;
  insert into crm.zdarzenia (lead_id, typ, opis, kto, dane) values (l.id, 'wygrany', 'Klient zamówił: ' || notatka || '.', auth.uid(),
    jsonb_build_object('zrodlo', 'baselinker', 'bl_id', z.bl_id, 'oferta_id', null, 'notatka', notatka, 'zadanie_zostalo', zostaw and l.nastepna_akcja is not null));
  return 'wygrany';
end $function$;
revoke all on function crm.zamowienie_bl_wygrany(bigint) from public, anon, authenticated;

create or replace function crm.wartosc_klienta_ze_sklepu(p_lead_id uuid, p_zrodlo text default 'baselinker', p_bl_id bigint default null)
returns numeric language plpgsql security definer set search_path to '' as $function$
declare
  suma numeric;
  n int;
  stara numeric;
begin
  -- D17 (28.11): wartość klienta = suma potwierdzonych zamówień sklepowych (nadpisuje); 02.12: bez reklamacyjnych
  select sum(z.kwota), count(*) into suma, n
  from crm.zamowienia_sklep z
  where z.lead_id = p_lead_id and z.potwierdzone and not z.reklamacyjne and coalesce(z.kwota, 0) > 0 and coalesce(z.waluta, 'PLN') = 'PLN';
  if suma is null then return null; end if;
  select wartosc_szac into stara from crm.leady where id = p_lead_id for update;
  if not found then return null; end if;
  if stara is distinct from suma then
    update crm.leady set wartosc_szac = suma where id = p_lead_id;
    insert into crm.zdarzenia (lead_id, typ, opis, kto, dane)
    values (p_lead_id, 'wartosc_zmieniona',
      'Wartość klienta = kwota zamówień ze sklepu: ' || to_char(suma, 'FM999999990.00') || ' zł'
        || case when n > 1 then ' (' || n || ' zamówienia)' else '' end
        || coalesce(' (było ' || to_char(stara, 'FM999999990.00') || ' zł)', '') || ' — automatycznie',
      auth.uid(),
      jsonb_build_object('zrodlo', p_zrodlo, 'z', stara, 'na', suma, 'bl_id', p_bl_id, 'zamowien', n));
  end if;
  return suma;
end;
$function$;
revoke all on function crm.wartosc_klienta_ze_sklepu(uuid, text, bigint) from public, anon, authenticated;

create or replace function crm.oznacz_tylko_reklamacja(p_lead uuid)
returns void language sql security definer set search_path to '' as $function$
  update crm.leady l set tylko_reklamacja = true
   where l.id = p_lead and l.status = 'nowy' and not l.tylko_reklamacja
     and not exists (select 1 from crm.oferty o where o.lead_id = l.id)
     and not exists (select 1 from crm.zamowienia_sklep z where z.lead_id = l.id and not z.reklamacyjne)
$function$;
revoke all on function crm.oznacz_tylko_reklamacja(uuid) from public, anon, authenticated;

create or replace function crm.reklamacja_bl_id(p_lead uuid, p_nr text)
returns bigint language sql stable security definer set search_path to '' as $function$
  select coalesce(
    (select z.bl_id from crm.zamowienia_sklep z where p_nr is not null and (z.shop_order_id::text = p_nr or z.bl_id::text = p_nr) limit 1),
    (select z.bl_id from crm.zamowienia_sklep z where p_lead is not null and z.lead_id = p_lead and not z.reklamacyjne
      order by coalesce(z.data_zlozenia, z.created_at) desc limit 1)
  )
$function$;
revoke all on function crm.reklamacja_bl_id(uuid, text) from public, anon, authenticated;

-- wstecz: przeliczenie oznaczeń dla pobranych zamówień
update crm.zamowienia_sklep set pola_dodatkowe = pola_dodatkowe;
