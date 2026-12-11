CREATE TABLE npay_app.mobile_wallet_drafts (
 id uuid PRIMARY KEY, account_id uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
 customer_id uuid NOT NULL, beneficiary_id uuid NOT NULL, beneficiary_version integer NOT NULL CHECK(beneficiary_version>0),
 route text NOT NULL CHECK(route IN ('BDT_BKASH','PHP_GCASH')), amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 999999999999),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mobile_wallet_drafts_agent_time ON npay_app.mobile_wallet_drafts(account_id,created_at DESC,id DESC);
CREATE TABLE npay_app.mobile_support_requests (
 id uuid PRIMARY KEY, account_id uuid NOT NULL REFERENCES npay_app.accounts(id) ON DELETE RESTRICT,
 category text NOT NULL CHECK(category IN ('account','transfer','wallet','identity')), reference uuid,
 description_ciphertext bytea NOT NULL, payload_digest bytea NOT NULL CHECK(octet_length(payload_digest)=32),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mobile_support_agent_time ON npay_app.mobile_support_requests(account_id,created_at DESC,id DESC);

