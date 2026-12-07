import { readFile,writeFile,mkdir,readdir } from 'node:fs/promises';
import { resolve,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes,randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { token,passwordHash,encrypt,digest } from '../../packages/security/index.mjs';
import { initialState } from '../../packages/domain/index.mjs';
import { config } from '../../packages/config/index.mjs';
import {snapshot,restore} from '../../database/backup.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),file=resolve(root,'.env'),command=process.argv[2];
if(command==='init') {
  try {await readFile(file);throw new Error('backend/.env already exists; refusing to replace keys');}catch(e){if(e.code!=='ENOENT')throw e;}
  const pw=token(),api=token(),worker=token();
  const env=`NPAY_ENV=local\nNPAY_PROVIDER_MODE=mock\nNPAY_ID_VERIFICATION_MODE=mock\nNPAY_LIVE_PAYOUTS_ENABLED=false\nNPAY_REAL_CUSTOMER_DATA_ENABLED=false\nNPAY_AGENT_CASH_COLLECTION_ENABLED=false\nNPAY_MIGRATOR_PASSWORD=${pw}\nNPAY_DATABASE_URL=postgresql://npay_api:${api}@127.0.0.1:55432/npay_local_disposable\nNPAY_WORKER_DATABASE_URL=postgresql://npay_worker:${worker}@127.0.0.1:55432/npay_local_disposable\nNPAY_MIGRATION_URL=postgresql://npay_migrator:${pw}@127.0.0.1:55432/npay_local_disposable\nNPAY_ENCRYPTION_KEY=${token()}\nNPAY_LOOKUP_KEY=${token()}\nNPAY_WEBHOOK_KEY=${token()}\nNPAY_PORT=4100\n`;
  await writeFile(file,env,{flag:'wx',mode:0o600});console.log('Generated isolated backend/.env; no credentials printed.');
} else {
  process.loadEnvFile(file);const cfg=config();const pg=(await import('pg')).default;
  const migration=new URL(process.env.NPAY_MIGRATION_URL);if(!['127.0.0.1','localhost'].includes(migration.hostname)||migration.pathname!=='/npay_local_disposable'||migration.username!=='npay_migrator')throw new Error('Unsafe migration target');
  if(['backup','restore'].includes(command)) {
    if(command==='restore'&&process.env.NPAY_DISPOSABLE_CONFIRM!=='npay_local_disposable')throw new Error('Restore requires NPAY_DISPOSABLE_CONFIRM=npay_local_disposable');
    const backup=resolve(root,'private/npay-local-backup.json');await mkdir(dirname(backup),{recursive:true});
    const db=new pg.Client({connectionString:migration.toString()});await db.connect();
    try{if(command==='backup')await writeFile(backup,JSON.stringify(await snapshot(db)),{mode:0o600});else await restore(db,JSON.parse(await readFile(backup,'utf8')));}finally{await db.end();}
    console.log(`${command} completed for isolated database (checksummed application tables; schema migrations must already match)`);process.exit(0);
  }
  const db=new pg.Client({connectionString:migration.toString()});await db.connect();
  try {
    await db.query('BEGIN');await db.query("SELECT pg_advisory_xact_lock(668729)");
    if(command==='reset') {
      if(process.env.NPAY_DISPOSABLE_CONFIRM!=='npay_local_disposable')throw new Error('Reset requires NPAY_DISPOSABLE_CONFIRM=npay_local_disposable');
      await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    }
    if(['migrate','reset'].includes(command)) {
      for(const [name,url] of [['npay_api',cfg.database],['npay_worker',cfg.workerDatabase],['npay_audit',null],['npay_reconciliation',null]]) {
        const exists=await db.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[name]);
        if(!exists.rows.length){const password=url?new URL(url).password:token();if(!/^[a-f0-9]{64}$/.test(password))throw new Error('Runtime password must be generated local hex');await db.query(`CREATE ROLE ${name} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`);}
      }
      await db.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
      await db.query('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY,checksum text NOT NULL)');
      for(const name of (await readdir(resolve(root,'database/migrations'))).filter(n=>n.endsWith('.sql')).sort()) {
        const sql=await readFile(resolve(root,'database/migrations',name),'utf8'),checksum=digest(sql),previous=await db.query('SELECT checksum FROM schema_migrations WHERE name=$1',[name]);
        if(previous.rows.length){if(previous.rows[0].checksum!==checksum)throw new Error(`Migration checksum mismatch: ${name}`);continue;}
        await db.query(sql);await db.query('INSERT INTO schema_migrations VALUES($1,$2)',[name,checksum]);
      }
    } else if(command==='seed') {
      const existing=await db.query('SELECT 1 FROM npay_state');if(existing.rows.length)throw new Error('Already seeded; refusing to overwrite');
      const s=initialState(),credentials=[];
      for(const [name,role] of [['Synthetic Mira Master','master'],['Synthetic Farah Maker','finance_maker'],['Synthetic Chen Checker','finance_checker'],['Synthetic Cora Compliance','compliance'],['Synthetic Ari Auditor','auditor']]) {
        const password=`SYNTH-${token()}`,mfa=token().slice(0,40),email=`${role}@npay.test`;
        s.principals.push({id:randomUUID(),name,email,role,password:passwordHash(password),mfa:encrypt(mfa,cfg.encryptionKey)});credentials.push({name,email,password,mfaSecretHex:mfa});
      }
      await db.query('INSERT INTO npay_state(singleton,data) VALUES(true,$1)',[JSON.stringify(s)]);await mkdir(resolve(root,'private'),{recursive:true});await writeFile(resolve(root,'private/synthetic-identities.json'),JSON.stringify(credentials,null,2),{flag:'wx',mode:0o600});console.log('Seeded named synthetic staff. Credentials are in backend/private/synthetic-identities.json (ignored); passwords are unique.');
    } else throw new Error('Use init, migrate, seed, reset, backup or restore');
    await db.query('COMMIT');console.log(`${command} complete`);
  }catch(e){await db.query('ROLLBACK');throw e;}finally{await db.end();}
}
