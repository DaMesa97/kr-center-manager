-- 01.12 — reklamacje od przewoźnika (właściciel: „w reklamacjach wyłapywać to, co dotyczy uszkodzeń w transporcie, np. jest
-- reklamacja i dotyczy zamówienia klienta, ale SUUS nam bezpośrednio wysłał maila”).
-- Problem: mail od przewoźnika (SUUS) o szkodzie założył klienta „ROHLIG SUUS” i reklamację R-1 na nim.
-- Teraz:
--   * przewoźnik rozpoznany po domenie nadawcy (crm.przewoznik_z_adresu: lista z crm.ustawienia 'przewoznicy'
--     w formacie „domena=Nazwa; domena2=Nazwa2”, a bez niej stała lista: suus.com, inpost.pl, dpd, dhl, gls, raben…);
--   * mail od przewoźnika z typem „reklamacja” → reklamacja rodzaju „transport” z polami przewoznik / nr_przesylki,
--     przypięta do KLIENTA przesyłki: numer przesyłki (crm.zamowienia_sklep.paczka_nr / paczki[].nr, Wysyłki kurierem
--     public.order_shipments.bl_package_number) → zamówienie BL → jego klient; potem numer zamówienia BL (8 cyfr) albo
--     „zamówienie nr …”; na końcu imię i nazwisko odbiorcy z analizy AI (tylko jedno pasujące zamówienie z 90 dni);
--   * nie da się dopasować → reklamacja bez klienta (przewoźnik + „do przypisania” w aplikacji, ręczne przypięcie
--     crm.przypnij_klienta_reklamacji); sam mail też bez klienta — przewoźnik nie jest klientem;
--   * dalsza korespondencja z przewoźnikiem (jego maile i nasze odpowiedzi) → do otwartej reklamacji transportowej
--     po numerze przesyłki albo po wątku (temat bez Re:), niezależnie od klienta przypiętego do maila;
--   * „To reklamacja” na mailu przewoźnika (crm.reklamacja_z_maila) działa tak samo, bez wymogu klienta.
-- Edge crm-call-ingest (mail.ts) osobno: przewoźnik nie zakłada klienta i nie zmienia karty klienta „przewoźnika”.
-- Zależy od 20261201150000_crm_reklamacje.sql (wgrana).
-- DO WDROŻENIA (nie wgrane).

alter table crm.reklamacje add column if not exists przewoznik text;
alter table crm.reklamacje add column if not exists nr_przesylki text;
create index if not exists reklamacje_nr_przesylki_idx on crm.reklamacje (nr_przesylki) where nr_przesylki is not null;
comment on column crm.reklamacje.przewoznik is 'Przewoźnik, od którego przyszło zgłoszenie (SUUS, InPost…); bez klienta = do przypisania';
comment on column crm.reklamacje.nr_przesylki is 'Numer przesyłki / listu przewozowego (np. MKRI260131552)';

