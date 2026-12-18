-- 18.12: naświetla i dostawki STA przez receptury (wersja uproszczona — decyzja Tymka 18.12).
--
-- Zamiast liczyć metry z wymiaru (makro obliczDlugoscProfiluNaswietla) receptury mają stałe ilości
-- dla typowego rozmiaru: naświetle ~1020×260 (L ≈ 2,6 m), dostawka ~370×2080 (L ≈ 4,9 m).
-- Ilości edytuje się w Recepturach, bez wydania programu.
--
-- 1) Nowe pola warunków receptur (liczone z wymiarów zlecenia w recipes_matching, jedno miejsce):
--      ma_naswietle           TAK / NIE   — szer. i wys. naświetla > 0
--      liczba_dostawek        0 / 1 / 2   — dostawka A/B: szerokość > 0 i wysokość dostawki > 0
--      naswietle_lub_dostawka TAK / NIE
--    Puste / tekst / „abc” w wymiarach = 0.
-- 2) Nowa część receptury 'naswietle_okucia' (okucia na komplet + zaślepka odpływu), magazyn MARKLOWICKA.
-- 3) Kartoteka: brakujące pozycje ze starego makra (uszczelki, okucia, zaślepki odpływu) — do sprawdzenia nazw.
-- 4) 24 receptury STA, NIEAKTYWNE (aktywować po sprawdzeniu; nowe pozycje mają stan 0):
--      naswietle_okucia × 6 kolorów, naswietle × 6 kolorów, dostawka × 6 kolorów × (1 lub 2 dostawki).
--    Etap e1 (jak w makrze: etap pierwszy). Progi pod dostawki — jeszcze nie (czekają na decyzję INOX/PATINA i jednostkę).
-- Nie zmienia stanów ani rezerwacji (receptury nieaktywne).

-- 1) pola warunków
create or replace function public._naswietle_pola(p_j jsonb)
returns jsonb
language sql
immutable
as $$
  with v as (
    select
      (case when coalesce(p_j->>'top_light_w', '') ~ '^\s*[0-9]+([.,][0-9]+)?\s*$'
            then replace(trim(p_j->>'top_light_w'), ',', '.')::numeric else 0 end) as tlw,
      (case when coalesce(p_j->>'top_light_h', '') ~ '^\s*[0-9]+([.,][0-9]+)?\s*$'
            then replace(trim(p_j->>'top_light_h'), ',', '.')::numeric else 0 end) as tlh,
      (case when coalesce(p_j->>'side_panel_a_w', '') ~ '^\s*[0-9]+([.,][0-9]+)?\s*$'
            then replace(trim(p_j->>'side_panel_a_w'), ',', '.')::numeric else 0 end) as aw,
      (case when coalesce(p_j->>'side_panel_a_h', '') ~ '^\s*[0-9]+([.,][0-9]+)?\s*$'
            then replace(trim(p_j->>'side_panel_a_h'), ',', '.')::numeric else 0 end) as ah,
      (case when coalesce(p_j->>'side_panel_b_w', '') ~ '^\s*[0-9]+([.,][0-9]+)?\s*$'
            then replace(trim(p_j->>'side_panel_b_w'), ',', '.')::numeric else 0 end) as bw,
      (case when coalesce(p_j->>'side_panel_b_h', '') ~ '^\s*[0-9]+([.,][0-9]+)?\s*$'
            then replace(trim(p_j->>'side_panel_b_h'), ',', '.')::numeric else 0 end) as bh
  ),
  e as (
    select (tlw > 0 and tlh > 0) as n,
           (aw > 0 and greatest(ah, bh) > 0) as a,
           (bw > 0 and greatest(ah, bh) > 0) as b
    from v
  )
  select jsonb_build_object(
    'ma_naswietle', case when n then 'TAK' else 'NIE' end,
    'liczba_dostawek', ((case when a then 1 else 0 end) + (case when b then 1 else 0 end))::text,
    'naswietle_lub_dostawka', case when n or a or b then 'TAK' else 'NIE' end)
  from e
$$;

