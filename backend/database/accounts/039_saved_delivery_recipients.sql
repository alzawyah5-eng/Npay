-- A directory entry can be created before any quote or transfer exists.
CREATE TABLE npay_app.saved_delivery_recipients (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 agent_id uuid NOT NULL REFERENCES npay_app.accounts(id),
 customer_id uuid NOT NULL, option_id text NOT NULL CHECK(option_id ~ '^[0-9a-f]{64}$'),
 request_key uuid NOT NULL, recipient_instruction bytea NOT NULL,
 observed_at timestamptz NOT NULL DEFAULT now(), UNIQUE(agent_id,request_key)
);
CREATE INDEX saved_recipient_lookup ON npay_app.saved_delivery_recipients(customer_id,option_id);
ALTER TABLE npay_app.saved_delivery_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_app.saved_delivery_recipients FORCE ROW LEVEL SECURITY;
CREATE POLICY saved_recipient_read ON npay_app.saved_delivery_recipients FOR SELECT
 USING (npay_app.delivery_recipient_visible(customer_id));
CREATE POLICY saved_recipient_insert ON npay_app.saved_delivery_recipients FOR INSERT
 WITH CHECK (agent_id::text=current_setting('npay.finxplor_actor',true) AND npay_app.delivery_recipient_visible(customer_id));
CREATE VIEW npay_app.available_delivery_recipients WITH (security_invoker=true) AS
 SELECT id,agent_id,customer_id,option_id,request_key,recipient_instruction,observed_at FROM npay_app.delivery_recipient_records
 UNION ALL
 SELECT id,agent_id,customer_id,option_id,request_key,recipient_instruction,observed_at FROM npay_app.saved_delivery_recipients;
GRANT SELECT,INSERT ON npay_app.saved_delivery_recipients TO npay_accounts;
GRANT SELECT ON npay_app.available_delivery_recipients TO npay_accounts;
