-- 28.11 (Tymek: „jakby się udało, żeby CRM sam ofertował to, co mamy na sklepie — bezobsługowo”): TRYB PRÓBNY.
-- crm-oferta przy PIERWSZYM policzeniu oferty zapisuje w oferty.samodzielnie, czy wysłałby ją sam i dlaczego nie
-- ({wyslalbym, powody[], kategoria, od_reki, cena, ocenione_at}). Nic nie jest wysyłane automatycznie.
-- Widok v_oferty_proba: czy handlowiec wysłał tę ofertę bez żadnej poprawki w systemie (= system miał rację).
-- Uruchamiane konektorem (apply_migration crm_oferty_tryb_probny).
alter table crm.oferty add column if not exists samodzielnie jsonb;

create or replace view crm.v_oferty_proba with (security_invoker = true) as
select
  o.id,
  o.lead_id,
  o.created_at,
  o.wersja,
  o.status,
  coalesce(o.samodzielnie->>'kategoria', 'nieznana') as kategoria,
  coalesce((o.samodzielnie->>'od_reki')::boolean, false) as od_reki,
  coalesce((o.samodzielnie->>'wyslalbym')::boolean, false) as wyslalbym,
  coalesce(o.samodzielnie->'powody', '[]'::jsonb) as powody,
  (o.wyslano_at is not null) as wyslana,
  p.n as poprawek,
  -- system miał rację: oferta poszła do klienta i nikt jej wcześniej nie poprawiał w systemie
  (o.wyslano_at is not null and p.n = 0) as bez_zmian,
  -- jeszcze nie wiadomo (czeka na decyzję handlowca)
  (o.wyslano_at is null and o.status in ('do_sprawdzenia', 'przelicz', 'wstrzymana')) as w_toku
from crm.oferty o
cross join lateral (
  select count(*)::int as n from crm.zdarzenia z where z.oferta_id = o.id and z.typ = 'poprawka'
) p
where o.samodzielnie is not null and coalesce(o.rodzaj, 'sklep') = 'sklep';

grant select on crm.v_oferty_proba to authenticated;
revoke all on crm.v_oferty_proba from anon;
