-- The restricted SECURITY DEFINER resubmission routine returns encrypted
-- profile data only after validating the authenticated agent/account binding.
-- Grant its non-login owner schema usage and only the columns it reads.
GRANT USAGE ON SCHEMA npay_app TO npay_owner;
GRANT SELECT (account_id,request_id,case_id,profile_ciphertext)
  ON npay_app.mobile_case_profiles TO npay_owner;
