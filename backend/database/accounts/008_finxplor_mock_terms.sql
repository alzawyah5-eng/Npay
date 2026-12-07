CREATE TABLE npay_app.finxplor_mock_terms (
  attempt_id uuid PRIMARY KEY, account_id uuid NOT NULL,
  maker_id uuid NOT NULL, checker_id uuid NOT NULL CHECK(checker_id<>maker_id),
  receive_currency text NOT NULL CHECK(receive_currency IN ('BDT','INR','PKR')),
  method text NOT NULL, source_minor bigint NOT NULL CHECK(source_minor>0),
  fee_minor bigint NOT NULL CHECK(fee_minor>=0), debit_minor bigint NOT NULL CHECK(debit_minor>0),
  receive_minor bigint NOT NULL CHECK(receive_minor>0), rate numeric(58,18) NOT NULL CHECK(rate>0),
  debit_limit_minor bigint NOT NULL CHECK(debit_limit_minor>=debit_minor),
  expires_at timestamptz NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(source_minor::numeric+fee_minor=debit_minor),
  CHECK((receive_currency='BDT' AND method='COTC') OR
    (receive_currency='INR' AND method IN ('UPI','BankAccount')) OR (receive_currency='PKR' AND method='BankAccount')),
  FOREIGN KEY(account_id,attempt_id) REFERENCES npay_app.finxplor_mock_attempts(account_id,id) ON DELETE RESTRICT
);
ALTER TABLE npay_app.finxplor_mock_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_app.finxplor_mock_terms FORCE ROW LEVEL SECURITY;
CREATE POLICY finxplor_scope ON npay_app.finxplor_mock_terms TO npay_accounts
  USING(account_id::text=current_setting('npay.finxplor_account',true))
  WITH CHECK(account_id::text=current_setting('npay.finxplor_account',true));
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON npay_app.finxplor_mock_terms
FOR EACH STATEMENT EXECUTE FUNCTION npay_app.reject_verification_change();
REVOKE ALL ON npay_app.finxplor_mock_terms FROM PUBLIC;
