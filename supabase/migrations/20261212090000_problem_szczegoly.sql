-- 12.12.2026 (audyt UX iteracja 3, Paczka 5 „Hala i wygląd”, U31/U94).
-- Okno „Zgłoś problem” ma drugi krok z polem „Szczegóły”, dopisywanym do powodu po „ — ”:
-- „Brak szyby — 4 mm hartowana”. _station_problem_material porównywała cały tekst, więc powód ze
-- szczegółami przestałby trafiać do kierownika magazynu i magazynierów. Teraz liczy się część przed „ — ”
-- (ten sam podział co isProblemMaterialowy w src/lib/orderProblem.ts).
-- Poprzednia wersja: 20261211190000_problem_petla_reklamacje.sql.
-- Przed wgraniem: powód BEZ szczegółów działa jak dotąd; ze szczegółami idzie tylko do kierowników.
-- DO WDROŻENIA (uruchamia właściciel). Plik można uruchamiać wielokrotnie.

create or replace function public._station_problem_material(p_reason text)
 returns boolean
 language sql
 immutable
 set search_path to 'public'
as $function$
  select lower(btrim(split_part(coalesce(p_reason, ''), ' — ', 1))) in ('brak szyby', 'brak okuć', 'brak materiału');
$function$;

revoke all on function public._station_problem_material(text) from public, anon, authenticated;
grant execute on function public._station_problem_material(text) to service_role;
