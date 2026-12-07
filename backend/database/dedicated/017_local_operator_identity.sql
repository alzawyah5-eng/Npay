-- The workstation issuer verifies WebAuthn. The independent issuer secret is sealed to its Windows account.
CREATE TABLE npay_private.local_passkey_issuer (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK(name='npay-local'),
  key_digest bytea NOT NULL CHECK(octet_length(key_digest)=32),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), created_by name NOT NULL DEFAULT session_user
);
CREATE TABLE npay_private.local_operator_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, principal_id uuid NOT NULL,
  operator_name text NOT NULL CHECK(length(operator_name) BETWEEN 2 AND 100), enrolled_role text NOT NULL CHECK(enrolled_role IN ('agent','maker','checker')),
  agent_id uuid, invite_digest bytea UNIQUE CHECK(octet_length(invite_digest)=32), invite_until timestamptz NOT NULL,
  credential_id text UNIQUE CHECK(credential_id ~ '^[A-Za-z0-9_-]{1,1400}$'), public_key bytea CHECK(octet_length(public_key) BETWEEN 32 AND 2048),
  sign_count bigint NOT NULL DEFAULT 0 CHECK(sign_count BETWEEN 0 AND 4294967295), enrolled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), created_by name NOT NULL DEFAULT session_user, revoked_at timestamptz,
  CHECK((enrolled_role='agent')=(agent_id IS NOT NULL)),
  CHECK((enrolled_at IS NULL AND credential_id IS NULL AND public_key IS NULL AND invite_digest IS NOT NULL) OR
        (enrolled_at IS NOT NULL AND credential_id IS NOT NULL AND public_key IS NOT NULL AND invite_digest IS NULL)),
  UNIQUE(organization_id,principal_id,id),
  FOREIGN KEY(organization_id,principal_id) REFERENCES npay.principals(organization_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id,agent_id) REFERENCES npay.agents(organization_id,id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX local_operator_current_key ON npay_private.local_operator_keys(principal_id) WHERE revoked_at IS NULL;
CREATE TABLE npay_private.local_operator_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, principal_id uuid NOT NULL, key_id uuid NOT NULL,
  token_digest bytea NOT NULL UNIQUE CHECK(octet_length(token_digest)=32), challenge_digest bytea NOT NULL UNIQUE CHECK(octet_length(challenge_digest)=32),
  verified_at timestamptz NOT NULL, expires_at timestamptz NOT NULL CHECK(expires_at>verified_at AND expires_at<=verified_at+interval '15 minutes'),
  revoked_at timestamptz, FOREIGN KEY(organization_id,principal_id,key_id) REFERENCES npay_private.local_operator_keys(organization_id,principal_id,id) ON DELETE RESTRICT
);
CREATE INDEX local_sessions_by_key ON npay_private.local_operator_sessions(key_id,expires_at);
DO $security$
DECLARE relation_name text;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY['local_passkey_issuer','local_operator_keys','local_operator_sessions'] LOOP
    EXECUTE format('ALTER TABLE npay_private.%I ENABLE ROW LEVEL SECURITY',relation_name);
    EXECUTE format('ALTER TABLE npay_private.%I FORCE ROW LEVEL SECURITY',relation_name);
    EXECUTE format('CREATE POLICY owner_access ON npay_private.%I TO npay_owner USING(true) WITH CHECK(true)',relation_name);
    EXECUTE format('REVOKE ALL ON npay_private.%I FROM PUBLIC,npay_api,npay_worker,npay_reconciler,npay_auditor',relation_name);
  END LOOP;
END $security$;

CREATE FUNCTION npay_private.check_local_issuer(secret_ bytea) RETURNS void
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF octet_length(secret_) IS DISTINCT FROM 32 OR NOT EXISTS(SELECT FROM npay_private.local_passkey_issuer WHERE key_digest=sha256(secret_)) THEN
    RAISE insufficient_privilege;
  END IF;
END $$;
CREATE FUNCTION npay_private.local_operator_active(k npay_private.local_operator_keys) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT k.revoked_at IS NULL AND EXISTS(SELECT FROM npay.principals p LEFT JOIN npay.agents a ON a.id=p.agent_id
    WHERE p.id=k.principal_id AND p.organization_id=k.organization_id AND p.active AND p.role=k.enrolled_role
      AND p.agent_id IS NOT DISTINCT FROM k.agent_id AND (p.role<>'agent' OR a.status='ACTIVE'))
