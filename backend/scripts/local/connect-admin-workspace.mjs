import {readPlan} from '../../database/migrations.mjs';
import {accountPool,bootstrapAccounts} from '../../database/accounts.mjs';
import {adminSQL} from './bootstrap-dedicated.mjs';
import {verifyContainer} from './dedicated-container.mjs';

const signatures=[
  'local_passkey_invite(bytea,bytea)','local_passkey_enroll(bytea,uuid,bytea,text,bytea,bigint)','local_passkey_lookup(bytea,text)',
  'issue_local_operator_session(bytea,uuid,text,bigint,bigint,bytea,bytea)','end_local_operator_session(bytea)',
  'mobile_topup_status(uuid,uuid)','mobile_wallet_quote(uuid,uuid,uuid,bigint)','mobile_transfer_history(uuid,text,text,uuid,timestamptz,timestamptz,uuid)','mobile_transfer_timeline(uuid,uuid)',
  'mobile_beneficiaries(uuid,uuid)','mobile_save_beneficiary(uuid,uuid,uuid,integer,text,bytea,bytea)',
  'dashboard_mobile_cases(uuid,uuid[])','mobile_case_detail(uuid,uuid)','dashboard_mobile_document(uuid,bytea,uuid,text)',
  'dashboard_mobile_profile(uuid,bytea,uuid)','dashboard_mobile_review_evidence(uuid,bytea,uuid,boolean,boolean,boolean,boolean,boolean,boolean,text)',
  'dashboard_fixture_cases(uuid,uuid[])','mobile_fixture_cases(uuid,uuid[])',
  'mobile_workspace(uuid,text,timestamptz,uuid)','mobile_register_customer(uuid,uuid,bytea,bytea,bytea,bytea,bytea,bytea,bytea,bytea,date,date,date,uuid,boolean)',
  'dashboard_read(uuid,text,timestamptz,uuid)','dashboard_topups(uuid,timestamptz,uuid)','dashboard_topup_evidence(uuid,uuid)','dashboard_wallet_link(uuid,uuid)',
  'dashboard_agent_wallets(uuid,uuid[],timestamptz,uuid)',
  'dashboard_open_wallet(uuid,uuid,uuid,bigint)','dashboard_funding(uuid,bytea,text,uuid,integer,uuid,bigint,text)',
  'dashboard_kyc(uuid,bytea,uuid,integer,text,text)','dashboard_wallet_activity(uuid,uuid)','dashboard_allocation(uuid,bytea,uuid,uuid,text,bigint,integer)','dashboard_recovery_requests(uuid)'
].map(name=>'npay_private.'+name);
async function install(){
  const org=process.argv[2];
  if(process.argv.length!==3||!/^\w{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(org)||!/^[0-9a-f-]+$/i.test(org))throw Error('Supply the exact Npay ledger organization UUID.');
  verifyContainer();
  process.loadEnvFile(new URL('../../.env',import.meta.url));
  const pool=accountPool(process.env);
  try{await bootstrapAccounts(pool,process.env);}finally{await pool.end();}
  const plan=await readPlan(),feature=plan.find(m=>m.filename==='019_admin_workspace.sql');
  if(!feature)throw Error('Missing dashboard migration.');
  const base=plan.filter(m=>m.sequence<feature.sequence);
  const values=base.map(m=>'('+m.sequence+",'"+m.filename+"','"+m.sha256+"')").join(',');
  const features=plan.filter(m=>m.sequence>=19&&m.sequence<=35);
  if(features.length!==17)throw Error('Missing workspace migration.');
  const latest=features.at(-1).sequence;
  const mismatches=features.map(m=>"(sequence="+m.sequence+" AND (name<>'"+m.filename+"' OR checksum<>'"+m.sha256+"'))").join(' OR ');
  const upgrades=features.map(m=>`SELECT NOT EXISTS(SELECT FROM npay_meta.schema_migrations WHERE sequence=${m.sequence}) AS apply_feature \\gset
    \\if :apply_feature
    SET LOCAL ROLE npay_owner;
    ${m.sql}
    INSERT INTO npay_meta.schema_migrations(sequence,name,checksum,runner_version,duration_ms)
      VALUES(${m.sequence},'${m.filename}','${m.sha256}','dashboard-1',floor(extract(epoch FROM clock_timestamp()-transaction_timestamp())*1000)::int);
    RESET ROLE;
    \\endif`).join('\n');
  const allowed=signatures.map(s=>"'"+s+"'::regprocedure").join(',');
  // psql conditionals and the advisory lock keep simultaneous installers and retries safe.
  const sql=`BEGIN;
    SET LOCAL statement_timeout='45s'; SET LOCAL lock_timeout='8s';
    SELECT pg_advisory_xact_lock(668729);
    DO $$ BEGIN IF current_database()<>'npay_local' OR current_user<>'npay_admin' OR
      NOT EXISTS(SELECT FROM npay.organizations WHERE id='${org}') OR
      (SELECT count(*) FROM npay_app.accounts WHERE role='admin')<>1 OR EXISTS(
       SELECT FROM (VALUES ${values}) expected(n,f,d) LEFT JOIN npay_meta.schema_migrations m
        ON (m.sequence,m.name,m.checksum)=(expected.n,expected.f,expected.d) WHERE m.sequence IS NULL)
      OR EXISTS(SELECT FROM npay_meta.schema_migrations m WHERE m.sequence>19 AND NOT EXISTS(SELECT FROM npay_meta.schema_migrations prev WHERE prev.sequence=m.sequence-1))
      OR EXISTS(SELECT FROM npay_meta.schema_migrations WHERE sequence<4 OR sequence>${latest} OR ${mismatches})
      THEN RAISE EXCEPTION 'Unexpected scope, target or migration history'; END IF; END $$;
    ${upgrades}
    INSERT INTO npay_private.dashboard_scopes(admin_id,organization_id)
      SELECT id,'${org}' FROM npay_app.accounts WHERE role='admin' ON CONFLICT(admin_id) DO NOTHING;
    DO $$ BEGIN IF NOT EXISTS(SELECT FROM npay_private.dashboard_scopes s JOIN npay_app.accounts a ON a.id=s.admin_id WHERE a.role='admin' AND s.organization_id='${org}')
      THEN RAISE EXCEPTION 'Existing admin assignment differs'; END IF; END $$;
    GRANT USAGE ON SCHEMA npay_private TO npay_accounts;
    GRANT EXECUTE ON FUNCTION ${signatures.join(',')} TO npay_accounts;
    DO $$ BEGIN IF EXISTS(SELECT FROM pg_proc p WHERE p.pronamespace='npay_private'::regnamespace
       AND has_function_privilege('npay_accounts',p.oid,'EXECUTE') AND p.oid NOT IN (${allowed}))
       OR has_schema_privilege('npay_accounts','npay','USAGE') THEN RAISE EXCEPTION 'Unexpected runtime privileges'; END IF; END $$;
    COMMIT;`;
  adminSQL('npay_local',sql.replace(/^ +\\/gm,'\\'));
  console.log('Verified migrations 019-035, scope assignment and runtime function grants on npay_local.');
}
install().catch(e=>{console.error(e.code?'Npay workspace configuration failed ('+e.code+').':e.message);process.exitCode=1});
