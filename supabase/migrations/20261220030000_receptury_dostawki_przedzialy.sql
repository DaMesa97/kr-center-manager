-- 18.12 (decyzje Tymka): poprawki receptur naświetli/dostawek STA z 20261220020000.
--
-- 1) „Kątownik łączący naświetle” (stare makro oscieznice 44) = ŁĄCZNIK NAROŻNY NIERDZEWNY NAŚWIETLA 68AC MAŁY (id 431).
--    Receptury okuć przepięte na 431, dubel KĄTOWNIK ŁĄCZĄCY NAŚWIETLE usunięty z kartoteki (bez stanów, ruchów, rezerwacji).
-- 2) Etapy jak w recepturze Dawida (730): okucia i łącznik e1; profil, ramka, uszczelki, taśma, pianka e2_2.
-- 3) Dostawki w przedziałach szerokości (jak u Dawida), osobno A i B:
--    nowa część 'dostawka_b'; część 'dostawka' = dostawka A.
--    Przedziały: 1-300 (liczone dla 250), 301-400 (350), 401-9999 (500); wysokość 2080.
--    L = 2·(Sd + 2080) / 1000 → 4,66 / 4,86 / 5,16 m.
--    Uszczelka 7456 dostawek (2·Hd = 4,16 m, mnożnik 1) tylko w dostawce A (zleceń z samą B nie ma).
--    Receptury „Dostawki ×1/×2” z poprzedniej migracji (nieaktywne, nieużyte) usunięte.
-- Wszystko nadal NIEAKTYWNE. Nie zmienia stanów ani rezerwacji.

alter table public.warehouse_recipes drop constraint warehouse_recipes_part_check;
alter table public.warehouse_recipes add constraint warehouse_recipes_part_check check (part = any (array[
  'wing', 'frame', 'hardware', 'fittings', 'handle', 'peephole', 'electric_strike', 'glazing', 'decorative_panel',
  'intarsja', 'prog', 'dostawka', 'dostawka_b', 'naswietle', 'naswietle_okucia', 'other', 'other2', 'other3', 'other4', 'other5']));
alter table public.warehouse_assignment drop constraint warehouse_assignment_part_check;
alter table public.warehouse_assignment add constraint warehouse_assignment_part_check check (part = any (array[
  'wing', 'frame', 'hardware', 'fittings', 'handle', 'peephole', 'electric_strike', 'glazing', 'decorative_panel',
  'intarsja', 'prog', 'dostawka', 'dostawka_b', 'naswietle', 'naswietle_okucia', 'other', 'other2', 'other3', 'other4', 'other5']));

insert into public.warehouse_assignment (category, system, part, warehouse_id)
select 'STA', null, 'dostawka_b', w.id from public.warehouses w
where w.code = 'MARKLOWICKA'
  and not exists (select 1 from public.warehouse_assignment wa
                  where wa.category = 'STA' and wa.system is null and wa.part = 'dostawka_b');

do $$
declare
  v_kat bigint;
  k record;
  p record;
  v_id bigint;
  v_l numeric;
  c_sv bigint; c_sp bigint; c_pianka bigint; c_sad bigint; c_7456 bigint;
  v_note text := '18.12 BOM naświetli (przedziały): dostawka liczona dla środka przedziału szerokości × 2080 '
                 || '(L = 2·(Sd+2080)/1000). Nieaktywna do sprawdzenia.';
begin
  -- 1) kątownik → łącznik narożny 68AC
  select id into v_kat from warehouse_components where code = 'KĄTOWNIK ŁĄCZĄCY NAŚWIETLE';
  if v_kat is not null then
    if exists (select 1 from warehouse_movements where component_id = v_kat)
       or exists (select 1 from stock_reservations where component_id = v_kat)
       or exists (select 1 from warehouse_stock where component_id = v_kat and (quantity <> 0 or reserved_quantity <> 0)) then
      raise exception 'Kątownik % ma już ruchy/stany — nie usuwam', v_kat;
    end if;
    update warehouse_recipe_components set component_id = 431 where component_id = v_kat;
    delete from warehouse_stock where component_id = v_kat;
    delete from warehouse_components where id = v_kat;
  end if;

  -- 2) etapy w recepturach naświetla (okucia zostają e1)
  update warehouse_recipe_components rc set stage_key = 'e2_2'
  from warehouse_recipes r
  where r.id = rc.recipe_id and r.notes like '18.12 BOM naświetli%' and r.part = 'naswietle';

  -- 3) dostawki: usunięcie wariantów ×1/×2 i nowe przedziały A/B
  delete from warehouse_recipe_components rc using warehouse_recipes r
  where r.id = rc.recipe_id and r.notes like '18.12 BOM naświetli (uproszczone)%' and r.part = 'dostawka' and not r.is_active;
  delete from warehouse_recipe_criteria c using warehouse_recipes r
  where r.id = c.recipe_id and r.notes like '18.12 BOM naświetli (uproszczone)%' and r.part = 'dostawka' and not r.is_active;
  delete from warehouse_recipes r
  where r.notes like '18.12 BOM naświetli (uproszczone)%' and r.part = 'dostawka' and not r.is_active;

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
      select * from (values
        ('dostawka',   'A', 'side_panel_a_w', '1-300',    250),
        ('dostawka',   'A', 'side_panel_a_w', '301-400',  350),
        ('dostawka',   'A', 'side_panel_a_w', '401-9999', 500),
        ('dostawka_b', 'B', 'side_panel_b_w', '1-300',    250),
        ('dostawka_b', 'B', 'side_panel_b_w', '301-400',  350),
        ('dostawka_b', 'B', 'side_panel_b_w', '401-9999', 500)
      ) as t(part, litera, pole, zakres, sd)
    loop
      if exists (select 1 from warehouse_recipes where category = 'STA' and part = p.part
                 and name = 'STA / Dostawka ' || p.litera || ' / ' || p.zakres || ' / ' || k.kolor) then
        continue;
      end if;
      v_l := round(2 * (p.sd + 2080) / 1000.0, 3);
      insert into warehouse_recipes (name, category, part, is_active, notes)
      values ('STA / Dostawka ' || p.litera || ' / ' || p.zakres || ' / ' || k.kolor, 'STA', p.part, false, v_note)
      returning id into v_id;
      insert into warehouse_recipe_criteria (recipe_id, field, allowed_values) values
        (v_id, p.pole, array[p.zakres]),
        (v_id, 'frame_color', array[k.kolor]);
      insert into warehouse_recipe_components (recipe_id, component_id, quantity, stage_key, notes) values
        (v_id, k.profil, v_l,              'e2_2', 'L'),
        (v_id, k.ramka,  v_l,              'e2_2', 'L (ramka przyszybowa)'),
        (v_id, c_sv,     round(v_l / 2, 3), 'e2_2', 'L/2'),
        (v_id, c_sp,     v_l,              'e2_2', 'L'),
        (v_id, c_sad,    v_l,              'e2_2', 'L'),
        (v_id, c_pianka, 2.08,             'e2_2', 'Hd');
      if p.litera = 'A' then
        insert into warehouse_recipe_components (recipe_id, component_id, quantity, stage_key, notes)
        values (v_id, c_7456, 4.16, 'e2_2', '2·Hd (mnożnik 1 — raz na zlecenie, w dostawce A)');
      end if;
    end loop;
  end loop;
end $$;
