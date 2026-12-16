-- 0010_breeding_assets_storage.sql
-- Insemination -> pregnancy tracking, calving with optional calf creation,
-- maintenance cost posted as an expense, private file storage for receipts and photos.

-- ---------------------------------------------------------------- insemination creates a pending pregnancy check
create or replace function insemination_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into pregnancy_records(farm_id, cow_id, insemination_id, insemination_date)
  values (new.farm_id, new.cow_id, new.id, new.insemination_date);
  return new;
end $$;
create trigger insemination_after_insert_t after insert on insemination_records
for each row execute function insemination_after_insert();

-- Recording the result of a pregnancy check
create or replace function confirm_pregnancy(p_pregnancy uuid, p_pregnant boolean, p_on date default current_date)
returns void language plpgsql security definer set search_path = public as $$
declare pr pregnancy_records%rowtype;
begin
  if not has_perm('breeding.write') then raise exception 'permission denied'; end if;
  select * into pr from pregnancy_records where id = p_pregnancy and farm_id = auth_farm_id() and deleted_at is null for update;
  if not found then raise exception 'pregnancy record not found'; end if;
  if pr.status <> 'pending' then raise exception 'pregnancy check already recorded'; end if;
  update pregnancy_records set status = case when p_pregnant then 'confirmed' else 'not_pregnant' end,
                               confirmed_on = p_on
  where id = pr.id;
end $$;

-- Calving: records the event, updates the cow, and (if asked) creates the calf record.
create or replace function record_calving(
  p_cow uuid, p_date date, p_outcome text, p_pregnancy uuid default null,
  p_create_calf boolean default false, p_gender text default null, p_birth_weight numeric default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_cow cows%rowtype; v_calf uuid; v_id uuid; v_sire text;
begin
  if not has_perm('breeding.write') then raise exception 'permission denied'; end if;
  select * into v_cow from cows where id = p_cow and farm_id = auth_farm_id() and deleted_at is null;
  if not found then raise exception 'cow not found'; end if;
  if p_create_calf then
    if not has_perm('cows.write') then raise exception 'permission denied to create calf'; end if;
    if p_outcome <> 'live_birth' then raise exception 'a calf record needs a live birth'; end if;
    if p_gender is null then raise exception 'calf gender required'; end if;
    select bull_semen_details into v_sire from insemination_records ir
      join pregnancy_records pr on pr.insemination_id = ir.id where pr.id = p_pregnancy;
    insert into calves(farm_id, date_of_birth, gender, mother_cow_id, birth_weight_kg, sire_details)
    values (v_cow.farm_id, p_date, p_gender, p_cow, p_birth_weight, v_sire) returning id into v_calf;
  end if;
  insert into calving_records(farm_id, cow_id, pregnancy_id, calving_date, outcome, calf_id)
  values (v_cow.farm_id, p_cow, p_pregnancy, p_date, p_outcome, v_calf) returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- maintenance cost -> expense (no double entry)
alter table asset_maintenance add column expense_id uuid references expenses(id);

create or replace function asset_maintenance_expense() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_cat uuid; v_exp uuid; v_name text;
begin
  if new.cost > 0 and new.expense_id is null then
    select id into v_cat from expense_categories
      where farm_id = new.farm_id and group_name = 'Machinery' and name = 'Machine servicing';
    select name into v_name from assets where id = new.asset_id;
    if v_cat is not null then
      insert into expenses(farm_id, expense_date, category_id, description, amount, paid_to, asset_id, entered_by)
      values (new.farm_id, new.service_date, v_cat, 'Service: ' || coalesce(v_name,'asset') || coalesce(' - ' || new.description, ''),
              new.cost, new.performed_by, new.asset_id, current_user_id())
      returning id into v_exp;
      new.expense_id := v_exp;
    end if;
  end if;
  return new;
end $$;
create trigger asset_maintenance_expense_t before insert on asset_maintenance
for each row execute function asset_maintenance_expense();

-- ---------------------------------------------------------------- upcoming work (reminders for UI and WhatsApp jobs)
create view v_upcoming_breeding as
select p.farm_id, p.id as pregnancy_id, p.cow_id, c.cow_code, c.name as cow_name, p.status,
       p.insemination_date, p.confirmation_due_date, p.expected_calving_date,
       case when p.status = 'pending'   then p.confirmation_due_date - current_date end as days_to_confirmation,
       case when p.status = 'confirmed' then p.expected_calving_date - current_date end as days_to_calving
from pregnancy_records p join cows c on c.id = p.cow_id
where p.deleted_at is null and p.status in ('pending','confirmed')
  and p.farm_id = auth_farm_id() and has_perm('breeding.view');

create view v_asset_service_due as
select farm_id, id as asset_id, asset_code, name, last_service_date, next_service_date,
       next_service_date - current_date as days_to_service
from assets
where deleted_at is null and next_service_date is not null
  and farm_id = auth_farm_id() and has_perm('inventory.view');

grant select on v_upcoming_breeding, v_asset_service_due to authenticated;

-- ---------------------------------------------------------------- private storage (Supabase only)
-- Files live under <farm_id>/..., buckets are private; the app uses short-lived signed URLs.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets(id, name, public) values
      ('receipts','receipts',false), ('cow-photos','cow-photos',false)
    on conflict (id) do nothing;

    execute $p$create policy receipts_read on storage.objects for select to authenticated
      using (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth_farm_id()::text
             and (has_perm('expenses.view') or has_perm('purchases.view')))$p$;
    execute $p$create policy receipts_write on storage.objects for insert to authenticated
      with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth_farm_id()::text
                  and (has_perm('expenses.write') or has_perm('purchases.write')))$p$;
    execute $p$create policy cow_photos_read on storage.objects for select to authenticated
      using (bucket_id = 'cow-photos' and (storage.foldername(name))[1] = auth_farm_id()::text and has_perm('cows.view'))$p$;
    execute $p$create policy cow_photos_write on storage.objects for insert to authenticated
      with check (bucket_id = 'cow-photos' and (storage.foldername(name))[1] = auth_farm_id()::text and has_perm('cows.write'))$p$;
  end if;
end $$;
