-- 03.12 (zgłoszenie #173, Magda: „W Do zrobienia trzeba dodać możliwość zakończenia oferty / pominięcia, gdy jest
-- dla nas niewykonalna lub z innych przyczyn nie przystępujemy do wykonania oferty”).
-- Nowy powód zamknięcia klienta: 'nie_realizujemy' — decyzja PO NASZEJ stronie (osobno od „rezygnacja” klienta,
-- żeby w statystykach przegranych było widać, ile ofert sami odpuściliśmy).
-- crm.oznacz_wynik(…, 'przegrany', 'nie_realizujemy', notatka): notatka obowiązkowa (dlaczego), zadanie znika,
-- WSZYSTKIE otwarte oferty klienta (robocza / do_sprawdzenia / wstrzymana / wysłana) → odrzucona, wpis w historii
-- „Nie realizujemy: …”. „Przywróć do gry” działa jak przy każdym przegranym.

alter table crm.leady drop constraint if exists leady_wynik_powod_check;
alter table crm.leady add constraint leady_wynik_powod_check
  check (wynik_powod is null or wynik_powod = any (array['cena', 'termin', 'konkurencja', 'brak_kontaktu', 'rezygnacja', 'nie_realizujemy', 'inne']));

create or replace function crm.oznacz_wynik(p_lead_id uuid, p_wynik text, p_powod text default null, p_notatka text default null, p_oferta_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  uid uuid := auth.uid();
  l crm.leady;
  o crm.oferty;
  notatka text := nullif(btrim(coalesce(p_notatka, '')), '');
  n int := 0;
  oferta uuid := null;
  st text;
  etykieta text;
begin
  if uid is not null and not public.current_user_has_crm() then
    raise exception 'Brak dostępu do CRM';
  end if;
  select * into l from crm.leady where id = p_lead_id for update;
  if not found then
    raise exception 'Nie ma takiego klienta';
  end if;
  if p_oferta_id is not null then
    select * into o from crm.oferty where id = p_oferta_id;
    if not found or o.lead_id is distinct from p_lead_id then
      raise exception 'Ta oferta nie należy do tego klienta';
    end if;
  end if;

  if p_wynik = 'wygrany' then
    if p_oferta_id is not null then
      oferta := p_oferta_id;
    else
      select id into oferta from crm.oferty where lead_id = p_lead_id and status = 'wyslana' order by coalesce(wyslano_at, created_at) desc limit 1;
    end if;
    if oferta is not null then
      update crm.oferty set status = 'zaakceptowana' where id = oferta and status is distinct from 'zaakceptowana';
      get diagnostics n = row_count;
    end if;
    update crm.leady set status = 'wygrany', wynik_powod = null, wynik_notatka = notatka, wynik_at = now(), wynik_kto = uid,
      nastepna_akcja = null, nastepny_krok = null, akcja_opis = null, akcja_od = null
    where id = p_lead_id;
    insert into crm.zdarzenia (lead_id, oferta_id, typ, opis, kto, dane)
    values (p_lead_id, oferta, 'wygrany',
      'Klient zamówił' || coalesce(' (oferta ' || (select coalesce(numer, 'v' || wersja) from crm.oferty where id = oferta) || ' przyjęta)', '') || coalesce(': ' || notatka, '') || '.',
      uid, jsonb_build_object('oferta_id', oferta, 'notatka', notatka));
    return jsonb_build_object('ok', true, 'status', 'wygrany', 'oferta_id', oferta, 'ofert', n);

  elsif p_wynik = 'przegrany' then
    if p_powod is null or p_powod not in ('cena', 'termin', 'konkurencja', 'brak_kontaktu', 'rezygnacja', 'nie_realizujemy', 'inne') then
      raise exception 'Wybierz powód przegranej: cena, termin, konkurencja, brak kontaktu, rezygnacja, nie realizujemy albo inne';
    end if;
    if p_powod in ('inne', 'nie_realizujemy') and notatka is null then
      raise exception '%', case when p_powod = 'inne' then 'Przy powodzie „inne” dopisz krótko, co się stało'
                               else 'Wpisz krótko, dlaczego nie realizujemy (np. niewykonalny wymiar)' end;
    end if;
    if p_powod = 'nie_realizujemy' then
      -- #173: odpuszczamy klienta — żadna jego oferta nie zostaje „w toku”
      update crm.oferty set status = 'odrzucona' where lead_id = p_lead_id and status not in ('odrzucona', 'zaakceptowana');
      get diagnostics n = row_count;
      oferta := p_oferta_id;
    elsif p_oferta_id is not null then
      update crm.oferty set status = 'odrzucona' where id = p_oferta_id and status not in ('odrzucona', 'zaakceptowana');
      get diagnostics n = row_count;
      oferta := p_oferta_id;
    else
      update crm.oferty set status = 'odrzucona' where lead_id = p_lead_id and status = 'wyslana';
      get diagnostics n = row_count;
    end if;
    update crm.leady set status = 'przegrany', wynik_powod = p_powod, wynik_notatka = notatka, wynik_at = now(), wynik_kto = uid,
      nastepna_akcja = null, nastepny_krok = null, akcja_opis = null, akcja_od = null
    where id = p_lead_id;
    etykieta := case p_powod when 'cena' then 'cena' when 'termin' then 'termin' when 'konkurencja' then 'wybrał konkurencję'
      when 'brak_kontaktu' then 'brak kontaktu' when 'rezygnacja' then 'zrezygnował' when 'nie_realizujemy' then 'nie realizujemy' else 'inne' end;
    insert into crm.zdarzenia (lead_id, oferta_id, typ, opis, kto, dane)
    values (p_lead_id, oferta, 'przegrany',
      case when p_powod = 'nie_realizujemy' then 'Nie realizujemy' || coalesce(': ' || notatka, '') || '.'
           else 'Klient przegrany: ' || etykieta || coalesce(' – ' || notatka, '') || '.' end,
      uid, jsonb_build_object('powod', p_powod, 'notatka', notatka, 'oferta_id', oferta, 'ofert_odrzuconych', n));
    return jsonb_build_object('ok', true, 'status', 'przegrany', 'oferta_id', oferta, 'ofert', n);

  elsif p_wynik = 'w_grze' then
    if l.status = 'wygrany' then
      update crm.leady set status = 'przegrany' where id = p_lead_id;
    elsif l.status <> 'przegrany' then
      return jsonb_build_object('ok', true, 'status', l.status, 'oferta_id', null, 'ofert', 0);
    end if;
    st := crm.przywroc_do_gry(p_lead_id, 'ręcznie', true, uid);
    return jsonb_build_object('ok', true, 'status', st, 'oferta_id', null, 'ofert', 0);

  else
    raise exception 'Nieznany wynik: %. Dozwolone: wygrany, przegrany, w_grze', p_wynik;
  end if;
end;
$function$;
