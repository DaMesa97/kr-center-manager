-- 01.12.2026 — zgłoszenia Dawida (#170, #171):
--  #171 OKAPNIK: słownik w STA / Disting / ST + pole zlecenia (orders.okapnik) + kolumna w tabeli produkcji
--       + kryterium receptury. Jak samozamykacz: kolumna tekstowa w orders i orders_archive, liczona przez
--       bezpiecznik słownika (_slownik_kolumny / config_option_usage). Dopasowanie receptur (match_recipes_for_order)
--       bierze to_jsonb(orders.*), więc nowa kolumna działa bez zmian w SQL dopasowania.
--  #170 INNE-2, INNE-3…: osobne części receptur „Inne 2” … „Inne 5”. W „Inne” dwie receptury z tym samym zestawem
--       kryteriów (np. okapnik i listwa, obie tylko po modelu) konkurują i schodzi jedna — w osobnych częściach schodzą obie.
--       Magazyn części = jak „Inne” (kopia wierszy warehouse_assignment).

alter table public.orders add column if not exists okapnik text;
alter table public.orders_archive add column if not exists okapnik text;

-- bezpiecznik słownika: typ 'okapnik' → kolumna orders.okapnik (podmiana w istniejących definicjach, reszta bez zmian)
do $$
declare d text;
begin
  d := pg_get_functiondef('public._slownik_kolumny'::regproc);
  if position('''okapnik''' in d) = 0 then
    d := replace(d, $q$when 'samozamykacz'      then array['samozamykacz']$q$,
                    $q$when 'samozamykacz'      then array['samozamykacz']
    when 'okapnik'           then array['okapnik']$q$);
    execute d;
  end if;
  d := pg_get_functiondef('public.config_option_usage'::regproc);
  if position('''okapnik''' in d) = 0 then
    d := replace(d, $q$when 'samozamykacz'      then array['samozamykacz']$q$,
                    $q$when 'samozamykacz'      then array['samozamykacz']
    when 'okapnik'           then array['okapnik']$q$);
    execute d;
  end if;
end $$;

-- części receptur Inne 2…5
alter table public.warehouse_recipes drop constraint if exists warehouse_recipes_part_check;
alter table public.warehouse_recipes add constraint warehouse_recipes_part_check check (part = any (array[
  'wing', 'frame', 'hardware', 'fittings', 'handle', 'peephole', 'electric_strike', 'glazing', 'decorative_panel',
  'intarsja', 'prog', 'dostawka', 'naswietle', 'other', 'other2', 'other3', 'other4', 'other5']));
alter table public.warehouse_assignment drop constraint if exists warehouse_assignment_part_check;
alter table public.warehouse_assignment add constraint warehouse_assignment_part_check check (part = any (array[
  'wing', 'frame', 'hardware', 'fittings', 'handle', 'peephole', 'electric_strike', 'glazing', 'decorative_panel',
  'intarsja', 'prog', 'dostawka', 'naswietle', 'other', 'other2', 'other3', 'other4', 'other5']));

insert into public.warehouse_assignment (category, system, part, warehouse_id)
select a.category, a.system, p.part, a.warehouse_id
from public.warehouse_assignment a
cross join (values ('other2'), ('other3'), ('other4'), ('other5')) as p(part)
where a.part = 'other'
on conflict (category, system, part) do nothing;
