-- Keep existing mobile request IDs and idempotency keys.
ALTER TABLE npay_app.top_up_requests DROP CONSTRAINT top_up_requests_status_check,
  ADD CHECK(status IN ('pending','in_review','approved','posted','rejected')),
  ADD COLUMN ledger_tracked boolean NOT NULL DEFAULT false;
CREATE INDEX top_up_requests_inbox ON npay_app.top_up_requests(created_at DESC,id DESC) WHERE NOT ledger_tracked;
CREATE TABLE npay_app.top_up_rejections (
  request_id uuid PRIMARY KEY REFERENCES npay_app.top_up_requests ON DELETE RESTRICT,
  admin_id uuid NOT NULL REFERENCES npay_app.accounts ON DELETE RESTRICT,
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 240),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER retained BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.top_up_rejections
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
