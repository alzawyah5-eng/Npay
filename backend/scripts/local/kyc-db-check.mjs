import { accountPool } from '../../database/accounts.mjs';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

// Read-only smoke check. accountPool rejects every target except npay_local on loopback:5433.
const pool = accountPool(process.env);
try {
  const { rows: [identity] } = await pool.query(`
    SELECT current_database() AS database,
           session_user AS role,
           current_setting('server_version') AS version,
           EXISTS (SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='npay' AND c.relname='kyc_cases' AND c.relkind IN ('r','p')) AS cases_table,
           EXISTS (SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='npay' AND c.relname='kyc_documents' AND c.relkind IN ('r','p')) AS documents_table,
           EXISTS (SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='npay' AND c.relname='customer_onboarding_consents' AND c.relkind IN ('r','p')) AS consent_table,
           EXISTS (SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='npay_app' AND c.relname='mobile_case_profiles' AND c.relkind IN ('r','p')) AS encrypted_profile_table,
           EXISTS (SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='npay_app' AND c.relname='mobile_kyc_key' AND c.relkind IN ('r','p')) AS key_integrity_table,
           EXISTS (SELECT FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='npay_private' AND p.proname='mobile_register_customer' AND p.pronargs=15) AS registration_command,
           to_regprocedure('npay_private.dashboard_mobile_document(uuid,bytea,uuid,text)') IS NOT NULL AS document_command,
           coalesce(has_function_privilege(session_user,to_regprocedure('npay_private.dashboard_mobile_document(uuid,bytea,uuid,text)'),'EXECUTE'),false) AS document_execute,
           coalesce((SELECT position('npay.access_events(organization_id,agent_id' IN p.prosrc)=0 FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure('npay_private.dashboard_mobile_document(uuid,bytea,uuid,text)')),false) AS document_audit_compatible,
           to_regprocedure('npay_private.dashboard_mobile_profile(uuid,bytea,uuid)') IS NOT NULL AS profile_command,
           coalesce(has_function_privilege(session_user,to_regprocedure('npay_private.dashboard_mobile_profile(uuid,bytea,uuid)'),'EXECUTE'),false) AS profile_execute,
           to_regprocedure('npay_private.dashboard_mobile_review_evidence(uuid,bytea,uuid,boolean,boolean,boolean,boolean,boolean,boolean,text)') IS NOT NULL AS evidence_command,
           coalesce(has_function_privilege(session_user,to_regprocedure('npay_private.dashboard_mobile_review_evidence(uuid,bytea,uuid,boolean,boolean,boolean,boolean,boolean,boolean,text)'),'EXECUTE'),false) AS evidence_execute,
           coalesce(has_function_privilege(session_user,to_regprocedure('npay_private.dashboard_mobile_review_checklist(uuid,bytea,uuid,jsonb,text)'),'EXECUTE'),false) AS checklist_execute,
           coalesce(has_function_privilege(session_user,to_regprocedure('npay_private.dashboard_kyc_review_state(uuid,uuid[])'),'EXECUTE'),false) AS review_state_execute,
           coalesce(has_function_privilege(session_user,to_regprocedure('npay_private.dashboard_kyc_with_corrections(uuid,bytea,uuid,integer,text,text,jsonb)'),'EXECUTE'),false) AS corrections_execute,
           coalesce(has_function_privilege(session_user,to_regprocedure('npay_private.dashboard_customer_phone_verified(uuid,bytea,uuid)'),'EXECUTE'),false) AS phone_state_execute,
           coalesce((SELECT pg_get_function_result(p.oid) LIKE '%phone_verified boolean%' FROM pg_proc p WHERE p.oid=to_regprocedure('npay_private.mobile_case_revision_data(uuid,uuid)')),false) AS revision_phone_state,
           has_table_privilege(session_user,'npay_app.mobile_case_profiles','SELECT') AS profile_ciphertext_read,
           has_table_privilege(session_user,'npay_app.agent_onboarding','SELECT') AS onboarding_key_source_read,
           has_table_privilege(session_user,'npay_app.top_up_receipts','SELECT') AS receipt_key_source_read,
           has_table_privilege(session_user,'npay_app.mobile_kyc_key','SELECT') AS kyc_key_source_read,
           pg_has_role(session_user,'npay_owner','MEMBER') AS runtime_is_owner_member,
           (SELECT rolsuper OR rolbypassrls FROM pg_catalog.pg_roles WHERE rolname=session_user) AS runtime_privileged_bypass,
           (SELECT pg_catalog.pg_get_userbyid(p.proowner) FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure('npay_private.dashboard_mobile_document(uuid,bytea,uuid,text)')) AS document_function_owner,
           (SELECT pg_catalog.pg_get_userbyid(p.proowner) FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure('npay_private.dashboard_mobile_profile(uuid,bytea,uuid)')) AS profile_function_owner,
           (SELECT pg_catalog.pg_get_userbyid(p.proowner) FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure('npay_private.dashboard_mobile_review_evidence(uuid,bytea,uuid,boolean,boolean,boolean,boolean,boolean,boolean,text)')) AS evidence_function_owner,
           (SELECT coalesce(p.proacl::text,'DEFAULT') FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure('npay_private.dashboard_mobile_document(uuid,bytea,uuid,text)')) AS document_function_acl,
           (SELECT coalesce(p.proacl::text,'DEFAULT') FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure('npay_private.dashboard_mobile_profile(uuid,bytea,uuid)')) AS profile_function_acl,
           (SELECT coalesce(p.proacl::text,'DEFAULT') FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure('npay_private.dashboard_mobile_review_evidence(uuid,bytea,uuid,boolean,boolean,boolean,boolean,boolean,boolean,text)')) AS evidence_function_acl,
           has_schema_privilege(session_user,'npay_private','USAGE') AS private_schema_usage,
           has_schema_privilege(session_user,'npay_app','USAGE') AS app_schema_usage
  `);
  if (identity.database !== 'npay_local' || identity.role !== 'npay_accounts') {
    throw new Error('KYC check refused an unexpected database target.');
  }
  const keyIds = (await pool.query(`
    SELECT key_id FROM npay_app.agent_onboarding
    UNION SELECT key_id FROM npay_app.top_up_receipts
    UNION SELECT key_id FROM npay_app.mobile_kyc_key
  `)).rows;
  const key = await readFile(new URL('../../private/agent-onboarding-v1.key', import.meta.url));
  const fingerprint = createHash('sha256').update(key).digest('hex');
  identity.encryption_key_integrity = key.length === 32 && keyIds.every(row => row.key_id === fingerprint);
  console.log(JSON.stringify(identity, null, 2));
  if (identity.encryption_key_integrity !== true || Object.entries(identity).some(([key, value]) => key.endsWith('_table') || key.endsWith('_command') || key.endsWith('_execute') || key.endsWith('_read') || key.endsWith('_compatible') || key === 'revision_phone_state' ? value !== true : false)) {
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
