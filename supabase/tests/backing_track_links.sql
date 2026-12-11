begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);

insert into auth.users (id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000071', 'authenticated', 'authenticated', 'backing-links@example.test');
insert into public.sm_composers (id, user_id, name) values
  ('10000000-0000-0000-0000-000000000071', '00000000-0000-0000-0000-000000000071', 'Composer');
insert into public.sm_pieces (id, user_id, composer_id, title, links) values
  ('20000000-0000-0000-0000-000000000071', '00000000-0000-0000-0000-000000000071',
   '10000000-0000-0000-0000-000000000071', 'Tune',
   '[{"type":"youtube","url":"https://youtu.be/one","title":"Version"},{"type":"spotify","url":"https://open.spotify.com/track/1","added_at":"private"}]');
insert into public.sm_setlists (id, user_id, name) values
  ('50000000-0000-0000-0000-000000000071', '00000000-0000-0000-0000-000000000071', 'Gig');
insert into public.sm_setlist_pieces (id, setlist_id, piece_id, position) values
  ('60000000-0000-0000-0000-000000000071', '50000000-0000-0000-0000-000000000071', '20000000-0000-0000-0000-000000000071', 0);
insert into public.sm_setlist_shares (setlist_id, token) values
  ('50000000-0000-0000-0000-000000000071', 'backing-links-secret');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000071', true);
select ok(public.sm_set_piece_link_kind('20000000-0000-0000-0000-000000000071', 'https://youtu.be/one', 'backing'), 'owner can mark a link as backing');
select is((select links->0->>'title' from public.sm_pieces where id = '20000000-0000-0000-0000-000000000071'), 'Version', 'category update preserves title');
select is((select links->1->>'url' from public.sm_pieces where id = '20000000-0000-0000-0000-000000000071'), 'https://open.spotify.com/track/1', 'category update preserves other links');
select ok(public.sm_set_piece_link_title('20000000-0000-0000-0000-000000000071', 'https://youtu.be/one', 'New title', false), 'owner can edit title after category');
select is((select links->0->>'kind' from public.sm_pieces where id = '20000000-0000-0000-0000-000000000071'), 'backing', 'title edit preserves category');
select throws_ok($$select public.sm_set_piece_link_kind('20000000-0000-0000-0000-000000000071', 'https://youtu.be/one', 'invalid')$$, 'P0001', 'Invalid link category', 'invalid categories are rejected');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000099', true);
select ok(not public.sm_set_piece_link_kind('20000000-0000-0000-0000-000000000071', 'https://youtu.be/one', 'recording'), 'other users cannot change category');
reset role;
set local role anon;
select is(public.sm_shared_setlist('backing-links-secret')->'entries'->0->'links'->0->>'kind', 'backing', 'category appears in shared setlist');
select is(public.sm_shared_setlist('backing-links-secret')->'entries'->0->'links'->1->>'kind', null, 'existing links have no override');
select ok(not ((public.sm_shared_setlist('backing-links-secret')->'entries'->0->'links'->1) ? 'added_at'), 'private link metadata remains hidden');
select * from finish();
rollback;
