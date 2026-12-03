-- 03.12 (Tymek: rabat w ofercie sklepowej = jednorazowy kupon WooCommerce, „opcja 2”): klucze REST API WooCommerce
-- (Consumer key + Consumer secret, uprawnienia Odczyt/Zapis) w sejfie, jak token Baselinkera.
--   crm.ustaw_klucz_woo(ck, cs) — tylko superadmin (wywołanie w SQL Editorze albo z aplikacji); pusty ck = usunięcie;
--   crm.klucz_woo() — tylko service_role (funkcja crm-oferta zakłada kupon na koszyk oferty).

create or replace function crm.ustaw_klucz_woo(p_key text, p_secret text)
returns boolean language plpgsql security definer set search_path to '' as $$
declare
  sid uuid;
  k text := btrim(coalesce(p_key, ''));
  s text := btrim(coalesce(p_secret, ''));
  v text;
begin
  if auth.uid() is not null and not public.current_user_is_superadmin() then
    raise exception 'Klucze WooCommerce ustawia tylko właściciel.';
  end if;
  if k <> '' and (k !~ '^ck_[0-9a-f]{20,}$' or s !~ '^cs_[0-9a-f]{20,}$') then
    raise exception 'To nie wygląda na klucze WooCommerce (Consumer key zaczyna się od ck_, Consumer secret od cs_).';
  end if;
  select id into sid from vault.secrets where name = 'crm_woo_klucz' limit 1;
  v := jsonb_build_object('key', k, 'secret', s)::text;
  if k = '' then
    if sid is not null then delete from vault.secrets where id = sid; end if;
  elsif sid is null then
    perform vault.create_secret(v, 'crm_woo_klucz', 'CRM Po Drzwi: klucz REST API WooCommerce (kupony rabatowe do ofert)');
  else
    perform vault.update_secret(sid, v, 'crm_woo_klucz', 'CRM Po Drzwi: klucz REST API WooCommerce (kupony rabatowe do ofert)');
  end if;
  insert into crm.ustawienia (klucz, wartosc, opis, updated_at)
  values ('woo_klucz_ustawiony', case when k = '' then 'false' else 'true' end, 'Czy w sejfie jest klucz REST API WooCommerce (sam klucz tylko w vault: crm_woo_klucz)', now())
  on conflict (klucz) do update set wartosc = excluded.wartosc, updated_at = now();
  return k <> '';
end $$;

create or replace function crm.klucz_woo()
returns jsonb language sql stable security definer set search_path to '' as $$
  select decrypted_secret::jsonb from vault.decrypted_secrets where name = 'crm_woo_klucz' limit 1
$$;

revoke all on function crm.ustaw_klucz_woo(text, text) from public, anon;
grant execute on function crm.ustaw_klucz_woo(text, text) to authenticated;
revoke all on function crm.klucz_woo() from public, anon, authenticated;
grant execute on function crm.klucz_woo() to service_role;
