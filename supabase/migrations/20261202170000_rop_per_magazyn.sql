-- 02.12.2026 (Tymek: „czemu na Marklowickiej ROP liczy, że powinny być zamówione stratusy, skoro ich tam nie zużywam?”
-- → „powinny być liczone osobno dla magazynów”).
-- Było: calculate_dynamic_rop(komponent) liczył zużycie z WZ ze WSZYSTKICH magazynów, a v_stock_levels /
-- stock_min_effective / get_stock_alerts przykładały ten sam próg do każdej pozycji magazynowej komponentu.
-- Skutek (02.12): 56 pozycji „brak” na magazynie bez żadnego WZ w 12 tygodniach (np. skrzydła DS68 Stratus — schodzą
-- tylko na Bukowej, a Marklowicka dostawała ROP 54 szt.); 30 komponentów schodzących na obu magazynach miało na każdym
-- próg z łącznego zużycia (podwójnie).
-- Teraz: calculate_dynamic_rop(komponent, magazyn) — ten sam algorytm, tylko WZ z tego magazynu (warehouse_from_id)
-- i ZWR do niego. Używają go: v_stock_levels, stock_min_effective, get_stock_alerts (wszystko per pozycja magazynowa).
-- Bez zmian: calculate_dynamic_rop(komponent) (łączne zużycie) — get_reorder_proposals („ile zamówić” raz na komponent,
-- stan wszystkich magazynów razem) i get_all_smart_rop. Ręczne min przy pozycji (shelf) dalej ma pierwszeństwo.

create or replace function public.calculate_dynamic_rop(p_component_id bigint, p_warehouse_id bigint)
 returns table(smart_status text, rop integer, target_stock integer, daily_avg numeric, daily_stddev numeric, safety_stock integer, seasonal_factor numeric, lead_time_days integer, weeks_of_history integer, distinct_wz_days integer)
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_lead_time       integer;
  v_window_start    timestamptz := now() - interval '12 weeks';
  v_distinct_days   integer;
  v_first_wz        timestamptz;
  v_days_hist       numeric;
  v_weeks_history   integer;
  v_total_qty       numeric;
  v_daily_avg       numeric;
  v_weekly_stddev   numeric;
  v_daily_stddev    numeric;
  v_safety_stock    numeric;
  v_seasonal_factor numeric;
  v_rop             numeric;
  v_target          numeric;
begin
  select s.lead_time_days into v_lead_time
  from warehouse_components c
  left join suppliers s on s.id = c.supplier_id
  where c.id = p_component_id;
  v_lead_time := coalesce(v_lead_time, 42);

  select count(distinct date(wm.created_at)), min(wm.created_at)
  into v_distinct_days, v_first_wz
  from warehouse_movements wm
  where wm.component_id = p_component_id
    and wm.movement_type = 'WZ'
    and wm.warehouse_from_id = p_warehouse_id
    and wm.created_at >= v_window_start;

  v_days_hist := greatest(least(extract(epoch from (now() - coalesce(v_first_wz, now()))) / 86400.0, 84), 28);
  v_weeks_history := least(ceil(extract(epoch from (now() - coalesce(v_first_wz, now()))) / 604800)::integer, 12);

  if v_distinct_days < 4 then
    return query select 'manual'::text, null::integer, null::integer, null::numeric, null::numeric,
                        null::integer, null::numeric, v_lead_time, v_weeks_history, v_distinct_days;
    return;
  end if;

  select greatest(coalesce(sum(mv.q), 0), 0)
  into v_total_qty
  from (
    select (case when wm.movement_type = 'WZ' then wm.quantity else -wm.quantity end)
           / coalesce((select sf.factor from seasonal_factors sf where sf.month = extract(month from wm.created_at)::integer), 1.0) as q
    from warehouse_movements wm
    where wm.component_id = p_component_id
      and ((wm.movement_type = 'WZ' and wm.warehouse_from_id = p_warehouse_id)
        or (wm.movement_type = 'ZWR' and coalesce(wm.warehouse_to_id, wm.warehouse_from_id) = p_warehouse_id))
      and wm.created_at >= v_window_start
  ) mv;
  v_daily_avg := v_total_qty / v_days_hist;

  if v_total_qty <= 0 then
    return query select 'manual'::text, null::integer, null::integer, null::numeric, null::numeric,
                        null::integer, null::numeric, v_lead_time, v_weeks_history, v_distinct_days;
    return;
  end if;

  with weeks as (
    select generate_series(date_trunc('week', greatest(v_first_wz, v_window_start)), date_trunc('week', now()), '1 week') as w
  ),
  weekly as (
    select date_trunc('week', wm.created_at) as w,
           sum((case when wm.movement_type = 'WZ' then wm.quantity else -wm.quantity end)
               / coalesce((select sf.factor from seasonal_factors sf where sf.month = extract(month from wm.created_at)::integer), 1.0)) as wq
    from warehouse_movements wm
    where wm.component_id = p_component_id
      and ((wm.movement_type = 'WZ' and wm.warehouse_from_id = p_warehouse_id)
        or (wm.movement_type = 'ZWR' and coalesce(wm.warehouse_to_id, wm.warehouse_from_id) = p_warehouse_id))
      and wm.created_at >= v_window_start
    group by 1
  )
  select coalesce(stddev_samp(greatest(coalesce(weekly.wq, 0), 0)), 0)
  into v_weekly_stddev
  from weeks left join weekly on weekly.w = weeks.w;
  v_daily_stddev := v_weekly_stddev / 7.0;

  v_safety_stock := 1.65 * v_daily_stddev * sqrt(v_lead_time);

  with lead_period as (
    select generate_series(0, ceil(v_lead_time::numeric / 30)::integer) as months_offset
  ),
  months_in_period as (
    select distinct extract(month from (now() + (months_offset || ' months')::interval))::integer as m
    from lead_period
  )
  select coalesce(avg(sf.factor), 1.0)
  into v_seasonal_factor
  from months_in_period mip
  left join seasonal_factors sf on sf.month = mip.m;

  v_rop := (v_daily_avg * v_lead_time * v_seasonal_factor) + v_safety_stock;
  v_target := v_rop + (v_daily_avg * v_seasonal_factor * greatest(v_lead_time, 7));

  return query select
    'smart'::text,
    greatest(ceil(v_rop)::integer, 1),
    greatest(ceil(v_target)::integer, 1),
    round(v_daily_avg, 2),
    round(v_daily_stddev, 2),
    greatest(ceil(v_safety_stock)::integer, 0),
    round(v_seasonal_factor, 2),
    v_lead_time,
    v_weeks_history,
    v_distinct_days;
