-- 12.12.2026 — Techniczne (drzwi TECHNIC) zamykane z Optimy (uwaga właściciela: „techniki są trochę jak drzwi
-- wewnętrzne, bazujemy na RO i powstanie faktury do RO mówi o tym, że towar wyjechał — może to po API zamkniemy?”).
-- Excel Techniczne nie dostaje „X” wydania, więc excel-sync nigdy ich nie zamknie (847 otwartych 12.12, 4 wydane).
--
-- optima_technic_zamknij(p jsonb) — woła edge optima-ro-import dla każdego RO (baza KR) z pozycją „DRZWI TECHNIC…”
-- w stanie 3 (zrealizowane = faktura/wydanie). Dopasowanie do otwartych zleceń Techniczne:
--   A) numer klienta w zleceniu zawiera numer RO bez „ZLEC/” (np. GODEK „544/12/2026” = RO ZLEC/544/12/2026) —
--      wszystkie zlecenia z tym numerem (jedno RO bywa rozpisane na kilka wierszy arkusza: kolory / szerokości);
--   B) numer klienta = „numer obcy” RO (foreignNumber, np. VOX „3/12-13”), data zamówienia ±45 dni od daty RO
--      i wspólne słowo (min. 3 litery, bez słów typu SPÓŁKA / PSB / DOSTAWA) w nazwie firmy zlecenia i nazwie
--      płatnika / odbiorcy / mieście odbiorcy z RO.
-- Zamknięcie: release_date = dzień ostatniej zmiany RO (nie wcześniej niż data zamówienia, nie później niż dziś),
-- erp_ro_number (gdy pusty), extra_fields.closed_by = 'optima_ro' + optima_technic {ro, regula, zmiana}.
-- Tylko zamykanie — bez anulowania i bez cofania (dopasowanie po numerach klienta nie jest w 100% pewne).
-- p: {full_number, foreign_number, payer, recipient, city, issue_date, updated, state, dry_run}
-- Wywołuje tylko service_role (edge). dry_run = true → zwraca dopasowania bez zapisu.

create or replace function public.optima_technic_slowa(t text)
returns text[]
language sql
immutable
set search_path to 'public'
as $function$
  select coalesce(array_agg(distinct w), '{}')
  from regexp_split_to_table(upper(translate(coalesce(t, ''),
         'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ', 'acelnoszzACELNOSZZ')), '[^A-Z0-9]+') w
  where length(w) >= 3
    and w not in ('SPOLKA', 'OGRANICZONA', 'ODPOWIEDZIALNOSCIA', 'AKCYJNA', 'JAWNA', 'CYWILNA', 'KOMANDYTOWA', 'FIRMA',
                  'HANDEL', 'HANDLOWA', 'HANDLOWO', 'USLUGOWA', 'USLUGOWE', 'PRODUKCYJNA', 'PRZEDSIEBIORSTWO', 'PSB',
                  'GRUPA', 'SKLEP', 'SKLAD', 'SKLADY', 'DOSTAWA', 'BUDOWLANY', 'BUDOWLANE', 'MATERIALY', 'CENTRUM',
                  'HURTOWNIA', 'NOWY', 'NOWA', 'POLSKA', 'SYSTEM', 'SYSTEMY', 'DRZWI', 'OKNA', 'PLUS', 'BIS', 'SERVICE')
$function$;

create or replace function public.optima_technic_zamknij(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_full text := btrim(coalesce(p ->> 'full_number', ''));
  v_nr text := substring(btrim(coalesce(p ->> 'full_number', '')) from '([0-9]+/[0-9]{2}/20[0-9]{2})$');
  v_obcy text := upper(btrim(coalesce(p ->> 'foreign_number', '')));
  v_wyst date := nullif(left(coalesce(p ->> 'issue_date', ''), 10), '0001-01-01')::date;
  v_zmiana date := nullif(left(coalesce(p ->> 'updated', ''), 10), '')::date;
  v_dzis date := (now() at time zone 'Europe/Warsaw')::date;
  v_slowa text[] := public.optima_technic_slowa(concat_ws(' ', p ->> 'payer', p ->> 'recipient', p ->> 'city'));
  v_dry boolean := coalesce((p ->> 'dry_run')::boolean, false);
  v_wynik jsonb := '[]'::jsonb;
  r record;
begin
  if coalesce((p ->> 'state')::int, -1) <> 3 or v_full = '' or v_zmiana is null then
    return jsonb_build_object('zamkniete', v_wynik);
  end if;

  for r in
    select o.id, o.order_date,
           case when v_nr is not null and substring(btrim(o.client_order_number) from '([0-9]+/[0-9]{2}/20[0-9]{2})') = v_nr
                then 'A' else 'B' end as regula
    from public.orders o
    where o.category = 'Techniczne'
      and o.release_date is null
      and coalesce(o.extra_fields ->> 'cancelled', '') <> 'true'
      and coalesce(btrim(o.client_order_number), '') <> ''
      and (
        (v_nr is not null
         and substring(btrim(o.client_order_number) from '([0-9]+/[0-9]{2}/20[0-9]{2})') = v_nr
         and (v_wyst is null or o.order_date is null or o.order_date between v_wyst - 60 and v_wyst + 60))
        or
        (length(v_obcy) >= 3
         and upper(btrim(o.client_order_number)) = v_obcy
         and v_wyst is not null and o.order_date between v_wyst - 45 and v_wyst + 45
         and public.optima_technic_slowa(o.company) && v_slowa)
      )
    order by o.id
  loop
    v_wynik := v_wynik || jsonb_build_object('id', r.id, 'regula', r.regula);
    if not v_dry then
      update public.orders o
         set release_date = least(v_dzis, greatest(coalesce(o.order_date, v_zmiana), v_zmiana)),
             erp_ro_number = coalesce(o.erp_ro_number, v_full),
             extra_fields = coalesce(o.extra_fields, '{}'::jsonb) || jsonb_build_object(
               'closed_by', 'optima_ro',
               'optima_technic', jsonb_build_object('ro', v_full, 'regula', r.regula, 'zmiana', v_zmiana))
       where o.id = r.id and o.release_date is null;
    end if;
  end loop;
  return jsonb_build_object('zamkniete', v_wynik);
end;
$function$;

revoke all on function public.optima_technic_zamknij(jsonb) from public, anon, authenticated;
grant execute on function public.optima_technic_zamknij(jsonb) to service_role;