create or replace function public.recipes_matching(p_category text, p_j jsonb)
 returns table(recipe_id bigint, part text)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with j0 as (
    -- 20.12 (#64): ST z Excela — szerokość bez litery i puste frame_color
    select case when p_category = 'ST' then
             p_j || jsonb_build_object(
               'width', public._st_szerokosc_receptury(p_j ->> 'system', p_j ->> 'width'),
               'frame_color', coalesce(nullif(trim(p_j ->> 'frame_color'), ''), p_j ->> 'wing_color'))
           else p_j end as j
  ),
  jj as materialized (
    -- 18.12: pola naświetla/dostawek (ma_naswietle, liczba_dostawek, naswietle_lub_dostawka)
    select j0.j || public._naswietle_pola(j0.j) as j from j0
  ),
  cand as (
    select
      r.id,
      r.part,
      (select count(*) from warehouse_recipe_criteria c where c.recipe_id = r.id) as crit_count,
      coalesce((select array_agg(distinct c.field) from warehouse_recipe_criteria c where c.recipe_id = r.id), '{}'::text[]) as fields
    from warehouse_recipes r, jj
    where r.is_active
      and r.category = p_category
      and exists (select 1 from warehouse_recipe_components rc where rc.recipe_id = r.id)
      and not exists (
        select 1
        from warehouse_recipe_criteria c
        where c.recipe_id = r.id
          and not exists (
            select 1 from unnest(c.allowed_values) v
            where public._recipe_norm(jj.j ->> c.field) = public._recipe_norm(v)
               or (
                 trim(v) ~ '^[0-9]+\s*-\s*[0-9]+$'
                 and coalesce(jj.j ->> c.field, '') ~ '^[0-9]+$'
                 and (jj.j ->> c.field)::numeric
                     between split_part(replace(trim(v), ' ', ''), '-', 1)::numeric
                         and split_part(replace(trim(v), ' ', ''), '-', 2)::numeric
               )
          )
      )
  )
  select c.id, c.part
  from cand c
  where not exists (
    select 1
    from cand d
    where d.part = c.part
      and d.id <> c.id
      and (d.crit_count > c.crit_count or (d.crit_count = c.crit_count and d.id > c.id))
      and (c.part <> 'other' or c.fields <@ d.fields or d.fields <@ c.fields)
  )
  order by c.part, c.id
$function$;

-- 2) nowa część receptury
alter table public.warehouse_recipes drop constraint warehouse_recipes_part_check;
alter table public.warehouse_recipes add constraint warehouse_recipes_part_check check (part = any (array[
  'wing', 'frame', 'hardware', 'fittings', 'handle', 'peephole', 'electric_strike', 'glazing', 'decorative_panel',
  'intarsja', 'prog', 'dostawka', 'naswietle', 'naswietle_okucia', 'other', 'other2', 'other3', 'other4', 'other5']));
alter table public.warehouse_assignment drop constraint warehouse_assignment_part_check;
alter table public.warehouse_assignment add constraint warehouse_assignment_part_check check (part = any (array[
  'wing', 'frame', 'hardware', 'fittings', 'handle', 'peephole', 'electric_strike', 'glazing', 'decorative_panel',
  'intarsja', 'prog', 'dostawka', 'naswietle', 'naswietle_okucia', 'other', 'other2', 'other3', 'other4', 'other5']));

insert into public.warehouse_assignment (category, system, part, warehouse_id)
select 'STA', null, 'naswietle_okucia', w.id from public.warehouses w
where w.code = 'MARKLOWICKA'
  and not exists (select 1 from public.warehouse_assignment wa
                  where wa.category = 'STA' and wa.system is null and wa.part = 'naswietle_okucia');

-- 3) kartoteka — pozycje ze starego makra, których nie było (nazwy do sprawdzenia przez Tymka)
insert into public.warehouse_components (code, name, unit, category, product_category, is_active, is_stocked, order_multiple, notes)
select x.code, x.name, x.unit, x.category, 'raw', true, true, 1,
       '18.12: dodane pod receptury naświetli/dostawek STA (stare makro: ' || x.legacy || ') — sprawdzić nazwę'