$$;
CREATE FUNCTION npay_private.local_passkey_invite(secret_ bytea, invite_ bytea) RETURNS TABLE(id uuid,operator_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  PERFORM npay_private.check_local_issuer(secret_);
  RETURN QUERY SELECT k.id,k.operator_name FROM npay_private.local_operator_keys k WHERE k.invite_digest=invite_
    AND k.invite_until>clock_timestamp() AND npay_private.local_operator_active(k);
END $$;
CREATE FUNCTION npay_private.local_passkey_enroll(secret_ bytea, handle_ uuid, invite_ bytea, credential_ text, pub_ bytea, counter_ bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  PERFORM npay_private.check_local_issuer(secret_);
  UPDATE npay_private.local_operator_keys k SET credential_id=credential_,public_key=pub_,sign_count=counter_,enrolled_at=clock_timestamp(),invite_digest=NULL
    WHERE k.id=handle_ AND k.invite_digest=invite_ AND k.invite_until>clock_timestamp() AND npay_private.local_operator_active(k);
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
END $$;
CREATE FUNCTION npay_private.local_passkey_lookup(secret_ bytea,credential_ text) RETURNS TABLE(id uuid,public_key bytea,sign_count bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  PERFORM npay_private.check_local_issuer(secret_);
  RETURN QUERY SELECT k.id,k.public_key,k.sign_count FROM npay_private.local_operator_keys k WHERE k.credential_id=credential_
    AND npay_private.local_operator_active(k);
END $$;
CREATE FUNCTION npay_private.issue_local_operator_session(secret_ bytea,handle_ uuid,credential_ text,old_count bigint,new_count bigint,challenge_ bytea,token_ bytea)
RETURNS TABLE(operator_role text,expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE k npay_private.local_operator_keys; verified timestamptz:=clock_timestamp(); expiry timestamptz;
BEGIN
  PERFORM npay_private.check_local_issuer(secret_);
  SELECT * INTO STRICT k FROM npay_private.local_operator_keys WHERE id=handle_ AND credential_id=credential_ FOR UPDATE;
  IF NOT npay_private.local_operator_active(k) OR k.sign_count IS DISTINCT FROM old_count OR new_count IS NULL OR new_count<0 OR
    ((k.sign_count<>0 OR new_count<>0) AND new_count<=k.sign_count) THEN RAISE insufficient_privilege; END IF;
  expiry:=verified+CASE WHEN k.enrolled_role='agent' THEN interval '15 minutes' ELSE interval '5 minutes' END;
  UPDATE npay_private.local_operator_keys SET sign_count=new_count WHERE id=k.id;
  INSERT INTO npay_private.local_operator_sessions(organization_id,principal_id,key_id,token_digest,challenge_digest,verified_at,expires_at)
    VALUES(k.organization_id,k.principal_id,k.id,token_,challenge_,verified,expiry);
  RETURN QUERY SELECT k.enrolled_role,expiry;
END $$;
CREATE FUNCTION npay_private.local_operator_principal(token_ bytea) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT s.principal_id FROM npay_private.local_operator_sessions s JOIN npay_private.local_operator_keys k ON k.id=s.key_id
    WHERE s.token_digest=token_ AND s.revoked_at IS NULL AND s.expires_at>statement_timestamp() AND npay_private.local_operator_active(k)
$$;
CREATE FUNCTION npay_private.end_local_operator_session(token_ bytea) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  UPDATE npay_private.local_operator_sessions SET revoked_at=clock_timestamp() WHERE token_digest=token_ AND revoked_at IS NULL
$$;
REVOKE ALL ON FUNCTION npay_private.check_local_issuer(bytea),npay_private.local_operator_active(npay_private.local_operator_keys),
  npay_private.local_passkey_invite(bytea,bytea),npay_private.local_passkey_enroll(bytea,uuid,bytea,text,bytea,bigint),
  npay_private.local_passkey_lookup(bytea,text),npay_private.issue_local_operator_session(bytea,uuid,text,bigint,bigint,bytea,bytea),
  npay_private.local_operator_principal(bytea),npay_private.end_local_operator_session(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.local_passkey_invite(bytea,bytea),npay_private.local_passkey_enroll(bytea,uuid,bytea,text,bytea,bigint),
  npay_private.local_passkey_lookup(bytea,text),npay_private.issue_local_operator_session(bytea,uuid,text,bigint,bigint,bytea,bytea),
  npay_private.local_operator_principal(bytea),npay_private.end_local_operator_session(bytea) TO npay_api;
