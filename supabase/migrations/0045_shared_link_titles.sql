-- Titles are explicitly shared along with each tune's URL, not other link metadata.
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
            'url', link.value->>'url',
            'title', link.value->>'title'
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

-- Update just one link on the current row, so a delayed lookup cannot overwrite
-- a manual title or unrelated link edits.
create function public.sm_set_piece_link_title(piece_id uuid, link_url text, link_title text, only_if_missing boolean default false)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare changed integer;
begin
  update public.sm_pieces p
  set links = (
    select jsonb_agg(
      case when item.value->>'url' = link_url
        and (not only_if_missing or nullif(btrim(item.value->>'title'), '') is null)
      then item.value || jsonb_build_object('title', nullif(btrim(link_title), ''))
      else item.value end order by item.ordinality)
    from jsonb_array_elements(p.links) with ordinality item(value, ordinality)
  )
  where p.id = piece_id and p.user_id = auth.uid()
    and exists (
      select 1 from jsonb_array_elements(p.links) item
      where item->>'url' = link_url
        and (not only_if_missing or nullif(btrim(item->>'title'), '') is null)
    );
  get diagnostics changed = row_count;
  return changed > 0;
end;
$$;
revoke all on function public.sm_set_piece_link_title(uuid, text, text, boolean) from public, anon;
grant execute on function public.sm_set_piece_link_title(uuid, text, text, boolean) to authenticated;
