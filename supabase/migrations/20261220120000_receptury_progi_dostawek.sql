-- 18.12 (Tymek): próg pod dostawkę STA. INOX = PRÓG STA M1089 ANODA SREBRNA (410), PATINA = ANODA OLIWKA (412),
-- CZARNY = ANODA CZARNA (411). Jednostka jak w recepturach progu drzwi (część 'prog': 0,25 szt na drzwi) — sztanga 4120 mm:
-- ilość = Sd / 4120 dla środka przedziału szerokości (250…650 mm). Etap e2_2.
-- Nowe części 'dostawka_prog' (A) i 'dostawka_b_prog' (B), magazyn MARKLOWICKA, warunki: szerokość dostawki + kolor progu.
-- 2 × 5 przedziałów × 3 kolory = 30 receptur, NIEAKTYWNE. Bez zmian stanów.
alter table public.warehouse_recipes drop constraint warehouse_recipes_part_check;
alter table public.warehouse_recipes add constraint warehouse_recipes_part_check check (part = any (array[
  'wing', 'frame', 'hardware', 'fittings', 'handle', 'peephole', 'electric_strike', 'glazing', 'decorative_panel',
  'intarsja', 'prog', 'dostawka', 'dostawka_b', 'dostawka_prog', 'dostawka_b_prog', 'naswietle', 'naswietle_okucia',
  'other', 'other2', 'other3', 'other4', 'other5']));
alter table public.warehouse_assignment drop constraint warehouse_assignment_part_check;
alter table public.warehouse_assignment add constraint warehouse_assignment_part_check check (part = any (array[
  'wing', 'frame', 'hardware', 'fittings', 'handle', 'peephole', 'electric_strike', 'glazing', 'decorative_panel',
  'intarsja', 'prog', 'dostawka', 'dostawka_b', 'dostawka_prog', 'dostawka_b_prog', 'naswietle', 'naswietle_okucia',
  'other', 'other2', 'other3', 'other4', 'other5']));

insert into public.warehouse_assignment (category, system, part, warehouse_id)
select 'STA', null, x.part, w.id
from public.warehouses w, (values ('dostawka_prog'), ('dostawka_b_prog')) as x(part)
where w.code = 'MARKLOWICKA'
  and not exists (select 1 from public.warehouse_assignment wa where wa.category = 'STA' and wa.system is null and wa.part = x.part);

do $$
declare
  k record; p record; v_id bigint; v_name text;
  v_note text := '18.12 BOM naświetli (próg dostawki): ilość w sztangach 4120 mm = środek przedziału szerokości / 4120. '
                 || 'Nieaktywna do sprawdzenia.';
begin
  for k in select * from (values ('INOX', 410), ('CZARNY', 411), ('PATINA', 412)) as t(kolor, prog) loop
    for p in
      select l.part, l.litera, l.pole, z.zakres, z.sd
      from (values ('dostawka_prog', 'A', 'side_panel_a_w'), ('dostawka_b_prog', 'B', 'side_panel_b_w')) as l(part, litera, pole)
      cross join (values ('200-300', 250), ('301-400', 350), ('401-500', 450), ('501-600', 550), ('601-700', 650)) as z(zakres, sd)
    loop
      v_name := 'STA / Próg dostawki ' || p.litera || ' / ' || p.zakres || ' / ' || k.kolor;
      if exists (select 1 from warehouse_recipes where category = 'STA' and part = p.part and name = v_name) then
        continue;
      end if;
      insert into warehouse_recipes (name, category, part, is_active, notes)
      values (v_name, 'STA', p.part, false, v_note)
      returning id into v_id;
      insert into warehouse_recipe_criteria (recipe_id, field, allowed_values) values
        (v_id, p.pole, array[p.zakres]),
        (v_id, 'threshold_color', array[k.kolor]);
      insert into warehouse_recipe_components (recipe_id, component_id, quantity, stage_key, notes)
      values (v_id, k.prog, round(p.sd / 4120.0, 3), 'e2_2', 'Sd / 4120 (sztanga)');
    end loop;
  end loop;
end $$;
