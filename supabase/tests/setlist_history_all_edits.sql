begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(27);

insert into auth.users (id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000051', 'authenticated', 'authenticated', 'all-history-owner@example.test'),
  ('00000000-0000-0000-0000-000000000052', 'authenticated', 'authenticated', 'all-history-other@example.test');
insert into public.sm_composers (id, user_id, name) values
  ('10000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-000000000051', 'Composer');
insert into public.sm_pieces (id, user_id, composer_id, title) values
  ('20000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-000000000051', '10000000-0000-0000-0000-000000000051', 'Tune');
insert into public.sm_piece_scores (id, piece_id, user_id, pdf_path, instrument) values
  ('30000000-0000-0000-0000-000000000051', '20000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-000000000051', 'first.pdf', 'piano'),
  ('30000000-0000-0000-0000-000000000052', '20000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-000000000051', 'second.pdf', 'piano');
insert into public.sm_setlists (id, user_id, name) values
  ('50000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-000000000051', 'Original');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000051', true);
select is(jsonb_array_length(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')), 0, 'unshared list starts with empty history');
insert into public.sm_setlist_pieces (id, setlist_id, piece_id, score_id, position) values
  ('60000000-0000-0000-0000-000000000051', '50000000-0000-0000-0000-000000000051', '20000000-0000-0000-0000-000000000051', '30000000-0000-0000-0000-000000000051', 0);
insert into public.sm_setlist_pieces (id, setlist_id, placeholder, position) values
  ('60000000-0000-0000-0000-000000000052', '50000000-0000-0000-0000-000000000051', 'Break', 1);
select is(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')->1->>'action', 'add', 'owner tune addition recorded');
select is(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')->0->>'action', 'placeholder', 'owner placeholder addition recorded');
update public.sm_setlist_pieces set comment = 'Quiet' where id = '60000000-0000-0000-0000-000000000051';
update public.sm_setlist_pieces set comment = 'Quiet' where id = '60000000-0000-0000-0000-000000000051';
select is(jsonb_array_length(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')), 3, 'no-op update does not create history');
select is(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')->0->'detail'->>'to', 'Quiet', 'owner comment recorded');
select public.sm_swap_setlist_entries('50000000-0000-0000-0000-000000000051', '60000000-0000-0000-0000-000000000051', '60000000-0000-0000-0000-000000000052');
select is(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')->0->>'action', 'reorder', 'multi-row reorder recorded once');
select is(jsonb_array_length(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')), 4, 'reorder creates a single event');
update public.sm_setlist_pieces set score_id = '30000000-0000-0000-0000-000000000052' where id = '60000000-0000-0000-0000-000000000051';
update public.sm_setlists set name = 'Renamed' where id = '50000000-0000-0000-0000-000000000051';
update public.sm_setlists set event_date = '2026-12-24', event_time = '20:00' where id = '50000000-0000-0000-0000-000000000051';
select is(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')->2->>'action', 'score', 'score choice recorded');
select is(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')->1->>'action', 'setlist_rename', 'setlist rename recorded');
select is(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')->0->>'action', 'schedule', 'schedule recorded');
reset role;
insert into public.sm_setlist_shares (setlist_id, token) values
  ('50000000-0000-0000-0000-000000000051', 'all-history-secret');
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select is(jsonb_array_length(public.sm_shared_setlist_history('all-history-secret')), 7, 'shared history includes edits made before sharing');
select public.sm_shared_setlist_edit('all-history-secret', 'comment', '60000000-0000-0000-0000-000000000051', null, 'Loud');
select is(jsonb_array_length(public.sm_shared_setlist_history('all-history-secret')), 8, 'shared edit creates exactly one event');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000051', true);
select is(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')->0->'detail'->>'to', 'Loud', 'owner sees shared edit');
select public.sm_setlist_restore_for_owner('50000000-0000-0000-0000-000000000051',
  (select (h->>'id')::bigint from jsonb_array_elements(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')) h where h->>'action' = 'score'));
select is((select score_id from public.sm_setlist_pieces where id = '60000000-0000-0000-0000-000000000051'),
  '30000000-0000-0000-0000-000000000051'::uuid, 'rollback restores selected score');
select is((select name from public.sm_setlists where id = '50000000-0000-0000-0000-000000000051'), 'Original', 'rollback restores setlist name');
select is((select event_date from public.sm_setlists where id = '50000000-0000-0000-0000-000000000051'), null::date, 'rollback restores schedule');
select is((select comment from public.sm_setlist_pieces where id = '60000000-0000-0000-0000-000000000051'), 'Quiet', 'rollback restores comment');
select is(public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')->0->>'action', 'restore', 'owner rollback is recorded');
select public.sm_setlist_restore_for_owner('50000000-0000-0000-0000-000000000051',
  (public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')->0->>'id')::bigint);
select is((select score_id from public.sm_setlist_pieces where id = '60000000-0000-0000-0000-000000000051'),
  '30000000-0000-0000-0000-000000000052'::uuid, 'rollback can be undone including score choice');
select is((select name from public.sm_setlists where id = '50000000-0000-0000-0000-000000000051'), 'Renamed', 'rollback can restore name');
delete from public.sm_setlist_pieces where setlist_id = '50000000-0000-0000-0000-000000000051';
select public.sm_setlist_restore_for_owner('50000000-0000-0000-0000-000000000051',
  (public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')->0->>'id')::bigint);
select is((select count(*) from public.sm_setlist_pieces where setlist_id = '50000000-0000-0000-0000-000000000051'), 2::bigint, 'bulk removal rollback restores both entries');
reset role;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select public.sm_shared_setlist_restore('all-history-secret',
  (select (h->>'id')::bigint from jsonb_array_elements(public.sm_shared_setlist_history('all-history-secret')) h where h->>'action' = 'setlist_rename'));
select is(public.sm_shared_setlist('all-history-secret')->>'name', 'Original', 'shared rollback restores internal setlist rename');
select is(public.sm_shared_setlist_history('all-history-secret')->0->>'action', 'restore', 'shared rollback creates one event');
select public.sm_shared_setlist_restore('all-history-secret', (public.sm_shared_setlist_history('all-history-secret')->0->>'id')::bigint);
select is(public.sm_shared_setlist('all-history-secret')->>'name', 'Renamed', 'shared rollback can be undone');
select throws_ok($$select public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')$$, '42501', null, 'anonymous users cannot access owner history directly');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000052', true);
select throws_ok($$select public.sm_setlist_history_for_owner('50000000-0000-0000-0000-000000000051')$$, 'P0001', 'Setlist not found', 'other user cannot read private history');
select throws_ok($$select public.sm_setlist_restore_for_owner('50000000-0000-0000-0000-000000000051', 1)$$, 'P0001', 'Setlist not found', 'other user cannot restore setlist');
select * from finish();
rollback;
