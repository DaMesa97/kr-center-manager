-- 21.12 (Tymek): Titan (STA CORE / GUARD RC2 / GUARD RC3) — uszczelka ościeżnicy S 7312 CZARNA schodzi z Bukowej
-- (ościeżnica robiona na Bukowej). Próg Titana zostaje z Marklowickiej. Tylko magazyn pobrania pozycji receptury.
update public.warehouse_recipe_components rc
set pull_warehouse_id = (select id from public.warehouses where code = 'BUKOWA')
from public.warehouse_recipes r, public.warehouse_components wc
where rc.recipe_id = r.id and wc.id = rc.component_id
  and r.category = 'STA' and r.part = 'hardware'
  and r.name in ('STA / Okucia bazowe / CORE|GUARD RC2', 'STA / Okucia bazowe / GUARD RC3')
  and wc.code = 'S 7312  CZARNA';
