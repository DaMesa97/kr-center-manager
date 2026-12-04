-- 05.12.2026: zamówienia z bota bez UiPath. Gdy Excel (Microsoft Graph) nie przyjmie wiersza z powodu awarii,
-- orders-intake wpisuje zamówienie do kolejki, a cron co 15 min ponawia zapis (maks. 12 prób = 3 h, potem Weryfikacja).
-- Odrzucenia z walidacji makra nie trafiają do kolejki, tylko od razu do Weryfikacji (extra_fields.needs_review + warnings).
create table if not exists public.excel_bot_kolejka (
  id bigint generated always as identity primary key,
  order_id bigint not null unique references public.orders(id) on delete cascade,
  payload jsonb not null,
  status text not null default 'czeka' check (status in ('czeka', 'ok', 'odrzucone', 'poddane')),
  proby int not null default 1,
  nastepna_proba timestamptz not null default now() + interval '15 minutes',
  ostatni_blad text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists excel_bot_kolejka_czeka on public.excel_bot_kolejka (nastepna_proba) where status = 'czeka';
alter table public.excel_bot_kolejka enable row level security; -- tylko klucz serwisowy (funkcje Edge)

-- cron: ponowienia co 15 min (orders-intake, nagłówek x-internal-key = klucz z vault, jak funkcje CRM)
select cron.schedule('excel_bot_ponow', '*/15 * * * *', $$select crm.wolaj_funkcje('orders-intake', '{"akcja":"ponow_excel"}'::jsonb)$$);
