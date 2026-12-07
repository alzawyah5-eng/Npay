CREATE TABLE npay_state (singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), revision bigint NOT NULL DEFAULT 0, data jsonb NOT NULL);
CREATE TABLE ledger_journals (id uuid PRIMARY KEY, reference text UNIQUE NOT NULL, currency text NOT NULL CHECK(currency='AED'), actor text NOT NULL, recorded_at timestamptz NOT NULL, lines jsonb NOT NULL);
CREATE TABLE audit_events (id uuid PRIMARY KEY, actor text NOT NULL, action text NOT NULL, object_ref text NOT NULL, recorded_at timestamptz NOT NULL);
CREATE TABLE outbox_events (id uuid PRIMARY KEY, transfer_id uuid NOT NULL, kind text NOT NULL, status text NOT NULL CHECK(status IN ('PENDING','DONE')), attempts integer NOT NULL DEFAULT 0, payload jsonb NOT NULL);
CREATE TABLE webhook_inbox (id text PRIMARY KEY, payload_hash text NOT NULL, recorded_at timestamptz NOT NULL);
CREATE FUNCTION immutable_record() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Append-only record'; END $$;
CREATE TRIGGER journal_immutable BEFORE UPDATE OR DELETE ON ledger_journals FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION immutable_record();
CREATE FUNCTION balanced_lines() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total numeric; entry jsonb;
BEGIN
  IF jsonb_array_length(NEW.lines)<2 THEN RAISE EXCEPTION 'Insufficient journal lines'; END IF;
  total:=0;
  FOR entry IN SELECT * FROM jsonb_array_elements(NEW.lines) LOOP
    IF (entry->>'delta') !~ '^-?[0-9]+$' THEN RAISE EXCEPTION 'Noninteger amount'; END IF;
    total:=total+(entry->>'delta')::numeric;
  END LOOP;
  IF total<>0 THEN RAISE EXCEPTION 'Unbalanced journal'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER journal_balanced BEFORE INSERT ON ledger_journals FOR EACH ROW EXECUTE FUNCTION balanced_lines();
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO npay_api,npay_worker,npay_audit,npay_reconciliation;
GRANT SELECT,UPDATE ON npay_state TO npay_api,npay_worker;
GRANT SELECT,INSERT ON ledger_journals,audit_events,webhook_inbox TO npay_api,npay_worker;
GRANT SELECT,INSERT,UPDATE ON outbox_events TO npay_api,npay_worker;
GRANT SELECT ON ledger_journals,audit_events TO npay_audit;
GRANT SELECT ON ledger_journals,outbox_events,webhook_inbox TO npay_reconciliation;