end;
$function$;

-- widok stanów: ROP per pozycja magazynowa
create or replace view public.v_stock_levels as
 with rop as (
         select ws.warehouse_id, ws.component_id, r.rop::numeric as smart_min
           from warehouse_stock ws
             join warehouse_components c_1 on c_1.id = ws.component_id and c_1.is_active
             cross join lateral calculate_dynamic_rop(ws.component_id, ws.warehouse_id) r(smart_status, rop, target_stock, daily_avg, daily_stddev, safety_stock, seasonal_factor, lead_time_days, weeks_of_history, distinct_wz_days)
          where r.smart_status = 'smart'::text and r.rop is not null
        )
 select s.id as stock_id,
    s.warehouse_id,
    w.code as warehouse_code,
    s.component_id,
    c.code as component_code,
    c.name as component_name,
    c.unit as component_unit,
    c.category as component_category,
    c.supplier_id,
    c.is_active,
    s.quantity,
    s.reserved_quantity,
    s.available_quantity,
    coalesce(inc.r_incoming_qty, 0::numeric) as incoming_qty,
    inc.r_earliest_eta as earliest_eta,
    coalesce(inc.r_open_pos, 0) as open_pos,
    s.min_quantity,
        case
            when s.min_quantity is not null then 'shelf'::text
            when rop.smart_min is not null then 'smart'::text
            when c.min_stock_level is not null then 'component'::text
            else null::text
        end as min_source,
    coalesce(s.min_quantity, rop.smart_min, c.min_stock_level) as min_effective,
    stock_level(s.quantity, s.reserved_quantity, coalesce(inc.r_incoming_qty, 0::numeric), coalesce(s.min_quantity, rop.smart_min, c.min_stock_level)) as level,
    stock_order_lot(stock_shortage(s.quantity, s.reserved_quantity, coalesce(inc.r_incoming_qty, 0::numeric), coalesce(s.min_quantity, rop.smart_min, c.min_stock_level)), c.order_multiple, c.units_per_pallet) as shortage,
    s.updated_at,
    stock_shortage(s.quantity, s.reserved_quantity, coalesce(inc.r_incoming_qty, 0::numeric), coalesce(s.min_quantity, rop.smart_min, c.min_stock_level)) as shortage_raw,
    c.order_multiple,
    c.units_per_pallet
   from warehouse_stock s
     join warehouses w on w.id = s.warehouse_id
     join warehouse_components c on c.id = s.component_id
     left join get_incoming_stock_per_warehouse() inc(r_component_id, r_warehouse_id, r_incoming_qty, r_earliest_eta, r_latest_eta, r_open_pos) on inc.r_warehouse_id = s.warehouse_id and inc.r_component_id = s.component_id
     left join rop on rop.component_id = s.component_id and rop.warehouse_id = s.warehouse_id;