-- ---- przewoźnik po adresie e-mail ----
create or replace function crm.przewoznik_z_adresu(p_adres text)
returns text language sql stable security definer set search_path to '' as $$
  with d as (select lower(split_part(btrim(coalesce(p_adres, '')), '@', 2)) as dom),
  lista as (
    select lower(btrim(split_part(x, '=', 1))) as wzor, btrim(split_part(x, '=', 2)) as nazwa, 0 as kol
      from crm.ustawienia u, regexp_split_to_table(coalesce(u.wartosc, ''), '[;,\n]+') x
     where u.klucz = 'przewoznicy' and position('=' in x) > 0
    union all
    select v.wzor, v.nazwa, 1 from (values
      ('suus.com', 'SUUS'), ('rohlig-suus.com', 'SUUS'), ('rohlig.com', 'SUUS'),
      ('inpost.pl', 'InPost'), ('inpost.eu', 'InPost'),
      ('dpd.com.pl', 'DPD'), ('dpd.pl', 'DPD'),
      ('dhl.com', 'DHL'), ('dhl.pl', 'DHL'),
      ('gls-poland.com', 'GLS'), ('gls-group.eu', 'GLS'),
      ('raben-group.com', 'Raben'), ('geodis.com', 'Geodis'),
      ('ups.com', 'UPS'), ('fedex.com', 'FedEx'),
      ('poczta-polska.pl', 'Poczta Polska'), ('pocztex.pl', 'Poczta Polska'),
      ('dbschenker.com', 'DB Schenker'), ('kuehne-nagel.com', 'Kuehne+Nagel'),
      ('pekaes.pl', 'Pekaes'), ('ambroexpress.pl', 'Ambro Express'), ('hellmann.com', 'Hellmann')
    ) v(wzor, nazwa)
  )
  select l.nazwa from d, lista l
   where d.dom <> '' and l.wzor <> '' and l.nazwa <> '' and (d.dom = l.wzor or d.dom like '%.' || l.wzor)
   order by l.kol limit 1
$$;
grant execute on function crm.przewoznik_z_adresu(text) to authenticated;

-- słowa nazwiska w kolejności alfabetycznej (Jan Nowak = Nowak Jan)
create or replace function crm.slowa_nazwy(p text)
returns text language sql immutable set search_path to '' as $$
  select string_agg(w, ' ' order by w) from regexp_split_to_table(lower(btrim(coalesce(p, ''))), '\s+') w where w <> ''
$$;

-- ---- zamówienie sklepu, którego dotyczy mail przewoźnika ----
create or replace function crm.zamowienie_z_przesylki(p_tekst text, p_odbiorca text default null)
returns table (bl_id bigint, lead_id uuid, shop_order_id text, nr_przesylki text, klient text, sposob text)
language plpgsql stable security definer set search_path to '' as $$
declare
  v_t text := upper(coalesce(p_tekst, ''));
  v_nr text;
  v_bl bigint;
  v_odb text := crm.slowa_nazwy(p_odbiorca);
begin
  -- a) numer przesyłki: SUUS MKRI…, inni przewoźnicy 10–30 znaków z cyframi
  for v_nr in select distinct m[1] from regexp_matches(v_t, '\m([A-Z]{0,4}[0-9]{8,26}[A-Z]{0,2})\M', 'g') m loop
    v_bl := null;
    select z.bl_id into v_bl from crm.zamowienia_sklep z
     where upper(z.paczka_nr) = v_nr or z.paczki @> jsonb_build_array(jsonb_build_object('nr', v_nr))
     order by z.data_zlozenia desc nulls last limit 1;
    if v_bl is null then
      select s.bl_order_id into v_bl from public.order_shipments s
       where upper(s.bl_package_number) = v_nr and s.bl_order_id is not null order by s.created_at desc limit 1;
    end if;
    if v_bl is not null then
      return query select z.bl_id, z.lead_id, z.shop_order_id, v_nr, z.klient, 'przesylka'::text
                     from crm.zamowienia_sklep z where z.bl_id = v_bl limit 1;
      if not found then
        return query select v_bl, null::uuid, null::text, v_nr, null::text, 'przesylka'::text;
      end if;
      return;
    end if;
  end loop;
  -- b) numer zamówienia BL (8 cyfr, np. temat „MKRI… / 54471749 / Nazwisko”) albo „zamówienie nr 74375”
  for v_nr in select distinct m[1] from regexp_matches(v_t, '\m([0-9]{8})\M', 'g') m loop
    return query select z.bl_id, z.lead_id, z.shop_order_id, null::text, z.klient, 'zamowienie_bl'::text
                   from crm.zamowienia_sklep z where z.bl_id = v_nr::bigint limit 1;
    if found then return; end if;
  end loop;
  v_nr := crm.reklamacja_nr_zamowienia(p_tekst);
  if v_nr is not null then
    return query select z.bl_id, z.lead_id, z.shop_order_id, null::text, z.klient, 'zamowienie'::text
                   from crm.zamowienia_sklep z where z.shop_order_id = v_nr or z.bl_id::text = v_nr limit 1;
    if found then return; end if;
  end if;
  -- c) odbiorca z analizy AI (co najmniej dwa słowa) — tylko gdy pasuje dokładnie jedno zamówienie z 90 dni
  if v_odb is not null and v_odb like '% %' then
    return query
      with k as (select z.bl_id, z.lead_id, z.shop_order_id, z.klient from crm.zamowienia_sklep z
                  where coalesce(z.data_zlozenia, z.created_at) > now() - interval '90 days'
                    and crm.slowa_nazwy(z.klient) = v_odb)
      select k.bl_id, k.lead_id, k.shop_order_id, null::text, k.klient, 'odbiorca'::text from k where (select count(*) from k) = 1;
  end if;
