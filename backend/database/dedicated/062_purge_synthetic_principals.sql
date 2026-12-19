-- Deactivate only explicitly named synthetic or mock staging principals.
-- Real agents, compliance members and checkers are untouched.
DO $purge_synthetic$
BEGIN
  IF current_database() <> 'npay_staging' THEN
    RETURN;
  END IF;

  UPDATE npay.principals
  SET active=false, version=version+1
  WHERE subject LIKE 'synthetic:%'
     OR subject='npay/staging/mock-provider';
END
$purge_synthetic$;
