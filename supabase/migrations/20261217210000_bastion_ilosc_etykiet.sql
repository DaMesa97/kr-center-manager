-- #185 (17.12.2026): ilość etykiet Bastion liczona w bazie — dla zleceń z Excela, bota i formularza.
-- Reguła przeniesiona z arkusza „Zamówienia Bastion” (kolumna ILOŚĆ ETYKIET, tabela 'Dane formularza'!O2:P16):
--   ilość etykiet = ILOŚĆ × mnożnik(RODZAJ OŚCIEŻNICY); dla kolekcji LACOBEL: ILOŚĆ × (1 + mnożnik).
-- Mnożniki trzymamy w Konfiguracja → Bastion → Ościeżnice/Zabudowy (kolumna „Etykiety”), dopasowanie
-- jak w aplikacji (bastionFrameOptionForOrder): najdłuższa nazwa słownika zawarta w nazwie ościeżnicy.
-- Stan przed: 136 otwartych zleceń Bastion miało 0 etykiet (import nie liczył).

-- 1) nazwy ościeżnic z arkusza + mnożniki z arkusza (add_to_batch jak dotychczasowe dopasowanie ogólne)
insert into public.config_options (category, type, value, sort_order, is_default, label_multiplier, add_to_batch)
select 'Bastion', 'oscieznica', v.value, 4 + v.ord, false, v.mult, v.batch
  from (values
    ('DREWNIANA PEŁNA',        1,  2, false),
    ('DREWNIANA OPASKOWA',     2,  2, true),
    ('DREWNIANA REGULOWANA',   3,  2, true),
    ('STALOWA PEŁNA',          4,  1, false),
    ('STALOWA POŁÓWKOWA',      5,  1, false),
    ('ZABUDOWA BOLD',          6,  1, true),
    ('ZABUDOWA KĄTOWA',        7,  1, true),
    ('ZAB.OŚC.METAL.',         8,  2, false),
    ('SYS.RENOW.OŚC.METAL.',   9,  1, false),
    ('SKRZ.NA DREWN.',        10,  1, false),
    ('SKRZ.NA OPASK.',        11,  1, false),
    ('SKRZ.NA REG.',          12,  1, false),
    ('SKRZ.NA STAL.',         13,  1, false),
    ('BRAK',                  14,  1, false)
  ) as v(value, ord, mult, batch)
 where not exists (
   select 1 from public.config_options c
    where c.category = 'Bastion' and c.type = 'oscieznica' and upper(c.value) = upper(v.value));

-- 2) normalizacja nazwy ościeżnicy (jak normalizeBastionFrameName w utils.ts)
create or replace function public.bastion_norm_oscieznica(p text)
returns text
language sql
immutable
as $$
  select trim(regexp_replace(
           replace(replace(upper(translate(coalesce(p, ''), 'ĄĆĘŁŃÓŚŹŻąćęłńóśźż', 'ACELNOSZZACELNOSZZ')), '.', ' '), ',', ' '),
           '\s+', ' ', 'g'));
$$;

create or replace function public.bastion_mnoznik_etykiet(p_frame_type text)
returns integer
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce((
    select c.label_multiplier
      from config_options c
     where c.category = 'Bastion' and c.type = 'oscieznica' and c.label_multiplier is not null
       and public.bastion_norm_oscieznica(c.value) <> ''
       and position(public.bastion_norm_oscieznica(c.value) in public.bastion_norm_oscieznica(p_frame_type)) > 0
     order by length(public.bastion_norm_oscieznica(c.value)) desc
     limit 1), 1);
$$;

create or replace function public.bastion_ilosc_etykiet(p_quantity integer, p_frame_type text, p_collection text)
returns integer
language sql
stable
security definer
set search_path to 'public'
as $$
  select greatest(1, coalesce(p_quantity, 1))
         * (public.bastion_mnoznik_etykiet(p_frame_type)
            + case when upper(trim(coalesce(p_collection, ''))) = 'LACOBEL' then 1 else 0 end);
$$;

comment on function public.bastion_ilosc_etykiet(integer, text, text) is
  '#185: ilość etykiet Bastion = ilość × mnożnik ościeżnicy (Konfiguracja), LACOBEL: ilość × (1 + mnożnik) — reguła z arkusza Excel';

-- 3) trigger: przy wstawieniu i przy zmianie ilości / ościeżnicy / kolekcji (lub gdy etykiet brak)
create or replace function public.bastion_ustaw_ilosc_etykiet()
returns trigger
language plpgsql
as $$
begin
  if new.category is distinct from 'Bastion' then
    return new;
  end if;
  if tg_op = 'INSERT'
     or coalesce(new.bastion_label_qty, 0) = 0
     or new.quantity is distinct from old.quantity
     or new.bastion_frame_type is distinct from old.bastion_frame_type
     or new.bastion_collection is distinct from old.bastion_collection then
    new.bastion_label_qty := public.bastion_ilosc_etykiet(new.quantity, new.bastion_frame_type, new.bastion_collection);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_bastion_ustaw_ilosc_etykiet on public.orders;
-- nazwa po trg_bastion_set_collection (kolejność alfabetyczna) — kolekcja z modelu jest już ustawiona
create trigger trg_bastion_ustaw_ilosc_etykiet
  before insert or update of quantity, bastion_frame_type, bastion_collection, bastion_label_qty, model, category on public.orders
  for each row
  execute function public.bastion_ustaw_ilosc_etykiet();

-- 4) uzupełnienie wstecz: otwarte zlecenia Bastion bez etykiet
update public.orders
   set bastion_label_qty = public.bastion_ilosc_etykiet(quantity, bastion_frame_type, bastion_collection)
 where category = 'Bastion'
   and release_date is null
   and coalesce(extra_fields ->> 'cancelled', '') <> 'true'
   and coalesce(bastion_label_qty, 0) = 0;