end $$;

-- ---- reklamacja transportowa: ta sama przesyłka / zamówienie / otwarta klienta albo nowa ----
create or replace function crm.reklamacja_przewoznika(p_przewoznik text, p_lead uuid, p_bl bigint, p_nr_zam text,
  p_nr_przesylki text, p_opis text, p_kiedy timestamptz)
returns uuid language plpgsql security definer set search_path to '' as $$
declare
  v_id uuid;
begin
  select r.id into v_id from crm.reklamacje r
   where r.status <> 'zamknieta'
     and ((p_nr_przesylki is not null and r.nr_przesylki = p_nr_przesylki) or (p_bl is not null and r.bl_id = p_bl))
   order by r.created_at desc limit 1;
  if v_id is null and p_lead is not null then
    -- klient mógł sam zgłosić uszkodzenie — wtedy mail przewoźnika dopisujemy do jego sprawy
    select r.id into v_id from crm.reklamacje r
     where r.lead_id = p_lead and r.status <> 'zamknieta' order by r.created_at desc limit 1;
  end if;
  if v_id is not null then
    update crm.reklamacje
       set ostatnia_aktywnosc_at = greatest(ostatnia_aktywnosc_at, coalesce(p_kiedy, now())),
           status = case when status = 'czeka_dostawca' then 'w_toku' else status end,
           lead_id = coalesce(lead_id, p_lead), bl_id = coalesce(bl_id, p_bl), nr_zamowienia = coalesce(nr_zamowienia, p_nr_zam),
           nr_przesylki = coalesce(nr_przesylki, p_nr_przesylki), przewoznik = coalesce(przewoznik, p_przewoznik)
     where id = v_id;
    return v_id;
  end if;
  insert into crm.reklamacje (lead_id, opis, rodzaj, nr_zamowienia, bl_id, przewoznik, nr_przesylki, zrodlo,
                              ostatnia_aktywnosc_at, created_at, created_by)
  values (p_lead, p_opis, 'transport', p_nr_zam, p_bl, p_przewoznik, p_nr_przesylki, 'mail',
          coalesce(p_kiedy, now()), coalesce(p_kiedy, now()), null)
  returning id into v_id;
  insert into crm.zdarzenia (lead_id, typ, opis, dane)
  values (p_lead, 'reklamacja',
          'Nowa reklamacja transportowa (mail od przewoźnika ' || p_przewoznik || ')'
            || case when p_lead is null then ' — klient do przypisania' else '' end || coalesce(': ' || left(p_opis, 300), ''),
          jsonb_build_object('reklamacja_id', v_id, 'zrodlo', 'mail', 'przewoznik', p_przewoznik, 'nr_przesylki', p_nr_przesylki, 'bl_id', p_bl));
  return v_id;
end $$;

-- mail przewoźnika ze zgłoszeniem → (reklamacja, klient przesyłki albo null)
create or replace function crm.reklamacja_od_przewoznika(p_przewoznik text, p_temat text, p_podsumowanie text, p_tresc text,
  p_odbiorca text, p_kiedy timestamptz, out reklamacja_id uuid, out lead_id uuid)
