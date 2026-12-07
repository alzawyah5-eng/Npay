import {execFileSync} from 'node:child_process';
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {adminSQL,bootstrapDatabase} from './bootstrap-dedicated.mjs';
import assert from 'node:assert/strict';
import pg from 'pg';
import {setTimeout as delay} from 'node:timers/promises';
import {checkIdentity,connectionSettings,databaseRoles,verifyLocalMode} from '../../database/target.mjs';
import {verifyContainer} from './dedicated-container.mjs';

export function requireTest(name){
  if(!/^npay_test_[a-z0-9][a-z0-9_]{0,40}$/.test(name))throw new Error('A fresh npay_test_<run_id> database is required');
}
export function createFresh(name,onCreated=()=>{}){
  requireTest(name);verifyLocalMode();
  adminSQL('npay_local','CREATE DATABASE "'+name+'" TEMPLATE template0');
  onCreated(name);
  bootstrapDatabase(name);
}
export async function dropDisposable(name){
  requireTest(name);verifyLocalMode();verifyContainer();
  for(let attempt=0;attempt<3;attempt++){
    const busy=adminSQL('npay_local',`SELECT EXISTS(SELECT FROM pg_stat_activity WHERE datname='${name}') OR EXISTS(SELECT FROM pg_prepared_xacts WHERE database='${name}') OR EXISTS(SELECT FROM pg_replication_slots WHERE database='${name}');`);
    if(busy==='f'){
      // No FORCE: a connection racing this check makes DROP fail safely.
      try{
        adminSQL('npay_local',`SET lock_timeout='3s'; SET statement_timeout='10s'; DROP DATABASE "${name}";`);
        return;
      }catch(error){if(attempt===2)throw error;}
    }
    if(attempt<2)await delay(500);
  }
  throw new Error('Retaining busy or recovery-dependent test database: '+name);
}
function binary(tool,args,data){
  return execFileSync('docker',['--context','desktop-linux','exec','-i','npay-postgres',tool,...args],
    {input:data,timeout:60000,maxBuffer:64*1024*1024,stdio:['pipe','pipe','pipe'],windowsHide:true});
}
function settingsFor(role,database){
  const [key]=databaseRoles[role];connectionSettings(role);
  const u=new URL(process.env[key]);u.pathname='/'+database;
  return connectionSettings(role,{[key]:u.href},database);
}
async function snapshotCatalog(database,inspect){
  const settings=settingsFor('migrator',database),client=new pg.Client(settings);
  await client.connect();
  try{
    await checkIdentity(client,settings);
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query('SET LOCAL ROLE npay_owner');
    const tables=(await client.query("SELECT oid::regclass::text AS name,relacl::text AS acl,relforcerowsecurity AS forced FROM pg_class WHERE relnamespace IN ('npay'::regnamespace,'npay_meta'::regnamespace,'npay_private'::regnamespace) AND relkind IN ('r','v') ORDER BY 1")).rows;
    const counts={};for(const {name} of tables)counts[name]=(await client.query('SELECT count(*) FROM '+name)).rows[0].count;
    const history=(await client.query('SELECT sequence,name,checksum FROM npay_meta.schema_migrations ORDER BY sequence')).rows;
    const constraints=(await client.query("SELECT conrelid::regclass::text AS relation,conname,pg_get_constraintdef(oid) AS def,convalidated FROM pg_constraint WHERE connamespace IN ('npay'::regnamespace,'npay_meta'::regnamespace,'npay_private'::regnamespace) ORDER BY 1,2")).rows;
    const grants=(await client.query("SELECT oid::regprocedure::text AS signature,proacl::text AS acl,prosecdef AS definer,proconfig AS settings FROM pg_proc WHERE pronamespace='npay_private'::regnamespace ORDER BY 1")).rows;
    const ledger=(await client.query("SELECT a.id,a.balance_minor,coalesce(sum(e.signed_minor),0)*(CASE WHEN a.code IN ('CAPACITY_SOURCE','OPENING_EQUITY') THEN -1 ELSE 1 END) AS reconstructed FROM npay.ledger_accounts a LEFT JOIN npay.entries e ON e.account_id=a.id GROUP BY a.id ORDER BY a.id")).rows;
    assert(ledger.every(r=>r.balance_minor===r.reconstructed),'Projection mismatch');
    const result=await inspect({tables,counts,history,constraints,grants,ledger},client);
    await client.query('COMMIT');return result;
  }finally{await client.end();}
}
export async function backup(name){
  if(name!=='npay_local') requireTest(name);
  verifyLocalMode();verifyContainer();
  const dump=await snapshotCatalog(name,async(evidence,client)=>{
    // pg_dump imports this snapshot from another connection. Allow its bounded 60s run to finish.
    await client.query("SET LOCAL idle_in_transaction_session_timeout='90s'");
    const {rows:[{snapshot}]}=await client.query('SELECT pg_export_snapshot() AS snapshot');
    const archive=binary('pg_dump',['-w','-Fc','--snapshot',snapshot,'-U','npay_admin','-d',name]);
    const manifest=Buffer.from(JSON.stringify(evidence));
    const header=Buffer.alloc(8);header.write('NPY2');header.writeUInt32BE(manifest.length,4);
    return Buffer.concat([header,manifest,archive]);
  });
  const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(process.env.NPAY_ENCRYPTION_KEY,'hex'),nonce);
  const bytes=Buffer.concat([cipher.update(dump),cipher.final()]);
  const folder=new URL('../../private/backups/',import.meta.url);await mkdir(folder,{recursive:true});
  const file=new URL(name+'-'+Date.now()+'.gcm',folder);
  await writeFile(file,Buffer.concat([nonce,cipher.getAuthTag(),bytes]),{mode:0o600,flag:'wx'});
  return fileURLToPath(file);
}
export async function restore(file,target,onCreated=()=>{}){
  requireTest(target);verifyLocalMode();verifyContainer();
  const bytes=await readFile(file),cipher=createDecipheriv('aes-256-gcm',Buffer.from(process.env.NPAY_ENCRYPTION_KEY,'hex'),bytes.subarray(0,12));
  cipher.setAuthTag(bytes.subarray(12,28));
  const dump=Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]);
  const v2=dump.subarray(0,4).toString()==='NPY2';
  const end=v2?8+dump.readUInt32BE(4):0;
  const expected=v2?JSON.parse(dump.subarray(8,end).toString()):null;
  createFresh(target,onCreated);
  binary('pg_restore',['-w','--single-transaction','--exit-on-error','-U','npay_admin','-d',target],dump.subarray(end));
  const actual=await snapshotCatalog(target,async evidence=>evidence);
  if(expected)assert.deepEqual(actual,expected,'Restored catalog, counts, grants or ledger differ');
  console.log(target+': '+Object.keys(actual.counts).length+' table/view counts, '+actual.constraints.length+' constraints, '+actual.grants.length+' function grants and '+actual.ledger.length+' projections checked'+(expected?' against the exported source snapshot.':' (older backup without source catalog).'));
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  process.loadEnvFile(new URL('../../.env',import.meta.url));
  if(process.argv[2]==='backup')console.log(await backup('npay_local'));
  else if(process.argv[2]==='restore' && process.argv[5]==='--disposable-test')await restore(process.argv[3],process.argv[4]);
  else throw new Error('Use backup or restore <encrypted file> npay_test_<run_id> --disposable-test');
}
