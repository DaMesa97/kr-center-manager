-- 02.12 (Tymek: „w tej grupie też statusy … normalnie obieg jak z zamówieniem”): w grupie „Reklamacje” w BL jest
-- 7 statusów (Reklamacja, REK: zareklamować u dostawcy / zamówić u dostawcy / czeka na dostawę / do wysyłki / wysłane /
-- zakończona) — crm-bl-sync status_reklamacji zapisuje ich id w crm.ustawienia.bl_statusy_reklamacji.
-- Zamówienie w KAŻDYM z nich jest reklamacyjne (nie tylko w „Reklamacja”).

create or replace function crm.zamowienie_reklamacja_tg()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  v_pole text;
  v_wart text;
  v_statusy bigint[];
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
  select array_agg(x::bigint) into v_statusy
    from crm.ustawienia u, unnest(string_to_array(u.wartosc, ',')) x
   where u.klucz in ('bl_statusy_reklamacji', 'bl_status_reklamacja') and btrim(x) ~ '^\d+$';

  new.reklamacyjne := v_wart is not null or (new.status_id is not null and new.status_id = any(coalesce(v_statusy, '{}')));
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

update crm.zamowienia_sklep set pola_dodatkowe = pola_dodatkowe;