language plpgsql security definer set search_path to '' as $$
declare
  v_tekst text := concat_ws(' ', p_temat, p_podsumowanie, left(p_tresc, 20000));
  z record;
begin
  select * into z from crm.zamowienie_z_przesylki(v_tekst, p_odbiorca) limit 1;
  lead_id := z.lead_id;
  reklamacja_id := crm.reklamacja_przewoznika(
    p_przewoznik, z.lead_id, z.bl_id,
    coalesce(z.shop_order_id, crm.reklamacja_nr_zamowienia(concat_ws(' ', p_temat, p_podsumowanie))),
    coalesce(z.nr_przesylki, (regexp_match(upper(v_tekst), '\m(MKR[A-Z]?[0-9]{6,})\M'))[1]),
    coalesce(p_podsumowanie, p_temat), p_kiedy);
end $$;

-- przewoźnik po drugiej stronie maila: nadawca przychodzącego albo odbiorca naszego
create or replace function crm.przewoznik_maila(p_kierunek text, p_od text, p_do text[], p_cc text[])
returns text language sql stable security definer set search_path to '' as $$
  select case when p_kierunek = 'wychodzacy'
    then (select x.p from (select crm.przewoznik_z_adresu(a) as p from unnest(coalesce(p_do, '{}'::text[]) || coalesce(p_cc, '{}'::text[])) a) x
           where x.p is not null limit 1)
    else crm.przewoznik_z_adresu(p_od) end
$$;

-- ---- maile → reklamacje (nowa wersja triggera z 20261201150000) ----
create or replace function crm.maile_do_reklamacji()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  v_watek text;
  v_rekl uuid;
  v_przew text;
  v_tekst text;
  x record;
begin
  if new.reklamacja_id is not null then return new; end if;
  v_przew := crm.przewoznik_maila(new.kierunek, new.od_adres, new.do_adresy, new.cc_adresy);
  if v_przew is not null then
    -- zgłoszenie szkody od przewoźnika: reklamacja klienta przesyłki; przewoźnik nie jest klientem
    if new.typ = 'reklamacja' and new.kierunek is distinct from 'wychodzacy' then
      select * into x from crm.reklamacja_od_przewoznika(v_przew, new.temat, new.podsumowanie, new.tresc,
                                                         new.analiza->>'nazwa', new.data);
      new.reklamacja_id := x.reklamacja_id;
      new.lead_id := x.lead_id;
      return new;
    end if;
    -- dalsza korespondencja z przewoźnikiem: numer przesyłki albo wątek otwartej reklamacji transportowej
    v_watek := crm.temat_watku(new.temat);
    v_tekst := upper(concat_ws(' ', new.temat, left(new.tresc, 20000)));
    select r.id into v_rekl from crm.reklamacje r
     where r.przewoznik is not null and r.status <> 'zamknieta'
       and ((r.nr_przesylki is not null and length(r.nr_przesylki) >= 8 and position(upper(r.nr_przesylki) in v_tekst) > 0)
            or (v_watek is not null and length(v_watek) >= 4
                and exists (select 1 from crm.maile m where m.reklamacja_id = r.id and crm.temat_watku(m.temat) = v_watek)))
     order by r.created_at desc limit 1;
    if v_rekl is not null then
      new.reklamacja_id := v_rekl;
      update crm.reklamacje
         set ostatnia_aktywnosc_at = greatest(ostatnia_aktywnosc_at, coalesce(new.data, now()))
       where id = v_rekl;
      return new;
    end if;
  end if;

  if new.lead_id is null then return new; end if;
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

-- ---- ręcznie „To reklamacja” na mailu przewoźnika (bez wymogu klienta) ----
create or replace function crm.reklamacja_z_maila(p_mail uuid)
returns uuid language plpgsql security definer set search_path to '' as $$
declare
  m crm.maile;
  v_id uuid;
  v_przew text;
  x record;
