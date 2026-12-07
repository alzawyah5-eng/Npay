-- Store the backing observation used at the last submission check.
ALTER TABLE npay.provider_attempts ADD COLUMN snapshot_id uuid,
 ADD FOREIGN KEY(organization_id,snapshot_id) REFERENCES npay.balance_snapshots(organization_id,id) ON DELETE RESTRICT;
ALTER TABLE npay.provider_attempts ADD CHECK(operation<>'SUBMIT' OR snapshot_id IS NOT NULL);
CREATE INDEX provider_orders_by_reference ON npay.provider_evidence(provider_id,transfer_id,created_at,id);
ALTER TABLE npay.reservations ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
ALTER TABLE npay.commission_accruals ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
ALTER TABLE npay_private.integration_payloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_private.integration_payloads FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay_private.integration_payloads TO npay_owner USING(true) WITH CHECK(true);
ALTER TABLE npay_private.observation_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE npay_private.observation_inbox FORCE ROW LEVEL SECURITY;
CREATE POLICY internal ON npay_private.observation_inbox TO npay_owner USING(true) WITH CHECK(true);
ALTER TABLE npay_private.integration_payloads ADD COLUMN retain_until date, ADD COLUMN legal_hold boolean NOT NULL DEFAULT false;

CREATE FUNCTION npay_private.cancel_before_submission(tid uuid,k text) RETURNS npay.post_result LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE t npay.transfers; actor uuid; res npay.reservations; r npay.post_result;
BEGIN
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=tid;
 actor:=npay_private.authorize(t.organization_id,t.agent_id,ARRAY['agent']);PERFORM npay_private.lock_org(t.organization_id);
 r:=npay_private.replay(t.organization_id,actor,k,'cancel',tid);IF r IS NOT NULL THEN RETURN r;END IF;
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=tid FOR UPDATE;
 SELECT * INTO STRICT res FROM npay.reservations WHERE transfer_id=tid FOR UPDATE;
 IF t.status<>'RESERVED' OR t.created_by<>actor OR res.final_journal_id IS NOT NULL OR NOT EXISTS(SELECT FROM npay.outbox WHERE transfer_id=tid AND state='SUBMIT' AND attempts=0) THEN RAISE check_violation;END IF;
 r:=npay_private.move(t.organization_id,actor,tid,'cancel/'||tid,npay_private.account(t.organization_id,'AGENT_RESERVED',t.agent_id),npay_private.account(t.organization_id,'AGENT_AVAILABLE',t.agent_id),res.amount_minor,NULL,res.journal_id);
 UPDATE npay.reservations SET final_journal_id=r.journal_id,version=version+1 WHERE id=res.id;
 UPDATE npay.outbox SET state='DONE' WHERE transfer_id=tid;
 UPDATE npay.transfers SET status='CANCELLED',version=version+1 WHERE id=tid;
 RETURN npay_private.remember(t.organization_id,actor,k,'cancel',tid,r);
END $$;
GRANT EXECUTE ON FUNCTION npay_private.cancel_before_submission(uuid,text) TO npay_api;

-- Application roles have no TEMP privilege. Fixed function paths also place
-- pg_temp after pg_catalog, and refer to application relations by schema.
-- The database administrator revokes PUBLIC access during isolated bootstrap.
-- Every referencing key gets a leading-column index unless a covering index exists.
DO $index$
DECLARE f record;
BEGIN FOR f IN
 SELECT c.conname, n.nspname, t.relname, c.conkey,
 (SELECT string_agg(quote_ident(a.attname),',' ORDER BY u.ord) FROM unnest(c.conkey) WITH ORDINALITY u(num,ord)
 JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=u.num) AS cols
 FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
 WHERE c.contype='f' AND n.nspname IN ('npay','npay_private') AND NOT EXISTS
 (SELECT FROM pg_index i WHERE i.indrelid=t.oid AND i.indpred IS NULL AND
   (SELECT array_agg(x ORDER BY pos) FROM unnest(i.indkey) WITH ORDINALITY k(x,pos) WHERE pos<=cardinality(c.conkey))=c.conkey)
 LOOP EXECUTE format('CREATE INDEX %I ON %I.%I (%s)','fk_'||md5(f.nspname||f.relname||f.conname),f.nspname,f.relname,f.cols); END LOOP;
END $index$;
