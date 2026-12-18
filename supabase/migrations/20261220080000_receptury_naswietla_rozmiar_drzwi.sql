-- 18.12 (Tymek): naświetle STA — szerokość wynika z rozmiaru drzwi, wysokość w przedziałach jak szerokości dostawek.
-- Rozmiar (warunek width): 80E, 90E, 90T, 100T; szerokość naświetla Sn z dimension_map: 920 / 1020 / 980 / 1080.
-- Wysokość (top_light_h): 200-300, 301-400, 401-500, 501-600, 601-700 — liczona dla środka (250…650).
-- L = 2·(Sn+Hn)/1000; 7456 = 2·Sn; pianka = Sn. Profil DS92/68 e1, reszta e2_2.
-- 6 kolorów × 4 rozmiary × 5 wysokości = 120 receptur, NIEAKTYWNE. Zastępuje przedziały szerokości z 20261220070000.
do $$
declare
  k record; p record; v_id bigint; v_l numeric;
  c_sv bigint; c_sp bigint; c_pianka bigint; c_sad bigint; c_7456 bigint;
  v_note text := '18.12 BOM naświetli (rozmiar drzwi): szerokość naświetla z wymiaru rozmiaru drzwi (dimension_map), '
                 || 'wysokość dla środka przedziału (L = 2·(Sn+Hn)/1000). Nieaktywna do sprawdzenia.';
begin
  delete from warehouse_recipe_components rc using warehouse_recipes r
   where r.id = rc.recipe_id and r.part = 'naswietle' and r.notes like '18.12 BOM naświetli%' and not r.is_active;
  delete from warehouse_recipe_criteria c using warehouse_recipes r
   where r.id = c.recipe_id and r.part = 'naswietle' and r.notes like '18.12 BOM naświetli%' and not r.is_active;
  delete from warehouse_recipes r
   where r.part = 'naswietle' and r.notes like '18.12 BOM naświetli%' and not r.is_active;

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
      select d.rozmiar, d.sn, h.zh, h.hn
      from (values ('80E', 920), ('90E', 1020), ('90T', 980), ('100T', 1080)) as d(rozmiar, sn)
      cross join (values ('200-300', 250), ('301-400', 350), ('401-500', 450), ('501-600', 550), ('601-700', 650)) as h(zh, hn)
    loop
      if exists (select 1 from warehouse_recipes where category = 'STA' and part = 'naswietle'
                 and name = 'STA / Naświetle / ' || p.rozmiar || ' / ' || p.zh || ' / ' || k.kolor) then
        continue;
      end if;
      v_l := round(2 * (p.sn + p.hn) / 1000.0, 3);
      insert into warehouse_recipes (name, category, part, is_active, notes)
      values ('STA / Naświetle / ' || p.rozmiar || ' / ' || p.zh || ' / ' || k.kolor, 'STA', 'naswietle', false, v_note)
      returning id into v_id;
      insert into warehouse_recipe_criteria (recipe_id, field, allowed_values) values
        (v_id, 'width', array[p.rozmiar]),
        (v_id, 'top_light_h', array[p.zh]),
        (v_id, 'frame_color', array[k.kolor]);
      insert into warehouse_recipe_components (recipe_id, component_id, quantity, stage_key, notes) values
        (v_id, k.profil, v_l,                         'e1',   'L'),
        (v_id, k.ramka,  v_l,                         'e2_2', 'L (ramka przyszybowa)'),
        (v_id, c_sv,     round(v_l / 2, 3),           'e2_2', 'L/2'),
        (v_id, c_sp,     v_l,                         'e2_2', 'L'),
        (v_id, c_sad,    v_l,                         'e2_2', 'L'),
        (v_id, c_7456,   round(2 * p.sn / 1000.0, 3), 'e2_2', '2·Sn'),
        (v_id, c_pianka, round(p.sn / 1000.0, 3),     'e2_2', 'Sn');
    end loop;
  end loop;
end $$;
