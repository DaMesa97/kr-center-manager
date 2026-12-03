-- 03.12 (Tymek: „czasem robię łączone oferty — coś ze sklepu, coś według konfiguratora na podstawie PDF” → „rób 1,
-- wszystko w jednym PDF”). Oferta z montażem (oficjalna) dostaje listę produktów ze sklepu podrzwi.pl:
--   crm.oferty.sklep_tekst — po jednej pozycji w linii (link do produktu albo nazwa, ilość, opcjonalnie cena);
--   crm-oferta-pdf (sklep.ts) dopasowuje je do katalogu crm.produkty i dopisuje do pozycji z konfiguratora w tym samym PDF.
-- crm.zlec_oferte_oficjalna: nowy parametr p_sklep_tekst; oferta może być z samych produktów ze sklepu (bez konfiguracji).

alter table crm.oferty add column if not exists sklep_tekst text;

drop function if exists crm.zlec_oferte_oficjalna(uuid, text, text, jsonb, text, boolean, boolean, text, numeric, text, text[]);

create or replace function crm.zlec_oferte_oficjalna(p_lead_id uuid, p_konfiguracja_plik text default null, p_konfiguracja_tekst text default null,
  p_uslugi jsonb default '[]'::jsonb, p_zakres text default null, p_z_montazem boolean default true, p_lokal_mieszkalny boolean default null,
  p_rodzaj_lokalu text default null, p_powierzchnia_m2 numeric default null, p_producent text default null, p_konfiguracja_pliki text[] default null,
  p_sklep_tekst text default null)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  uid uuid := auth.uid();
  l crm.leady;
  ostatnia crm.oferty;
  nowa_id uuid;
  pliki text[];
  sklep text := nullif(btrim(coalesce(p_sklep_tekst, '')), '');
begin
  if uid is not null and not public.current_user_has_crm() then
    raise exception 'Brak dostępu do CRM';
  end if;
  select * into l from crm.leady where id = p_lead_id;
  if not found then
    raise exception 'Nie ma takiego klienta';
  end if;
  select coalesce(array_agg(x order by o), '{}') into pliki
  from (
    select x, min(o) o from (
      select nullif(btrim(x), '') x, o from unnest(coalesce(p_konfiguracja_pliki, '{}')) with ordinality as t(x, o)
      union all
      select nullif(btrim(coalesce(p_konfiguracja_plik, '')), ''), 0
    ) s where x is not null group by x
  ) u;
  if cardinality(pliki) > 10 then
    raise exception 'Za dużo plików konfiguracji (maks. 10)';
  end if;
  if cardinality(pliki) = 0 and length(btrim(coalesce(p_konfiguracja_tekst, ''))) < 10 and sklep is null then
    raise exception 'Brak konfiguracji: wgraj plik z konfiguratora producenta, wklej jego treść albo dodaj produkty ze sklepu';
  end if;
  if p_rodzaj_lokalu is not null and p_rodzaj_lokalu not in ('mieszkanie', 'dom', 'uzytkowy') then
    raise exception 'rodzaj_lokalu: mieszkanie, dom albo uzytkowy';
  end if;
  select * into ostatnia from crm.oferty where lead_id = p_lead_id order by wersja desc limit 1;
  insert into crm.oferty (lead_id, rodzaj, wersja, poprzednia_id, status, handlowiec, mail_do,
    konfiguracja_plik, konfiguracja_pliki, konfiguracja_tekst, sklep_tekst, uslugi, zakres, z_montazem, lokal_mieszkalny, rodzaj_lokalu, powierzchnia_m2, producent,
    numer)
  values (p_lead_id, 'oficjalna', coalesce(ostatnia.wersja, 0) + 1, ostatnia.id, 'przelicz', uid, l.email,
    pliki[1], pliki, nullif(btrim(coalesce(p_konfiguracja_tekst, '')), ''), sklep,
    coalesce(p_uslugi, '[]'::jsonb), nullif(btrim(coalesce(p_zakres, '')), ''), coalesce(p_z_montazem, true),
    p_lokal_mieszkalny, p_rodzaj_lokalu, p_powierzchnia_m2, nullif(btrim(coalesce(p_producent, '')), ''),
    case when ostatnia.rodzaj = 'oficjalna' and ostatnia.numer is not null then ostatnia.numer else crm.nastepny_numer_oferty() end)
  returning id into nowa_id;
  update crm.oferty set status = 'robocza' where lead_id = p_lead_id and id <> nowa_id and status in ('przelicz', 'do_sprawdzenia');
  insert into crm.zdarzenia (lead_id, oferta_id, typ, opis, kto, dane)
  values (p_lead_id, nowa_id, 'oferta_zlecona',
    'Oferta oficjalna (PDF, z montażem) czeka na przygotowanie'
      || case when cardinality(pliki) > 0 or p_konfiguracja_tekst is not null then ' z konfiguracji producenta' else '' end
      || case when cardinality(pliki) > 1 then format(' (%s pliki)', cardinality(pliki)) else '' end
      || case when sklep is not null then case when cardinality(pliki) > 0 or p_konfiguracja_tekst is not null then ' i produktów ze sklepu' else ' z produktów ze sklepu' end else '' end || '.',
    uid, jsonb_build_object('zrodlo', 'oficjalna', 'pliki', cardinality(pliki), 'tekst', p_konfiguracja_tekst is not null, 'sklep', sklep is not null));
  update crm.leady set nastepna_akcja = 'przygotuj_oferte', nastepny_krok = (now() at time zone 'Europe/Warsaw')::date, akcja_od = now(),
    akcja_opis = 'Oferta oficjalna w przygotowaniu, system przepisuje konfigurację producenta i robi PDF.'
  where id = p_lead_id;
  return nowa_id;
end;
$function$;

revoke all on function crm.zlec_oferte_oficjalna(uuid, text, text, jsonb, text, boolean, boolean, text, numeric, text, text[], text) from public, anon;
grant execute on function crm.zlec_oferte_oficjalna(uuid, text, text, jsonb, text, boolean, boolean, text, numeric, text, text[], text) to authenticated, service_role;
