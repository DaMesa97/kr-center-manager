-- 08.12.2026: Katalog Bastion (crm.cennik_zrodla id 4) — import zgubił kolumnę „oscieznica” (zostala tylko w atrybuty),
-- więc 5 wierszy kolekcja × system różniło się samą ceną i AI nie mogło wybrać (oferta 2026/12/009 bez cen).
-- 1) typ ościeżnicy do wariantu, 2) okucia Bastion Interior = te same co w ulotce wewnętrznej (zrodlo 1) — kopia do źródła 4,
-- 3) reguła: rozpiskowe nazwy ościeżnic → typ w katalogu.

update crm.cennik_pozycje
   set wariant = (atrybuty->>'system') || ' · ościeżnica ' || (atrybuty->>'oscieznica')
 where zrodlo_id = 4 and kategoria = 'drzwi_zewnetrzne' and atrybuty ? 'oscieznica' and wariant not like '%ościeżnica%';

insert into crm.cennik_pozycje (zrodlo_id, producent, kategoria, symbol, okleina, kolor, dostepnosc, wariant, szerokosci, netto, brutto, strona, uwaga, atrybuty)
select 4, producent, kategoria, symbol, okleina, kolor, 'Bastion Interior (Silent)', wariant, szerokosci, netto, brutto, strona,
       'z ulotki drzwi wewnętrznych (te same okucia do Bastion Interior)', atrybuty || jsonb_build_object('kopia_z_pozycji', id)
  from crm.cennik_pozycje s
 where s.zrodlo_id = 1 and s.kategoria = 'okucie'
   and not exists (select 1 from crm.cennik_pozycje d where d.zrodlo_id = 4 and d.atrybuty->>'kopia_z_pozycji' = s.id::text);

update crm.cennik_pozycje
   set uwaga = 'Ceny: osobne wiersze okuć (Orlando, Talc, Vena, Carmen, Iberia) skopiowane z ulotki drzwi wewnętrznych'
 where zrodlo_id = 4 and id = 1344;

update crm.cennik_zrodla
   set reguly = coalesce(reguly, '') || E'\n- Ościeżnica z rozpiski → typ w wierszu („wariant: <system> · ościeżnica <typ>”): regulowana / OR / ORS = drewniana regulowana; stała bez opaski = drewniana pełna; stała z opaską / opaskowa = drewniana opaskowa; stalowa — tylko Basic. Gdy rozpiska nie mówi, jaka ościeżnica — pytaj.\n- Osobna pozycja „Ościeżnica …” przy drzwiach Bastion jest w cenie kompletu: skrzydło wyceń wierszem z tym typem ościeżnicy, a pozycji ościeżnicy daj w_cenie_lp = lp skrzydła.\n- Okucia (Iberia, Orlando, Talc, Vena, Carmen) — wiersze okuć z ulotki wewnętrznej.'
 where id = 4 and coalesce(reguly, '') not like '%w_cenie_lp%';
