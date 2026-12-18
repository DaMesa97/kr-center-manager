-- 18.12.2026: identyczny payload z bota (bez recordId/wartoscKonfigurator) przychodzący
-- WIĘCEJ niż 2 minuty po poprzednim takim samym zleceniu = ponowna wysyłka → odrzucamy
-- (409 'Duplicate order' w orders-intake, tak jak duplikat recordId).
-- Powód: od 18.10 takie duble były tylko flagowane i wisiały jako otwarte zlecenia
-- (PAŁUBICKI 4758/4759, GĄSIOR 5686/5687, ROGUSZKA 5693, ROJAR 5457).
-- Dane 120 dni: legalne N sztuk z Airtable przychodzi w < 2 min (82 grupy / 210 zleceń),
-- więc paczka wielosztukowa dalej przechodzi (z flagą, jak dotąd).
-- Anulowane zlecenia nie blokują ponownej wysyłki.
-- Zmiana tekstowa istniejącej funkcji (replace + kontrola, że wzorzec się znalazł).
DO $mig$
DECLARE
  v_def text;
  v_new text;
BEGIN
  v_def := pg_get_functiondef('public.create_bot_order(jsonb,bigint,jsonb)'::regprocedure);

  v_new := replace(v_def,
$a$  v_dup_number text;
$a$,
$b$  v_dup_number text;
  v_dup_at timestamptz;
$b$);

  v_new := replace(v_new,
$a$  SELECT o.id, o.order_number INTO v_dup_id, v_dup_number
  FROM orders o
  WHERE o.source = 'bot'
    AND o.created_at > now() - interval '21 days'
    AND (o.extra_fields->'raw_payload') - 'recordId' - 'wartoscKonfigurator' = (p_payload - 'recordId' - 'wartoscKonfigurator')
  LIMIT 1;
  IF v_dup_id IS NOT NULL THEN
$a$,
$b$  SELECT o.id, o.order_number, o.created_at INTO v_dup_id, v_dup_number, v_dup_at
  FROM orders o
  WHERE o.source = 'bot'
    AND o.created_at > now() - interval '21 days'
    AND COALESCE(o.extra_fields->>'cancelled', '') <> 'true'
    AND (o.extra_fields->'raw_payload') - 'recordId' - 'wartoscKonfigurator' = (p_payload - 'recordId' - 'wartoscKonfigurator')
  ORDER BY o.created_at DESC
  LIMIT 1;
  -- 18.12: ponowna wysyłka (> 2 min po ostatnim identycznym) = duplikat, odrzucamy
  IF v_dup_id IS NOT NULL AND v_dup_at < now() - interval '2 minutes' THEN
    RAISE EXCEPTION 'Duplikat: identyczne zamowienie jak zlecenie % (id %) przyszlo % min wczesniej',
      v_dup_number, v_dup_id, floor(extract(epoch FROM now() - v_dup_at) / 60)::int;
  END IF;
  IF v_dup_id IS NOT NULL THEN
$b$);

  IF v_new = v_def OR position('v_dup_at timestamptz' IN v_new) = 0 OR position('interval ''2 minutes''' IN v_new) = 0 THEN
    RAISE EXCEPTION 'create_bot_order: nie znaleziono wzorca do podmiany';
  END IF;

  EXECUTE v_new;
END
$mig$;
