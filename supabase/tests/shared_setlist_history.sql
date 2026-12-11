begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(24);

insert into auth.users (id, aud, role, email) values
  ('00000000-0000-0000-0000-000000000021', 'authenticated', 'authenticated', 'history-owner@example.test');
insert into public.sm_composers (id, user_id, name) values
  ('10000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'Composer');
insert into public.sm_pieces (id, user_id, composer_id, title) values
  ('20000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', '10000000-0000-0000-0000-000000000021', 'Tune');
insert into public.sm_setlists (id, user_id, name) values
  ('50000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000021', 'Gig');
insert into public.sm_setlist_pieces (id, setlist_id, piece_id, position, comment) values
  ('60000000-0000-0000-0000-000000000021', '50000000-0000-0000-0000-000000000021', '20000000-0000-0000-0000-000000000021', 0, 'Original');
insert into public.sm_setlist_shares (setlist_id, token) values
  ('50000000-0000-0000-0000-000000000021', 'history-secret');
delete from public.sm_setlist_history where setlist_id = '50000000-0000-0000-0000-000000000021';

set local role anon;
select is(jsonb_array_length(public.sm_shared_setlist_history('history-secret')), 0, 'history starts empty');
select public.sm_shared_setlist_edit('history-secret', 'comment', '60000000-0000-0000-0000-000000000021', null, 'Changed');
select public.sm_shared_setlist_edit('history-secret', 'placeholder', null, null, 'Encore');
select public.sm_shared_setlist_edit('history-secret', 'swap', '60000000-0000-0000-0000-000000000021',
  (public.sm_shared_setlist('history-secret')->'entries'->1->>'id')::uuid, null);
select is(jsonb_array_length(public.sm_shared_setlist_history('history-secret')), 3, 'every edit is recorded');
select is(public.sm_shared_setlist_history('history-secret')->2->'detail'->>'from', 'Original', 'comment change keeps the old text');
select is(public.sm_shared_setlist_history('history-secret')->2->'detail'->>'to', 'Changed', 'comment change keeps the new text');
select throws_ok($$select public.sm_shared_setlist_history('wrong')$$, 'P0001', 'This share link is invalid or has been revoked', 'wrong link cannot read history');
select throws_ok($$select public.sm_shared_setlist_restore('history-secret', 999999)$$, 'P0001', 'History entry not found', 'unknown history entry fails');

-- Roll back to before the placeholder was added (undoes the placeholder and the swap).
select public.sm_shared_setlist_restore('history-secret',
  (select (e->>'id')::bigint from jsonb_array_elements(public.sm_shared_setlist_history('history-secret')) e where e->>'action' = 'placeholder'));
select is(jsonb_array_length(public.sm_shared_setlist('history-secret')->'entries'), 1, 'rollback removes later additions');
select is(public.sm_shared_setlist('history-secret')->'entries'->0->>'comment', 'Changed', 'rollback keeps earlier changes');
select is(public.sm_shared_setlist_history('history-secret')->0->>'action', 'restore', 'rollback is itself recorded');

-- A rollback can be rolled back.
select public.sm_shared_setlist_restore('history-secret', (public.sm_shared_setlist_history('history-secret')->0->>'id')::bigint);
select is(jsonb_array_length(public.sm_shared_setlist('history-secret')->'entries'), 2, 'rollback can be undone');

-- Placeholders can be renamed; tunes cannot, and rollbacks restore the old name.
select is((select count(*)::int from jsonb_array_elements(public.sm_shared_setlist('history-secret')->'entries') e where (e->>'is_placeholder')::boolean), 1, 'placeholders are flagged');
select public.sm_shared_setlist_edit('history-secret', 'rename',
  (select (e->>'id')::uuid from jsonb_array_elements(public.sm_shared_setlist('history-secret')->'entries') e where (e->>'is_placeholder')::boolean), null, '  Break  ');
select is((select e->>'title' from jsonb_array_elements(public.sm_shared_setlist('history-secret')->'entries') e where (e->>'is_placeholder')::boolean), 'Break', 'placeholder renamed');
select throws_ok($$select public.sm_shared_setlist_edit('history-secret', 'rename', '60000000-0000-0000-0000-000000000021', null, 'Nope')$$, 'P0001', 'Placeholder not found', 'tunes cannot be renamed');
select throws_ok($$select public.sm_shared_setlist_edit('history-secret', 'rename', null, null, ' ')$$, 'P0001', 'Placeholder is required', 'empty name rejected');
select public.sm_shared_setlist_restore('history-secret', (public.sm_shared_setlist_history('history-secret')->0->>'id')::bigint);
select is((select e->>'title' from jsonb_array_elements(public.sm_shared_setlist('history-secret')->'entries') e where (e->>'is_placeholder')::boolean), 'Encore', 'rollback restores the old name');

-- Moving an entry to a position is one history entry and can be rolled back.
select public.sm_shared_setlist_edit('history-secret', 'move', '60000000-0000-0000-0000-000000000021', null, '0');
select is(public.sm_shared_setlist('history-secret')->'entries'->0->>'id', '60000000-0000-0000-0000-000000000021', 'entry moved to the requested position');
select is(public.sm_shared_setlist_history('history-secret')->0->'detail'->>'to', '1', 'move is recorded with its target');
select throws_ok($$select public.sm_shared_setlist_edit('history-secret', 'move', '60000000-0000-0000-0000-000000000021', null, '9')$$, 'P0001', 'Invalid position', 'out-of-range position rejected');
select public.sm_shared_setlist_restore('history-secret', (public.sm_shared_setlist_history('history-secret')->0->>'id')::bigint);
select is(public.sm_shared_setlist('history-secret')->'entries'->1->>'id', '60000000-0000-0000-0000-000000000021', 'rollback restores the order');

-- Removing an entry is recorded and a rollback brings it back.
select public.sm_shared_setlist_edit('history-secret', 'remove', '60000000-0000-0000-0000-000000000021');
select is(jsonb_array_length(public.sm_shared_setlist('history-secret')->'entries'), 1, 'entry removed');
select is(public.sm_shared_setlist_history('history-secret')->0->>'action', 'remove', 'removal is recorded');
select throws_ok($$select public.sm_shared_setlist_edit('history-secret', 'remove', '60000000-0000-0000-0000-000000000021')$$, 'P0001', 'Setlist entry not found', 'unknown entry cannot be removed');
select public.sm_shared_setlist_restore('history-secret', (public.sm_shared_setlist_history('history-secret')->0->>'id')::bigint);
select is(jsonb_array_length(public.sm_shared_setlist('history-secret')->'entries'), 2, 'rollback brings the entry back');
select is(public.sm_shared_setlist('history-secret')->'entries'->1->>'id', '60000000-0000-0000-0000-000000000021', 'restored entry keeps its position');

select * from finish();
rollback;
