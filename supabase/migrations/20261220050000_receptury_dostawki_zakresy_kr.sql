-- 18.12 (Tymek): przedziały dostawek jak w KR — 200-300, 300-400, 400-500, 500-600, 600-700.
-- Granice bez nakładania: 200-300, 301-400, 401-500, 501-600, 601-700 (300 należy do 200-300 itd.).
-- Metry liczone dla środka przedziału × wysokość 2080: L = 2·(Sd+2080)/1000 → 4,66 / 4,86 / 5,06 / 5,26 / 5,46 m.
-- Etapy: profil DS92/68 (167–172) e1, reszta e2_2. 7456 (4,16 m) tylko w dostawce A.
-- Zastępuje receptury z 20261220030000 (1-300 / 301-400 / 401-9999). Wszystko NIEAKTYWNE, bez zmian stanów.
do $$
declare
  k record; p record; v_id bigint; v_l numeric;
  c_sv bigint; c_sp bigint; c_pianka bigint; c_sad bigint; c_7456 bigint;
  v_note text := '18.12 BOM naświetli (przedziały KR): dostawka liczona dla środka przedziału szerokości × 2080 '
                 || '(L = 2·(Sd+2080)/1000). Nieaktywna do sprawdzenia.';
begin
  delete from warehouse_recipe_components rc using warehouse_recipes r
   where r.id = rc.recipe_id and r.notes like '18.12 BOM naświetli (przedziały)%' and not r.is_active;
  delete from warehouse_recipe_criteria c using warehouse_recipes r
   where r.id = c.recipe_id and r.notes like '18.12 BOM naświetli (przedziały)%' and not r.is_active;
  delete from warehouse_recipes r where r.notes like '18.12 BOM naświetli (przedziały)%' and not r.is_active;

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
      select l.part, l.litera, l.pole, z.nazwa, z.zakres, z.sd
      from (values ('dostawka', 'A', 'side_panel_a_w'), ('dostawka_b', 'B', 'side_panel_b_w')) as l(part, litera, pole)
      cross join (values ('200-300', '200-300', 250), ('300-400', '301-400', 350), ('400-500', '401-500', 450),
                         ('500-600', '501-600', 550), ('600-700', '601-700', 650)) as z(nazwa, zakres, sd)
    loop
      if exists (select 1 from warehouse_recipes where category = 'STA' and part = p.part
                 and name = 'STA / Dostawka ' || p.litera || ' / ' || p.nazwa || ' / ' || k.kolor) then
        continue;
      end if;
      v_l := round(2 * (p.sd + 2080) / 1000.0, 3);
      insert into warehouse_recipes (name, category, part, is_active, notes)
      values ('STA / Dostawka ' || p.litera || ' / ' || p.nazwa || ' / ' || k.kolor, 'STA', p.part, false, v_note)
      returning id into v_id;
      insert into warehouse_recipe_criteria (recipe_id, field, allowed_values) values
        (v_id, p.pole, array[p.zakres]),
        (v_id, 'frame_color', array[k.kolor]);
      insert into warehouse_recipe_components (recipe_id, component_id, quantity, stage_key, notes) values
        (v_id, k.profil, v_l,               'e1',   'L'),
        (v_id, k.ramka,  v_l,               'e2_2', 'L (ramka przyszybowa)'),
        (v_id, c_sv,     round(v_l / 2, 3), 'e2_2', 'L/2'),
        (v_id, c_sp,     v_l,               'e2_2', 'L'),
        (v_id, c_sad,    v_l,               'e2_2', 'L'),
        (v_id, c_pianka, 2.08,              'e2_2', 'Hd');
      if p.litera = 'A' then
        insert into warehouse_recipe_components (recipe_id, component_id, quantity, stage_key, notes)
        values (v_id, c_7456, 4.16, 'e2_2', '2·Hd (mnożnik 1 — raz na zlecenie, w dostawce A)');
      end if;
    end loop;
  end loop;
end $$;
