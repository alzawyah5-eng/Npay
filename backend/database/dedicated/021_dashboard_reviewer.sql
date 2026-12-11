-- Compliance operators use the same named passkey and short session as finance operators.
ALTER TABLE npay_private.local_operator_keys
  DROP CONSTRAINT local_operator_keys_enrolled_role_check,
  ADD CHECK (enrolled_role IN ('agent','maker','checker','compliance'));