from (values
  ('USZCZELKA SV 3D',               'USZCZELKA SV 3D',                                   'mb',  'USZCZELKI', 'uszczelki 4'),
  ('USZCZELKA SP 6942',             'USZCZELKA SP 6942',                                 'mb',  'USZCZELKI', 'uszczelki 5'),
  ('PIANKA ROZPRĘŻNA',              'PIANKA ROZPRĘŻNA',                                  'mb',  'USZCZELKI', 'uszczelki 6'),
  ('TAŚMA SAD',                     'TAŚMA SAD',                                         'mb',  'USZCZELKI', 'uszczelki 7'),
  ('USZCZELKA 7456',                'USZCZELKA 7456',                                    'mb',  'USZCZELKI', 'uszczelki 8'),
  ('BLACHOWKRĘT DO PROGU',          'BLACHOWKRĘT DO PROGU',                              'szt', 'AKCESORIA', 'pozostale 25'),
  ('NAKRĘTKA ERICSSONA',            'NAKRĘTKA ERICSSONA',                                'szt', 'AKCESORIA', 'pozostale 29'),
  ('WKRĘT METRYCZNY NAŚWIETLA',     'WKRĘT METRYCZNY NAŚWIETLA',                         'szt', 'AKCESORIA', 'pozostale 31'),
  ('KĄTOWNIK ŁĄCZĄCY NAŚWIETLE',    'KĄTOWNIK ŁĄCZĄCY NAŚWIETLE',                        'szt', 'AKCESORIA', 'oscieznice 44'),
  ('ZAŚLEPKA OTWORU MONTAŻOWEGO NAŚWIETLA', 'ZAŚLEPKA OTWORU MONTAŻOWEGO NAŚWIETLA',     'szt', 'AKCESORIA', 'oscieznice 48'),
  ('ZAŚLEPKA ODPŁYWU ANTRACYT',     'ZAŚLEPKA ODPŁYWU ANTRACYT',                         'szt', 'AKCESORIA', 'oscieznice 19'),
  ('ZAŚLEPKA ODPŁYWU DĄB ZŁOTY/WINCHESTER/DĄB TURNER', 'ZAŚLEPKA ODPŁYWU DĄB ZŁOTY/WINCHESTER/DĄB TURNER', 'szt', 'AKCESORIA', 'oscieznice 20'),
  ('ZAŚLEPKA ODPŁYWU ORZECH',       'ZAŚLEPKA ODPŁYWU ORZECH',                           'szt', 'AKCESORIA', 'oscieznice 21')
) as x(code, name, unit, category, legacy)
on conflict (code) do nothing;

-- 4) receptury (nieaktywne)
do $$
declare
  k record;
  v_id bigint;
  v_n int;
  c_sv bigint; c_sp bigint; c_pianka bigint; c_sad bigint; c_7456 bigint;
  c_blach bigint; c_nakr bigint; c_wkret bigint; c_kat bigint; c_zasl bigint;
  v_note text := '18.12 BOM naświetli (uproszczone): ilości dla typowego rozmiaru — naświetle ~1020×260 (L≈2,6 m), '
                 || 'dostawka ~370×2080 (L≈4,9 m). Nieaktywna do sprawdzenia.';
