-- 12.12.2026: plan_powiadom (security definer) wołają tylko RPC planu — zwykły zalogowany nie może wysyłać
-- powiadomień „Zmiana planu produkcji” z dowolną treścią (domyślny grant Supabase dla authenticated).
revoke execute on function public.plan_powiadom(date, text, text) from public, anon, authenticated;
