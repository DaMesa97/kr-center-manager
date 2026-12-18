-- 18.12 (Tymek): w recepturach naświetli/dostawek STA na etapie 1 schodzi tylko profil DS92/68 naświetla (id 167–172).
-- Wszystko inne (ramka przyszybowa, uszczelki, taśma, pianka, okucia, łącznik 68AC) — etap 2.2 (składanie naświetla/dostawki).
-- Wgrane przez execute_sql 18.12; receptury nieaktywne, bez zmian stanów.
update warehouse_recipe_components rc
set stage_key = case when rc.component_id between 167 and 172 then 'e1' else 'e2_2' end
from warehouse_recipes r
where r.id = rc.recipe_id and r.notes like '18.12 BOM naświetli%';
