import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {accountMigrationPlan,accountPool} from '../../database/accounts.mjs';
import {onboardingKey} from '../../database/onboarding.mjs';
import {mockAccount} from '../../integrations/finxplorconnect/monitor.mjs';
import {mockResult} from '../../integrations/finxplorconnect/mock-execution.mjs';
import {verifyContainer} from '../../scripts/local/dedicated-container.mjs';

// This is an operator-invoked maintenance rehearsal. It is excluded from ordinary tests.
async function snapshot(pool,attemptId=null) {
  const db=await pool.connect();
  try {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await db.query("SELECT set_config('npay.finxplor_account',$1,true)",[mockAccount]);
    assert.equal((await accountMigrationPlan(db)).length,0,'Apply and verify existing migrations first.');
    const {rows:[claim]}=await db.query(`SELECT a.id,a.intent,a.request_key,a.request_digest,a.reserved_minor,
        c.available_minor,c.provider_minor FROM npay_app.finxplor_mock_attempts a
      JOIN npay_app.finxplor_mock_capacity c ON (c.account_id,c.id)=(a.account_id,a.capacity_id)
      WHERE a.account_id=$1 AND ($2::uuid IS NULL OR a.id=$2)
        AND NOT EXISTS(SELECT 1 FROM npay_app.finxplor_mock_results r WHERE r.attempt_id=a.id)
        AND NOT EXISTS(SELECT 1 FROM npay_app.finxplor_mock_exceptions e WHERE e.attempt_id=a.id AND e.reason<>'OUTCOME_UNKNOWN')
      ORDER BY a.submitted_at DESC,a.id LIMIT 1`,[mockAccount,attemptId]);
    assert.ok(claim,'First run the mock unknown-outcome database tests.');
    const {rows:profiles}=await db.query('SELECT account_id,profile_ciphertext FROM npay_app.agent_onboarding ORDER BY account_id');
    const {rows:documents}=await db.query('SELECT account_id,kind,ciphertext FROM npay_app.agent_documents ORDER BY account_id,kind');
    if(profiles.length)(await onboardingKey(db)).fill(0);
    const {rows:sessions}=await db.query('SELECT token_digest,account_id,channel,expires_at FROM npay_app.sessions ORDER BY token_digest');
    const {rows:[clock]}=await db.query('SELECT pg_postmaster_start_time() AS started');
    // Retain fingerprints in memory only. Plaintext and session bearer tokens are never read.
    const fingerprint=createHash('sha256').update(JSON.stringify([claim,profiles,documents,sessions])).digest('hex');
    await db.query('COMMIT');
    return {id:claim.id,fingerprint,boot:clock.started.toISOString(),sessions:sessions.length,profiles:profiles.length,documents:documents.length};
  } catch(error){await db.query('ROLLBACK');throw error;} finally {db.release();}
}

export async function waitForRestart(pool,previousBoot,timeoutMs=180000,retryMs=2000){
  const deadline=Date.now()+timeoutMs;
  do{
    try{
      const {rows:[row]}=await pool.query('SELECT pg_postmaster_start_time() AS started');
      if(row.started.toISOString()!==previousBoot)return;
    }catch{ /* Docker's host port may accept TCP before PostgreSQL can accept SQL. */ }
    await delay(retryMs);
  }while(Date.now()<deadline);
  assert.fail('Npay PostgreSQL did not return with a new start time.');
}

async function run(){
  assert.deepEqual(process.argv.slice(2),['--idle-restart'],'An approved maintenance window and --idle-restart are required.');
  verifyContainer();
  const beforePool=accountPool(process.env);
  let before;
  try{
    before=await snapshot(beforePool);
    assert.equal((await mockResult(beforePool,before.id)).state,'OUTCOME_UNKNOWN');
    const {rows:[activity]}=await beforePool.query('SELECT count(*)::int AS others FROM pg_stat_activity WHERE datname IS NOT NULL AND pid<>pg_backend_pid()');
    assert.equal(activity.others,0,'Another connection is present. Rehearse during an idle window.');
  }finally{await beforePool.end();}
  // SIGTERM gives PostgreSQL a smart shutdown. An infinite Docker stop timeout avoids a forced kill.
  try{
    execFileSync('docker',['--context','desktop-linux','restart','--signal','SIGTERM','--timeout','-1','npay-postgres'],
      {windowsHide:true,stdio:'ignore'});
  }catch{
    // Desktop can disconnect the CLI after accepting the request. The new server's
    // boot time decides whether it restarted. Never issue a second restart here.
    console.warn('Docker did not confirm completion. Waiting for the verified container and a new database start time.');
  }
  const afterPool=accountPool(process.env);
  try{
    await waitForRestart(afterPool,before.boot);
    verifyContainer();
    const after=await snapshot(afterPool,before.id);
    assert.notEqual(after.boot,before.boot,'The PostgreSQL postmaster did not restart.');
    assert.ok(after.fingerprint===before.fingerprint,'Retained evidence changed across the restart.');
    assert.equal((await mockResult(afterPool,before.id)).state,'OUTCOME_UNKNOWN');
    console.log('PASS PostgreSQL restart; original mock claim, reserved balances and unknown outcome recovered.');
    console.log('Matching sessions:',after.sessions,'encrypted profiles:',after.profiles,'documents:',after.documents,'pending migrations: 0');
  }finally{await afterPool.end();}
}
if(import.meta.main)run().catch(error=>{
  console.error(error.code==='ERR_ASSERTION'?error.message.split('\n')[0]:'Npay restart rehearsal failed. Inspect local service readiness.');
  process.exitCode=1;
});
