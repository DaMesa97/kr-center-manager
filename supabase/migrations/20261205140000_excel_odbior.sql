-- 05.12.2026: Excel na hali sam odbiera zamówienia z bota (zamiast UiPath i zamiast zapisu przez Microsoft Graph,
-- który psuje plik .xlsm otwarty w Excelu na komputerze). Makro „OdbiorProgram” w skoroszycie co ~45 s woła
-- orders-intake akcja 'odbierz' → dostaje payload zamówienia → wpisuje go istniejącym makrem dodajZamowienieBotBtn
-- → 'potwierdz' (nr albo błąd). Kategorie przełączane w integration_settings.excel_odbior (np. 'Bastion').
create table if not exists public.excel_odbior (
  id bigint generated always as identity primary key,
  order_id bigint unique references public.orders(id) on delete set null,
  kategoria text not null,
  payload jsonb not null,
  test boolean not null default false,          -- true = tylko dla kopii „TEST …” (próby)
  status text not null default 'czeka' check (status in ('czeka', 'pobrane', 'wpisane', 'blad')),
  proby int not null default 0,
  pobrane_at timestamptz,
  pobrane_przez text,                           -- komputer / użytkownik Windows, który pobrał
  nr text,                                      -- numer zlecenia nadany przez makro
  blad text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists excel_odbior_czeka on public.excel_odbior (kategoria, test, id) where status in ('czeka', 'pobrane');
alter table public.excel_odbior enable row level security; -- tylko klucz serwisowy (funkcje Edge); podgląd w aplikacji później

-- ostatni kontakt skoroszytu z programem (żeby było widać, że Excel na hali odbiera)
create table if not exists public.excel_odbior_kontakt (
  kategoria text not null,
  plik text not null,
  komputer text not null,
  ostatnio timestamptz not null default now(),
  primary key (kategoria, plik, komputer)
);
alter table public.excel_odbior_kontakt enable row level security;

-- Pobranie następnego zamówienia: jedno na raz w kolejności przyjęcia; pobrane bez potwierdzenia przez 10 min wraca do puli
-- (makro padło / Excel zamknięty w trakcie). FOR UPDATE SKIP LOCKED: dwa komputery z otwartym plikiem nie dostaną tego samego.
create or replace function public.excel_odbior_pobierz(p_kategoria text, p_test boolean, p_komputer text, p_plik text)
returns table (id bigint, payload jsonb, proby int)
language plpgsql security definer set search_path = public as $$
declare r public.excel_odbior;
begin
  insert into public.excel_odbior_kontakt (kategoria, plik, komputer, ostatnio) values (p_kategoria, p_plik, p_komputer, now())
  on conflict (kategoria, plik, komputer) do update set ostatnio = now();
  select * into r from public.excel_odbior o
   where o.kategoria = p_kategoria and o.test = p_test
     and (o.status = 'czeka' or (o.status = 'pobrane' and o.pobrane_at < now() - interval '10 minutes'))
   order by o.id
   limit 1
   for update skip locked;
  if not found then return; end if;
  update public.excel_odbior o set status = 'pobrane', pobrane_at = now(), pobrane_przez = p_komputer, proby = o.proby + 1, updated_at = now()
   where o.id = r.id;
  return query select r.id, r.payload, r.proby + 1;
end $$;
revoke all on function public.excel_odbior_pobierz(text, boolean, text, text) from public, anon, authenticated;
