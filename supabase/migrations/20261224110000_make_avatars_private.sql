-- Make Soul Journal avatars private by default.
-- New reads require an authenticated owner-scoped storage policy.
UPDATE storage.buckets
SET public = false
WHERE id = 'avatars';

DROP POLICY IF EXISTS "Anyone can view avatars" ON storage.objects;
DROP POLICY IF EXISTS "Avatar files are viewable by path" ON storage.objects;
DROP POLICY IF EXISTS "Users can view own avatar" ON storage.objects;

CREATE POLICY "Users can view own avatar"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'avatars'
  AND auth.uid()::text = (storage.foldername(name))[1]
);
