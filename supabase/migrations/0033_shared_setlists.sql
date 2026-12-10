-- A link is a secret capability; only owners can create or revoke it.
create table public.sm_setlist_shares (
  setlist_id uuid primary key references public.sm_setlists(id) on delete cascade,
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
);
alter table public.sm_setlist_shares enable row level security;
revoke all on public.sm_setlist_shares from public, anon, authenticated;

create function public.sm_setlist_share_create(list_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare share_token text;
begin
  if auth.uid() is null or not exists (
    select 1 from public.sm_setlists where id = list_id and user_id = auth.uid()
  ) then raise exception 'Setlist not found'; end if;
  insert into public.sm_setlist_shares (setlist_id) values (list_id)
  on conflict (setlist_id) do update set setlist_id = excluded.setlist_id
  returning token into share_token;
  return share_token;
end;
$$;

create function public.sm_setlist_share_revoke(list_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.sm_setlists where id = list_id and user_id = auth.uid()
  ) then raise exception 'Setlist not found'; end if;
  delete from public.sm_setlist_shares where setlist_id = list_id;
end;
$$;

create function public.sm_shared_setlist(share_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select jsonb_build_object(
    'name', s.name, 'archived', s.archived_at is not null,
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'title', coalesce(p.title, e.placeholder), 'comment', e.comment
      ) order by e.position, e.id)
      from public.sm_setlist_pieces e
      left join public.sm_pieces p on p.id = e.piece_id and p.user_id = s.user_id
      where e.setlist_id = s.id
    ), '[]'::jsonb)
  ) into result
  from public.sm_setlist_shares sh join public.sm_setlists s on s.id = sh.setlist_id
  where sh.token = share_token;
  if result is null then raise exception 'This share link is invalid or has been revoked'; end if;
  return result;
end;
$$;

-- Lock the share for each edit, so revocation waits for an in-flight edit and
-- no later edit can succeed after revocation completes.
create function public.sm_shared_setlist_edit(
  share_token text, action text, entry_id uuid default null,
  other_id uuid default null, value text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  list_id uuid;
  first_position integer;
  second_position integer;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select sh.setlist_id into list_id from public.sm_setlist_shares sh
  join public.sm_setlists s on s.id = sh.setlist_id
  where sh.token = share_token and s.archived_at is null for update of sh;
  if list_id is null then raise exception 'This share link is invalid, revoked, or the setlist is archived'; end if;
  if action = 'comment' then
    update public.sm_setlist_pieces set comment = nullif(trim(value), '')
    where id = entry_id and setlist_id = list_id;
    if not found then raise exception 'Setlist entry not found'; end if;
  elsif action = 'placeholder' then
    if value is null or length(trim(value)) = 0 then raise exception 'Placeholder is required'; end if;
    insert into public.sm_setlist_pieces (setlist_id, placeholder, position)
    select list_id, trim(value), coalesce(max(position), -1) + 1
    from public.sm_setlist_pieces where setlist_id = list_id;
  elsif action = 'swap' then
    if entry_id is null or other_id is null or entry_id = other_id then raise exception 'Entries must be different'; end if;
    select position into first_position from public.sm_setlist_pieces where id = entry_id and setlist_id = list_id for update;
    if not found then raise exception 'Setlist entry not found'; end if;
    select position into second_position from public.sm_setlist_pieces where id = other_id and setlist_id = list_id for update;
    if not found then raise exception 'Setlist entry not found'; end if;
    update public.sm_setlist_pieces set position = case when id = entry_id then second_position else first_position end
    where setlist_id = list_id and id in (entry_id, other_id);
  else
    raise exception 'Unsupported action';
  end if;
end;
$$;

revoke all on function public.sm_setlist_share_create(uuid) from public, anon;
revoke all on function public.sm_setlist_share_revoke(uuid) from public, anon;
revoke all on function public.sm_shared_setlist(text) from public, anon;
revoke all on function public.sm_shared_setlist_edit(text, text, uuid, uuid, text) from public, anon;
grant execute on function public.sm_setlist_share_create(uuid) to authenticated;
grant execute on function public.sm_setlist_share_revoke(uuid) to authenticated;
grant execute on function public.sm_shared_setlist(text) to authenticated;
grant execute on function public.sm_shared_setlist_edit(text, text, uuid, uuid, text) to authenticated;
