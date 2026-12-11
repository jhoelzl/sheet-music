-- Share the names of the composers of each tune, but not their private records.
create or replace function public.sm_shared_setlist(share_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  select jsonb_build_object(
    'name', s.name, 'archived', s.archived_at is not null,
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'title', coalesce(p.title, e.placeholder), 'comment', e.comment, 'is_placeholder', e.piece_id is null,
        'musical_key', score.musical_key, 'score_path', score.pdf_path,
        'composers', coalesce((
          select jsonb_agg(c.name order by pc.position, pc.composer_id)
          from public.sm_piece_composers pc
          join public.sm_composers c on c.id = pc.composer_id and c.user_id = s.user_id
          where pc.piece_id = p.id
        ), (
          select jsonb_build_array(c.name) from public.sm_composers c
          where c.id = p.composer_id and c.user_id = s.user_id
        ), '[]'::jsonb),
        'links', coalesce((
          select jsonb_agg(jsonb_build_object(
            'type', case when link.value->>'type' in ('youtube', 'spotify', 'instagram', 'other')
              then link.value->>'type' else 'other' end,
            'url', link.value->>'url'
          ) order by link.ordinality)
          from jsonb_array_elements(p.links) with ordinality as link(value, ordinality)
        ), '[]'::jsonb)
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