create or replace function public.stock_min_effective(p_warehouse_id bigint, p_component_id bigint, p_shelf_min numeric)
 returns table(min_source text, min_effective numeric)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with comp as (
    select c.min_stock_level, c.is_active
    from warehouse_components c
    where c.id = p_component_id
  ),
  smart as (
    -- 02.12: ROP z zużycia na TYM magazynie (jak v_stock_levels)
    select r.rop::numeric as smart_min
    from comp
    cross join lateral calculate_dynamic_rop(p_component_id, p_warehouse_id) r
    where comp.is_active and r.smart_status = 'smart' and r.rop is not null
  )
  select
    case
      when p_shelf_min is not null then 'shelf'
      when (select smart_min from smart) is not null then 'smart'
      when (select min_stock_level from comp) is not null then 'component'
      else null
    end as min_source,
    coalesce(
      p_shelf_min,
      (select smart_min from smart),
      (select min_stock_level from comp)
    ) as min_effective;
$function$;

-- alerty: dzienne zużycie / dni do wyczerpania z zużycia na TYM magazynie (propozycja „ile zamówić” bez zmian — z get_reorder_proposals)
create or replace function public.get_stock_alerts()
 returns table(r_component_id bigint, r_component_name text, r_component_code text, r_product_category text, r_warehouse_id bigint, r_warehouse_code text, r_warehouse_name text, r_current_stock numeric, r_baseline_monthly numeric, r_seasonal_factor numeric, r_daily_consumption numeric, r_days_until_empty numeric, r_alert_level text, r_suggested_order_qty numeric, r_reserved_quantity numeric, r_available numeric, r_incoming_qty numeric, r_earliest_eta date, r_forecast_indicative boolean, r_draft_qty numeric)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_critical integer;
  v_warning integer;
  v_observation integer;
  v_current_month integer;
  v_seasonal numeric;
