-- 01.12 — porządek po reklamacji R-1 („ROHLIG SUUS Logistics SA · z maila · Łódź”).
-- Mail SUUS z 19.11 dotyczy przesyłki MKRI260131552, która jest pierwszą paczką zamówienia BL 55501576 (sklep 74375;
-- paczka zwrócona, wysłana ponownie jako MKRI260137172). Klient tego zamówienia jest w CRM → R-1 przechodzi do niego:
-- rodzaj transport, przewoźnik SUUS, nr przesyłki, zamówienie BL; mail zgłoszenia (typ reklamacja) do historii klienta.
-- Klienta „ROHLIG SUUS” NIE usuwamy: ma 27 maili (zlecenia przesyłek, awizacje, nasze maile do SUUS) i 33 zdarzenia —
-- decyzja właściciela (patrz raport). Zostaje z flagą tylko_reklamacja (poza lejkiem sprzedaży).
-- Klienta R-1 ustalamy z danych (crm.zamowienie_z_przesylki), nie na sztywno; gdy się nie da — nic nie zmieniamy.
-- Zależy od 20261201190000_crm_reklamacje_przewoznik.sql.
-- DO WDROŻENIA (nie wgrane).

do $$
declare
  v_r crm.reklamacje;
  z record;
  v_przew text;
begin
  select r.* into v_r from crm.reklamacje r join crm.leady l on l.id = r.lead_id
   where r.numer = 1 and crm.przewoznik_z_adresu(l.email) is not null;
  if not found then
    raise notice 'R-1: już poprawiona albo nie przy kliencie-przewoźniku — pomijam';
    return;
  end if;
  v_przew := (select crm.przewoznik_z_adresu(l.email) from crm.leady l where l.id = v_r.lead_id);
  select * into z from crm.zamowienie_z_przesylki(concat_ws(' ', v_r.nr_zamowienia, v_r.opis), null) limit 1;
  if z.bl_id is null or z.lead_id is null then
    -- klienta nie znamy: zostaje bez klienta, do ręcznego przypięcia
    update crm.reklamacje
       set lead_id = null, rodzaj = 'transport', przewoznik = v_przew,
           nr_przesylki = coalesce(z.nr_przesylki, v_r.nr_zamowienia), bl_id = coalesce(bl_id, z.bl_id)
     where id = v_r.id;
    update crm.maile set lead_id = null where reklamacja_id = v_r.id and typ = 'reklamacja' and lead_id = v_r.lead_id;
    raise notice 'R-1: klienta przesyłki nie znaleziono — reklamacja bez klienta, do przypisania';
    return;
  end if;
  update crm.reklamacje
     set lead_id = z.lead_id, rodzaj = 'transport', przewoznik = v_przew, nr_przesylki = z.nr_przesylki,
         bl_id = z.bl_id, nr_zamowienia = coalesce(z.shop_order_id, nr_zamowienia)
   where id = v_r.id;
  update crm.maile set lead_id = z.lead_id where reklamacja_id = v_r.id and typ = 'reklamacja' and lead_id = v_r.lead_id;
  insert into crm.zdarzenia (lead_id, typ, opis, dane)
  values (z.lead_id, 'reklamacja',
          'Reklamacja R-1 (szkoda transportowa ' || v_przew || ', przesyłka ' || z.nr_przesylki || ') przypięta do klienta — wcześniej błędnie przy przewoźniku',
          jsonb_build_object('reklamacja_id', v_r.id, 'poprzedni_lead', v_r.lead_id, 'bl_id', z.bl_id, 'porzadek', '20261201190100'));
  raise notice 'R-1 → klient %, zamówienie BL %', z.lead_id, z.bl_id;
end $$;
