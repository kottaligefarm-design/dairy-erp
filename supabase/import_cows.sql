-- Generated from the cow inventory sheet (data/cows.json). Run once in the Supabase SQL editor.
-- Prices are the sheet's 'Valuation / Purchase Price' and go to the finance-only table.
do $$
declare v_farm uuid; v_cow uuid;
begin
  select id into v_farm from farms order by created_at limit 1;
  if v_farm is null then raise exception 'run seed_farm.sql first'; end if;
  insert into cows(farm_id, cow_code, name, breed, date_of_birth, acquisition_date, acquisition_type, ear_tag, status, lactation_no, notes)
  values (v_farm, 'COW-JJR-001', 'Cow #01 (9867)', 'Holstein Friesian Cross (HF)', '2019-07-01', '2026-09-10', 'existing', '106285509867', 'lactating', 5, 'Cert S.No: 19 | Age at cert: 7.2 yrs | Color: Black & White | Horned | Pregnant: No | AIC SPK 10.09.2026 | Reference yield from inventory sheet: 16 L/day; DOB month is an estimate (day set to 01)')
  returning id into v_cow;
  insert into cow_acquisitions(cow_id, farm_id, price, seller) values (v_cow, v_farm, 45000, 'D. Jayashri J Rao');
  insert into cows(farm_id, cow_code, name, breed, date_of_birth, acquisition_date, acquisition_type, ear_tag, status, lactation_no, notes)
  values (v_farm, 'COW-JJR-002', 'Cow #02 (8781)', 'Jersey Cross (JY)', '2020-01-01', '2026-09-10', 'existing', '106293338781', 'lactating', 4, 'Cert S.No: 20 | Age at cert: 6.8 yrs | Color: Black & Brown | Horned | Pregnant: Yes | AIC SPK 10.09.2026 | Reference yield from inventory sheet: 16 L/day; DOB month is an estimate (day set to 01)')
  returning id into v_cow;
  insert into cow_acquisitions(cow_id, farm_id, price, seller) values (v_cow, v_farm, 50000, 'D. Jayashri J Rao');
  insert into cows(farm_id, cow_code, name, breed, date_of_birth, acquisition_date, acquisition_type, ear_tag, status, lactation_no, notes)
  values (v_farm, 'COW-JJR-003', 'Cow #03 (9721)', 'Holstein Friesian Cross (HF)', '2019-12-01', '2026-09-10', 'existing', '106285509721', 'lactating', 4, 'Cert S.No: 21 | Age at cert: 6.9 yrs | Color: Black & White | Horned | Pregnant: Yes | AIC SPK 10.09.2026 | Reference yield from inventory sheet: 16 L/day; DOB month is an estimate (day set to 01)')
  returning id into v_cow;
  insert into cow_acquisitions(cow_id, farm_id, price, seller) values (v_cow, v_farm, 50000, 'D. Jayashri J Rao');
  insert into cows(farm_id, cow_code, name, breed, date_of_birth, acquisition_date, acquisition_type, ear_tag, status, lactation_no, notes)
  values (v_farm, 'COW-JJR-004', 'Cow #04 (0018)', 'Holstein Friesian Cross (HF)', '2020-05-01', '2026-09-10', 'existing', '106285510018', 'lactating', 4, 'Cert S.No: 22 | Age at cert: 6.4 yrs | Color: Black | Horned | Pregnant: No | AIC SPK 10.09.2026 | Reference yield from inventory sheet: 16 L/day; DOB month is an estimate (day set to 01)')
  returning id into v_cow;
  insert into cow_acquisitions(cow_id, farm_id, price, seller) values (v_cow, v_farm, 50000, 'D. Jayashri J Rao');
  insert into cows(farm_id, cow_code, name, breed, date_of_birth, acquisition_date, acquisition_type, ear_tag, status, lactation_no, notes)
  values (v_farm, 'COW-JJR-005', 'Cow #05 (9664)', 'Jersey Cross (JY)', '2020-06-01', '2026-09-10', 'existing', '107235839664', 'lactating', 4, 'Cert S.No: 23 | Age at cert: 6.3 yrs | Color: Brown & White | Horned | Pregnant: No | AIC SPK 10.09.2026 | Reference yield from inventory sheet: 14 L/day; DOB month is an estimate (day set to 01)')
  returning id into v_cow;
  insert into cow_acquisitions(cow_id, farm_id, price, seller) values (v_cow, v_farm, 40000, 'D. Jayashri J Rao');
  insert into cows(farm_id, cow_code, name, breed, date_of_birth, acquisition_date, acquisition_type, ear_tag, status, lactation_no, notes)
  values (v_farm, 'COW-JJR-006', 'Cow #06 (8770)', 'Holstein Friesian Cross (HF)', '2020-06-01', '2026-09-10', 'existing', '390095228770', 'lactating', 4, 'Cert S.No: 24 | Age at cert: 6.3 yrs | Color: Black | Horned | Pregnant: No | AIC SPK 10.09.2026 | Reference yield from inventory sheet: 15 L/day; DOB month is an estimate (day set to 01)')
  returning id into v_cow;
  insert into cow_acquisitions(cow_id, farm_id, price, seller) values (v_cow, v_farm, 50000, 'D. Jayashri J Rao');
  insert into cows(farm_id, cow_code, name, breed, date_of_birth, acquisition_date, acquisition_type, ear_tag, status, lactation_no, notes)
  values (v_farm, 'COW-JJR-007', 'Cow #07 (9696)', 'Jersey Cross (JY)', '2021-01-01', '2026-09-10', 'existing', '106285509696', 'lactating', 3, 'Cert S.No: 25 | Age at cert: 5.8 yrs | Color: Brown | Horned | Pregnant: Yes | AIC SPK 10.09.2026 | Reference yield from inventory sheet: 14 L/day; DOB month is an estimate (day set to 01)')
  returning id into v_cow;
  insert into cow_acquisitions(cow_id, farm_id, price, seller) values (v_cow, v_farm, 40000, 'D. Jayashri J Rao');
  insert into cows(farm_id, cow_code, name, breed, date_of_birth, acquisition_date, acquisition_type, ear_tag, status, lactation_no, notes)
  values (v_farm, 'COW-JJR-008', 'Cow #08 (9834)', 'Jersey Cross (JY)', '2022-01-01', '2026-09-10', 'existing', '106285509834', 'lactating', 2, 'Cert S.No: 26 | Age at cert: 4.8 yrs | Color: Brown & White | Horned | Pregnant: Yes | AIC SPK 10.09.2026 | Reference yield from inventory sheet: 14 L/day; DOB month is an estimate (day set to 01)')
  returning id into v_cow;
  insert into cow_acquisitions(cow_id, farm_id, price, seller) values (v_cow, v_farm, 45000, 'D. Jayashri J Rao');
  insert into cows(farm_id, cow_code, name, breed, date_of_birth, acquisition_date, acquisition_type, ear_tag, status, lactation_no, notes)
  values (v_farm, 'COW-JJR-009', 'Cow #09 (8556)', 'Holstein Friesian Cross (HF)', '2022-06-01', '2026-09-10', 'existing', '106156368556', 'lactating', 2, 'Cert S.No: 27 | Age at cert: 4.3 yrs | Color: Black & White | Horned | Pregnant: No | AIC SPK 10.09.2026 | Reference yield from inventory sheet: 16 L/day; DOB month is an estimate (day set to 01)')
  returning id into v_cow;
  insert into cow_acquisitions(cow_id, farm_id, price, seller) values (v_cow, v_farm, 60000, 'D. Jayashri J Rao');
  insert into cows(farm_id, cow_code, name, breed, date_of_birth, acquisition_date, acquisition_type, ear_tag, status, lactation_no, notes)
  values (v_farm, 'COW-JJR-010', 'Cow #10 (9845)', 'Holstein Friesian Cross (HF)', '2023-01-01', '2026-09-10', 'existing', '106285509845', 'lactating', 1, 'Cert S.No: 28 | Age at cert: 3.8 yrs | Color: Black | Horned | Pregnant: Yes | AIC SPK 10.09.2026 | Reference yield from inventory sheet: 17 L/day; DOB month is an estimate (day set to 01)')
  returning id into v_cow;
  insert into cow_acquisitions(cow_id, farm_id, price, seller) values (v_cow, v_farm, 60000, 'D. Jayashri J Rao');
  insert into cows(farm_id, cow_code, name, breed, date_of_birth, acquisition_date, acquisition_type, ear_tag, status, lactation_no, notes)
  values (v_farm, 'COW-JJR-011', 'Cow #11 (3097)', 'Jersey Cross (JY)', '2023-07-01', '2026-09-10', 'existing', '104485123097', 'lactating', 1, 'Cert S.No: 29 | Age at cert: 3.2 yrs | Color: Brownish Black & White | Horned | Pregnant: No | AIC SPK 10.09.2026 | Reference yield from inventory sheet: 14 L/day; DOB month is an estimate (day set to 01)')
  returning id into v_cow;
  insert into cow_acquisitions(cow_id, farm_id, price, seller) values (v_cow, v_farm, 45000, 'D. Jayashri J Rao');
  insert into cows(farm_id, cow_code, name, breed, date_of_birth, acquisition_date, acquisition_type, ear_tag, status, lactation_no, notes)
  values (v_farm, 'COW-JJR-012', 'Cow #12 (3100)', 'Jersey Cross (JY)', '2021-11-01', '2026-09-10', 'existing', '104485123100', 'dry', 2, 'Cert S.No: 30 | Age at cert: 4.10 yrs | Color: Brown & Black | Horned | Pregnant: Yes | AIC SPK 10.09.2026 | Reference yield from inventory sheet: 0 L/day; DOB month is an estimate (day set to 01)')
  returning id into v_cow;
  insert into cow_acquisitions(cow_id, farm_id, price, seller) values (v_cow, v_farm, 30000, 'D. Jayashri J Rao');
end $$;
