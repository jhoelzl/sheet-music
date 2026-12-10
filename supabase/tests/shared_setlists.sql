begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(23);

insert into auth.users (id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000011', 'authenticated', 'authenticated', 'owner@example.test'),
  ('00000000-0000-0000-0000-000000000012', 'authenticated', 'authenticated', 'friend@example.test');
insert into public.sm_composers (id, user_id, name) values
  ('10000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', 'Composer');
insert into public.sm_pieces (id, user_id, composer_id, title) values
  ('20000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000011', 'Tune');
insert into public.sm_setlists (id, user_id, name) values
  ('50000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', 'Gig'),
  ('50000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000011', 'Private');
insert into public.sm_setlist_pieces (id, setlist_id, piece_id, position, comment) values
  ('60000000-0000-0000-0000-000000000011', '50000000-0000-0000-0000-000000000011', '20000000-0000-0000-0000-000000000011', 0, 'Note');
insert into public.sm_setlist_pieces (id, setlist_id, placeholder, position) values
  ('60000000-0000-0000-0000-000000000012', '50000000-0000-0000-0000-000000000011', 'Break', 1);
insert into public.sm_setlist_shares (setlist_id, token) values
  ('50000000-0000-0000-0000-000000000011', 'test-secret');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000012', true);
select is((select count(*) from public.sm_setlists), 0::bigint, 'friend cannot read owner setlists directly');
select is((select count(*) from public.sm_pieces), 0::bigint, 'friend cannot read owner library directly');
select throws_ok($$select * from public.sm_setlist_shares$$, '42501', null, 'friend cannot enumerate share tokens');
select throws_ok($$select public.sm_setlist_share_create('50000000-0000-0000-0000-000000000012')$$, 'P0001', 'Setlist not found', 'friend cannot share another setlist');
select throws_ok($$select public.sm_setlist_share_revoke('50000000-0000-0000-0000-000000000011')$$, 'P0001', 'Setlist not found', 'friend cannot revoke owner link');
select is(public.sm_shared_setlist('test-secret')->>'name', 'Gig', 'friend can view shared list');
select is(public.sm_shared_setlist('test-secret')->'entries'->0->>'title', 'Tune', 'friend can see tune name');
select ok(not (public.sm_shared_setlist('test-secret')->'entries'->0 ? 'score_id'), 'shared response does not expose scores');
select throws_ok($$select public.sm_shared_setlist('incorrect')$$, 'P0001', 'This share link is invalid or has been revoked', 'invalid link cannot read');
select lives_ok($$select public.sm_shared_setlist_edit('test-secret', 'comment', '60000000-0000-0000-0000-000000000011', null, 'Updated')$$, 'friend can edit comment');
select is(public.sm_shared_setlist('test-secret')->'entries'->0->>'comment', 'Updated', 'comment is saved');
select lives_ok($$select public.sm_shared_setlist_edit('test-secret', 'placeholder', null, null, 'Encore')$$, 'friend can add placeholder');
select lives_ok($$select public.sm_shared_setlist_edit('test-secret', 'swap', '60000000-0000-0000-0000-000000000011', '60000000-0000-0000-0000-000000000012', null)$$, 'friend can reorder entries');
select is(public.sm_shared_setlist('test-secret')->'entries'->0->>'title', 'Break', 'reorder is saved');
select throws_ok($$select public.sm_shared_setlist_edit('test-secret', 'comment', '60000000-0000-0000-0000-000000000099', null, 'x')$$, 'P0001', 'Setlist entry not found', 'cannot edit an unrelated entry');
select throws_ok($$select public.sm_shared_setlist_edit('test-secret', 'delete', null, null, null)$$, 'P0001', 'Unsupported action', 'cannot perform unsupported edits');
select throws_ok($$select public.sm_shared_setlist_edit('incorrect', 'placeholder', null, null, 'x')$$, 'P0001', 'This share link is invalid, revoked, or the setlist is archived', 'invalid link cannot edit');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000011', true);
select lives_ok($$select public.sm_setlist_share_revoke('50000000-0000-0000-0000-000000000011')$$, 'owner can revoke the link');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000012', true);
select throws_ok($$select public.sm_shared_setlist('test-secret')$$, 'P0001', 'This share link is invalid or has been revoked', 'revoked link cannot read');
select throws_ok($$select public.sm_shared_setlist_edit('test-secret', 'placeholder', null, null, 'x')$$, 'P0001', 'This share link is invalid, revoked, or the setlist is archived', 'revoked link cannot edit');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000011', true);
select isnt(public.sm_setlist_share_create('50000000-0000-0000-0000-000000000011'), 'test-secret', 'new share gets a new token');
update public.sm_setlists set archived_at = now() where id = '50000000-0000-0000-0000-000000000011';
select throws_ok($$select public.sm_shared_setlist_edit(public.sm_setlist_share_create('50000000-0000-0000-0000-000000000011'), 'placeholder', null, null, 'x')$$, 'P0001', 'This share link is invalid, revoked, or the setlist is archived', 'archived setlist cannot be edited');
reset role;
set local role anon;
select throws_ok($$select public.sm_shared_setlist('test-secret')$$, '42501', null, 'anonymous users cannot access shared setlists');

select * from finish();
rollback;
