-- 11.12.2026: nocne sprzątanie — wpisy systemowe dziennika (user_id null, excel-sync / Optima)
-- trzymamy 90 dni, puste przebiegi excel-sync 14 dni. Wpisy ludzi i wyjątki ZKP/aluminium bez zmian (12 mies.).
create or replace function public.cleanup_old_logs()
 returns void
 language sql
 security definer
 set search_path to 'public'
as $function$
  delete from audit_log
  where created_at < now() - interval '12 months'
    and table_name not like 'zkp\_%'
    and table_name not in ('order_alu_positions', 'order_documents',
                           'alu_constructions', 'alu_production_orders', 'alu_zkp_override')
    and not (table_name = 'orders'
             and coalesce(new_data->>'category', old_data->>'category') = 'Aluminium')
    and not (table_name = 'warehouse_components'
             and coalesce(new_data->>'zkp_critical_kind', old_data->>'zkp_critical_kind') is not null);
  -- wpisy systemowe (bez użytkownika) dla zleceń — 90 dni; aluminium zostaje (ZKP)
  delete from audit_log
  where user_id is null
    and table_name = 'orders'
    and created_at < now() - interval '90 days'
    and coalesce(new_data->>'category', old_data->>'category', '') <> 'Aluminium';
  -- przebiegi excel-sync na żywo, które nic nie zmieniły — 14 dni
  delete from excel_sync_runs
  where source like 'make:%' and not dry_run and created_at < now() - interval '14 days'
    and coalesce((summary->>'zamknieto')::int,0) = 0 and coalesce((summary->'etapy'->>'uzupelnione')::int,0) = 0
    and coalesce((summary->>'nr_arkusza_zapisano')::int,0) = 0 and coalesce((summary->>'nowe')::int,0) = 0
    and coalesce((summary->>'zaktualizowane')::int,0) = 0 and coalesce((summary->>'rozchodowano_pozycji')::int,0) = 0;
  delete from forecast_runs where run_at < now() - interval '90 days';
  delete from api_request_logs where created_at < now() - interval '90 days';
$function$;
