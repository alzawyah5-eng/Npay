import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { checkIdentity, connectionSettings, verifyLocalMode } from '../../database/target.mjs';
import { pending, readPlan, history, migrate } from '../../database/migrations.mjs';
import { verifyContainer } from './dedicated-container.mjs';

const recorded = '849d2e0ab670d3163a7156bc998b97f0aa08b7c391a2166d08b68d1c105a0665';
const current039 = '91aaf57b1ff1cc5a2bc67353aae226cfe01886c9b080d58d336db73847dfe2fa';
const backupURL = new URL('../../private/backups/npay_local-1796995889012.gcm', import.meta.url);
const migrationURL = new URL('../../database/dedicated/039_kyc_checklist_corrections.sql', import.meta.url);
const kycFunctions = [
  'dashboard_mobile_review_checklist',
  'dashboard_kyc_with_corrections',
  'dashboard_kyc_review_state',
  'link_kyc_correction_response',
];
let stage='authorization';

function verifyBackup(encrypted, key) {
  assert.equal(key.length, 32, 'Protected backup key is unavailable.');
  assert.ok(encrypted.length > 64, 'Protected backup is incomplete.');
  const decipher = createDecipheriv('aes-256-gcm', key, encrypted.subarray(0, 12));
  decipher.setAuthTag(encrypted.subarray(12, 28));
  const clear = Buffer.concat([decipher.update(encrypted.subarray(28)), decipher.final()]);
  assert.equal(clear.subarray(0, 4).toString(), 'NPY2', 'Protected backup format is not recognized.');
  const end = 8 + clear.readUInt32BE(4);
  assert.ok(end < clear.length, 'Protected backup catalog is incomplete.');
  const catalog = JSON.parse(clear.subarray(8, end).toString('utf8'));
  assert.equal(clear.subarray(end, end + 5).toString(), 'PGDMP', 'Backup archive signature is invalid.');
  assert.ok(catalog.history.some(row => row.sequence === 39 && row.name === '039_kyc_checklist_corrections.sql' && row.checksum === recorded),
    'Protected backup does not capture the expected pre-repair database history.');
  return createHash('sha256').update(encrypted).digest('hex');
}

function functionBody(sql, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = sql.match(new RegExp(`CREATE FUNCTION npay_private\\.${escaped}\\([\\s\\S]*?AS \\$\\$([\\s\\S]*?)\\$\\$;`, 'i'));
  assert.ok(match, `Expected function definition ${name} is absent from migration SQL.`);
  return match[1].trim();
}

