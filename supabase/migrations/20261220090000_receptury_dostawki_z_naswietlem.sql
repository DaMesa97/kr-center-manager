-- 18.12 (Tymek): gdy jest naświetle i dostawki, naświetle jest szersze o szerokość dostawek.
-- Receptura naświetla liczy szerokość drzwi; dodatek nad dostawką siedzi w recepturze dostawki:
--   wariant „bez naświetla” (ma_naswietle = NIE) — jak dotąd;
--   wariant „z naświetlem” (ma_naswietle = TAK) — + odcinek naświetla nad dostawką (Sd = środek przedziału):
--     profil, ramka, SP 6942, taśma SAD, uszczelka 7456: + 2·Sd/1000; SV 3D: + Sd/1000; pianka: + Sd/1000.
-- Dostawka: L = 2·(Sd+2080)/1000; SV 3D = L/2; pianka 2,08 (Hd); 7456 4,16 (2·Hd) tylko w A.
-- 6 kolorów × A/B × 5 przedziałów × 2 warianty = 120 receptur (zastępują 60 z 20261220050000). NIEAKTYWNE, bez zmian stanów.
do $$
declare
  k record; p record; w record; v_id bigint; v_l numeric; v_e numeric; v_name text;
  c_sv bigint; c_sp bigint; c_pianka bigint; c_sad bigint; c_7456 bigint;
  v_note text := '18.12 BOM naświetli (przedziały KR): dostawka liczona dla środka przedziału szerokości × 2080 '
                 || '(L = 2·(Sd+2080)/1000); wariant z naświetlem + odcinek naświetla nad dostawką. Nieaktywna do sprawdzenia.';
begin
  delete from warehouse_recipe_components rc using warehouse_recipes r
   where r.id = rc.recipe_id and r.part in ('dostawka', 'dostawka_b') and r.notes like '18.12 BOM naświetli%' and not r.is_active;
  delete from warehouse_recipe_criteria c using warehouse_recipes r
   where r.id = c.recipe_id and r.part in ('dostawka', 'dostawka_b') and r.notes like '18.12 BOM naświetli%' and not r.is_active;
  delete from warehouse_recipes r
   where r.part in ('dostawka', 'dostawka_b') and r.notes like '18.12 BOM naświetli%' and not r.is_active;

  select id into c_sv     from warehouse_components where code = 'USZCZELKA SV 3D';
  select id into c_sp     from warehouse_components where code = 'USZCZELKA SP 6942';
  select id into c_pianka from warehouse_components where code = 'PIANKA ROZPRĘŻNA';
  select id into c_sad    from warehouse_components where code = 'TAŚMA SAD';
  select id into c_7456   from warehouse_components where code = 'USZCZELKA 7456';

  for k in
    select * from (values
      ('ANTRACYT', 167, 161), ('DĄB ZŁOTY', 171, 165), ('ORZECH', 169, 163),
      ('WINCHESTER', 172, 166), ('DĄB TURNER', 170, 164), ('ANTRACYT STRUKTURA', 168, 162)
    ) as t(kolor, profil, ramka)
  loop
    for p in
      select l.part, l.litera, l.pole, z.zakres, z.sd
      from (values ('dostawka', 'A', 'side_panel_a_w'), ('dostawka_b', 'B', 'side_panel_b_w')) as l(part, litera, pole)
      cross join (values ('200-300', 250), ('301-400', 350), ('401-500', 450), ('501-600', 550), ('601-700', 650)) as z(zakres, sd)
    loop
      for w in select * from (values ('NIE', 'bez naświetla', 0), ('TAK', 'z naświetlem', 1)) as t(naswietle, opis, dodaj) loop
        v_name := 'STA / Dostawka ' || p.litera || ' / ' || p.zakres || ' / ' || k.kolor || ' / ' || w.opis;
        if exists (select 1 from warehouse_recipes where category = 'STA' and part = p.part and name = v_name) then
          continue;
        end if;
        v_l := round(2 * (p.sd + 2080) / 1000.0, 3);
        v_e := round(2 * p.sd / 1000.0, 3) * w.dodaj;          -- odcinek naświetla nad dostawką (obwód)
        insert into warehouse_recipes (name, category, part, is_active, notes)
        values (v_name, 'STA', p.part, false, v_note)
        returning id into v_id;
        insert into warehouse_recipe_criteria (recipe_id, field, allowed_values) values
          (v_id, p.pole, array[p.zakres]),
          (v_id, 'ma_naswietle', array[w.naswietle]),
          (v_id, 'frame_color', array[k.kolor]);
        insert into warehouse_recipe_components (recipe_id, component_id, quantity, stage_key, notes) values
          (v_id, k.profil, v_l + v_e,                 'e1',   case when w.dodaj = 1 then 'L + 2·Sd (naświetle)' else 'L' end),
          (v_id, k.ramka,  v_l + v_e,                 'e2_2', case when w.dodaj = 1 then 'L + 2·Sd (naświetle)' else 'L' end),
          (v_id, c_sv,     round((v_l + v_e) / 2, 3), 'e2_2', '(L…)/2'),
          (v_id, c_sp,     v_l + v_e,                 'e2_2', 'L…'),
          (v_id, c_sad,    v_l + v_e,                 'e2_2', 'L…'),
          (v_id, c_pianka, 2.08 + v_e / 2,            'e2_2', case when w.dodaj = 1 then 'Hd + Sd (naświetle)' else 'Hd' end);
        if p.litera = 'A' or w.dodaj = 1 then
          insert into warehouse_recipe_components (recipe_id, component_id, quantity, stage_key, notes)
          values (v_id, c_7456, (case when p.litera = 'A' then 4.16 else 0 end) + v_e, 'e2_2',
                  case when p.litera = 'A' and w.dodaj = 1 then '2·Hd + 2·Sd (naświetle)'
                       when p.litera = 'A' then '2·Hd (raz na zlecenie, w dostawce A)'
                       else '2·Sd (naświetle)' end);
        end if;
      end loop;
    end loop;
  end loop;
end $$;
