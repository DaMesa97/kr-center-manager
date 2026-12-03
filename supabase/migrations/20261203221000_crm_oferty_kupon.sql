-- 03.12: rabat w ofercie sklepowej = jednorazowy kupon WooCommerce nałożony na koszyk oferty
alter table crm.oferty add column if not exists kupon text, add column if not exists kupon_procent numeric;
comment on column crm.oferty.kupon is 'Kod jednorazowego kuponu WooCommerce nałożonego na koszyk oferty (rabat %), crm-oferta';
comment on column crm.oferty.kupon_procent is 'Procent rabatu kuponu';
