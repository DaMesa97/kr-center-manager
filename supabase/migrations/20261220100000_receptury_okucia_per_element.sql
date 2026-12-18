-- 18.12 (Tymek): okucia naświetla/dostawek schodzą NA KAŻDY ELEMENT (osobna konstrukcja): naświetle, dostawka A, dostawka B.
-- Do każdej receptury naświetla i dostawki dochodzi komplet: nakrętka Ericssona 5, wkręt metryczny 5, blachowkręt do progu 13,
-- zaślepka otworu montażowego 4, łącznik narożny 68AC (431) 8, zaślepka odpływu w kolorze 1 — etap e2_2.
-- Osobne receptury części 'naswietle_okucia' (6) usunięte. Wszystko NIEAKTYWNE, bez zmian stanów.
do $$
declare
  c_blach bigint; c_nakr bigint; c_wkret bigint; c_zasl bigint;
begin
  select id into c_blach from warehouse_components where code = 'BLACHOWKRĘT DO PROGU';
  select id into c_nakr  from warehouse_components where code = 'NAKRĘTKA ERICSSONA';
  select id into c_wkret from warehouse_components where code = 'WKRĘT METRYCZNY NAŚWIETLA';
  select id into c_zasl  from warehouse_components where code = 'ZAŚLEPKA OTWORU MONTAŻOWEGO NAŚWIETLA';

  insert into warehouse_recipe_components (recipe_id, component_id, quantity, stage_key, notes)
  select r.id, x.comp, x.q, 'e2_2', 'okucia — na element'
  from warehouse_recipes r
  cross join lateral (values
    (c_nakr, 5::numeric), (c_wkret, 5), (c_blach, 13), (c_zasl, 4), (431::bigint, 8),
    ((select wc.id from warehouse_recipe_criteria fc, warehouse_components wc
       where fc.recipe_id = r.id and fc.field = 'frame_color'
         and wc.code = case
           when fc.allowed_values[1] in ('ANTRACYT', 'ANTRACYT STRUKTURA') then 'ZAŚLEPKA ODPŁYWU ANTRACYT'
           when fc.allowed_values[1] = 'ORZECH' then 'ZAŚLEPKA ODPŁYWU ORZECH'
           else 'ZAŚLEPKA ODPŁYWU DĄB ZŁOTY/WINCHESTER/DĄB TURNER' end), 1)
  ) as x(comp, q)
  where r.notes like '18.12 BOM naświetli%' and not r.is_active and r.part in ('naswietle', 'dostawka', 'dostawka_b')
    and not exists (select 1 from warehouse_recipe_components rc where rc.recipe_id = r.id and rc.component_id = 431);

  delete from warehouse_recipe_components rc using warehouse_recipes r
   where r.id = rc.recipe_id and r.part = 'naswietle_okucia' and r.notes like '18.12 BOM naświetli%' and not r.is_active;
  delete from warehouse_recipe_criteria c using warehouse_recipes r
   where r.id = c.recipe_id and r.part = 'naswietle_okucia' and r.notes like '18.12 BOM naświetli%' and not r.is_active;
  delete from warehouse_recipes r
   where r.part = 'naswietle_okucia' and r.notes like '18.12 BOM naświetli%' and not r.is_active;
end $$;
