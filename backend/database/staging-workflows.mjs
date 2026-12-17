import {insertAgent} from './onboarding.mjs';

export async function seedStagingWalletPool(db){
  // The mock provider has a fixed opening balance. Re-running migrations never refills it.
  await db.query(`DO $$ DECLARE org uuid; actor uuid; provider uuid; snap uuid; BEGIN
    IF current_database()<>'npay_staging' OR session_user<>'npay_migrator' THEN RAISE insufficient_privilege; END IF;
    FOR org IN SELECT DISTINCT organization_id FROM npay_private.dashboard_scopes LOOP
      INSERT INTO npay.principals(organization_id,subject,role) VALUES(org,'npay/staging/mock-provider','auditor')
        ON CONFLICT(organization_id,subject) DO NOTHING;
      SELECT id INTO STRICT actor FROM npay.principals WHERE organization_id=org AND subject='npay/staging/mock-provider' AND role='auditor';
      INSERT INTO npay.provider_accounts(organization_id,account_ref,currency) VALUES(org,'NPAY_STAGING_MOCK','AED') ON CONFLICT(organization_id) DO NOTHING;
      SELECT id INTO STRICT provider FROM npay.provider_accounts WHERE organization_id=org AND account_ref='NPAY_STAGING_MOCK';
      INSERT INTO npay.ledger_accounts(organization_id,book,code,currency)
        SELECT org,'CAPACITY',code,'AED' FROM unnest(ARRAY['CAPACITY_SOURCE','TREASURY_AVAILABLE','CAPACITY_CONSUMED']) code ON CONFLICT DO NOTHING;
      IF NOT EXISTS(SELECT FROM npay.journals WHERE organization_id=org AND event_ref='STAGING_MOCK_OPENING') THEN
        INSERT INTO npay.balance_snapshots(organization_id,provider_id,available_minor,as_of,settled_watermark,actor_id,source,digest)
          VALUES(org,provider,2000000,now(),0,actor,'NPAY_STAGING_MOCK',sha256(convert_to(provider::text,'UTF8'))) RETURNING id INTO snap;
        PERFORM npay_private.move(org,actor,provider,'STAGING_MOCK_OPENING',
          npay_private.account(org,'CAPACITY_SOURCE',NULL),npay_private.account(org,'TREASURY_AVAILABLE',NULL),1000000,snap);
      END IF;
    END LOOP;
  END $$`);
}

