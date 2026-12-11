-- Requester-supplied documents are distinct from verified treasury funding and balance observations.
CREATE TABLE npay_app.top_up_receipts (
  request_id uuid PRIMARY KEY REFERENCES npay_app.top_up_requests(id) ON DELETE RESTRICT,
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  byte_length integer NOT NULL CHECK (byte_length BETWEEN 1 AND 2097152),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  key_id text NOT NULL CHECK (key_id ~ '^[0-9a-f]{64}$'),
  ciphertext bytea NOT NULL CHECK (octet_length(ciphertext) = byte_length + 28),
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(request_id,sha256)
);
CREATE TABLE npay_app.top_up_receipt_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL,
  sha256 text NOT NULL,
  admin_id uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('download','prepare','approve','post')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(request_id,sha256) REFERENCES npay_app.top_up_receipts(request_id,sha256) ON DELETE RESTRICT
);
CREATE INDEX top_up_receipt_reviews ON npay_app.top_up_receipt_access(request_id,admin_id,action);
CREATE UNIQUE INDEX top_up_receipt_decisions ON npay_app.top_up_receipt_access(request_id,action) WHERE action <> 'download';
CREATE TRIGGER retained BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.top_up_receipts
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
CREATE TRIGGER retained BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.top_up_receipt_access
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();

CREATE FUNCTION npay_app.require_top_up_receipt() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM npay_app.top_up_receipts WHERE request_id=NEW.id) THEN
    RAISE check_violation USING MESSAGE='A new mobile top-up requires a supporting document';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER receipt_required AFTER INSERT ON npay_app.top_up_requests
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION npay_app.require_top_up_receipt();
