begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

insert into auth.users (id, aud, role, email)
values ('00000000-0000-0000-0000-000000000021', 'authenticated', 'authenticated', 'keys@example.test');
insert into public.sm_composers (id, user_id, name)
values ('10000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'Composer');
insert into public.sm_pieces (id, user_id, composer_id, title) values
  ('20000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', '10000000-0000-0000-0000-000000000021', 'Tune'),
  ('20000000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-000000000021', '10000000-0000-0000-0000-000000000021', 'No score');
insert into public.sm_piece_scores (id, piece_id, user_id, pdf_path, musical_key, instrument, position) values
  ('30000000-0000-0000-0000-000000000022', '20000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'private/second.pdf', 'G major', 'piano', 1),
  ('30000000-0000-0000-0000-000000000021', '20000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'private/first.pdf', 'Bb major', 'piano', 0),
  ('30000000-0000-0000-0000-000000000023', '20000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'private/keyless.pdf', null, 'piano', 2);
insert into public.sm_setlists (id, user_id, name)
values ('50000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'Gig');
insert into public.sm_setlist_pieces (id, setlist_id, piece_id, score_id, position) values
  ('60000000-0000-0000-0000-000000000021', '50000000-0000-0000-0000-000000000021', '20000000-0000-0000-0000-000000000021', '30000000-0000-0000-0000-000000000022', 0),
  ('60000000-0000-0000-0000-000000000022', '50000000-0000-0000-0000-000000000021', '20000000-0000-0000-0000-000000000022', null, 2);
insert into public.sm_setlist_pieces (id, setlist_id, placeholder, position)
values ('60000000-0000-0000-0000-000000000023', '50000000-0000-0000-0000-000000000021', 'Break', 1);
insert into public.sm_setlist_shares (setlist_id, token)
values ('50000000-0000-0000-0000-000000000021', 'keys-test-secret');

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select is(public.sm_shared_setlist('keys-test-secret')->'entries'->0->>'musical_key', 'G major', 'guest sees explicitly selected score key');
select ok(not ((public.sm_shared_setlist('keys-test-secret')->'entries'->0) ?| array['pdf_path', 'score_id', 'instrument']), 'score file and other score details remain private');
select is(public.sm_shared_setlist('keys-test-secret')->'entries'->1->>'musical_key', null::text, 'placeholder has no key');
select is(public.sm_shared_setlist('keys-test-secret')->'entries'->2->>'musical_key', null::text, 'tune without scores has no key');
select throws_ok($$select public.sm_shared_setlist('wrong-token')$$, 'P0001', 'This share link is invalid or has been revoked', 'invalid link cannot read keys');
reset role;
update public.sm_setlist_pieces set score_id = null where id = '60000000-0000-0000-0000-000000000021';
set local role anon;
select is(public.sm_shared_setlist('keys-test-secret')->'entries'->0->>'musical_key', 'Bb major', 'no selection uses first score key');
reset role;
update public.sm_setlist_pieces set score_id = '30000000-0000-0000-0000-000000000023' where id = '60000000-0000-0000-0000-000000000021';
set local role anon;
select is(public.sm_shared_setlist('keys-test-secret')->'entries'->0->>'musical_key', null::text, 'selected score without key does not use another score key');
reset role;
update public.sm_setlist_pieces set score_id = null where id = '60000000-0000-0000-0000-000000000021';
update public.sm_piece_scores set position = 0 where id = '30000000-0000-0000-0000-000000000022';
set local role anon;
select is(public.sm_shared_setlist('keys-test-secret')->'entries'->0->>'musical_key', 'Bb major', 'equal positions use score id as tie breaker');

select * from finish();
rollback;