async function verifyCatalog(client, sql) {
  stage='KYC 039 table structure and RLS';
  const tables = (await client.query(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) owner,
      (SELECT count(*)::int FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) columns
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='npay' AND c.relname IN ('kyc_requirement_reviews','kyc_correction_requests','kyc_correction_items','kyc_correction_responses') ORDER BY c.relname`)).rows;
  assert.deepEqual(tables.map(t => [t.relname,t.columns,t.relrowsecurity,t.relforcerowsecurity,t.owner]), [
    ['kyc_correction_items',8,true,true,'npay_owner'],
    ['kyc_correction_requests',9,true,true,'npay_owner'],
    ['kyc_correction_responses',8,true,true,'npay_owner'],
    ['kyc_requirement_reviews',10,true,true,'npay_owner'],
  ], 'The four migration 039 tables do not match the audited Npay catalog.');

  stage='KYC 039 validated constraints';
  const constraints = (await client.query(`SELECT c.relname,con.contype,count(*)::int count,bool_and(con.convalidated) validated
    FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid WHERE c.relnamespace='npay'::regnamespace
      AND c.relname IN ('kyc_requirement_reviews','kyc_correction_requests','kyc_correction_items','kyc_correction_responses')
    GROUP BY c.relname,con.contype ORDER BY c.relname,con.contype`)).rows;
  assert.ok(constraints.length >= 16 && constraints.every(c => c.validated), 'KYC correction constraints are missing or unvalidated.');
  stage='KYC 039 RLS policies';
  const policies = (await client.query(`SELECT count(*)::int count FROM pg_policies WHERE schemaname='npay'
    AND tablename IN ('kyc_requirement_reviews','kyc_correction_requests','kyc_correction_items','kyc_correction_responses')`)).rows[0].count;
  assert.equal(policies,8,'KYC correction RLS policy inventory differs from the audited state.');
  stage='KYC 039 immutable triggers';
  const triggers = (await client.query(`SELECT count(*)::int count FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE NOT t.tgisinternal AND n.nspname='npay'
    AND c.relname IN ('kyc_requirement_reviews','kyc_correction_requests','kyc_correction_items','kyc_correction_responses')`)).rows[0].count;
  assert.equal(triggers,4,'KYC correction immutability trigger inventory differs from the audited state.');
  stage='KYC 039 indexes';
  const expectedIndexes=['kyc_review_case_time','kyc_correction_queue','kyc_correction_items_request','kyc_correction_response_case'];
  const indexes=(await client.query(`SELECT indexname FROM pg_indexes WHERE schemaname='npay' AND indexname=ANY($1::text[]) ORDER BY indexname`,[expectedIndexes])).rows.map(r=>r.indexname);
  assert.deepEqual(indexes,[...expectedIndexes].sort(),'KYC correction indexes differ from the audited state.');

  for (const name of kycFunctions) {
    stage='KYC 039 function '+name;
    const actual=(await client.query(`SELECT p.prosrc,p.prosecdef,pg_get_userbyid(p.proowner) owner,p.proconfig
      FROM pg_proc p WHERE p.pronamespace='npay_private'::regnamespace AND p.proname=$1`,[name])).rows[0];
    assert.ok(actual,'A migration 039 function is missing: '+name);
    assert.equal(actual.prosrc.trim(),functionBody(sql,name),'A migration 039 function differs from its available SQL: '+name);
    assert.equal(actual.prosecdef,true,'A KYC command lost SECURITY DEFINER: '+name);
    assert.equal(actual.owner,'npay_owner','A KYC command has an unexpected owner: '+name);
    assert.deepEqual(actual.proconfig,['search_path=pg_catalog, pg_temp'],'A KYC command has an unsafe search_path: '+name);
  }
  stage='KYC 039 pre-forward mobile revision function';
  const revision=(await client.query(`SELECT pg_get_function_result(p.oid) result,p.prosecdef,pg_get_userbyid(p.proowner) owner,p.proconfig,
      has_function_privilege('npay_accounts',p.oid,'EXECUTE') accounts
    FROM pg_proc p WHERE p.oid=to_regprocedure('npay_private.mobile_case_revision_data(uuid,uuid)')`)).rows[0];
  assert.ok(revision && revision.result.endsWith('correction_reason text, corrections jsonb)'),
    'Applied revision function is not the known eight-column pre-forward state.');
  assert.equal(revision.accounts,true,'Mobile correction reader lost its scoped account grant.');
  assert.equal(revision.prosecdef,true); assert.equal(revision.owner,'npay_owner');
  assert.deepEqual(revision.proconfig,['search_path=pg_catalog, pg_temp']);
}

async function main() {
  stage='authorization';
  if (!process.argv.includes('--approved-history-reconciliation'))
    throw new Error('Run only after explicit owner authorization with --approved-history-reconciliation.');
  process.loadEnvFile(new URL('../../.env', import.meta.url));
  verifyLocalMode();
  stage='Npay local container identity';
  verifyContainer();
  const settings=connectionSettings('migrator',process.env,'npay_local');
  stage='protected backup authentication';
  let backupKey=process.env.NPAY_ENCRYPTION_KEY;
  if(!backupKey?.trim()){
    process.loadEnvFile(new URL('../../private/pre-dedicated-1796057620289.env',import.meta.url));
    backupKey=process.env.NPAY_ENCRYPTION_KEY;
  }
  const backupHash=verifyBackup(await readFile(backupURL),Buffer.from(backupKey??'','hex'));
  stage='migration manifest and exact SQL bytes';
  const migrationBytes=await readFile(migrationURL);
  assert.equal(createHash('sha256').update(migrationBytes).digest('hex'),current039,
    'Available migration 039 bytes changed since catalog review.');
  const plan=await readPlan();
  assert.equal(plan[35].sequence,39); assert.equal(plan[35].sha256,current039);
  assert.equal(plan[36].sequence,40); assert.equal(plan[37].sequence,41);
  const pool=new pg.Pool({...settings,max:1});
  try {
    const client=await pool.connect();
    try {
      stage='target identity and migration history';
      await checkIdentity(client,settings);
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout='3s'");
      await client.query("SET LOCAL statement_timeout='60s'");
      await client.query('SELECT pg_advisory_xact_lock(668729)');
      const applied=await history(client);
      assert.equal(applied.length,36,'Expected exactly migrations 004–039 before the guarded reconciliation.');
      for (let i=0;i<35;i++)
        assert.deepEqual(applied[i],{sequence:plan[i].sequence,name:plan[i].filename,checksum:plan[i].sha256},
          'An earlier migration-history row differs from its immutable manifest entry.');
      assert.equal(applied.at(-1).sequence,39); assert.equal(applied.at(-1).name,plan[35].filename);
      assert.equal(applied.at(-1).checksum,recorded,'Recorded checksum does not match the audited recovery target.');
      stage='KYC 039 catalog assertions';
      await verifyCatalog(client,migrationBytes.toString('utf8'));
      stage='atomic checksum reconciliation and forward migrations';
      await client.query('SET LOCAL ROLE npay_owner');
      const changed=await client.query(`UPDATE npay_meta.schema_migrations SET checksum=$1
        WHERE sequence=39 AND name='039_kyc_checklist_corrections.sql' AND checksum=$2`,[current039,recorded]);
      assert.equal(changed.rowCount,1,'The expected migration 039 history row changed during reconciliation.');
      for (const file of plan.slice(36)) {
        const start=performance.now();
        await client.query(file.sql);
        await client.query(`INSERT INTO npay_meta.schema_migrations(sequence,name,checksum,runner_version,duration_ms)
          VALUES($1,$2,$3,'1',$4)`,[file.sequence,file.filename,file.sha256,Math.round(performance.now()-start)]);
      }
      await client.query('COMMIT');
      console.log('Controlled migration history reconciliation completed for Npay npay_local.');
      console.log('Backup authenticated; encrypted backup SHA-256: '+backupHash);
      console.log('Reconciled only sequence 039 after catalog assertions; applied 040 and 041 atomically.');
    } catch (error) {
      await client.query('ROLLBACK').catch(()=>{});
      throw error;
    } finally { client.release(); }
  } finally { await pool.end(); }
  stage='standard migration runner no-op verification';
  const verifyPool=new pg.Pool({...settings,max:1});
  try {
    const changes=await migrate(verifyPool,settings,false);
    assert.deepEqual(changes,[],'The standard migration runner reports unapplied work after reconciliation.');
  } finally { await verifyPool.end(); }
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  try { await main(); }
  catch (error) {
    const code=typeof error?.code==='string'?error.code:'precondition';
    console.error('Guarded KYC migration recovery stopped without committing at '+stage+' ('+code+').');
    process.exitCode=1;
  }
}
