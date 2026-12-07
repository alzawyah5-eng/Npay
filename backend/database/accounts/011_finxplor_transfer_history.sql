DO $$ BEGIN
  IF current_database() <> 'npay_local' OR current_user <> 'npay_accounts' THEN
    RAISE EXCEPTION 'Unexpected Npay account database';
  END IF;
END $$;

-- Reconstruct from immutable observations, including pages recorded before this migration.
-- The invoker's existing provider-account policies apply to both underlying tables.
CREATE VIEW npay_app.finxplor_transfer_history WITH (security_invoker=true) AS
WITH events AS (
  SELECT o.account_id, o.id, o.recorded_at, ref.id AS reference, ref.status
  FROM npay_app.finxplor_jobs j
  JOIN npay_app.finxplor_observations o ON (o.account_id,o.job_id)=(j.account_id,j.id)
  CROSS JOIN LATERAL jsonb_to_recordset(o.details->'references') AS ref(id text,status text)
  WHERE j.kind='history' AND o.outcome<>'ERROR' AND ref.id IS NOT NULL
  UNION ALL
  SELECT o.account_id, o.id, o.recorded_at, j.subject, o.details->>'providerStatus'
  FROM npay_app.finxplor_jobs j
  JOIN npay_app.finxplor_observations o ON (o.account_id,o.job_id)=(j.account_id,j.id)
  WHERE j.kind='status' AND o.outcome<>'ERROR' AND o.details->>'transactionId'=j.subject
), sequence AS (
  SELECT *, bool_or(status='Completed') OVER
    (PARTITION BY account_id,reference ORDER BY recorded_at,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS previously_completed
  FROM events
)
SELECT DISTINCT ON (account_id,reference) account_id,reference,status AS last_reported_status,
  max(recorded_at) OVER transfer AS last_seen,
  coalesce(bool_or(previously_completed AND status<>'Completed') OVER transfer,false) AS contradictory
FROM sequence
WINDOW transfer AS (PARTITION BY account_id,reference)
ORDER BY account_id,reference,(status IS NOT NULL) DESC,recorded_at DESC,id DESC;
REVOKE ALL ON npay_app.finxplor_transfer_history FROM PUBLIC;
