-- Preserve the list's settings alongside entry snapshots. Older history entries
-- have no settings snapshot and continue to restore entries only.
alter table public.sm_setlist_history add column metadata_before jsonb;

create function public.sm_setlist_history_metadata() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.metadata_before is null then
    select jsonb_build_object('name', s.name, 'event_date', s.event_date,
      'event_time', s.event_time, 'archived_at', s.archived_at)
    into new.metadata_before from public.sm_setlists s where s.id = new.setlist_id;
  end if;
  return new;
end;
$$;
create trigger sm_setlist_history_metadata before insert on public.sm_setlist_history
for each row execute function public.sm_setlist_history_metadata();

create function public.sm_setlist_history_prune() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.sm_setlist_history h where h.setlist_id = new.setlist_id
    and h.id not in (select id from public.sm_setlist_history where setlist_id = new.setlist_id order by id desc limit 200);
  return null;
end;
$$;
create trigger sm_setlist_history_prune after insert on public.sm_setlist_history
for each row execute function public.sm_setlist_history_prune();

create function public.sm_lock_setlist_for_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.sm_setlists where id = coalesce(new.setlist_id, old.setlist_id) for update;
  return coalesce(new, old);
end;
$$;
create trigger sm_lock_setlist_for_history before insert or update or delete on public.sm_setlist_pieces
for each row execute function public.sm_lock_setlist_for_history();

-- Transition tables let one reorder or bulk insert be recorded as one change.
create function public.sm_record_setlist_entries() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_data jsonb := '[]'::jsonb;
  new_data jsonb := '[]'::jsonb;
  list_id uuid;
  before_snapshot jsonb;
  old_entry public.sm_setlist_pieces;
  new_entry public.sm_setlist_pieces;
  change_action text;
  change_detail jsonb;
  title text;
begin
  if current_setting('sm.suppress_setlist_history', true) = 'on' then return null; end if;
  if tg_op <> 'INSERT' then
    select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) into old_data from old_entries o;
  end if;
  if tg_op <> 'DELETE' then
    select coalesce(jsonb_agg(to_jsonb(n)), '[]'::jsonb) into new_data from new_entries n;
  end if;
  for list_id in
    select distinct (item->>'setlist_id')::uuid from jsonb_array_elements(old_data || new_data) item
    order by 1
  loop
    -- Cascading deletion of a setlist should not recreate its history.
    if not exists (select 1 from public.sm_setlists s where s.id = list_id) then continue; end if;
    if tg_op = 'UPDATE' and not exists (
      select 1 from jsonb_populate_recordset(null::public.sm_setlist_pieces, old_data) o
      full join jsonb_populate_recordset(null::public.sm_setlist_pieces, new_data) n on n.id = o.id
      where (o.setlist_id = list_id or n.setlist_id = list_id) and to_jsonb(o) is distinct from to_jsonb(n)
    ) then continue; end if;

    select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'piece_id', e.piece_id, 'score_id', e.score_id,
      'placeholder', e.placeholder, 'comment', e.comment, 'position', e.position
    ) order by e.position, e.id), '[]'::jsonb) into before_snapshot
    from (
      select e.* from public.sm_setlist_pieces e where e.setlist_id = list_id
        and not exists (select 1 from jsonb_array_elements(new_data) n where (n->>'id')::uuid = e.id)
      union all
      select o.* from jsonb_populate_recordset(null::public.sm_setlist_pieces, old_data) o where o.setlist_id = list_id
    ) e;

    select * into old_entry from jsonb_populate_recordset(null::public.sm_setlist_pieces, old_data)
      where setlist_id = list_id order by position, id limit 1;
    select * into new_entry from jsonb_populate_recordset(null::public.sm_setlist_pieces, new_data)
      where setlist_id = list_id order by position, id limit 1;
    select coalesce(p.title, old_entry.placeholder, new_entry.placeholder, 'Unavailable tune')
      into title from (select 1) x left join public.sm_pieces p on p.id = coalesce(old_entry.piece_id, new_entry.piece_id);
    change_action := 'entries';
    change_detail := '{}'::jsonb;
    if tg_op = 'INSERT' and (select count(*) from jsonb_array_elements(new_data) n where (n->>'setlist_id')::uuid = list_id) = 1 then
      change_action := case when new_entry.piece_id is null then 'placeholder' else 'add' end;
      change_detail := jsonb_build_object('title', title);
    elsif tg_op = 'DELETE' and (select count(*) from jsonb_array_elements(old_data) o where (o->>'setlist_id')::uuid = list_id) = 1 then
      change_action := 'remove';
      change_detail := jsonb_build_object('title', title, 'position', old_entry.position + 1);
    elsif tg_op = 'UPDATE' and
      (select count(*) from jsonb_array_elements(old_data) o where (o->>'setlist_id')::uuid = list_id) = 1 then
      if old_entry.comment is distinct from new_entry.comment then
        change_action := 'comment';
        change_detail := jsonb_build_object('title', title, 'from', old_entry.comment, 'to', new_entry.comment);
      elsif old_entry.placeholder is distinct from new_entry.placeholder then
        change_action := 'rename';
        change_detail := jsonb_build_object('from', old_entry.placeholder, 'to', new_entry.placeholder);
      elsif old_entry.score_id is distinct from new_entry.score_id then
        change_action := 'score';
        change_detail := jsonb_build_object('title', title,
          'from', case when old_entry.score_id is null then 'Default score' else coalesce(
            (select concat_ws(' · ', nullif(array_to_string(sc.tags, ', '), ''), sc.musical_key)
             from public.sm_piece_scores sc where sc.id = old_entry.score_id), 'Unavailable score') end,
          'to', case when new_entry.score_id is null then 'Default score' else coalesce(
            (select concat_ws(' · ', nullif(array_to_string(sc.tags, ', '), ''), sc.musical_key)
             from public.sm_piece_scores sc where sc.id = new_entry.score_id), 'Unavailable score') end);
      elsif old_entry.position is distinct from new_entry.position then
        change_action := 'move';
        change_detail := jsonb_build_object('title', title, 'from', old_entry.position + 1, 'to', new_entry.position + 1);
      end if;
    elsif tg_op = 'UPDATE' then
      change_action := 'reorder';
      change_detail := jsonb_build_object(
        'from', (select string_agg(coalesce(p.title, item->>'placeholder', 'Unavailable tune'), ' > '
                   order by (item->>'position')::integer, item->>'id')
                 from jsonb_array_elements(before_snapshot) item
                 left join public.sm_pieces p on p.id = (item->>'piece_id')::uuid),
        'to', (select string_agg(coalesce(p.title, e.placeholder, 'Unavailable tune'), ' > ' order by e.position, e.id)
               from public.sm_setlist_pieces e left join public.sm_pieces p on p.id = e.piece_id
               where e.setlist_id = list_id));
    elsif tg_op = 'INSERT' then
      change_action := 'bulk_add';
    elsif tg_op = 'DELETE' then
      change_action := 'bulk_remove';
    end if;
    insert into public.sm_setlist_history (setlist_id, action, detail, snapshot_before)
    values (list_id, change_action, change_detail, before_snapshot);
  end loop;
  return null;
