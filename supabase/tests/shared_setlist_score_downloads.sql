begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

insert into auth.users (id, aud, role, email)
values ('00000000-0000-0000-0000-000000000031', 'authenticated', 'authenticated', 'downloads@example.test');
insert into public.sm_composers (id, user_id, name)
values ('10000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000031', 'Composer');
insert into public.sm_pieces (id, user_id, composer_id, title)
values ('20000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000031', '10000000-0000-0000-0000-000000000031', 'Tune');
insert into public.sm_piece_scores (id, piece_id, user_id, pdf_path, position) values
  ('30000000-0000-0000-0000-000000000031', '20000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000031', 'private/first.pdf', 0),
  ('30000000-0000-0000-0000-000000000032', '20000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000031', 'private/selected.pdf', 1);
insert into public.sm_setlists (id, user_id, name)
values ('50000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-000000000031', 'Gig');
insert into public.sm_setlist_pieces (id, setlist_id, piece_id, score_id, position)
values ('60000000-0000-0000-0000-000000000031', '50000000-0000-0000-0000-000000000031', '20000000-0000-0000-0000-000000000031', '30000000-0000-0000-0000-000000000032', 0);
insert into public.sm_setlist_shares (setlist_id, token)
values ('50000000-0000-0000-0000-000000000031', 'download-test-secret');
insert into storage.objects (bucket_id, name) values
  ('sheet-music', 'private/first.pdf'), ('sheet-music', 'private/selected.pdf'), ('sheet-music', 'private/other.pdf');

set local role anon;
select set_config('request.headers', '{"x-sm-share-token":"download-test-secret"}', true);
select set_config('storage.operation', 'storage.object.get_authenticated', true);
select is(public.sm_shared_setlist('download-test-secret')->'entries'->0->>'score_path', 'private/selected.pdf', 'selected score path is shared');
select is((select count(*) from storage.objects where bucket_id = 'sheet-music'), 1::bigint, 'only selected file can be downloaded');
select is((select name from storage.objects where bucket_id = 'sheet-music'), 'private/selected.pdf', 'selected file is authorized');
select set_config('storage.operation', 'object.get_authenticated_info', true);
select is((select name from storage.objects where bucket_id = 'sheet-music'), 'private/selected.pdf', 'hosted lookup operation is authorized');
select set_config('storage.operation', 'storage.object.list', true);
select is((select count(*) from storage.objects where bucket_id = 'sheet-music'), 0::bigint, 'share does not authorize listing');
select set_config('storage.operation', 'storage.object.sign', true);
select is((select count(*) from storage.objects where bucket_id = 'sheet-music'), 0::bigint, 'share does not authorize signed URLs');
select set_config('storage.operation', 'storage.object.get_authenticated', true);
select set_config('request.headers', '{"x-sm-share-token":"wrong"}', true);
select is((select count(*) from storage.objects where bucket_id = 'sheet-music'), 0::bigint, 'wrong token is denied');
select set_config('request.headers', '{}', true);
select is((select count(*) from storage.objects where bucket_id = 'sheet-music'), 0::bigint, 'missing token is denied');
reset role;
update public.sm_setlist_pieces set score_id = null where id = '60000000-0000-0000-0000-000000000031';
set local role anon;
select set_config('request.headers', '{"x-sm-share-token":"download-test-secret"}', true);
select is(public.sm_shared_setlist('download-test-secret')->'entries'->0->>'score_path', 'private/first.pdf', 'fallback path matches first score');
select is((select name from storage.objects where bucket_id = 'sheet-music'), 'private/first.pdf', 'fallback file is authorized');
reset role;
delete from public.sm_setlist_shares where token = 'download-test-secret';
set local role anon;
select is((select count(*) from storage.objects where bucket_id = 'sheet-music'), 0::bigint, 'revocation blocks downloads');
select throws_ok($$select public.sm_shared_setlist('download-test-secret')$$, 'P0001', 'This share link is invalid or has been revoked', 'revocation blocks score paths');
select * from finish();
rollback;
