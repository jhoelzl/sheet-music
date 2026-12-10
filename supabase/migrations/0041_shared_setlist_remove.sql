-- Entries can be removed through a share link; the history snapshot lets a rollback bring them back.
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
  ids uuid[];
  from_index integer;
  to_index integer;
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
  elsif action = 'rename' then
    if value is null or length(trim(value)) = 0 then raise exception 'Placeholder is required'; end if;
    detail := jsonb_build_object('from', (select placeholder from public.sm_setlist_pieces
      where id = entry_id and setlist_id = list_id and piece_id is null), 'to', trim(value));
    update public.sm_setlist_pieces set placeholder = trim(value)
    where id = entry_id and setlist_id = list_id and piece_id is null;
    if not found then raise exception 'Placeholder not found'; end if;
  elsif action = 'remove' then
    detail := jsonb_build_object('title', public.sm_setlist_entry_title(entry_id),
      'position', (select position + 1 from public.sm_setlist_pieces where id = entry_id and setlist_id = list_id));
    delete from public.sm_setlist_pieces where id = entry_id and setlist_id = list_id;
    if not found then raise exception 'Setlist entry not found'; end if;
  elsif action = 'move' then
    to_index := value::integer;
    select array_agg(e.id order by e.position, e.id) into ids from public.sm_setlist_pieces e where e.setlist_id = list_id;
    from_index := array_position(ids, entry_id);
    if from_index is null then raise exception 'Setlist entry not found'; end if;
    if to_index is null or to_index < 0 or to_index >= array_length(ids, 1) then raise exception 'Invalid position'; end if;
    detail := jsonb_build_object('title', public.sm_setlist_entry_title(entry_id), 'from', from_index, 'to', to_index + 1);
    ids := array_remove(ids, entry_id);
    ids := ids[1:to_index] || entry_id || ids[to_index + 1:];
    update public.sm_setlist_pieces e set position = o.ord - 1
    from unnest(ids) with ordinality as o(id, ord)
    where e.setlist_id = list_id and e.id = o.id;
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

grant execute on function public.sm_shared_setlist_edit(text, text, uuid, uuid, text) to anon;
