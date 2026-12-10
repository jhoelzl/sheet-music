-- Hosted Storage looks the object up with the legacy "object.get_authenticated_info"
-- operation before streaming it, so the download policy must allow that lookup too.
drop policy "shared setlist score downloads" on storage.objects;

create policy "shared setlist score downloads" on storage.objects for select to anon, authenticated
using (
  bucket_id = 'sheet-music'
  and (
    storage.allow_only_operation('object.get_authenticated')
    or storage.allow_only_operation('object.get_authenticated_info')
  )
  and public.sm_shared_score_access(
    (nullif(current_setting('request.headers', true), '')::jsonb)->>'x-sm-share-token',
    name
  )
);
