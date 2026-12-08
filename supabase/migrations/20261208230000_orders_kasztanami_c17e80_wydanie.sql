-- 08.12.2026: POD KASZTANAMI Wołów, zamówienie klienta C17E80 (NICOLO 01, 4 × 6 szt.).
-- W programie zlecenia 2614–2617 z wykonawcą Profil; w Excelu (Zamówienia STA.xlsm) to arkusz Center, nr 2241–2244,
-- wydane 01.09 / 02.09 / 09.09 / 09.09. excel-sync nie dopasowywał (zły arkusz i numer; nr klienta + model 4× ten sam).
-- Daty wydania z Excela, wykonawca Center i numer arkusza (sheet_number), żeby kolejne synchronizacje je rozpoznawały.
-- Rezerwacje tych zleceń anulowane 23.11 — wydanie nie robi rozchodu z magazynu.

update public.orders o
   set release_date = v.wyd,
       extra_fields = coalesce(o.extra_fields, '{}'::jsonb)
         || jsonb_build_object('wykonawca', 'Center', 'typ', 'CA', 'sheet_number', v.nr,
                               'release_date_zrodlo', 'Excel STA, arkusz Center ' || v.nr || ' (poprawka 08.12)')
  from (values (12521, '2241', date '2026-09-01'),
               (12522, '2242', date '2026-09-02'),
               (12523, '2243', date '2026-09-09'),
               (12524, '2244', date '2026-09-09')) as v(id, nr, wyd)
 where o.id = v.id and o.company = 'POD KASZTANAMI Wołów' and o.client_order_number = 'C17E80';
