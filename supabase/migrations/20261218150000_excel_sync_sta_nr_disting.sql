-- 18.12.2026: excel-sync — pary DISTING PLUS nigdy się nie zamykały.
-- Noga STA pary ma w programie własny numer (np. 4447) i numer arkusza Distingu (sheet_number_conflict = 733),
-- a w arkuszu STA ta para to osobny wiersz z własnym numerem (WZ 329) i odnośnikiem „NR. W ARKUSZU DISTING” = „WZ 733”.
-- Żadne dopasowanie (numer arkusza, airtable, nr klienta) tego nie łączyło → 10 par wisiało w produkcji, choć wydane.
-- Teraz: edge function excel-sync wysyła kolumnę „NR. W ARKUSZU DISTING” (pole disting_ref), a SQL dopasowuje wiersz STA
-- do nogi STA po numerze arkusza jej Distingu (+ firma, + wykonawca z przedrostka CD/PD/WZ). To dopasowanie ma pierwszeństwo;
-- dla nóg STA pary numer arkusza Distingu nie jest już traktowany jak numer arkusza STA (zostaje tylko numer z poprzedniej
-- synchronizacji). Wydanie STA zamyka Disting z pary triggerem disting_plus_wydanie_z_sta (jak dotąd).

create or replace function public.sync_releases_from_excel__impl(p_rows jsonb, p_dry_run boolean DEFAULT true, p_source text DEFAULT NULL::text, p_category text DEFAULT 'STA'::text)
 returns jsonb
 language plpgsql
 set search_path to 'public'
as $function$
declare
  v_details jsonb; v_summary jsonb; v_run_id bigint;
  v_closed int := 0; v_cancelled int := 0; v_consumed int := 0; v_sheetnr int := 0; v_n int; r record;
  v_consume boolean := current_date >= coalesce((select value::date from integration_settings where key = 'excel_sync_rozchod_od'), '2999-01-01'::date);