begin
  select critical_days, warning_days, observation_days
  into v_critical, v_warning, v_observation
  from alert_thresholds where id = 1;

  v_current_month := extract(month from now())::integer;
  select factor into v_seasonal
  from seasonal_factors
  where month = v_current_month;
  v_seasonal := coalesce(v_seasonal, 1.0);

  return query
  select * from (
    with incoming as (
      select
        i.component_id,
        po.warehouse_id,
        sum(i.quantity_ordered - i.quantity_received)::numeric as incoming_qty,
        min(po.expected_delivery_date)::date as earliest_eta,
        coalesce(
          jsonb_agg(
            jsonb_build_object(
              't', greatest(0, (po.expected_delivery_date::date - current_date)),
              'qty', i.quantity_ordered - i.quantity_received
            )
            order by po.expected_delivery_date
          ) filter (where po.expected_delivery_date is not null),
          '[]'::jsonb
        ) as deliveries
      from purchase_order_items i
      join purchase_orders po on po.id = i.purchase_order_id
      where po.status in ('sent', 'partial')
        and i.status_per_item in ('pending', 'partial')
        and (i.quantity_ordered - i.quantity_received) > 0
      group by i.component_id, po.warehouse_id
    ),
    drafts as (
      select i.component_id, po.warehouse_id, sum(i.quantity_ordered)::numeric as draft_qty
      from purchase_order_items i
      join purchase_orders po on po.id = i.purchase_order_id
      where po.status = 'draft'
        and coalesce(i.status_per_item, 'pending') <> 'cancelled'
        and i.quantity_ordered > 0
      group by i.component_id, po.warehouse_id
    ),
    prop as (
      select gp.r_component_id as component_id, gp.r_proposal as proposal
      from get_reorder_proposals() gp
    ),
    -- 02.12: smart ROP per pozycja magazynowa (zużycie z tego magazynu)
    rop as (
      select ws.component_id, ws.warehouse_id, r.smart_status, r.daily_avg, r.seasonal_factor, r.target_stock
      from warehouse_stock ws
      join warehouse_components c on c.id = ws.component_id and c.is_active = true
      cross join lateral calculate_dynamic_rop(ws.component_id, ws.warehouse_id) r
    ),
    stock_per_warehouse as (
      select
        ws.component_id,
        ws.warehouse_id,
        ws.quantity as current_stock,
        coalesce(ws.reserved_quantity, 0) as reserved_qty,
        ws.quantity - coalesce(ws.reserved_quantity, 0) as available,
        wc.name as component_name,
        wc.code as component_code,
        wc.product_category as product_category,
        w.code as warehouse_code,
        w.name as warehouse_name,
        coalesce(lf.baseline_qty, 0) as baseline_monthly,
        coalesce(lf.historical_months_used, 0) as hist_months,
        coalesce(lf.insufficient, false) as forecast_insufficient,
        coalesce(inc.incoming_qty, 0)::numeric as incoming_qty,
        inc.earliest_eta,
        coalesce(inc.deliveries, '[]'::jsonb) as deliveries,
        coalesce(dr.draft_qty, 0)::numeric as draft_qty,
        (rop.smart_status = 'smart') as is_smart,
        (rop.daily_avg * rop.seasonal_factor)::numeric as smart_daily,
        rop.seasonal_factor as smart_seasonal
      from warehouse_stock ws
      join warehouse_components wc on wc.id = ws.component_id and wc.is_active = true
      join warehouses w on w.id = ws.warehouse_id
      left join lateral (
        select fr.baseline_qty, fr.historical_months_used,
               coalesce((fr.forecast_json -> 0 ->> 'insufficient_data')::boolean, false) as insufficient
        from forecast_runs fr
        where fr.component_id = ws.component_id
        order by fr.run_at desc
        limit 1
      ) lf on true
      left join incoming inc
        on inc.component_id = ws.component_id
       and inc.warehouse_id = ws.warehouse_id
      left join drafts dr
        on dr.component_id = ws.component_id
       and dr.warehouse_id = ws.warehouse_id
      left join rop on rop.component_id = ws.component_id and rop.warehouse_id = ws.warehouse_id
    ),
    computed as (
      select
        spw.*,
        row_number() over (partition by spw.component_id order by spw.current_stock desc, spw.warehouse_id) as comp_rn,
        case
          when spw.is_smart then round(spw.smart_daily, 3)
          when spw.baseline_monthly <= 0 then 0::numeric
          else round((spw.baseline_monthly * v_seasonal / 30.0)::numeric, 3)
        end as daily_consumption,
        (spw.is_smart or spw.baseline_monthly > 0) as has_data,
        case
          when spw.is_smart then days_until_empty_sim(spw.available, spw.smart_daily, spw.deliveries)
          when spw.baseline_monthly <= 0 then null
          else days_until_empty_sim(spw.available, spw.baseline_monthly * v_seasonal / 30.0, spw.deliveries)
        end as days_empty_sim
      from stock_per_warehouse spw
    )
    select
      c.component_id as r_component_id,
      c.component_name as r_component_name,
      c.component_code as r_component_code,
      c.product_category as r_product_category,
      c.warehouse_id as r_warehouse_id,
      c.warehouse_code as r_warehouse_code,
      c.warehouse_name as r_warehouse_name,
      c.current_stock as r_current_stock,
      case when c.is_smart then round(c.smart_daily * 30, 1) else c.baseline_monthly end as r_baseline_monthly,
      case when c.is_smart then c.smart_seasonal else v_seasonal end as r_seasonal_factor,
      c.daily_consumption as r_daily_consumption,
      c.days_empty_sim as r_days_until_empty,
      case
        when c.available < 0 then 'critical'
        when not c.has_data then 'no_data'
        when c.days_empty_sim is null then 'no_data'
        when c.days_empty_sim <= v_critical then 'critical'
        when c.days_empty_sim <= v_warning then 'warning'
        when c.days_empty_sim <= v_observation then 'observation'
        else 'ok'
      end as r_alert_level,
      case
        when c.comp_rn <> 1 then 0::numeric
        else coalesce(p.proposal, 0)::numeric
      end as r_suggested_order_qty,
      c.reserved_qty as r_reserved_quantity,
      c.available as r_available,
      c.incoming_qty as r_incoming_qty,
      c.earliest_eta as r_earliest_eta,
      (not coalesce(c.is_smart, false) and c.forecast_insufficient and c.baseline_monthly > 0) as r_forecast_indicative,
      c.draft_qty as r_draft_qty
    from computed c
    left join prop p on p.component_id = c.component_id
  ) inner_q
  order by
    case inner_q.r_alert_level
      when 'critical' then 1
      when 'warning' then 2
      when 'observation' then 3
      when 'ok' then 4
      when 'no_data' then 5
    end,
    case when inner_q.r_available < 0 then 0 else 1 end,
    inner_q.r_days_until_empty nulls last,
    inner_q.r_component_name;
end;
$function$;
