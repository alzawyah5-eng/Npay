CREATE FUNCTION npay_private.session_principal(token_hash bytea) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT p.id FROM npay.sessions s JOIN npay.principals p ON p.id=s.principal_id
 LEFT JOIN npay.agents a ON a.id=p.agent_id
 WHERE s.token_digest=token_hash AND s.revoked_at IS NULL AND s.expires_at>now() AND p.active
 AND (p.role<>'agent' OR a.status='ACTIVE') AND (p.role NOT IN ('maker','checker') OR s.mfa_at>=now()-interval '5 minutes')
$$;
GRANT EXECUTE ON FUNCTION npay_private.session_principal(bytea) TO npay_api;
CREATE FUNCTION npay_private.worker_scopes() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT id FROM npay.principals WHERE active AND role='worker' ORDER BY id
$$;
GRANT EXECUTE ON FUNCTION npay_private.worker_scopes() TO npay_worker;
CREATE TABLE npay_private.observation_inbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,evidence_id uuid NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz,
 FOREIGN KEY(organization_id,evidence_id) REFERENCES npay.provider_evidence(organization_id,id) ON DELETE RESTRICT);
CREATE INDEX pending_observations ON npay_private.observation_inbox(created_at,id) WHERE processed_at IS NULL;
CREATE FUNCTION npay_private.enqueue_observation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN INSERT INTO npay_private.observation_inbox(organization_id,evidence_id) VALUES(NEW.organization_id,NEW.id);RETURN NEW; END $$;
CREATE TRIGGER enqueue AFTER INSERT ON npay.provider_evidence FOR EACH ROW EXECUTE FUNCTION npay_private.enqueue_observation();
CREATE FUNCTION npay_private.process_observation() RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE o uuid:=nullif(current_setting('npay.organization',true),'')::uuid; item npay_private.observation_inbox; e npay.provider_evidence; t npay.transfers;actor uuid;
BEGIN actor:=npay_private.authorize(o,NULL,ARRAY['worker']);PERFORM npay_private.lock_org(o);
 SELECT * INTO item FROM npay_private.observation_inbox WHERE organization_id=o AND processed_at IS NULL ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT * INTO STRICT e FROM npay.provider_evidence WHERE id=item.evidence_id;
 SELECT * INTO STRICT t FROM npay.transfers WHERE id=e.transfer_id;
 IF e.verified AND e.outcome NOT IN ('RETURN_CLEARED','REFUND_CLEARED') THEN
 BEGIN
 IF (t.status='DEFINITELY_FAILED' AND e.outcome='PAID') OR (t.status IN ('COMPLETED','RETURNED','REFUNDED') AND e.outcome='NO_DEBIT') OR
 (e.outcome='PAID' AND NOT EXISTS(SELECT FROM npay.reservations WHERE transfer_id=t.id AND amount_minor=e.amount_minor AND e.currency='AED')) THEN RAISE check_violation;END IF;
 PERFORM npay_private.transition_transfer(t.id,t.version,e.id);
 EXCEPTION WHEN check_violation OR no_data_found THEN
 INSERT INTO npay.reconciliation_items(organization_id,transfer_id,provider_id,reason,actor_id,source,digest) VALUES(o,t.id,e.provider_id,'Conflicting provider evidence',actor,e.source,e.digest);
 UPDATE npay.organizations SET frozen=true,version=version+1 WHERE id=o;
 END;
 END IF;
 UPDATE npay_private.observation_inbox SET processed_at=now() WHERE id=item.id;
 RETURN item.id;
END $$;
GRANT EXECUTE ON FUNCTION npay_private.process_observation() TO npay_worker;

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
