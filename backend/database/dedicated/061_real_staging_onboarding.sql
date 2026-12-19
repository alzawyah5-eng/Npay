-- Convert staging from a synthetic fixture environment to real onboarding.
-- This migration is intentionally inert in the local database.
DO $real_staging$
BEGIN
  IF current_database() <> 'npay_staging' THEN
    RETURN;
  END IF;

  UPDATE npay.branches
  SET name='Npay staging'
  WHERE name='Staging test branch';
END
$real_staging$;

DROP FUNCTION IF EXISTS npay_private.register_staging_fixture(
  uuid,uuid,bytea,bytea,bytea,bytea,bytea,bytea,bytea,bytea,date,date,date,uuid,boolean
);
DROP FUNCTION IF EXISTS npay_private.refresh_staging_mock_balance();

