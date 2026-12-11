begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

insert into auth.users (id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000071', 'authenticated', 'authenticated', 'shared-composers@example.test'),
  ('00000000-0000-0000-0000-000000000072', 'authenticated', 'authenticated', 'other-composers@example.test');
insert into public.sm_composers (id, user_id, name) values
  ('10000000-0000-0000-0000-000000000071', '00000000-0000-0000-0000-000000000071', 'First Composer'),
  ('10000000-0000-0000-0000-000000000072', '00000000-0000-0000-0000-000000000071', 'Second Composer'),
  ('10000000-0000-0000-0000-000000000073', '00000000-0000-0000-0000-000000000072', 'Private Composer');
insert into public.sm_pieces (id, user_id, composer_id, title, links) values
  ('20000000-0000-0000-0000-000000000071', '00000000-0000-0000-0000-000000000071',
   '10000000-0000-0000-0000-000000000071', 'Shared tune', '[{"type":"spotify","url":"https://open.spotify.com/track/1"}]'),
  ('20000000-0000-0000-0000-000000000072', '00000000-0000-0000-0000-000000000071',
   '10000000-0000-0000-0000-000000000071', 'Legacy tune', '[]');
insert into public.sm_piece_composers (piece_id, composer_id, position) values
  ('20000000-0000-0000-0000-000000000071', '10000000-0000-0000-0000-000000000071', 1),
  ('20000000-0000-0000-0000-000000000071', '10000000-0000-0000-0000-000000000072', 0),
  ('20000000-0000-0000-0000-000000000071', '10000000-0000-0000-0000-000000000073', 2);
insert into public.sm_setlists (id, user_id, name) values
  ('50000000-0000-0000-0000-000000000071', '00000000-0000-0000-0000-000000000071', 'Gig');
insert into public.sm_setlist_pieces (id, setlist_id, piece_id, position) values
  ('60000000-0000-0000-0000-000000000071', '50000000-0000-0000-0000-000000000071', '20000000-0000-0000-0000-000000000071', 0),
  ('60000000-0000-0000-0000-000000000072', '50000000-0000-0000-0000-000000000071', '20000000-0000-0000-0000-000000000072', 2);
insert into public.sm_setlist_pieces (id, setlist_id, placeholder, position) values
  ('60000000-0000-0000-0000-000000000073', '50000000-0000-0000-0000-000000000071', 'Break', 1);
insert into public.sm_setlist_shares (setlist_id, token) values
  ('50000000-0000-0000-0000-000000000071', 'composer-secret');

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select is(public.sm_shared_setlist('composer-secret')->'entries'->0->'composers',
  '["Second Composer","First Composer"]'::jsonb, 'owned composer names follow their assigned order');
select is(public.sm_shared_setlist('composer-secret')->'entries'->1->'composers', '[]'::jsonb, 'placeholder has no composers');
select is(public.sm_shared_setlist('composer-secret')->'entries'->2->'composers', '["First Composer"]'::jsonb, 'legacy primary composer is used when no links exist');
select is(public.sm_shared_setlist('composer-secret')->'entries'->0->'links'->0->>'type', 'spotify', 'existing shared tune links remain available');
select ok(not ((public.sm_shared_setlist('composer-secret')->'entries'->0) ?| array['composer_id', 'composer_ids']), 'composer IDs are not exposed');
select ok(not (public.sm_shared_setlist('composer-secret')::text like '%Private Composer%'), 'other users composer names are not exposed');
select throws_ok($$select public.sm_shared_setlist('wrong-token')$$, 'P0001', 'This share link is invalid or has been revoked', 'invalid link cannot read composer names');
reset role;
delete from public.sm_setlist_shares where token = 'composer-secret';
set local role anon;
select throws_ok($$select public.sm_shared_setlist('composer-secret')$$, 'P0001', 'This share link is invalid or has been revoked', 'revoked link cannot read composer names');
select * from finish();
rollback;
