-- 03.12 (zgłoszenie #174, Magda: „SAVI Group ma plakietkę Zamówił, ale stare zadanie Zapytaj o decyzję nadal wisi”).
-- Dwie dziury:
--  1) crm.zamowienie_bl_wygrany (Zamówił z Baselinkera) zostawiał KAŻDE zadanie, gdy klient powstał po zamówieniu
--     („odezwał się w sprawie realizacji”) — także „Zapytaj o decyzję” ustawione przez analizę rozmowy (Patryk, 01.12:
--     telefon o opóźnieniu → follow_up → zamówienie dopięte → zadanie zostało).
--     Teraz zadania sprzedażowe (follow_up, przygotuj_oferte) zamykają się zawsze; pomiar / montaż / reklamacja /
--     dopytaj zostają jak dotąd, a inne (np. oddzwoń) — gdy klient odezwał się po zamówieniu.
--  2) crm.leady_bez_decyzji_po_wyniku blokował automatowi tylko NOWE „Zapytaj o decyzję” u Zamówił / Przegrany;
--     gdy zadanie już wisiało (SAVI: z maila „akceptuję ofertę” przed zamówieniem), kolejne maile je przedłużały.
--     Teraz automat (bez zalogowanego użytkownika) u Zamówił / Przegrany: nowe follow_up → poprzednie zadanie,
--     a gdy poprzednie też było follow_up → zadanie znika. Ręcznie (handlowiec) dalej można ustawić.
--  3) jednorazowo: Zamówił / Przegrany z wiszącym „Zapytaj o decyzję” → bez zadania + wpis w historii.

create or replace function crm.leady_bez_decyzji_po_wyniku()
returns trigger
language plpgsql
set search_path to 'crm', 'public'
as $function$
begin
  if auth.uid() is null
     and pg_trigger_depth() <= 1
     and new.status in ('wygrany', 'przegrany')
     and new.nastepna_akcja = 'follow_up' then
    if old.nastepna_akcja is distinct from 'follow_up' then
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
end;
$function$;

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
  -- 03.12 (#174): zadania sprzedażowe po zamówieniu nie mają sensu — zamykają się zawsze
  zostaw := l.nastepna_akcja in ('pomiar', 'montaz', 'reklamacja', 'dopytaj')
         or (l.created_at > coalesce(z.data_zlozenia, z.created_at) and l.nastepna_akcja not in ('follow_up', 'przygotuj_oferte'));
  update crm.leady set status = 'wygrany', wynik_powod = null, wynik_notatka = notatka, wynik_at = now(), wynik_kto = auth.uid() where id = l.id;
  if l.nastepna_akcja is not null and not zostaw then
    update crm.leady set nastepna_akcja = null, nastepny_krok = null, akcja_opis = null, akcja_od = null where id = l.id;
  end if;
  insert into crm.zdarzenia (lead_id, typ, opis, kto, dane) values (l.id, 'wygrany', 'Klient zamówił: ' || notatka || '.', auth.uid(),
    jsonb_build_object('zrodlo', 'baselinker', 'bl_id', z.bl_id, 'oferta_id', null, 'notatka', notatka, 'zadanie_zostalo', zostaw and l.nastepna_akcja is not null));
  return 'wygrany';
end $function$;
revoke all on function crm.zamowienie_bl_wygrany(bigint) from public, anon, authenticated;

-- jednorazowo: wiszące „Zapytaj o decyzję” u Zamówił / Przegrany
with x as (
  update crm.leady l
     set nastepna_akcja = null, nastepny_krok = null, akcja_opis = null, akcja_od = null
   where l.status in ('wygrany', 'przegrany') and l.nastepna_akcja = 'follow_up'
  returning l.id, l.status
)
insert into crm.zdarzenia (lead_id, typ, opis, kto, dane)
select x.id, 'zadanie_zrobione',
       'Zamknięte automatycznie: „Zapytaj o decyzję” u klienta ' || case when x.status = 'wygrany' then '„Zamówił”' else '„Przegrany”' end || ' (poprawka 03.12, zgłoszenie #174).',
       null, jsonb_build_object('akcja', 'follow_up', 'zrodlo', 'porzadek_03_12')
from x;
