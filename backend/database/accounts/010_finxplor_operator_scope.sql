DO $$ BEGIN
  IF current_database() <> 'npay_local' OR current_user <> 'npay_accounts' THEN
    RAISE EXCEPTION 'Unexpected Npay account database';
  END IF;
END $$;

-- The server supplies the authenticated operator on this transaction's connection.
-- Roles are resolved from Npay's accounts. An unset or cleared context matches no row.
ALTER TABLE npay_app.finxplor_sandbox_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_app.finxplor_sandbox_drafts FORCE ROW LEVEL SECURITY;
ALTER TABLE npay_app.finxplor_sandbox_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_app.finxplor_sandbox_reviews FORCE ROW LEVEL SECURITY;

CREATE POLICY operator_read ON npay_app.finxplor_sandbox_drafts FOR SELECT TO npay_accounts
USING (EXISTS (SELECT 1 FROM npay_app.accounts a
  WHERE a.id=nullif(current_setting('npay.finxplor_actor',true),'')::uuid
    AND (a.role='admin' OR a.id=agent_id)));
CREATE POLICY agent_create ON npay_app.finxplor_sandbox_drafts FOR INSERT TO npay_accounts
WITH CHECK (EXISTS (SELECT 1 FROM npay_app.accounts a
  WHERE a.id=nullif(current_setting('npay.finxplor_actor',true),'')::uuid
    AND a.role='agent' AND a.id=agent_id));

CREATE POLICY operator_read ON npay_app.finxplor_sandbox_reviews FOR SELECT TO npay_accounts
USING (EXISTS (SELECT 1 FROM npay_app.accounts a
  WHERE a.id=nullif(current_setting('npay.finxplor_actor',true),'')::uuid
    AND (a.role='admin' OR a.id=agent_id)));
CREATE POLICY admin_review ON npay_app.finxplor_sandbox_reviews FOR INSERT TO npay_accounts
WITH CHECK (EXISTS (SELECT 1 FROM npay_app.accounts a
  WHERE a.id=nullif(current_setting('npay.finxplor_actor',true),'')::uuid
    AND a.role='admin' AND a.id=reviewer_id AND a.id<>agent_id));
