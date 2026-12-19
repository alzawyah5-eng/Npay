-- Remove synthetic staging principals and agents from active use.
-- This migration is inert for local databases and targets only explicit markers.
DO $purge_synthetic_staging$
BEGIN
  IF current_database() <> 'npay_staging' THEN
    RETURN;
  END IF;

  UPDATE npay.principals
  SET active=false, version=version+1
  WHERE (role='agent' AND (subject LIKE 'synthetic:%' OR subject LIKE 'npay-mobile/%'))
     OR subject='npay/staging/mock-provider';

  UPDATE npay.agents
  SET status='CLOSED', version=version+1
  WHERE id IN (
    SELECT p.agent_id
    FROM npay.principals p
    WHERE p.role='agent'
      AND (p.subject LIKE 'synthetic:%' OR p.subject LIKE 'npay-mobile/%')
  );
END
$purge_synthetic_staging$;
