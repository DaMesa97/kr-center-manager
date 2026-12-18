-- 18.12 (Tymek): nazwy receptur dostawek z tymi samymi granicami co warunek: 200-300, 301-400, 401-500, 501-600, 601-700.
-- (Warunki side_panel_*_w już miały te wartości — zmiana tylko nazw.) Wgrane przez execute_sql 18.12.
update warehouse_recipes r set name = replace(replace(replace(replace(r.name, '/ 300-400 /', '/ 301-400 /'), '/ 400-500 /', '/ 401-500 /'), '/ 500-600 /', '/ 501-600 /'), '/ 600-700 /', '/ 601-700 /')
where r.notes like '18.12 BOM naświetli (przedziały KR)%';
