-- PostgreSQL bounds repetitions in regular expressions. Check the byte alphabet and its length separately.
ALTER TABLE npay_private.local_operator_keys
  DROP CONSTRAINT local_operator_keys_credential_id_check,
  ADD CONSTRAINT local_operator_keys_credential_id_check
    CHECK(length(credential_id) BETWEEN 1 AND 1400 AND credential_id ~ '^[A-Za-z0-9_-]+$');
