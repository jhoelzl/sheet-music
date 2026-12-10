-- Every edit made through a share link is recorded with a snapshot of the list
-- from before the change, so any change (and everything after it) can be rolled back.
create table public.sm_setlist_history (
  id bigint generated always as identity primary key,
  setlist_id uuid not null references public.sm_setlists(id) on delete cascade,
  created_at timestamptz not null default now(),
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  snapshot_before jsonb not null
);
create index sm_setlist_history_list_idx on public.sm_setlist_history (setlist_id, id desc);
alter table public.sm_setlist_history enable row level security;

create function public.sm_setlist_snapshot(list_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'piece_id', e.piece_id, 'score_id', e.score_id,
    'placeholder', e.placeholder, 'comment', e.comment, 'position', e.position
  ) order by e.position, e.id), '[]'::jsonb)
  from public.sm_setlist_pieces e where e.setlist_id = list_id;
$$;
revoke all on function public.sm_setlist_snapshot(uuid) from public;

create function public.sm_setlist_entry_title(entry uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(p.title, e.placeholder)
  from public.sm_setlist_pieces e left join public.sm_pieces p on p.id = e.piece_id
  where e.id = entry;
$$;
revoke all on function public.sm_setlist_entry_title(uuid) from public;

create or replace function public.sm_shared_setlist_edit(
  share_token text, action text, entry_id uuid default null,
  other_id uuid default null, value text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  list_id uuid;
  first_position integer;
  second_position integer;
  before_snapshot jsonb;
  detail jsonb;
begin
  select sh.setlist_id into list_id from public.sm_setlist_shares sh
  join public.sm_setlists s on s.id = sh.setlist_id
  where sh.token = share_token and s.archived_at is null for update of sh;
  if list_id is null then raise exception 'This share link is invalid, revoked, or the setlist is archived'; end if;
  before_snapshot := public.sm_setlist_snapshot(list_id);
  if action = 'comment' then
    detail := jsonb_build_object(
      'title', public.sm_setlist_entry_title(entry_id),
      'from', (select comment from public.sm_setlist_pieces where id = entry_id and setlist_id = list_id),
      'to', nullif(trim(value), ''));
    update public.sm_setlist_pieces set comment = nullif(trim(value), '')
    where id = entry_id and setlist_id = list_id;
    if not found then raise exception 'Setlist entry not found'; end if;
  elsif action = 'placeholder' then
    if value is null or length(trim(value)) = 0 then raise exception 'Placeholder is required'; end if;
    detail := jsonb_build_object('title', trim(value));
    insert into public.sm_setlist_pieces (setlist_id, placeholder, position)
    select list_id, trim(value), coalesce(max(position), -1) + 1
    from public.sm_setlist_pieces where setlist_id = list_id;
  elsif action = 'swap' then
    if entry_id is null or other_id is null or entry_id = other_id then raise exception 'Entries must be different'; end if;
    select position into first_position from public.sm_setlist_pieces where id = entry_id and setlist_id = list_id for update;
    if not found then raise exception 'Setlist entry not found'; end if;
    select position into second_position from public.sm_setlist_pieces where id = other_id and setlist_id = list_id for update;
    if not found then raise exception 'Setlist entry not found'; end if;
    detail := jsonb_build_object('title', public.sm_setlist_entry_title(entry_id),
      'other', public.sm_setlist_entry_title(other_id), 'from', first_position + 1, 'to', second_position + 1);
    update public.sm_setlist_pieces set position = case when id = entry_id then second_position else first_position end
    where setlist_id = list_id and id in (entry_id, other_id);
  else
    raise exception 'Unsupported action';
  end if;
  insert into public.sm_setlist_history (setlist_id, action, detail, snapshot_before)
  values (list_id, action, detail, before_snapshot);
  delete from public.sm_setlist_history h where h.setlist_id = list_id
    and h.id not in (select id from public.sm_setlist_history where setlist_id = list_id order by id desc limit 200);
end;
$$;

create function public.sm_shared_setlist_history(share_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare list_id uuid;
begin
  select sh.setlist_id into list_id from public.sm_setlist_shares sh where sh.token = share_token;
  if list_id is null then raise exception 'This share link is invalid or has been revoked'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', h.id, 'created_at', h.created_at, 'action', h.action, 'detail', h.detail)
      order by h.id desc)
    from (select * from public.sm_setlist_history where setlist_id = list_id order by id desc limit 100) h
  ), '[]'::jsonb);
end;
$$;

-- Restores the list to how it was just before the given change, which also undoes later changes.
create function public.sm_shared_setlist_restore(share_token text, history_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  list_id uuid;
  target jsonb;
  before_snapshot jsonb;
  target_time timestamptz;
begin
  select sh.setlist_id into list_id from public.sm_setlist_shares sh
  join public.sm_setlists s on s.id = sh.setlist_id
  where sh.token = share_token and s.archived_at is null for update of sh;
  if list_id is null then raise exception 'This share link is invalid, revoked, or the setlist is archived'; end if;
  select h.snapshot_before, h.created_at into target, target_time
  from public.sm_setlist_history h where h.id = history_id and h.setlist_id = list_id;
  if target is null then raise exception 'History entry not found'; end if;
  before_snapshot := public.sm_setlist_snapshot(list_id);
  insert into public.sm_setlist_history (setlist_id, action, detail, snapshot_before)
  values (list_id, 'restore', jsonb_build_object('to', target_time), before_snapshot);

  delete from public.sm_setlist_pieces e where e.setlist_id = list_id
    and e.id not in (select (item->>'id')::uuid from jsonb_array_elements(target) item);
  update public.sm_setlist_pieces e set
    comment = item->>'comment', position = (item->>'position')::integer
  from jsonb_array_elements(target) item
  where e.setlist_id = list_id and e.id = (item->>'id')::uuid;
  -- Re-create removed entries, skipping tunes that left the owner's library meanwhile.
  insert into public.sm_setlist_pieces (id, setlist_id, piece_id, score_id, placeholder, comment, position)
  select (item->>'id')::uuid, list_id, (item->>'piece_id')::uuid,
    (select sc.id from public.sm_piece_scores sc where sc.id = (item->>'score_id')::uuid and sc.piece_id = (item->>'piece_id')::uuid),
    item->>'placeholder', item->>'comment', (item->>'position')::integer
  from jsonb_array_elements(target) item
  where not exists (select 1 from public.sm_setlist_pieces e where e.id = (item->>'id')::uuid)
    and (item->>'piece_id' is null or exists (select 1 from public.sm_pieces p where p.id = (item->>'piece_id')::uuid));
end;
$$;

grant execute on function public.sm_shared_setlist_edit(text, text, uuid, uuid, text) to anon;
grant execute on function public.sm_shared_setlist_history(text) to anon;
grant execute on function public.sm_shared_setlist_restore(text, bigint) to anon;
