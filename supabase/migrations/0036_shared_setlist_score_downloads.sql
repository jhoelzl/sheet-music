create or replace function public.sm_shared_setlist(share_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  select jsonb_build_object(
    'name', s.name, 'archived', s.archived_at is not null,
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'title', coalesce(p.title, e.placeholder), 'comment', e.comment,
        'musical_key', score.musical_key, 'score_path', score.pdf_path
      ) order by e.position, e.id)
      from public.sm_setlist_pieces e
      left join public.sm_pieces p on p.id = e.piece_id and p.user_id = s.user_id
      left join lateral (
        select sc.musical_key, sc.pdf_path from public.sm_piece_scores sc
        where sc.piece_id = p.id and sc.user_id = s.user_id
        order by (sc.id = e.score_id) desc nulls last, sc.position, sc.id
        limit 1
      ) score on true
      where e.setlist_id = s.id
    ), '[]'::jsonb)
  ) into result
  from public.sm_setlist_shares sh join public.sm_setlists s on s.id = sh.setlist_id
  where sh.token = share_token;
  if result is null then raise exception 'This share link is invalid or has been revoked'; end if;
  return result;
end;
$$;

create function public.sm_shared_score_access(share_token text, object_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.sm_setlist_shares sh
    join public.sm_setlists s on s.id = sh.setlist_id
    join public.sm_setlist_pieces e on e.setlist_id = s.id
    join public.sm_pieces p on p.id = e.piece_id and p.user_id = s.user_id
    join lateral (
      select sc.pdf_path from public.sm_piece_scores sc
      where sc.piece_id = p.id and sc.user_id = s.user_id
      order by (sc.id = e.score_id) desc nulls last, sc.position, sc.id
      limit 1
    ) score on true
    where sh.token = share_token and score.pdf_path = object_path
  );
$$;

revoke all on function public.sm_shared_score_access(text, text) from public;
grant execute on function public.sm_shared_score_access(text, text) to anon, authenticated;

create policy "shared setlist score downloads" on storage.objects for select to anon, authenticated
using (
  bucket_id = 'sheet-music'
  and storage.allow_only_operation('object.get_authenticated')
  and public.sm_shared_score_access(
    (nullif(current_setting('request.headers', true), '')::jsonb)->>'x-sm-share-token',
    name
  )
);
