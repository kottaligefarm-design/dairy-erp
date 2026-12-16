-- 0007_hardening.sql
-- Internal functions must not be callable by app users through the REST API.
revoke execute on function evaluate_stock_alert(uuid) from public;
revoke execute on function run_recurring_expenses(date) from public;
-- On Supabase, grant these to the server-side roles only:
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function run_recurring_expenses(date) to service_role;
    grant execute on function evaluate_stock_alert(uuid) to service_role;
  end if;
end $$;
