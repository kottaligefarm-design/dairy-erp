-- One-time setup for your farm. Run in the Supabase SQL editor AFTER:
--   1. all migrations are applied, and
--   2. you created 4 users in Authentication > Users (owner, manager, worker, accountant).
-- Replace the emails/names below, then run the whole script once.

do $$
declare
  v_farm uuid;
  r record;
begin
  insert into farms(name) values ('My Dairy Farm') returning id into v_farm;   -- also seeds roles and expense categories

  for r in
    select * from (values
      ('owner@example.com',      'ಮಾಲೀಕರು (Owner)',      'owner'),
      ('manager@example.com',    'ವ್ಯವಸ್ಥಾಪಕ (Manager)',  'manager'),
      ('worker@example.com',     'ಕೆಲಸಗಾರ (Worker)',     'worker'),
      ('accountant@example.com', 'ಲೆಕ್ಕಿಗ (Accountant)',  'accountant')
    ) as v(email, full_name, role_code)
  loop
    insert into profiles(id, farm_id, role_id, full_name, language)
    select u.id, v_farm, ro.id, r.full_name, 'kn'
    from auth.users u, roles ro
    where u.email = r.email and ro.farm_id = v_farm and ro.code = r.role_code;
  end loop;

  -- the two milk buyers
  insert into customers(farm_id, name, kind, default_price_per_litre, payment_terms) values
    (v_farm, 'Home', 'home', 60, 'Cash'),
    (v_farm, 'KMF Collection Centre', 'collection_centre', 42, 'Periodic settlement');
end $$;
