ALTER TABLE npay.policies ADD COLUMN refund_fee_allowed boolean NOT NULL DEFAULT false;
ALTER TABLE npay.quotes ADD COLUMN source_currency text NOT NULL DEFAULT 'AED' REFERENCES npay.currencies ON DELETE RESTRICT CHECK(source_currency='AED'),
 ADD COLUMN provider_cost_minor bigint CHECK(provider_cost_minor BETWEEN 0 AND 999999999999), ADD COLUMN provider_quote_ref text;
ALTER TABLE npay.balance_snapshots ADD COLUMN watermark_policy text NOT NULL DEFAULT 'CONFIRMED_NET_CAPACITY_AED' CHECK(watermark_policy='CONFIRMED_NET_CAPACITY_AED');
CREATE FUNCTION npay_private.read_kyc_document(doc uuid,purpose_ text) RETURNS TABLE(ciphertext bytea,key_version integer) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE d npay.kyc_documents; actor uuid;
BEGIN
 SELECT * INTO STRICT d FROM npay.kyc_documents WHERE id=doc;
 actor:=npay_private.authorize(d.organization_id,d.agent_id,ARRAY['compliance']);
 IF purpose_ NOT IN ('KYC_REVIEW','COMPLIANCE_REVIEW') OR purpose_ IS NULL THEN RAISE invalid_parameter_value;END IF;
 INSERT INTO npay.access_events(organization_id,actor_id,source,digest,document_id,purpose,correlation_id)
 VALUES(d.organization_id,actor,'DOCUMENT_ACCESS',d.digest,doc,purpose_,gen_random_uuid());
 RETURN QUERY SELECT d.ciphertext,d.key_version;
END $$;
GRANT EXECUTE ON FUNCTION npay_private.read_kyc_document(uuid,text) TO npay_api;

CREATE FUNCTION npay_private.request_topup(request_id uuid,amount npay.positive_minor) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE p npay.principals;actor uuid;prior npay.topup_requests;
BEGIN
 SELECT * INTO STRICT p FROM npay.principals WHERE id=npay_private.principal_id();
 actor:=npay_private.authorize(p.organization_id,p.agent_id,ARRAY['agent']);PERFORM npay_private.lock_org(p.organization_id);
 IF NOT EXISTS(SELECT FROM npay.agents WHERE id=p.agent_id AND status='ACTIVE') THEN RAISE insufficient_privilege;END IF;
 SELECT * INTO prior FROM npay.topup_requests WHERE id=request_id;
 IF FOUND THEN IF (prior.actor_id,prior.amount_minor) IS DISTINCT FROM (actor,amount) THEN RAISE unique_violation; END IF;RETURN request_id;END IF;
 INSERT INTO npay.topup_requests(id,organization_id,agent_id,amount_minor,actor_id,status) VALUES(request_id,p.organization_id,p.agent_id,amount,actor,'REQUESTED');
 RETURN request_id;
END $$;
GRANT EXECUTE ON FUNCTION npay_private.request_topup(uuid,npay.positive_minor) TO npay_api;

CREATE TABLE npay.allocation_notifications(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,agent_id uuid NOT NULL,allocation_id uuid NOT NULL UNIQUE,
 journal_id uuid NOT NULL UNIQUE,actor_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),delivered_at timestamptz,
 FOREIGN KEY(organization_id,agent_id,allocation_id) REFERENCES npay.allocations(organization_id,agent_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,journal_id) REFERENCES npay.journals(organization_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT);
ALTER TABLE npay.allocation_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay.allocation_notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay.allocation_notifications TO npay_owner USING(true) WITH CHECK(true);
CREATE POLICY scoped ON npay.allocation_notifications TO npay_api USING(npay_private.visible(organization_id,agent_id)) WITH CHECK(npay_private.visible(organization_id,agent_id));
GRANT SELECT ON npay.allocation_notifications TO npay_api;
CREATE INDEX notification_history ON npay.allocation_notifications(organization_id,agent_id,created_at DESC,id DESC);
CREATE INDEX notification_journal ON npay.allocation_notifications(organization_id,journal_id);
CREATE INDEX notification_actor ON npay.allocation_notifications(organization_id,actor_id);
CREATE INDEX notification_allocation ON npay.allocation_notifications(organization_id,agent_id,allocation_id);
CREATE FUNCTION npay_private.capture_allocation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN IF NEW.command='allocation' THEN
 INSERT INTO npay.allocation_notifications(organization_id,agent_id,allocation_id,journal_id,actor_id)
 SELECT NEW.organization_id,a.agent_id,a.id,NEW.journal_id,NEW.actor_id FROM npay.allocations a WHERE a.id=NEW.subject_id;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER notify_allocation AFTER INSERT ON npay.command_results FOR EACH ROW EXECUTE FUNCTION npay_private.capture_allocation();
