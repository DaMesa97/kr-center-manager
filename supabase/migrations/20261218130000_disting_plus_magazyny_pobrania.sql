-- 18.12.2026 (Tymek): DISTING PLUS — etap okuć robiony na Marklowickiej, ale część
-- komponentów leży na Bukowej, a próg odwrotnie.
--  * receptura 371 „Disting / Okucia bazowe / DISTING PLUS” (część hardware → Marklowicka):
--    klej PUR, blokada duża i mała nierdzewna, tulejka zaślepiona RD 25x13 → pobranie z BUKOWEJ
--  * próg Disting: receptury progów (365–367) są wspólne dla DISTING i DISTING PLUS, więc magazyn
--    na pozycji zmieniłby też zwykły Disting — dla DISTING PLUS przestawiamy przypisanie części
--    „prog” (Bukowa → MARKLOWICKA); zwykły Disting bez zmian (Bukowa).
-- Rezerwacje otwartych zleceń DISTING PLUS przeliczone osobno (jak po zapisie receptury w UI);
-- ilości na magazynach bez zmian.

update public.warehouse_recipe_components
set pull_warehouse_id = (select id from public.warehouses where code = 'BUKOWA')
where recipe_id = 371
  and component_id in (
    select id from public.warehouse_components
    where code in ('KLEJ PUR PRESSTICK 800-1K HV 22KG', 'BLOKADA DUŻA NIERDZEWNA', 'BLOKADA MAŁA NIERDZEWNA', 'TULEJKA ZAŚLEPIONA RD 25X13')
  );

update public.warehouse_assignment
set warehouse_id = (select id from public.warehouses where code = 'MARKLOWICKA'), updated_at = now()
where category = 'Disting' and system = 'DISTING PLUS' and part = 'prog';
