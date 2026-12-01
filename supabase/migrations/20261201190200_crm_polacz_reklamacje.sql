-- 01.12 — łączenie reklamacji (właściciel: R-7 „klient = sam numer telefonu, rozmowa o wkładkach” i R-2 „Seweryn, mail,
-- zam. 50043032” to ta sama sprawa; połączone ręcznie na produkcji, tu narzędzie na następne razy).
--  (a) crm.polacz_leady (20261127224000, wgrana) nie przenosiła crm.reklamacje.lead_id — po usunięciu klienta-źródła
--      jego reklamacje traciły klienta (FK on delete set null). Łatka tekstowa na aktualnej treści funkcji (z kontrolą
--      „już poprawione”): reklamacje źródła → cel; tylko_reklamacja zostaje tylko, gdy oba kontakty były „tylko z reklamacji”.
--  (b) crm.polacz_reklamacje(p_cel, p_zrodlo): maile i rozmowy źródła → cel, dane sprawy uzupełnione, opis i notatka
--      źródła dopisane do notatki celu, źródło usunięte, zdarzenie 'reklamacja_polaczona'. Różni klienci → łączymy też
--      klientów (crm.polacz_leady: klient źródła wchodzi w klienta celu). Przycisk „Połącz z inną reklamacją…” w aplikacji.
-- Zależy od 20261201150000 (wgrana) i 20261201190000 (kolumny przewoznik, nr_przesylki).
-- DO WDROŻENIA (nie wgrane).

do $$
declare
  d text;
  znacznik constant text := 'update crm.zamowienia_sklep set lead_id = p_cel where lead_id = p_zrodlo;';
  znacznik2 constant text := 'ostatnia_rozmowa_at = greatest(c.ostatnia_rozmowa_at, z.ostatnia_rozmowa_at),';
begin
  d := pg_get_functiondef('crm.polacz_leady(uuid,uuid)'::regprocedure);
  if position('update crm.reklamacje set lead_id = p_cel' in d) > 0 then
    raise notice 'crm.polacz_leady: reklamacje już przenoszone — pomijam';
    return;
  end if;
  if position(znacznik in d) = 0 or position(znacznik2 in d) = 0 then
    raise exception 'crm.polacz_leady: nie znaleziono miejsca łatki (funkcja zmieniona?) — popraw migrację';
  end if;
  d := replace(d, znacznik, znacznik || E'\n  -- 01.12: reklamacje źródła przechodzą na cel (dotąd on delete set null gubiło ich klienta)\n'
                                   || '  update crm.reklamacje set lead_id = p_cel where lead_id = p_zrodlo;');
  d := replace(d, znacznik2, znacznik2 || E'\n    tylko_reklamacja = c.tylko_reklamacja and z.tylko_reklamacja,');
  execute d;
end $$;

create or replace function crm.polacz_reklamacje(p_cel uuid, p_zrodlo uuid)
returns uuid language plpgsql security definer set search_path to '' as $$
declare
  c crm.reklamacje;
  z crm.reklamacje;
  v_lead uuid;
  v_maili int;
  v_rozmow int;
  v_klienci boolean := false;
begin
  if auth.uid() is not null and not public.current_user_has_crm() then raise exception 'Brak dostępu do CRM'; end if;
  if p_cel = p_zrodlo then raise exception 'To ta sama reklamacja'; end if;
  select * into c from crm.reklamacje where id = p_cel for update;
  select * into z from crm.reklamacje where id = p_zrodlo for update;
  if c.id is null then raise exception 'Nie ma reklamacji docelowej'; end if;
  if z.id is null then raise exception 'Nie ma reklamacji do połączenia (może już połączona)'; end if;

  -- różni klienci → jeden (klient źródła wchodzi w klienta celu; jego reklamacje, maile, rozmowy idą za nim)
  if c.lead_id is not null and z.lead_id is not null and c.lead_id <> z.lead_id then
    perform crm.polacz_leady(c.lead_id, z.lead_id);
    v_klienci := true;
  end if;
  v_lead := coalesce(c.lead_id, z.lead_id);

  update crm.maile set reklamacja_id = p_cel where reklamacja_id = p_zrodlo;
  get diagnostics v_maili = row_count;
  update crm.rozmowy set reklamacja_id = p_cel where reklamacja_id = p_zrodlo;
  get diagnostics v_rozmow = row_count;
  -- mail zgłoszenia przewoźnika bez klienta → do klienta sprawy
  if v_lead is not null then
    update crm.maile set lead_id = v_lead where reklamacja_id = p_cel and lead_id is null and typ = 'reklamacja';
  end if;

  update crm.reklamacje set
    lead_id = v_lead,
    opis = coalesce(c.opis, z.opis),
    notatka = case when z.opis is null and z.notatka is null then c.notatka
                   else left(concat_ws(E'\n\n', c.notatka, '[z połączonej R-' || z.numer || '] ' || concat_ws(' — ', z.opis, z.notatka)), 4000) end,
    rodzaj = case when c.rodzaj = 'inne' then z.rodzaj else c.rodzaj end,
    nr_zamowienia = coalesce(c.nr_zamowienia, z.nr_zamowienia),
    bl_id = coalesce(c.bl_id, z.bl_id),
    przewoznik = coalesce(c.przewoznik, z.przewoznik),
    nr_przesylki = coalesce(c.nr_przesylki, z.nr_przesylki),
    termin = least(c.termin, z.termin),
    status = case when c.status = 'zamknieta' and z.status <> 'zamknieta' then z.status else c.status end,
    ostatnia_aktywnosc_at = greatest(c.ostatnia_aktywnosc_at, z.ostatnia_aktywnosc_at),
    created_at = least(c.created_at, z.created_at)
  where id = p_cel;

  delete from crm.reklamacje where id = p_zrodlo;

  insert into crm.zdarzenia (lead_id, typ, opis, kto, dane)
  values (v_lead, 'reklamacja_polaczona',
          left('R-' || z.numer || ' połączona z R-' || c.numer || ' (ta sama sprawa)'
               || case when v_klienci then '; klient z R-' || z.numer || ' dołączony do tego klienta' else '' end || '.', 500),
          auth.uid(),
          jsonb_build_object('reklamacja_id', p_cel, 'usunieta_reklamacja', z.numer, 'maili', v_maili, 'rozmow', v_rozmow,
                             'polaczono_klientow', v_klienci, 'zrodlo', to_jsonb(z)));
  return p_cel;
end $$;
revoke execute on function crm.polacz_reklamacje(uuid, uuid) from public, anon;
grant execute on function crm.polacz_reklamacje(uuid, uuid) to authenticated;
