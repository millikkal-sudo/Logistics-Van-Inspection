-- Run once in Supabase SQL Editor, before this code goes live. Safe to re-run.

-- Deleting a van or driver makes the foreign key blank the link on past
-- inspections (on delete set null), which is an UPDATE the immutability
-- trigger refused. Allow exactly that and nothing else.
create or replace function guard_inspection_mutation()
returns trigger
language plpgsql
as $$
declare
  links constant text[] := array['van_id', 'driver_id', 'helper_id', 'area_id'];
begin
  -- Depth above 1 means a foreign key action fired this, not a direct update.
  if tg_op = 'UPDATE'
     and pg_trigger_depth() > 1
     and to_jsonb(new) - links = to_jsonb(old) - links
     and (new.van_id    is null or new.van_id    is not distinct from old.van_id)
     and (new.driver_id is null or new.driver_id is not distinct from old.driver_id)
     and (new.helper_id is null or new.helper_id is not distinct from old.helper_id)
     and (new.area_id   is null or new.area_id   is not distinct from old.area_id)
  then
    return new;
  end if;

  raise exception
    'Inspections are immutable. File a correcting inspection with supersedes_id instead.';
end;
$$;

drop trigger if exists inspections_immutable on inspections;
create trigger inspections_immutable
  before update or delete on inspections
  for each row execute function guard_inspection_mutation();

-- Last service check. Pass = within 15 days, Fail = more than 15 days ago.
insert into check_items (code, label, help_text, input_type, critical, sort_order, vehicle_types)
values (
  'last_service',
  'Last service',
  'When was the vehicle last serviced?',
  'boolean',
  false,
  9,
  array['van', 'truck']
)
on conflict (code) do update
  set label         = excluded.label,
      help_text     = excluded.help_text,
      vehicle_types = excluded.vehicle_types,
      active        = true;

insert into check_causes (check_item_id, label, category, sort_order)
select c.id, v.label, v.category::cause_category, v.sort_order
from (values
  ('Service overdue',      'equipment', 1),
  ('Service date unknown', 'standards', 2),
  ('Other',                'other',     99)
) as v(label, category, sort_order)
join check_items c on c.code = 'last_service'
on conflict (check_item_id, label) do nothing;
