CREATE TABLE npay_app.delivery_simulations (
  draft_id uuid PRIMARY KEY,
  agent_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  consent_at timestamptz,
  evidence_at timestamptz,
  confirmed_at timestamptz,
  FOREIGN KEY(draft_id,agent_id) REFERENCES npay_app.finxplor_sandbox_drafts(id,agent_id),
  CHECK (evidence_at IS NULL OR (consent_at IS NOT NULL AND evidence_at >= consent_at)),
  CHECK (confirmed_at IS NULL OR (evidence_at IS NOT NULL AND confirmed_at >= evidence_at)),
  CHECK (consent_at < expires_at AND evidence_at < expires_at AND confirmed_at < expires_at)
);
ALTER TABLE npay_app.delivery_simulations ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_app.delivery_simulations FORCE ROW LEVEL SECURITY;
CREATE POLICY simulation_read ON npay_app.delivery_simulations FOR SELECT TO npay_accounts
USING (EXISTS (SELECT FROM npay_app.finxplor_sandbox_drafts d WHERE d.id=draft_id));
CREATE POLICY simulation_issue ON npay_app.delivery_simulations FOR INSERT TO npay_accounts
WITH CHECK (agent_id=nullif(current_setting('npay.finxplor_actor',true),'')::uuid);
CREATE POLICY simulation_step ON npay_app.delivery_simulations FOR UPDATE TO npay_accounts
USING (agent_id=nullif(current_setting('npay.finxplor_actor',true),'')::uuid);