// Installed by the migration login after the historical schema and dashboard grants.
export async function applyStagingWorkflows(db, registrationMigration) {
  await db.query(`SET LOCAL ROLE npay_app_owner;
    -- PostgreSQL requires recreation when an existing OUT row gains a column.
    DROP FUNCTION IF EXISTS npay_app.create_staging_agent(uuid,text,text,text,uuid,bytea,text,text[],text[],bytea[]);
    CREATE FUNCTION npay_app.create_staging_agent(uuid,text,text,text,uuid,bytea,text,text[],text[],bytea[])
    RETURNS TABLE(id uuid,name text,email text,role text,"agentCode" text) LANGUAGE plpgsql SECURITY DEFINER
    SET search_path=pg_catalog,pg_temp AS $body$
    #variable_conflict use_column
    BEGIN
      IF NOT EXISTS (SELECT FROM npay_app.accounts a WHERE a.id=$5 AND a.role='admin')
         OR $8 IS DISTINCT FROM ARRAY['idFront','idBack','tradeLicense','agreement']
         OR cardinality($9) IS DISTINCT FROM 4 OR cardinality($10) IS DISTINCT FROM 4 THEN
        RAISE insufficient_privilege;
      END IF;
      RETURN QUERY ${insertAgent};
    END $body$;
    CREATE OR REPLACE FUNCTION npay_app.lock_staging_agent(uuid,text) RETURNS TABLE(id uuid,password_hash text)
      LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
        SELECT a.id,a.password_hash FROM npay_app.accounts a WHERE a.role='agent'
        AND (($2 IS NULL AND a.id=$1) OR ($1 IS NULL AND a.email=$2)) FOR UPDATE $$;
    CREATE OR REPLACE FUNCTION npay_app.reset_staging_agent(uuid,text,bytea) RETURNS void
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
      BEGIN
        UPDATE npay_app.accounts SET password_hash=$2 WHERE id=$1 AND role='agent' AND EXISTS (
          SELECT FROM npay_app.agent_access_codes WHERE account_id=$1 AND digest=$3 AND used_at=transaction_timestamp()
          AND revoked_at IS NULL AND expires_at>clock_timestamp());
        IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
      END $$;
    CREATE OR REPLACE FUNCTION npay_app.clear_staging_recovery(uuid) RETURNS void
      LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
        DELETE FROM npay_app.agent_recovery_requests WHERE account_id=$1 $$;
    REVOKE ALL ON FUNCTION npay_app.create_staging_agent(uuid,text,text,text,uuid,bytea,text,text[],text[],bytea[]),
      npay_app.lock_staging_agent(uuid,text),npay_app.reset_staging_agent(uuid,text,bytea),npay_app.clear_staging_recovery(uuid) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION npay_app.create_staging_agent(uuid,text,text,text,uuid,bytea,text,text[],text[],bytea[]),
      npay_app.lock_staging_agent(uuid,text),npay_app.reset_staging_agent(uuid,text,bytea),npay_app.clear_staging_recovery(uuid) TO npay_accounts;
    GRANT UPDATE(token_digest,refresh_digest,expires_at) ON npay_app.sessions TO npay_accounts;
    GRANT SELECT, INSERT(account_id,secret_ciphertext,expires_at), UPDATE(secret_ciphertext,expires_at,last_counter,enabled)
      ON npay_app.agent_authenticator TO npay_accounts;
    GRANT SELECT(issued_by,digest), INSERT(account_id,issued_by,digest,purpose,expires_at),
      UPDATE(issuance_id,issued_by,digest,purpose,expires_at,issued_at,used_at,revoked_at)
      ON npay_app.agent_access_codes TO npay_accounts;
    GRANT INSERT(account_id), UPDATE(requested_at) ON npay_app.agent_recovery_requests TO npay_accounts;
    GRANT SELECT, INSERT(account_id,language), UPDATE(language,updated_at) ON npay_app.mobile_preferences TO npay_accounts;
    GRANT SELECT(account_id,created_by) ON npay_app.agent_onboarding TO npay_accounts;
    GRANT INSERT(id,account_id,request_key,amount_minor), UPDATE(ledger_tracked,status) ON npay_app.top_up_requests TO npay_accounts;
    GRANT SELECT, INSERT(request_id,mime_type,byte_length,sha256,key_id,ciphertext) ON npay_app.top_up_receipts TO npay_accounts;
    GRANT SELECT, INSERT(request_id,sha256,admin_id,action) ON npay_app.top_up_receipt_access TO npay_accounts;
    GRANT INSERT(request_id,admin_id,reason) ON npay_app.top_up_rejections TO npay_accounts;
    GRANT INSERT(id,currency,revision,source,rate,publisher_id,expires_at,request_digest,base_currency,observation_id) ON npay_app.agent_exchange_rates TO npay_accounts;
    GRANT INSERT(id,account_id,category,reference,description_ciphertext,payload_digest), UPDATE(id) ON npay_app.mobile_support_requests TO npay_accounts;
    GRANT INSERT(id,account_id,customer_id,beneficiary_id,amount_minor,beneficiary_version,route), UPDATE(id) ON npay_app.mobile_wallet_drafts TO npay_accounts;
    GRANT SELECT, INSERT(id,account_id,customer_id,beneficiary_id,revision,route,send_minor,fee_minor,receive_minor,rate_id,rate,expires_at),
      UPDATE(stage) ON npay_app.synthetic_wallet_quotes TO npay_accounts;
    GRANT INSERT(account_id,request_id,case_id,payload_digest,profile_ciphertext) ON npay_app.mobile_case_profiles TO npay_accounts;
    GRANT SELECT(singleton), INSERT(key_id), UPDATE(key_id) ON npay_app.mobile_kyc_key TO npay_accounts;
    GRANT INSERT(agent_id,request_key,option_id,institution,branch,delivery_method,source_currency,source_minor,service_fee_minor,receive_currency,
      receive_minor,exchange_rate,sender_fixture,recipient_fixture,quote_observation_id,observed_at,agent_rate_id,customer_id,recipient_instruction,instruction_digest)
      ON npay_app.finxplor_sandbox_drafts TO npay_accounts;
    GRANT SELECT, INSERT(draft_id,agent_id,expires_at), UPDATE(consent_at,evidence_at,confirmed_at)
      ON npay_app.delivery_simulations TO npay_accounts;
    GRANT INSERT(draft_id,agent_id,reviewer_id,decision) ON npay_app.finxplor_sandbox_reviews TO npay_accounts;
    SET LOCAL ROLE npay_owner;
    INSERT INTO npay.branches(organization_id,name,country)
      SELECT DISTINCT organization_id,'Staging test branch','AE' FROM npay_private.dashboard_scopes s
      WHERE NOT EXISTS(SELECT FROM npay.branches WHERE organization_id=s.organization_id);
    GRANT EXECUTE ON FUNCTION npay_private.local_passkey_invite(bytea,bytea),npay_private.local_passkey_enroll(bytea,uuid,bytea,text,bytea,bigint),
      npay_private.local_passkey_lookup(bytea,text),npay_private.issue_local_operator_session(bytea,uuid,text,bigint,bigint,bytea,bytea),
      npay_private.end_local_operator_session(bytea) TO npay_accounts;
    GRANT EXECUTE ON FUNCTION npay_private.dashboard_open_wallet(uuid,uuid,uuid,bigint),
      npay_private.mobile_workspace(uuid,text,timestamptz,uuid),npay_private.mobile_transfer_history(uuid,text,text,uuid,timestamptz,timestamptz,uuid),
      npay_private.mobile_transfer_timeline(uuid,uuid),npay_private.mobile_topup_status(uuid,uuid),
      npay_private.mobile_fixture_cases(uuid,uuid[]),npay_private.mobile_beneficiaries(uuid,uuid),npay_private.mobile_beneficiary_records(uuid,uuid),
      npay_private.mobile_save_beneficiary(uuid,uuid,uuid,integer,text,bytea,bytea),npay_private.mobile_wallet_quote(uuid,uuid,uuid,bigint),
      npay_private.mobile_transfer_customer_ready(uuid,uuid),npay_private.mobile_case_revision_data(uuid,uuid),
      npay_private.dashboard_mobile_document(uuid,bytea,uuid,text),npay_private.dashboard_mobile_profile(uuid,bytea,uuid),
      npay_private.dashboard_mobile_review_requirement(uuid,bytea,uuid,text,text,text,uuid),
      npay_private.dashboard_mobile_review_checklist(uuid,bytea,uuid,jsonb,text,uuid),
      npay_private.dashboard_kyc_mark_review(uuid,bytea,uuid,integer,text),
      npay_private.dashboard_kyc_with_corrections(uuid,bytea,uuid,integer,text,text,jsonb),
      npay_private.dashboard_funding(uuid,bytea,text,uuid,integer,uuid,bigint,text),
      npay_private.dashboard_allocation(uuid,bytea,uuid,uuid,text,bigint,integer) TO npay_accounts`);
  // A later directory migration replaces the beneficiary routine installed by 026.
  // Retarget only its database check, preserving the installed ownership and hold checks.
  const {rows:[{definition}]}=await db.query("SELECT pg_get_functiondef('npay_private.mobile_save_beneficiary(uuid,uuid,uuid,integer,text,bytea,bytea)'::regprocedure) AS definition");
  const localGuard="current_database()<>'npay_local' OR session_user<>'npay_accounts'";
  const stagingGuard="current_database()<>'npay_staging' OR session_user<>'npay_accounts'";
  if(definition.includes(localGuard))await db.query(definition.replace(localGuard,stagingGuard));
  else if(!definition.includes(stagingGuard))throw Error('Unexpected beneficiary database guard');
  // Reuse the reviewed KYC invariants in a separately named staging routine.
  // The original real-registration command retains its local database guard.
  const start=registrationMigration.indexOf('CREATE FUNCTION npay_private.mobile_register_customer(');
  const end=registrationMigration.indexOf('END $$;',start);
  if(start<0 || end<0)throw Error('Missing historical KYC registration function');
  const fixture=registrationMigration.slice(start,end+7)
    .replace('CREATE FUNCTION npay_private.mobile_register_customer','CREATE OR REPLACE FUNCTION npay_private.register_staging_fixture')
    .replace("current_database()<>'npay_local'","current_database()<>'npay_staging'")
    .replace("'NPAY_MOBILE_SMS_OTP'","'NPAY_STAGING_MOCK'")
    .replace("'AGENT_RECORDED_CONSENT'","'NPAY_STAGING_SIMULATION'");
  await db.query(fixture);
  const signature='npay_private.register_staging_fixture(uuid,uuid,bytea,bytea,bytea,bytea,bytea,bytea,bytea,bytea,date,date,date,uuid,boolean)';
  await db.query('REVOKE ALL ON FUNCTION '+signature+' FROM PUBLIC; GRANT EXECUTE ON FUNCTION '+signature+' TO npay_accounts');
  await db.query(`CREATE OR REPLACE FUNCTION npay_private.refresh_staging_mock_balance() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
    BEGIN
      IF current_database()<>'npay_staging' OR session_user<>'npay_worker' THEN RAISE insufficient_privilege; END IF;
      IF NOT pg_try_advisory_xact_lock(668730) THEN RETURN; END IF;
      INSERT INTO npay.balance_snapshots(organization_id,provider_id,available_minor,as_of,settled_watermark,actor_id,source,digest)
        SELECT p.organization_id,p.id,2000000,statement_timestamp(),0,a.id,'NPAY_STAGING_MOCK',
          sha256(convert_to(p.id::text||statement_timestamp()::text,'UTF8'))
        FROM npay.provider_accounts p JOIN npay.principals a ON a.organization_id=p.organization_id
        WHERE p.account_ref='NPAY_STAGING_MOCK' AND a.subject='npay/staging/mock-provider' AND a.role='auditor' AND a.active
        AND NOT EXISTS(SELECT FROM npay.balance_snapshots s WHERE s.provider_id=p.id AND s.available_minor=2000000 AND s.as_of>now()-interval '3 minutes');
    END $$;
    REVOKE ALL ON FUNCTION npay_private.refresh_staging_mock_balance() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION npay_private.refresh_staging_mock_balance() TO npay_worker`);
  await seedStagingWalletPool(db);
}
