-- Cows already on the farm when the system started (no purchase event).
alter table cows drop constraint cows_acquisition_type_check;
alter table cows add constraint cows_acquisition_type_check
  check (acquisition_type in ('purchase','born','existing'));
