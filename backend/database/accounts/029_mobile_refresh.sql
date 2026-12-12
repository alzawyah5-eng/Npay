ALTER TABLE npay_app.sessions
  ADD COLUMN refresh_digest bytea UNIQUE,
  ADD COLUMN refresh_until timestamptz,
  ADD CHECK ((refresh_digest IS NULL AND refresh_until IS NULL) OR
    (channel = 'mobile' AND refresh_until IS NOT NULL AND refresh_digest IS NOT NULL AND octet_length(refresh_digest) = 32));