begin
  if p_category not in ('STA','Disting','ST','Techniczne','Bastion','STA_TITAN','ST_TITAN') then
    raise exception 'Nieobsługiwana kategoria: %', p_category;
  end if;

  with x as (
    -- sheet: Center/Profil/WZ albo '*' (dowolny wykonawca, np. arkusz techniczny)
    select row_number() over () rn, s.sheet, trim(s.nr) nr,
           nullif(trim(s.wydanie),'') wyd, coalesce(s.szac, false) szac, nullif(trim(s.airtable_id),'') at,
           _xs_norm(s.model) nmodel, left(_xs_norm(s.firma),5) nfirma, _xs_norm(s.client_no) nclient,
           -- 18.12: „NR. W ARKUSZU DISTING” (STA) — „CD 3803” / „PD 3461” / „WZ 733” / „733”
           (regexp_match(upper(coalesce(s.disting_ref,'')), '^\s*(CD|PD|WZ)?\s*([0-9]+)\s*$'))[2] dref_nr,
           case (regexp_match(upper(coalesce(s.disting_ref,'')), '^\s*(CD|PD|WZ)?\s*([0-9]+)\s*$'))[1]
             when 'CD' then 'Center' when 'PD' then 'Profil' when 'WZ' then 'WZ' end dref_wyk
    from jsonb_to_recordset(p_rows) as s(sheet text, nr text, firma text, model text, wydanie text, airtable_id text, client_no text, szac boolean, disting_ref text)
    where nullif(trim(s.nr),'') is not null
  ),
  o0 as (
    select o.*,
           (select d.id from orders d
             where d.category = 'Disting' and (d.id = o.linked_order_id or d.linked_order_id = o.id)
             order by d.id limit 1) dist_id
    from orders o
    where ((p_category in ('STA','Disting','ST','Techniczne','Bastion') and o.category = p_category and coalesce(o.model,'') not ilike 'G-%')
           or (p_category = 'STA_TITAN' and o.model ilike 'G-%' and coalesce(o.extra_fields->>'titan_role', o.category) = 'STA')
           or (p_category = 'ST_TITAN'  and o.model ilike 'G-%' and coalesce(o.extra_fields->>'titan_role', o.category) = 'ST'))
      and (o.release_date is null or o.order_date >= current_date - 365)
      and coalesce(o.extra_fields->>'cancelled','') <> 'true'
  ),
  o as (
    select o0.id, o0.order_number, o0.category, o0.company, o0.model, o0.order_date, (o0.release_date is null) is_open,
           coalesce(o0.airtable_id,'') airtable_id,
           coalesce(nullif(o0.extra_fields->>'wykonawca',''),
                    case o0.extra_fields->>'typ' when 'MR' then 'Profil' when 'PA' then 'Profil' when 'PD' then 'Profil'
                                              when 'KR' then 'Center' when 'CA' then 'Center' when 'CD' then 'Center'
                                              when 'WZ' then 'WZ' end, '') wyk,
           -- 18.12: noga STA pary DISTING PLUS ma numer arkusza DISTINGU — nie porównujemy go z numerami arkusza STA
           case when p_category = 'STA' and o0.dist_id is not null then null
                else coalesce(nullif(o0.extra_fields->>'sheet_number_conflict',''), o0.order_number) end sheetnr,
           -- ostatni numer z arkusza zapisany przez poprzednią synchronizację (#119)
           nullif(o0.extra_fields->>'sheet_number','') sheetnr_latest,
           _xs_norm(o0.model) nmodel, left(_xs_norm(o0.company),5) nfirma, _xs_norm(o0.client_order_number) nclient,
           -- 18.12: numery arkusza Distingu z pary (do „NR. W ARKUSZU DISTING”) i jego wykonawca
           case when p_category = 'STA' and o0.dist_id is not null then
             array_remove(array[d.order_number, nullif(d.extra_fields->>'sheet_number_conflict',''), nullif(d.extra_fields->>'sheet_number','')], null)
           end dist_nrs,
           coalesce(nullif(d.extra_fields->>'wykonawca',''),
                    case d.extra_fields->>'typ' when 'MR' then 'Profil' when 'PA' then 'Profil' when 'PD' then 'Profil'
                                             when 'KR' then 'Center' when 'CA' then 'Center' when 'CD' then 'Center'
                                             when 'WZ' then 'WZ' end, '') dist_wyk
    from o0 left join orders d on d.id = o0.dist_id
  ),
  -- 18.12: noga STA pary DISTING PLUS ↔ wiersz STA po „NR. W ARKUSZU DISTING” + firma (+ wykonawca z przedrostka);
  -- tylko jednoznacznie w obie strony
  m5c as (select o.id oid, x.rn from o join x
            on x.dref_nr is not null and o.dist_nrs is not null and x.dref_nr = any(o.dist_nrs) and x.nfirma = o.nfirma
           and (x.dref_wyk is null or o.dist_wyk = '' or x.dref_wyk = o.dist_wyk)),
  m5 as (select oid, min(rn) rn, 'nr w arkuszu Disting'::text how from m5c
         where rn in (select rn from m5c group by rn having count(*) = 1)
         group by oid having count(*) = 1),
  m1 as (select o.id oid, x.rn, 'numer arkusza'::text how from o join x
           on (x.sheet = o.wyk or x.sheet = '*') and (x.nr = o.sheetnr or x.nr = o.sheetnr_latest) and x.nmodel = o.nmodel and x.nfirma = o.nfirma
         where o.id not in (select oid from m5) and x.rn not in (select rn from m5)),
  -- 20.11: zlecenie bez wykonawcy (brak wykonawca/typ w extra_fields) — numer arkusza + model + firma w dowolnym arkuszu,
  -- tylko gdy jednoznacznie i wiersz nie jest już zajęty pewnym dopasowaniem
  m1b as (select o.id oid, min(x.rn) rn, 'numer arkusza (bez wykonawcy)'::text how from o join x
           on o.wyk = '' and (x.nr = o.sheetnr or x.nr = o.sheetnr_latest) and x.nmodel = o.nmodel and x.nfirma = o.nfirma
         where x.rn not in (select rn from m1) and x.rn not in (select rn from m5) and o.id not in (select oid from m5)
         group by o.id having count(*) = 1),
  m1all as (select * from m5 union all select * from m1 union all select * from m1b),
  m2 as (select o.id oid, x.rn, 'airtable'::text how from o join x on o.airtable_id <> '' and x.at = o.airtable_id
         where o.id not in (select oid from m1all)
           -- wiersz już przypisany po numerze arkusza: przejęcie po airtable tylko gdy ten sam klient (= prawdziwy duplikat)
           and (x.rn not in (select rn from m1all) or o.nclient = x.nclient or length(o.nclient) < 3 or length(x.nclient) < 3)),
  -- 20.11: zgadywanie po nr klienta + model tylko w wierszach, których nie zajęło pewne dopasowanie (numer arkusza / airtable).
  m3 as (select o.id oid, min(x.rn) rn, 'nr klienta + model'::text how from o join x
           on length(o.nclient) >= 3 and x.nclient = o.nclient and x.nmodel = o.nmodel
         where o.id not in (select oid from m1all) and o.id not in (select oid from m2)
           and x.rn not in (select rn from m1all) and x.rn not in (select rn from m2)
         group by o.id having count(*) = 1),
  -- 11.12: model w Excelu inny niż w zleceniu — dopasowanie po numerze zamówienia klienta (min. 6 znaków, z cyfrą) + firma,
  -- tylko gdy jednoznacznie w obie strony i wiersz nie jest zajęty wcześniejszym dopasowaniem.
  m4c as (select o.id oid, x.rn from o join x
            on length(o.nclient) >= 6 and o.nclient ~ '[0-9]' and x.nclient = o.nclient and x.nfirma = o.nfirma
          where o.id not in (select oid from m1all) and o.id not in (select oid from m2) and o.id not in (select oid from m3)
            and x.rn not in (select rn from m1all) and x.rn not in (select rn from m2) and x.rn not in (select rn from m3)),
  m4 as (select oid, min(rn) rn, 'nr klienta + firma (inny model)'::text how from m4c
         where rn in (select rn from m4c group by rn having count(*) = 1)
         group by oid having count(*) = 1),
  m as (select distinct on (oid) * from (select * from m1all union all select * from m2 union all select * from m3 union all select * from m4) u order by oid, rn),
  dup as (select rn from m group by rn having count(*) > 1),
  res as (
    select o.id, o.order_number, o.category, o.company, o.model, o.order_date,
           x.sheet || ' ' || x.nr as excel_row, x.nr as nr_arkusza, x.sheet as arkusz_wyk, m.how, x.wyd as wydanie, x.szac as data_szacunkowa,
           case when m.rn in (select rn from dup) then 'duplikat'
                when x.wyd ~ '^\d{4}-\d{2}-\d{2}$' and public.try_date(x.wyd) >= o.order_date and public.try_date(x.wyd) <= current_date then 'do_zamkniecia'  -- runda 10 (28.11), zła data: niemożliwa → „inne”
                when upper(x.wyd) like 'ANUL%' then 'anulowane_w_excelu'
                when x.wyd is null then 'w_realizacji'
                else 'inne' end as status,
           (select jsonb_agg(m2x.oid) from m m2x where m2x.rn = m.rn and m2x.oid <> o.id) as powiazane_id
    from m join o on o.id = m.oid join x on x.rn = m.rn
    where o.is_open
  )
  select coalesce(jsonb_agg(to_jsonb(res) order by res.status, res.excel_row, res.id), '[]'::jsonb) into v_details from res;

  if not p_dry_run then
    for r in select (e->>'id')::bigint id, (e->>'wydanie')::date wyd, coalesce((e->>'data_szacunkowa')::boolean, false) szac
             from jsonb_array_elements(v_details) e where e->>'status' = 'do_zamkniecia'
    loop
      update orders set release_date = r.wyd,
                        bastion_completed = case when category = 'Bastion' then true else bastion_completed end,
                        extra_fields = case when r.szac then coalesce(extra_fields,'{}'::jsonb)
                                         || jsonb_build_object('release_date_szacunkowa', true, 'release_date_zrodlo', 'excel-sync: znacznik bez daty')
                                         else extra_fields end
      where id = r.id and release_date is null;
      get diagnostics v_n = row_count;
      if v_n > 0 and p_category = 'ST_TITAN' then
        declare g record;
        begin
          for g in
            update orders t set release_date = r.wyd,
                   bastion_completed = true,
                   extra_fields = coalesce(t.extra_fields,'{}'::jsonb) || jsonb_build_object('release_date_zrodlo', 'excel-sync: wydanie TITAN (rola ST)')
            where t.extra_fields->>'titan_role' = 'Bastion' and t.release_date is null
              and coalesce(t.extra_fields->>'cancelled','') <> 'true'
              and t.extra_fields->>'titan_group' = (select s.extra_fields->>'titan_group' from orders s where s.id = r.id)
            returning t.id
          loop
            v_closed := v_closed + 1;
            if v_consume then
              select v_consumed + count(*) into v_consumed from public.release_remaining_for_order(g.id, true) x where x.r_status = 'released';
            else
              v_cancelled := v_cancelled + public.cancel_order_reservations__impl(g.id, 'manual');
            end if;
          end loop;
        end;
      end if;
      if v_n > 0 then
        v_closed := v_closed + 1;
        if v_consume then
          -- wydanie końcowe jak w aplikacji: WZ + zdjęcie ze stanu (wymuszone, bo produkcja już zużyła materiał)
          select v_consumed + count(*) into v_consumed
          from public.release_remaining_for_order(r.id, true) x where x.r_status = 'released';
        else
          v_cancelled := v_cancelled + public.cancel_order_reservations__impl(r.id, 'manual');
        end if;
      end if;
    end loop;

    -- #119: aktualny numer wiersza w arkuszu → extra_fields dopasowanego zlecenia
    -- (tylko gdy się zmienił; wiersze z dwoma kandydatami pomijamy)
    with upd as (
      update orders o
         set extra_fields = coalesce(o.extra_fields,'{}'::jsonb)
             || jsonb_build_object('sheet_number', e->>'nr_arkusza',
                                   'sheet_number_sheet', e->>'arkusz_wyk',
                                   'sheet_number_at', now())
        from jsonb_array_elements(v_details) e
       where o.id = (e->>'id')::bigint
         and e->>'status' <> 'duplikat'
         and nullif(e->>'nr_arkusza','') is not null
         and coalesce(o.extra_fields->>'sheet_number','') <> e->>'nr_arkusza'
      returning o.id
    )
    select count(*) into v_sheetnr from upd;
  end if;

  select jsonb_build_object(
    'kategoria', p_category,
    'do_zamkniecia', count(*) filter (where e->>'status'='do_zamkniecia'),
    'duplikat', count(*) filter (where e->>'status'='duplikat'),
    'anulowane_w_excelu', count(*) filter (where e->>'status'='anulowane_w_excelu'),
    'inne', count(*) filter (where e->>'status'='inne'),
    'w_realizacji', count(*) filter (where e->>'status'='w_realizacji'),
    'zamknieto', v_closed,
    'anulowano_rezerwacji', v_cancelled,
    'rozchodowano_pozycji', v_consumed,
    'nr_arkusza_zapisano', v_sheetnr,
    'tryb_rezerwacji', case when v_consume then 'rozchod' else 'anulowanie' end)
  into v_summary from jsonb_array_elements(v_details) e;

  insert into excel_sync_runs (source, dry_run, rows_in, summary, details)
  values (p_source, p_dry_run, jsonb_array_length(p_rows), v_summary, v_details)
  returning id into v_run_id;

  return jsonb_build_object('run_id', v_run_id, 'dry_run', p_dry_run, 'summary', v_summary, 'items', v_details);
end;
$function$;