begin
  if not public.current_user_has_crm() then raise exception 'Brak dostępu do CRM'; end if;
  select * into m from crm.maile where id = p_mail for update;
  if not found then raise exception 'Nie ma takiego maila'; end if;
  if m.reklamacja_id is not null then return m.reklamacja_id; end if;
  v_przew := crm.przewoznik_maila(m.kierunek, m.od_adres, m.do_adresy, m.cc_adresy);
  if v_przew is not null and m.kierunek is distinct from 'wychodzacy' then
    select * into x from crm.reklamacja_od_przewoznika(v_przew, m.temat, m.podsumowanie, m.tresc, m.analiza->>'nazwa', m.data);
    update crm.maile set reklamacja_id = x.reklamacja_id, typ = 'reklamacja', lead_id = x.lead_id where id = p_mail;
    return x.reklamacja_id;
  end if;
  if m.lead_id is null then raise exception 'Mail nie jest przypięty do klienta — najpierw załóż albo wskaż klienta'; end if;
  v_id := crm.reklamacja_dla(m.lead_id, coalesce(m.podsumowanie, m.temat), m.od_adres, m.temat, 'mail', m.data);
  update crm.maile set reklamacja_id = v_id, typ = 'reklamacja' where id = p_mail;
  return v_id;
end $$;
grant execute on function crm.reklamacja_z_maila(uuid) to authenticated;

-- ---- ręcznie: przypięcie (albo zmiana) klienta reklamacji ----
create or replace function crm.przypnij_klienta_reklamacji(p_reklamacja uuid, p_lead uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare
  r crm.reklamacje;
begin
  if not public.current_user_has_crm() then raise exception 'Brak dostępu do CRM'; end if;
  select * into r from crm.reklamacje where id = p_reklamacja for update;
  if not found then raise exception 'Nie ma takiej reklamacji'; end if;
  if p_lead is null or not exists (select 1 from crm.leady where id = p_lead) then raise exception 'Nie ma takiego klienta'; end if;
  if r.lead_id is not distinct from p_lead then return; end if;
  update crm.reklamacje
     set lead_id = p_lead, bl_id = coalesce(bl_id, crm.reklamacja_bl_id(p_lead, nr_zamowienia))
   where id = p_reklamacja;
  -- zgłoszenie (mail z typem reklamacja) bez klienta albo u poprzedniego klienta → do historii nowego klienta
  update crm.maile set lead_id = p_lead
   where reklamacja_id = p_reklamacja and typ = 'reklamacja' and (lead_id is null or lead_id = r.lead_id);
  insert into crm.zdarzenia (lead_id, typ, opis, kto, dane)
  values (p_lead, 'reklamacja',
          'Reklamacja R-' || r.numer || coalesce(' (przewoźnik ' || r.przewoznik || ')', '') || ' przypięta do klienta'
            || case when r.lead_id is not null then ' (wcześniej przy innym kliencie)' else '' end,
          auth.uid(), jsonb_build_object('reklamacja_id', r.id, 'poprzedni_lead', r.lead_id));
end $$;
grant execute on function crm.przypnij_klienta_reklamacji(uuid, uuid) to authenticated;

-- funkcje wewnętrzne (security definer) tylko dla triggerów / rpc
revoke execute on function crm.reklamacja_przewoznika(text, uuid, bigint, text, text, text, timestamptz) from public, anon, authenticated;
revoke execute on function crm.reklamacja_od_przewoznika(text, text, text, text, text, timestamptz) from public, anon, authenticated;
revoke execute on function crm.zamowienie_z_przesylki(text, text) from public, anon, authenticated;
revoke execute on function crm.przewoznik_maila(text, text, text[], text[]) from public, anon;
grant execute on function crm.przewoznik_maila(text, text, text[], text[]) to authenticated;
