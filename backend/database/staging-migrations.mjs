import {readFile,readdir} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {applyStagingWorkflows,seedStagingWalletPool} from './staging-workflows.mjs';
import {readPlan} from './migrations.mjs';
import {accountInput,hashPassword} from './accounts.mjs';

const files = new URL(import.meta.url.includes('/dist/database/')?'../../database/accounts/':'./accounts/',import.meta.url);
const sha = data=>createHash('sha256').update(data).digest('hex');
// The first hosted bootstrap read one CRLF line from each of these two Windows
// files. Both SQL bodies were applied verbatim. Pin both complete byte hashes
// so validation on Linux preserves the original ledger and detects SQL edits.
const firstBootstrap = new Map([
  ['001_accounts.sql', ['ec16e4c7d3c0fe2d4bc48b8121a539c624bdc2fe6a25cd3989f88e8895bc43ad',
                        'b5d04a23c2e0b7ad106c5b05549adf070046a49375885e8af545c9a6bcdd216d']],
  ['002_agent_onboarding.sql', ['0e6ed7d081d4fb22d9f48d1727626c6894f2a93e672dd780f4bb79ac650e9ee2',
                                '4f935458fe72ac69e8d658bb235365f8a024264713e767c047fa181282f5260d']],
]);
export async function stagingPlan() {
  const plan=[];
  for(const [index,name] of (await readdir(files)).filter(n=>n.endsWith('.sql')).sort().entries()){
    if(!name.startsWith(String(index+1).padStart(3,'0')+'_'))throw Error('Invalid account migration sequence');
    const original=await readFile(new URL(name,files),'utf8');
    // Git preserves the historical bytes of 012 and 013 (-text in .gitattributes).
    const preserveBytes=name==='012_finxplor_trial_execution.sql' || name==='013_admin_topups.sql';
    const data=preserveBytes?original:original.replaceAll('\r\n','\n');
    const sql=data.replace(/current_database\(\)\s*<>\s*'npay_local' OR current_user\s*<>\s*'npay_accounts'/g,
      "current_database()<>'npay_staging' OR current_user<>'npay_app_owner'");
    plan.push({kind:'accounts',name,source:sha(data),sql,rendered:sha(sql)});
  }
  for(const file of await readPlan()){
    // Only retarget account-session guards. The local-only transfer bypass
    // and real identity submission routines deliberately retain their guards.
    const sql=[24,26].includes(file.sequence)?file.sql.replace("current_database()<>'npay_local' OR session_user<>'npay_accounts'",
      "current_database()<>'npay_staging' OR session_user<>'npay_accounts'"):file.sql;
    plan.push({kind:'dedicated',name:file.filename,sequence:file.sequence,source:file.sha256,sql,rendered:sha(sql)});
  }
  return plan;
}
async function installed(client,plan) {
  const rows=(await client.query('SELECT kind,name,source,rendered FROM npay_app.staging_migrations ORDER BY kind,name')).rows;
  for(const kind of ['accounts','dedicated']){
    const expected=plan.filter(f=>f.kind===kind);
    for(const [i,row] of rows.filter(r=>r.kind===kind).entries()){
      const f=expected[i];
      if(!f || row.name!==f.name)throw Error('Staging migration sequence mismatch');
      if(row.source===f.source && row.rendered===f.rendered)continue;
      const pinned=kind==='accounts' && firstBootstrap.get(f.name);
      if(!pinned || f.source!==pinned[0] || f.rendered!==pinned[0] ||
         row.source!==pinned[1] || row.rendered!==pinned[1])throw Error('Staging migration history mismatch: '+row.name);
    }
  }
  return new Set(rows.map(r=>r.kind+'/'+r.name));
}
export async function pendingStagingMigrations(client) {
  const plan=await stagingPlan();
  const done=await installed(client,plan);
  return plan.map(f=>f.kind+'/'+f.name).filter(name=>!done.has(name));
}
export async function assertStagingReady(pool) {
  const pending=await pendingStagingMigrations(pool);
  if(pending.length)throw Error('Staging migrations pending: '+pending.join(', '));
  if(!(await pool.query("SELECT 1 FROM npay_app.accounts WHERE role='admin'")).rowCount)throw Error('Staging admin initialization pending');
  await assertStagingWorkflowCapabilities(pool);
}
export async function assertStagingWorkflowCapabilities(pool) {
  const signatures=['npay_app.create_staging_agent(uuid,text,text,text,uuid,bytea,text,text[],text[],bytea[])',
    'npay_app.reset_staging_agent(uuid,text,bytea)','npay_private.dashboard_open_wallet(uuid,uuid,uuid,bigint)',
    'npay_private.mobile_register_customer(uuid,uuid,bytea,bytea,bytea,bytea,bytea,bytea,bytea,bytea,date,date,date,uuid,boolean)'];
  const {rows:missing}=await pool.query(`SELECT signature
    FROM unnest($1::text[]) signature
    WHERE NOT coalesce(has_function_privilege('npay_accounts',to_regprocedure(signature),'EXECUTE'),false)`,[signatures]);
  if(missing.length)throw Error('Staging workflow migration pending: '+missing.map(r=>r.signature).join(', '));
}
export async function assertStagingWorkflowCapabilitiesAsOwner(client) {
  const required=[
    ['npay_app_owner',['npay_app.create_staging_agent(uuid,text,text,text,uuid,bytea,text,text[],text[],bytea[])',
      'npay_app.reset_staging_agent(uuid,text,bytea)']],
    ['npay_owner',['npay_private.dashboard_open_wallet(uuid,uuid,uuid,bigint)',
      'npay_private.mobile_register_customer(uuid,uuid,bytea,bytea,bytea,bytea,bytea,bytea,bytea,bytea,date,date,date,uuid,boolean)']],
  ];
  for(const [role,signatures] of required){
    await client.query(`SET LOCAL ROLE ${role}`);
    const {rows:missing}=await client.query(`SELECT signature FROM unnest($1::text[]) signature
      WHERE NOT coalesce(has_function_privilege('npay_accounts',to_regprocedure(signature),'EXECUTE'),false)`,[signatures]);
    if(missing.length)throw Error('Staging workflow migration pending: '+missing.map(r=>r.signature).join(', '));
  }
}
async function transaction(pool,fn) {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(668729)');
    const value=await fn(client);
    await client.query('COMMIT');return value;
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
export async function migrateStaging(pool) {
  const plan=await stagingPlan();
  return transaction(pool,async c=>{
    await c.query('SET LOCAL ROLE npay_app_owner');
    const exists=(await c.query("SELECT to_regclass('npay_app.staging_migrations') AS t")).rows[0].t;
    if(!exists){
      const occupied=await c.query("SELECT 1 FROM pg_namespace WHERE nspname LIKE 'npay%' UNION ALL SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace");
      if(occupied.rowCount)throw Error('Staging baseline requires a fresh database');
      await c.query(`CREATE SCHEMA npay_app AUTHORIZATION npay_app_owner;
        REVOKE CREATE ON SCHEMA npay_app FROM PUBLIC;
        ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
        CREATE TABLE npay_app.staging_migrations(kind text CHECK(kind IN ('accounts','dedicated')),name text,source text NOT NULL,rendered text NOT NULL,PRIMARY KEY(kind,name));
        CREATE TABLE npay_app.schema_migrations(filename text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())`);
    }
    const done=await installed(c,plan);
    for(const f of plan){
      if(done.has(f.kind+'/'+f.name))continue;
      await c.query(f.kind==='accounts'?'SET LOCAL ROLE npay_app_owner':'SET LOCAL ROLE npay_owner');
      try { await c.query(f.sql); }catch(e){throw Error(f.name+' failed ('+e.code+'): '+e.message);}
      if(f.kind==='dedicated')await c.query("INSERT INTO npay_meta.schema_migrations(sequence,name,checksum,runner_version,duration_ms) VALUES($1,$2,$3,'staging-1',0)",[f.sequence,f.name,f.source]);
      await c.query('SET LOCAL ROLE npay_app_owner');
      if(f.kind==='accounts')await c.query('INSERT INTO npay_app.schema_migrations(filename,checksum) VALUES($1,$2)',[f.name,f.source]);
      await c.query('INSERT INTO npay_app.staging_migrations VALUES($1,$2,$3,$4)',[f.kind,f.name,f.source,f.rendered]);
    }
    await c.query(`SET LOCAL ROLE npay_app_owner;
      CREATE OR REPLACE FUNCTION npay_app.lock_staging_login(uuid,text) RETURNS SETOF uuid
      LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS
      'SELECT id FROM npay_app.accounts WHERE id=$1 AND password_hash=$2 FOR UPDATE';
      REVOKE ALL ON FUNCTION npay_app.lock_staging_login(uuid,text) FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION npay_app.lock_staging_login(uuid,text) TO npay_accounts;
      GRANT USAGE ON SCHEMA npay_app TO npay_accounts;
      REVOKE SELECT ON ALL TABLES IN SCHEMA npay_app FROM npay_accounts;
      GRANT SELECT ON npay_app.staging_migrations,npay_app.accounts,npay_app.sessions,
        npay_app.agent_recovery_requests,npay_app.agent_exchange_rates,npay_app.mobile_case_profiles,
        npay_app.mobile_wallet_drafts,npay_app.mobile_support_requests,
        npay_app.top_up_requests,npay_app.top_up_rejections,npay_app.payout_checks,
        npay_app.payout_check_schedule,npay_app.payout_check_events,npay_app.payout_notification_hints,
        npay_app.finxplor_accounts,npay_app.finxplor_jobs,npay_app.finxplor_observations,npay_app.finxplor_transfer_history,
        npay_app.finxplor_wallet_snapshots,npay_app.finxplor_rate_observations,npay_app.finxplor_quotes,
        npay_app.delivery_recipient_records,npay_app.saved_delivery_recipients,npay_app.available_delivery_recipients,
        npay_app.finxplor_quote_methods,npay_app.finxplor_sandbox_drafts,npay_app.finxplor_sandbox_reviews,
        npay_app.finxplor_trial_orders,npay_app.finxplor_trial_events TO npay_accounts;
      GRANT SELECT (key_id) ON npay_app.agent_onboarding,npay_app.mobile_kyc_key TO npay_accounts;
      GRANT SELECT (request_id,sha256,key_id) ON npay_app.top_up_receipts TO npay_accounts;
      GRANT SELECT (account_id,issuance_id,purpose,issued_at,expires_at,used_at,revoked_at)
        ON npay_app.agent_access_codes TO npay_accounts;
      GRANT INSERT,DELETE ON npay_app.sessions TO npay_accounts;
      SET LOCAL ROLE npay_owner;
      GRANT USAGE ON SCHEMA npay_private TO npay_accounts;
      REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA npay_private FROM npay_accounts;
      GRANT EXECUTE ON FUNCTION npay_private.directory_codes(uuid,text,uuid[]),
        npay_private.mobile_recipient_matches(uuid,uuid,uuid,text,integer),
        npay_private.dashboard_directory_names(uuid,uuid[]),
        npay_private.dashboard_read(uuid,text,timestamptz,uuid),
        npay_private.dashboard_wallet_link(uuid,uuid),npay_private.dashboard_wallet_draft_agents(uuid),
        npay_private.dashboard_mobile_cases(uuid,uuid[]),npay_private.dashboard_fixture_cases(uuid,uuid[]),
        npay_private.dashboard_kyc_review_state(uuid,uuid[]),npay_private.dashboard_topup_evidence(uuid,uuid),
        npay_private.dashboard_topups(uuid,timestamptz,uuid),npay_private.dashboard_wallet_activity(uuid,uuid),
        npay_private.dashboard_recovery_requests(uuid),npay_private.dashboard_agent_wallets(uuid,uuid[],timestamptz,uuid)
        TO npay_accounts`);
    await applyStagingWorkflows(c,plan.find(f=>f.kind==='dedicated' && f.sequence===33).sql);
    return plan.length-done.size;
  });
}
export async function seedStagingAdmin(pool,env) {
  const data=accountInput({name:env.NPAY_ADMIN_NAME,email:env.NPAY_ADMIN_EMAIL,password:env.NPAY_ADMIN_PASSWORD});
  if(data.password.length<20)throw Error('Staging admin password must have at least 20 characters');
  return transaction(pool,async c=>{
    await c.query('SET LOCAL ROLE npay_app_owner');
    const existing=(await c.query("SELECT id,email FROM npay_app.accounts WHERE role='admin'")).rows;
    if(existing.length && (existing.length!==1||existing[0].email!==data.email))throw Error('Unexpected existing staging admin');
    const id=existing[0]?.id??(await c.query("INSERT INTO npay_app.accounts(name,email,password_hash,role) VALUES($1,$2,$3,'admin') RETURNING id",[data.name,data.email,await hashPassword(data.password)])).rows[0].id;
    await c.query('SET LOCAL ROLE npay_owner');
    if(!(await c.query('SELECT 1 FROM npay_private.dashboard_scopes WHERE admin_id=$1',[id])).rowCount){
      const org=randomUUID();
      await c.query('INSERT INTO npay.organizations(id,name) VALUES($1,$2)',[org,'Npay staging']);
      await c.query('INSERT INTO npay_private.dashboard_scopes(admin_id,organization_id) VALUES($1,$2)',[id,org]);
    }
    await c.query(`INSERT INTO npay.branches(organization_id,name,country)
      SELECT organization_id,'Npay staging branch','AE' FROM npay_private.dashboard_scopes s
      WHERE admin_id=$1 AND NOT EXISTS(SELECT FROM npay.branches WHERE organization_id=s.organization_id)`,[id]);
    await seedStagingWalletPool(c);
  });
}
