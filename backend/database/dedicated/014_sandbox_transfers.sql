-- Sandbox money is test currency. These relations have no posting trigger on either financial book.
INSERT INTO npay.currencies(code,scale) VALUES ('USD',2),('EUR',2) ON CONFLICT (code) DO NOTHING;

CREATE TABLE npay_private.sandbox_merchants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL UNIQUE REFERENCES npay.organizations(id) ON DELETE RESTRICT,
  member_id text NOT NULL UNIQUE CHECK(member_id ~ '^[1-9][0-9]{0,18}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by name NOT NULL DEFAULT session_user,
  UNIQUE(organization_id,member_id)
);
CREATE TABLE npay_private.sandbox_instructions (
  id uuid PRIMARY KEY, organization_id uuid NOT NULL, agent_id uuid NOT NULL,
  member_id text NOT NULL, maker_id uuid NOT NULL, quote_id uuid NOT NULL UNIQUE,
  beneficiary_version_id uuid NOT NULL,
  route text NOT NULL CHECK(route IN ('BDT_BKASH','PHP_GCASH')),
  registration_no text NOT NULL CHECK(registration_no ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
  contact_id bigint NOT NULL CHECK(contact_id>0),
  approval_ref text NOT NULL CHECK(approval_ref ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
  network text NOT NULL CHECK(length(network) BETWEEN 1 AND 64),
  profile_digest text NOT NULL CHECK(profile_digest ~ '^[a-f0-9]{64}$'),
  funding_currency text NOT NULL REFERENCES npay.currencies ON DELETE RESTRICT,
  max_debit_minor npay.positive_minor NOT NULL,
  payment_digest bytea NOT NULL CHECK(octet_length(payment_digest)=32),
  input_digest bytea NOT NULL CHECK(octet_length(input_digest)=32),
  terms_digest bytea NOT NULL CHECK(octet_length(terms_digest)=32),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(funding_currency='USD' OR (route='PHP_GCASH' AND funding_currency='EUR')),
  UNIQUE(organization_id,agent_id,id), UNIQUE(organization_id,payment_digest),
  FOREIGN KEY(organization_id,member_id) REFERENCES npay_private.sandbox_merchants(organization_id,member_id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,maker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,quote_id) REFERENCES npay.quotes(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id,beneficiary_version_id) REFERENCES npay.beneficiary_versions(organization_id,agent_id,id) ON DELETE RESTRICT
);
CREATE TABLE npay_private.sandbox_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, agent_id uuid NOT NULL,
  instruction_id uuid NOT NULL UNIQUE, checker_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  approval_key text NOT NULL CHECK(approval_key ~ '^[a-f0-9]{64}$'), UNIQUE(organization_id,checker_id,approval_key),
  FOREIGN KEY(organization_id,agent_id,instruction_id) REFERENCES npay_private.sandbox_instructions(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,checker_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);
CREATE TABLE npay_private.sandbox_transfers (
  id uuid PRIMARY KEY, organization_id uuid NOT NULL, agent_id uuid NOT NULL, actor_id uuid NOT NULL,
  request_no uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(), order_no text CHECK(length(order_no) BETWEEN 1 AND 64),
  submit_key text NOT NULL CHECK(submit_key ~ '^[a-f0-9]{64}$'), consent_digest bytea NOT NULL CHECK(octet_length(consent_digest)=32),
  state text NOT NULL CHECK(state IN ('RESERVED','SUBMITTING','PROVIDER_PENDING','OUTCOME_UNKNOWN','COMPLETED','REVIEW','CANCELLED')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0), next_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(organization_id,agent_id,id), UNIQUE(organization_id,actor_id,submit_key), UNIQUE(organization_id,order_no),
  FOREIGN KEY(organization_id,agent_id,id) REFERENCES npay_private.sandbox_instructions(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);
CREATE INDEX sandbox_due ON npay_private.sandbox_transfers(organization_id,next_at,id)
 WHERE state IN ('RESERVED','SUBMITTING','PROVIDER_PENDING','OUTCOME_UNKNOWN');
CREATE TABLE npay_private.sandbox_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, agent_id uuid NOT NULL,
  transfer_id uuid NOT NULL, actor_id uuid NOT NULL, operation text NOT NULL CHECK(operation IN ('SUBMIT','QUERY')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(organization_id,agent_id,transfer_id,id),
  FOREIGN KEY(organization_id,agent_id,transfer_id) REFERENCES npay_private.sandbox_transfers(organization_id,agent_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);
CREATE TABLE npay_private.sandbox_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, agent_id uuid NOT NULL,
  transfer_id uuid NOT NULL, attempt_id uuid NOT NULL UNIQUE, actor_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('ACCEPTED','UNKNOWN','NOT_SENT','OBSERVED')),
  provider_status text, order_no text, contact_id text, network text, funding_currency text, funding_minor bigint CHECK(funding_minor>=0),
  received_currency text, received_minor bigint CHECK(received_minor>=0), fee_currency text, fee_minor bigint CHECK(fee_minor>=0),
  digest bytea NOT NULL CHECK(octet_length(digest)=32), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(organization_id,agent_id,transfer_id,attempt_id) REFERENCES npay_private.sandbox_attempts(organization_id,agent_id,transfer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);
CREATE INDEX sandbox_observation_history ON npay_private.sandbox_observations(transfer_id,created_at,id);
ALTER TABLE npay_private.sandbox_transfers ADD COLUMN applied_attempt_id uuid,
  ADD FOREIGN KEY(organization_id,agent_id,id,applied_attempt_id)
  REFERENCES npay_private.sandbox_attempts(organization_id,agent_id,transfer_id,id) ON DELETE RESTRICT;
CREATE TABLE npay_private.sandbox_backing_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, agent_id uuid NOT NULL,
  transfer_id uuid NOT NULL UNIQUE, attempt_id uuid NOT NULL UNIQUE, actor_id uuid NOT NULL,
  currency text NOT NULL REFERENCES npay.currencies ON DELETE RESTRICT, available_minor bigint NOT NULL CHECK(available_minor>0),
  provider_time text NOT NULL CHECK(length(provider_time) BETWEEN 1 AND 64), observed_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(), digest bytea NOT NULL CHECK(octet_length(digest)=32),
  FOREIGN KEY(organization_id,agent_id,transfer_id,attempt_id) REFERENCES npay_private.sandbox_attempts(organization_id,agent_id,transfer_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,actor_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT
);

DO $security$
DECLARE relation_name text;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY['sandbox_merchants','sandbox_instructions','sandbox_approvals','sandbox_transfers','sandbox_attempts','sandbox_observations','sandbox_backing_checks'] LOOP
    EXECUTE format('ALTER TABLE npay_private.%I ENABLE ROW LEVEL SECURITY',relation_name);
    EXECUTE format('ALTER TABLE npay_private.%I FORCE ROW LEVEL SECURITY',relation_name);
    EXECUTE format('CREATE POLICY internal ON npay_private.%I TO npay_owner USING(true) WITH CHECK(true)',relation_name);
    IF relation_name <> 'sandbox_transfers' THEN
      EXECUTE format('CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON npay_private.%I FOR EACH ROW EXECUTE FUNCTION npay_private.immutable()',relation_name);
    END IF;
  END LOOP;
END $security$;

-- Shared by proposal, checker approval, reservation and the final database check before network dispatch.
CREATE FUNCTION npay_private.sandbox_eligible(q npay.quotes, revision_ uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (
    SELECT FROM npay.agents a
    JOIN npay.organizations o ON o.id=a.organization_id
    JOIN npay.customers c ON c.agent_id=a.id AND c.id=q.customer_id
    JOIN npay.kyc_cases k ON k.id=q.case_id AND k.customer_id=c.id
    JOIN npay.beneficiaries b ON b.id=q.beneficiary_id AND b.customer_id=c.id
    JOIN npay.beneficiary_versions v ON v.id=revision_ AND v.beneficiary_id=b.id AND v.revision=b.version
    JOIN npay.policies p ON p.id=q.policy_id AND p.route=b.route
    WHERE a.id=q.agent_id AND a.organization_id=q.organization_id AND a.status='ACTIVE' AND NOT o.frozen
      AND c.consent_at IS NOT NULL AND c.phone_verified_at IS NOT NULL
      AND k.status='APPROVED' AND current_date BETWEEN k.issued_on AND k.valid_until AND k.screening_clear AND k.verified_at IS NOT NULL
      AND EXISTS(SELECT FROM npay.principals WHERE id=k.reviewer_id AND role='compliance' AND active)
      AND NOT EXISTS(SELECT FROM npay.kyc_cases WHERE customer_id=c.id AND version>k.version)
      AND (SELECT count(*) FROM npay.kyc_documents WHERE case_id=k.id AND quality_pass)=2
      AND (SELECT count(*) FROM npay.identity_checks WHERE case_id=k.id AND passed)=3
      AND v.route=b.route AND b.version=q.beneficiary_version AND q.total_minor<=a.limit_minor AND q.send_minor<=p.limit_minor
      AND q.fee_minor=p.fee_minor AND q.receive_minor=round(q.send_minor*p.rate) AND q.target_currency=left(b.route,3)
      AND NOT EXISTS(SELECT FROM npay.policies WHERE organization_id=o.id AND route=p.route AND version>p.version AND approved_at<=now())
      AND NOT EXISTS(SELECT FROM npay.holds WHERE agent_id=a.id AND active AND transfer_id IS NULL)
      AND NOT EXISTS(SELECT FROM npay.reconciliation_items WHERE organization_id=o.id AND resolved_at IS NULL)
  )
$$;

CREATE FUNCTION npay_private.prepare_sandbox_instruction(
  intent uuid, beneficiary uuid, route_ text, send_ npay.positive_minor, registration_ text, contact_ bigint,
  member_ text, approval_ text, profile_ text, network_ text, funding_ text, maximum_ npay.positive_minor,
  expires_ timestamptz, payment_ text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE b npay.beneficiaries; p npay.policies; q npay.quotes; old_ npay_private.sandbox_instructions;
  revision_ uuid; case_ uuid; actor uuid; input_ bytea; terms_ bytea;
BEGIN
  SELECT * INTO STRICT b FROM npay.beneficiaries WHERE id=beneficiary AND organization_id=nullif(current_setting('npay.organization',true),'')::uuid;
  actor:=npay_private.authorize(b.organization_id,b.agent_id,ARRAY['maker']);
  PERFORM npay_private.lock_org(b.organization_id);
  IF payment_ IS NULL OR payment_ !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' OR network_ IS NULL OR length(network_) NOT BETWEEN 1 AND 64 THEN RAISE invalid_parameter_value; END IF;
  input_:=sha256(convert_to(jsonb_build_array(beneficiary,route_,send_,registration_,contact_,member_,approval_,profile_,network_,funding_,maximum_,extract(epoch FROM expires_),payment_)::text,'UTF8'));
  SELECT * INTO old_ FROM npay_private.sandbox_instructions WHERE id=intent;
  IF FOUND THEN
    IF old_.maker_id<>actor OR old_.input_digest<>input_ THEN RAISE unique_violation; END IF;
    RETURN intent;
  END IF;
  IF b.route<>route_ OR expires_<=clock_timestamp() OR expires_>clock_timestamp()+interval '24 hours' OR
     NOT EXISTS(SELECT FROM npay_private.sandbox_merchants WHERE organization_id=b.organization_id AND member_id=member_) THEN RAISE check_violation; END IF;
  SELECT * INTO STRICT p FROM npay.policies WHERE organization_id=b.organization_id AND route=b.route AND approved_at<=now() ORDER BY version DESC LIMIT 1;
  SELECT id INTO STRICT revision_ FROM npay.beneficiary_versions WHERE beneficiary_id=b.id AND revision=b.version;
  SELECT id INTO STRICT case_ FROM npay.kyc_cases WHERE customer_id=b.customer_id ORDER BY version DESC,created_at DESC LIMIT 1;
  INSERT INTO npay.quotes(organization_id,agent_id,customer_id,case_id,beneficiary_id,beneficiary_version,policy_id,send_minor,fee_minor,total_minor,receive_minor,target_currency,expires_at)
    VALUES(b.organization_id,b.agent_id,b.customer_id,case_,b.id,b.version,p.id,send_,p.fee_minor,send_+p.fee_minor,round(send_*p.rate),left(b.route,3),expires_) RETURNING * INTO q;
  IF NOT npay_private.sandbox_eligible(q,revision_) THEN RAISE check_violation; END IF;
  terms_:=sha256(input_||uuid_send(q.id)||uuid_send(revision_)||int8send(q.receive_minor)||int8send(q.total_minor));
  INSERT INTO npay_private.sandbox_instructions(id,organization_id,agent_id,member_id,maker_id,quote_id,beneficiary_version_id,route,registration_no,contact_id,approval_ref,profile_digest,network,funding_currency,max_debit_minor,payment_digest,input_digest,terms_digest)
    VALUES(intent,b.organization_id,b.agent_id,member_,actor,q.id,revision_,route_,registration_,contact_,approval_,profile_,network_,funding_,maximum_,sha256(convert_to(payment_,'UTF8')),input_,terms_);
  RETURN intent;
END $$;