end;
$$;
create trigger sm_history_entries_insert after insert on public.sm_setlist_pieces
referencing new table as new_entries for each statement execute function public.sm_record_setlist_entries();
create trigger sm_history_entries_update after update on public.sm_setlist_pieces
referencing old table as old_entries new table as new_entries for each statement execute function public.sm_record_setlist_entries();
create trigger sm_history_entries_delete after delete on public.sm_setlist_pieces
referencing old table as old_entries for each statement execute function public.sm_record_setlist_entries();

create function public.sm_record_setlist_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
declare change_action text; change_detail jsonb;
begin
  if current_setting('sm.suppress_setlist_history', true) = 'on' then return null; end if;
  if (old.name, old.event_date, old.event_time, old.archived_at)
    is not distinct from (new.name, new.event_date, new.event_time, new.archived_at) then return null; end if;
  if old.name is distinct from new.name then
    change_action := 'setlist_rename';
    change_detail := jsonb_build_object('from', old.name, 'to', new.name);
  elsif old.archived_at is distinct from new.archived_at then
    change_action := case when new.archived_at is null then 'unarchive' else 'archive' end;
    change_detail := '{}'::jsonb;
  else
    change_action := 'schedule';
    change_detail := jsonb_build_object('from', concat_ws(' ', old.event_date, old.event_time),
      'to', concat_ws(' ', new.event_date, new.event_time));
  end if;
  insert into public.sm_setlist_history (setlist_id, action, detail, snapshot_before, metadata_before)
  values (new.id, change_action, change_detail, public.sm_setlist_snapshot(new.id),
    jsonb_build_object('name', old.name, 'event_date', old.event_date, 'event_time', old.event_time, 'archived_at', old.archived_at));
  return null;
end;
$$;
create trigger sm_history_setlist_settings after update on public.sm_setlists
for each row execute function public.sm_record_setlist_settings();

-- The existing shared edit routine already records one descriptive event.
alter function public.sm_shared_setlist_edit(text, text, uuid, uuid, text) rename to sm_shared_setlist_edit_recorded;
revoke all on function public.sm_shared_setlist_edit_recorded(text, text, uuid, uuid, text) from public, anon, authenticated;
create function public.sm_shared_setlist_edit(
  share_token text, action text, entry_id uuid default null, other_id uuid default null, value text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare previous text := current_setting('sm.suppress_setlist_history', true);
begin
  perform 1 from public.sm_setlist_shares sh join public.sm_setlists s on s.id = sh.setlist_id
    where sh.token = share_token and s.archived_at is null for update of sh, s;
  if not found then raise exception 'This share link is invalid, revoked, or the setlist is archived'; end if;
  perform set_config('sm.suppress_setlist_history', 'on', true);
  perform public.sm_shared_setlist_edit_recorded(share_token, action, entry_id, other_id, value);
  perform set_config('sm.suppress_setlist_history', coalesce(previous, ''), true);
end;
$$;
revoke all on function public.sm_shared_setlist_edit(text, text, uuid, uuid, text) from public;
grant execute on function public.sm_shared_setlist_edit(text, text, uuid, uuid, text) to anon, authenticated;

create function public.sm_setlist_history_for_owner(list_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.sm_setlists s where s.id = list_id and s.user_id = auth.uid()) then
    raise exception 'Setlist not found';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'created_at', h.created_at,
    'action', h.action, 'detail', h.detail) order by h.id desc)
    from (select * from public.sm_setlist_history where setlist_id = list_id order by id desc limit 200) h), '[]'::jsonb);