begin
  select id into c_sv     from warehouse_components where code = 'USZCZELKA SV 3D';
  select id into c_sp     from warehouse_components where code = 'USZCZELKA SP 6942';
  select id into c_pianka from warehouse_components where code = 'PIANKA ROZPRĘŻNA';
  select id into c_sad    from warehouse_components where code = 'TAŚMA SAD';
  select id into c_7456   from warehouse_components where code = 'USZCZELKA 7456';
  select id into c_blach  from warehouse_components where code = 'BLACHOWKRĘT DO PROGU';
  select id into c_nakr   from warehouse_components where code = 'NAKRĘTKA ERICSSONA';
  select id into c_wkret  from warehouse_components where code = 'WKRĘT METRYCZNY NAŚWIETLA';
  select id into c_kat    from warehouse_components where code = 'KĄTOWNIK ŁĄCZĄCY NAŚWIETLE';
  select id into c_zasl   from warehouse_components where code = 'ZAŚLEPKA OTWORU MONTAŻOWEGO NAŚWIETLA';

  -- kolor ościeżnicy → profil DS92/68 naświetla, profil P1 przyszybowy (ramka), zaślepka odpływu
  for k in
    select * from (values
      ('ANTRACYT',           167, 161, 'ZAŚLEPKA ODPŁYWU ANTRACYT'),
      ('DĄB ZŁOTY',          171, 165, 'ZAŚLEPKA ODPŁYWU DĄB ZŁOTY/WINCHESTER/DĄB TURNER'),
      ('ORZECH',             169, 163, 'ZAŚLEPKA ODPŁYWU ORZECH'),
      ('WINCHESTER',         172, 166, 'ZAŚLEPKA ODPŁYWU DĄB ZŁOTY/WINCHESTER/DĄB TURNER'),
      ('DĄB TURNER',         170, 164, 'ZAŚLEPKA ODPŁYWU DĄB ZŁOTY/WINCHESTER/DĄB TURNER'),
      ('ANTRACYT STRUKTURA', 168, 162, 'ZAŚLEPKA ODPŁYWU ANTRACYT')
    ) as t(kolor, profil, ramka, odplyw)
  loop
    -- okucia na komplet (gdy jest naświetle albo dostawka) + zaślepka odpływu w kolorze
    if not exists (select 1 from warehouse_recipes where category = 'STA' and part = 'naswietle_okucia'
                   and name = 'STA / Naświetle-dostawka okucia / ' || k.kolor) then
      insert into warehouse_recipes (name, category, part, is_active, notes)
      values ('STA / Naświetle-dostawka okucia / ' || k.kolor, 'STA', 'naswietle_okucia', false, v_note)
      returning id into v_id;
      insert into warehouse_recipe_criteria (recipe_id, field, allowed_values) values
        (v_id, 'naswietle_lub_dostawka', array['TAK']),
        (v_id, 'frame_color', array[k.kolor]);
      insert into warehouse_recipe_components (recipe_id, component_id, quantity, stage_key, notes) values
        (v_id, c_nakr,  5,  'e1', 'na komplet'),
        (v_id, c_wkret, 5,  'e1', 'na komplet'),
        (v_id, c_blach, 13, 'e1', 'na komplet'),
        (v_id, c_zasl,  4,  'e1', 'na komplet'),
        (v_id, c_kat,   8,  'e1', 'na komplet'),
        (v_id, (select id from warehouse_components where code = k.odplyw), 1, 'e1', 'zaślepka odpływu');
    end if;

    -- naświetle: L ≈ 2,6 m; 7456 = 2·Sn ≈ 2,04 m; pianka = Sn ≈ 1,02 m
    if not exists (select 1 from warehouse_recipes where category = 'STA' and part = 'naswietle'
                   and name = 'STA / Naświetle / ' || k.kolor) then
      insert into warehouse_recipes (name, category, part, is_active, notes)
      values ('STA / Naświetle / ' || k.kolor, 'STA', 'naswietle', false, v_note)
      returning id into v_id;
      insert into warehouse_recipe_criteria (recipe_id, field, allowed_values) values
        (v_id, 'ma_naswietle', array['TAK']),
        (v_id, 'frame_color', array[k.kolor]);
      insert into warehouse_recipe_components (recipe_id, component_id, quantity, stage_key, notes) values
        (v_id, k.profil,  2.6,  'e1', 'L'),
        (v_id, k.ramka,   2.6,  'e1', 'L (ramka przyszybowa)'),
        (v_id, c_sv,      1.3,  'e1', 'L/2'),
        (v_id, c_sp,      2.6,  'e1', 'L'),
        (v_id, c_sad,     2.6,  'e1', 'L'),
        (v_id, c_7456,    2.04, 'e1', '2·Sn'),
        (v_id, c_pianka,  1.02, 'e1', 'Sn');
    end if;

    -- dostawki: L ≈ 4,9 m na dostawkę; 7456 = 2·Hd ≈ 4,16 m (mnożnik 1, nie na dostawkę); pianka = Hd ≈ 2,08 m na dostawkę
    for v_n in 1..2 loop
      if not exists (select 1 from warehouse_recipes where category = 'STA' and part = 'dostawka'
                     and name = 'STA / Dostawki ×' || v_n || ' / ' || k.kolor) then
        insert into warehouse_recipes (name, category, part, is_active, notes)
        values ('STA / Dostawki ×' || v_n || ' / ' || k.kolor, 'STA', 'dostawka', false, v_note)
        returning id into v_id;
        insert into warehouse_recipe_criteria (recipe_id, field, allowed_values) values
          (v_id, 'liczba_dostawek', array[v_n::text]),
          (v_id, 'frame_color', array[k.kolor]);
        insert into warehouse_recipe_components (recipe_id, component_id, quantity, stage_key, notes) values
          (v_id, k.profil,  4.9 * v_n,  'e1', 'L'),
          (v_id, k.ramka,   4.9 * v_n,  'e1', 'L (ramka przyszybowa)'),
          (v_id, c_sv,      2.45 * v_n, 'e1', 'L/2'),
          (v_id, c_sp,      4.9 * v_n,  'e1', 'L'),
          (v_id, c_sad,     4.9 * v_n,  'e1', 'L'),
          (v_id, c_7456,    4.16,       'e1', '2·Hd (mnożnik 1)'),
          (v_id, c_pianka,  2.08 * v_n, 'e1', 'Hd × liczba dostawek');
      end if;
    end loop;
  end loop;
end $$;
