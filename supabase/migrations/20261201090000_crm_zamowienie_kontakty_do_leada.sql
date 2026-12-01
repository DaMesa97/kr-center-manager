-- 01.12 (Tymek: „to już mamy w zamówieniach w BL, czemu to nam wisi jako lead”):
-- P.B. DOMEX — klient dzwonił 24.11, transkrypcja zapisała mail „domeksklep@”, zamówienie z BL (domexsklep@, ten sam telefon)
-- dopięło się do tego klienta po telefonie, a mail z prawdziwego adresu 2 h później nie pasował do nikogo → nowy lead z zadaniem.
-- Teraz: gdy zamówienie BL jest dopięte do klienta, jego e-mail i telefon z BL trafiają do crm.leady.inne_kontakty
-- (jeśli klient ich jeszcze nie ma). crm.znajdz_leada szuka w inne_kontakty (ranga 3), więc kolejne maile / telefony
-- z danych zamówienia trafiają do tego samego klienta (maile, Ringostat, utworz_klienta_z_kontaktu).

create or replace function crm.zamowienie_kontakty_do_leada()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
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
  -- nasze adresy / numery nie są kontaktem klienta
  if v_email is not null and split_part(v_email, '@', 2) in ('podrzwi.pl', 'krcenter.pl', 'mrprofil.pl') then v_email := null; end if;
  if v_tel is not null and length(v_tel) < 9 then v_tel := null; end if;
  nowy_email := v_email is not null and v_email is distinct from lower(coalesce(l.email, '')) and v_kontakty not like '%"' || v_email || '"%';
  nowy_tel := v_tel is not null and v_tel is distinct from regexp_replace(coalesce(l.telefon, ''), '\D', '', 'g') and v_kontakty not like '%' || v_tel || '%';
  if not nowy_email and not nowy_tel then return new; end if;
  update crm.leady
     set inne_kontakty = coalesce(inne_kontakty, '[]'::jsonb) || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
           'email', case when nowy_email then v_email end,
           'telefon', case when nowy_tel then new.telefon end,
           'nazwa', coalesce(nullif(btrim(new.firma), ''), nullif(btrim(new.klient), '')),
           'zrodlo', 'zamówienie BL ' || new.bl_id,
           'dodano', now())))
   where id = new.lead_id;
  return new;
end $$;

drop trigger if exists zamowienie_kontakty_do_leada on crm.zamowienia_sklep;
create trigger zamowienie_kontakty_do_leada
  after insert or update of lead_id, email, telefon on crm.zamowienia_sklep
  for each row execute function crm.zamowienie_kontakty_do_leada();

-- zamówienia już dopięte: dopisz brakujące kontakty (trigger „update of lead_id” odpala się przy SET lead_id = lead_id)
update crm.zamowienia_sklep set lead_id = lead_id where lead_id is not null;
