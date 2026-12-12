-- Allow the restricted npay_owner command functions to inspect only the
-- encrypted registration profile and fields needed to validate an OTP.
GRANT USAGE ON SCHEMA npay_app TO npay_owner;
GRANT SELECT (account_id,request_id,case_id,profile_ciphertext)
  ON npay_app.mobile_case_profiles TO npay_owner;
GRANT SELECT (account_id,request_id,customer_id,phone_digest,verified_at,expires_at)
  ON npay_app.customer_phone_challenges TO npay_owner;
