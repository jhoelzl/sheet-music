begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(15);

insert into auth.users (id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000061', 'authenticated', 'authenticated', 'shared-links@example.test');
insert into public.sm_composers (id, user_id, name) values
  ('10000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-000000000061', 'Composer');
insert into public.sm_pieces (id, user_id, composer_id, title, links) values
  ('20000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-000000000061',
   '10000000-0000-0000-0000-000000000061', 'Shared tune',
   '[{"type":"youtube","url":"https://youtube.com/watch?v=abcdefghijk","title":"Live version","added_at":"2026-01-01"},{"type":"spotify","url":"https://open.spotify.com/track/1"},{"type":"unknown","url":"https://example.com/song"}]'),
  ('20000000-0000-0000-0000-000000000062', '00000000-0000-0000-0000-000000000061',
   '10000000-0000-0000-0000-000000000061', 'Private tune',
   '[{"type":"other","url":"https://private.example.com"}]'),
  ('20000000-0000-0000-0000-000000000063', '00000000-0000-0000-0000-000000000061',
   '10000000-0000-0000-0000-000000000061', 'No links', '[]');
insert into public.sm_setlists (id, user_id, name) values
  ('50000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-000000000061', 'Gig');
insert into public.sm_setlist_pieces (id, setlist_id, piece_id, position) values
  ('60000000-0000-0000-0000-000000000061', '50000000-0000-0000-0000-000000000061', '20000000-0000-0000-0000-000000000061', 0),
  ('60000000-0000-0000-0000-000000000063', '50000000-0000-0000-0000-000000000061', '20000000-0000-0000-0000-000000000063', 2);
insert into public.sm_setlist_pieces (id, setlist_id, placeholder, position) values
  ('60000000-0000-0000-0000-000000000062', '50000000-0000-0000-0000-000000000061', 'Break', 1);
insert into public.sm_setlist_shares (setlist_id, token) values
  ('50000000-0000-0000-0000-000000000061', 'tune-links-secret');

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select is(jsonb_array_length(public.sm_shared_setlist('tune-links-secret')->'entries'->0->'links'), 3, 'all links on the shared tune are returned');
select is(public.sm_shared_setlist('tune-links-secret')->'entries'->0->'links'->0->>'type', 'youtube', 'link order and type are preserved');
select is(public.sm_shared_setlist('tune-links-secret')->'entries'->0->'links'->1->>'url', 'https://open.spotify.com/track/1', 'Spotify URL is returned');
select is(public.sm_shared_setlist('tune-links-secret')->'entries'->0->'links'->0->>'title', 'Live version', 'saved title is shared');
select is(public.sm_shared_setlist('tune-links-secret')->'entries'->0->'links'->1->>'title', null, 'old links without titles remain readable');
select is(public.sm_shared_setlist('tune-links-secret')->'entries'->0->'links'->2->>'type', 'other', 'unknown link types use the generic type');
select ok(not ((public.sm_shared_setlist('tune-links-secret')->'entries'->0->'links'->0) ? 'added_at'), 'link metadata is not exposed');
select is(public.sm_shared_setlist('tune-links-secret')->'entries'->1->'links', '[]'::jsonb, 'placeholder has no links');
select is(public.sm_shared_setlist('tune-links-secret')->'entries'->2->'links', '[]'::jsonb, 'tune without links has an empty list');
select throws_ok($$select public.sm_shared_setlist('wrong-token')$$, 'P0001', 'This share link is invalid or has been revoked', 'invalid link cannot read tune links');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000061', true);
select ok(public.sm_set_piece_link_title('20000000-0000-0000-0000-000000000061', 'https://open.spotify.com/track/1', 'Recording', true), 'owner can save a discovered title');
select ok(not public.sm_set_piece_link_title('20000000-0000-0000-0000-000000000061', 'https://youtube.com/watch?v=abcdefghijk', 'Late lookup', true), 'lookup does not replace an existing title');
select ok(public.sm_set_piece_link_title('20000000-0000-0000-0000-000000000061', 'https://youtube.com/watch?v=abcdefghijk', 'My title', false), 'owner can override a title');
select is(public.sm_shared_setlist('tune-links-secret')->'entries'->0->'links'->0->>'title', 'My title', 'shared title reflects manual edit');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000099', true);
select ok(not public.sm_set_piece_link_title('20000000-0000-0000-0000-000000000061', 'https://youtube.com/watch?v=abcdefghijk', 'Unauthorized', false), 'another user cannot change a title');
select * from finish();
rollback;
