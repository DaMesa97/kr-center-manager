-- 17.12.2026 — #175 (Tymek 16.12): „Przy błędach brakuje opcji ich wykasowania — część rozwiązujemy jakoś poza systemem”.
-- Weryfikacja → „Błędy ERP (Optima)” = zlecenia z erp_status = 'NIEPOMYŚLNY' (kolumny erp_* pisze wyłącznie Make).
-- Kierownik może zamknąć błąd z powodem („rozwiązane poza systemem”, np. RO założone ręcznie w Optimie).
-- To tylko ślad (kto, kiedy, dlaczego) w osobnej tabeli — zlecenie, jego erp_* i magazyn zostają nietknięte.
-- Zamknięcie dotyczy konkretnego błędu (erp_updated_at z chwili zamknięcia): gdy Make zgłosi nowy błąd
-- (nowy erp_updated_at), zlecenie wraca na listę.

create table if not exists public.erp_bledy_zamkniete (
  id bigserial primary key,
  order_id bigint not null references public.orders(id) on delete cascade,
  erp_updated_at timestamptz,
  erp_error text,
  powod text not null,
  zamknal uuid default auth.uid(),
  zamknal_nazwa text,
  zamknieto timestamptz not null default now()
);

create index if not exists erp_bledy_zamkniete_order_idx on public.erp_bledy_zamkniete (order_id);

alter table public.erp_bledy_zamkniete enable row level security;

drop policy if exists erp_bledy_zamkniete_select on public.erp_bledy_zamkniete;
create policy erp_bledy_zamkniete_select on public.erp_bledy_zamkniete
  for select to authenticated using (true);
-- zapis tylko przez zamknij_blad_erp (security definer)

create or replace function public.zamknij_blad_erp(p_order_id bigint, p_powod text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_powod text := nullif(trim(coalesce(p_powod, '')), '');
  v_o record;
begin
  if not public.current_user_is_manager() then
    raise exception 'Brak uprawnień — błąd ERP zamyka kierownik';
  end if;
  if v_powod is null then
    raise exception 'Podaj powód';
  end if;

  select id, erp_status, erp_updated_at, erp_error into v_o from orders where id = p_order_id;
  if not found then
    raise exception 'Zlecenie % nie istnieje', p_order_id;
  end if;
  if v_o.erp_status is distinct from 'NIEPOMYŚLNY' then
    return jsonb_build_object('status', 'brak_bledu');
  end if;

  insert into erp_bledy_zamkniete (order_id, erp_updated_at, erp_error, powod, zamknal, zamknal_nazwa)
  values (
    v_o.id, v_o.erp_updated_at, v_o.erp_error, left(v_powod, 500), auth.uid(),
    (select coalesce(nullif(trim(p.full_name), ''), p.initials) from profiles p where p.id = auth.uid())
  );

  return jsonb_build_object('status', 'zamkniete');
end;
$function$;

revoke all on function public.zamknij_blad_erp(bigint, text) from public, anon;
grant execute on function public.zamknij_blad_erp(bigint, text) to authenticated;
