-- 02.12.2026 (dokładka do rop_per_magazyn): w get_stock_alerts, gdy ROP per magazyn nie jest „smart”, dzienne zużycie
-- brało się z forecast_runs.baseline_qty — prognozy dla KOMPONENTU (łącznie wszystkie magazyny). Skutek: skrzydła DS68
-- Stratus na Marklowickiej (0 WZ z tego magazynu) dalej „krytyczne” w Alertach (34 pozycje), choć w Stanach już nie.
-- Teraz prognoza komponentu liczy się tylko na magazynie, z którego były WZ tego komponentu w ostatnich 180 dniach;
-- na pozostałych zużycie = 0 („brak danych”, a ujemny dostępny stan i tak daje „krytyczny”).
-- Podmiana tekstu w definicji funkcji (reszta bez zmian); przerywa, gdy wzorzec się nie znajdzie.
do $mig$
declare
  d text := pg_get_functiondef('public.get_stock_alerts()'::regprocedure);
  a text := 'coalesce(lf.baseline_qty, 0) as baseline_monthly,';
  b text := 'case when uz.component_id is not null then coalesce(lf.baseline_qty, 0) else 0 end as baseline_monthly,';
  c1 text := 'left join rop on rop.component_id = ws.component_id and rop.warehouse_id = ws.warehouse_id';
  c2 text := c1 || E'\n      left join (select distinct wm.component_id, wm.warehouse_from_id as warehouse_id from warehouse_movements wm'
    || E'\n                 where wm.movement_type = ''WZ'' and wm.created_at >= now() - interval ''180 days'') uz'
    || E'\n        on uz.component_id = ws.component_id and uz.warehouse_id = ws.warehouse_id';
begin
  if position(a in d) = 0 or position(c1 in d) = 0 then raise exception 'get_stock_alerts: nie znalazłem wzorca do podmiany'; end if;
  d := replace(replace(d, a, b), c1, c2);
  execute d;
end
$mig$;