end;
$$;
revoke all on function public.sm_setlist_history_for_owner(uuid) from public, anon;
grant execute on function public.sm_setlist_history_for_owner(uuid) to authenticated;

create or replace function public.sm_shared_setlist_history(share_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare list_id uuid;
begin
  select sh.setlist_id into list_id from public.sm_setlist_shares sh where sh.token = share_token;
  if list_id is null then raise exception 'This share link is invalid or has been revoked'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'created_at', h.created_at,
    'action', h.action, 'detail', h.detail) order by h.id desc)
    from (select * from public.sm_setlist_history where setlist_id = list_id order by id desc limit 200) h), '[]'::jsonb);
end;
$$;

create function public.sm_restore_setlist_history(list_id uuid, history_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  target jsonb;
  metadata jsonb;
  target_time timestamptz;
  previous text := current_setting('sm.suppress_setlist_history', true);
begin
  select h.snapshot_before, h.metadata_before, h.created_at into target, metadata, target_time
  from public.sm_setlist_history h where h.id = history_id and h.setlist_id = list_id;
  if target is null then raise exception 'History entry not found'; end if;
  insert into public.sm_setlist_history (setlist_id, action, detail, snapshot_before)
  values (list_id, 'restore', jsonb_build_object('to', target_time), public.sm_setlist_snapshot(list_id));
  perform set_config('sm.suppress_setlist_history', 'on', true);
  delete from public.sm_setlist_pieces e where e.setlist_id = list_id
    and e.id not in (select (item->>'id')::uuid from jsonb_array_elements(target) item);
  update public.sm_setlist_pieces e set
    placeholder = case when e.piece_id is null then item->>'placeholder' else e.placeholder end,
    comment = item->>'comment', position = (item->>'position')::integer,
    score_id = (select sc.id from public.sm_piece_scores sc
      where sc.id = (item->>'score_id')::uuid and sc.piece_id = e.piece_id)
  from jsonb_array_elements(target) item
  where e.setlist_id = list_id and e.id = (item->>'id')::uuid;
  insert into public.sm_setlist_pieces (id, setlist_id, piece_id, score_id, placeholder, comment, position)
  select (item->>'id')::uuid, list_id, (item->>'piece_id')::uuid,
    (select sc.id from public.sm_piece_scores sc where sc.id = (item->>'score_id')::uuid and sc.piece_id = (item->>'piece_id')::uuid),
    item->>'placeholder', item->>'comment', (item->>'position')::integer
  from jsonb_array_elements(target) item
  where not exists (select 1 from public.sm_setlist_pieces e where e.id = (item->>'id')::uuid)
    and (item->>'piece_id' is null or exists (select 1 from public.sm_pieces p where p.id = (item->>'piece_id')::uuid));
  if metadata is not null then
    update public.sm_setlists set name = metadata->>'name', event_date = (metadata->>'event_date')::date,
      event_time = (metadata->>'event_time')::time, archived_at = (metadata->>'archived_at')::timestamptz
    where id = list_id;
  end if;
  perform set_config('sm.suppress_setlist_history', coalesce(previous, ''), true);
end;
$$;
revoke all on function public.sm_restore_setlist_history(uuid, bigint) from public, anon, authenticated;

create or replace function public.sm_shared_setlist_restore(share_token text, history_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare list_id uuid;
begin
  select sh.setlist_id into list_id from public.sm_setlist_shares sh
  join public.sm_setlists s on s.id = sh.setlist_id
  where sh.token = share_token and s.archived_at is null for update of sh, s;
  if list_id is null then raise exception 'This share link is invalid, revoked, or the setlist is archived'; end if;
  perform public.sm_restore_setlist_history(list_id, history_id);
end;
$$;

create function public.sm_setlist_restore_for_owner(list_id uuid, history_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.sm_setlists s where s.id = list_id and s.user_id = auth.uid() for update;
  if not found then raise exception 'Setlist not found'; end if;
  perform public.sm_restore_setlist_history(list_id, history_id);
end;
$$;
revoke all on function public.sm_setlist_restore_for_owner(uuid, bigint) from public, anon;
grant execute on function public.sm_setlist_restore_for_owner(uuid, bigint) to authenticated;
