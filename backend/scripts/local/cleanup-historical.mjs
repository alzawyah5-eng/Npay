import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parseEnv} from 'node:util';
import {verifyContainer} from './dedicated-container.mjs';
import {dropDisposable,requireTest} from './dedicated-backup.mjs';
import {databaseRoles,connectionSettings,verifyLocalMode} from '../../database/target.mjs';
import {decrypt} from '../../packages/security/index.mjs';
import {id} from '../../database/seeds/dedicated.mjs';

verifyContainer();process.loadEnvFile(new URL('../../.env',import.meta.url));verifyLocalMode();
// Validate the stored configuration as well as this process's environment.
const stored=parseEnv(await readFile(new URL('../../.env',import.meta.url),'utf8'));
for(const role of Object.keys(databaseRoles)){
  if(connectionSettings(role,stored).database!=='npay_local'||connectionSettings(role).database!=='npay_local')throw new Error('Runtime target needs review');
}
function sql(db,query){return execFileSync('docker',['--context','desktop-linux','exec','-i','npay-postgres','psql','-XqAtw','-v','ON_ERROR_STOP=1','-U','npay_admin','-d',db],{input:query,encoding:'utf8',timeout:60000,windowsHide:true,stdio:['pipe','pipe','pipe']}).trim();}
const json=(db,query)=>JSON.parse(sql(db,`SELECT coalesce(json_agg(r),'[]'::json) FROM (${query}) r;`));
const quote=x=>'"'+x.replaceAll('"','""')+'"';
function fingerprints(db,tables){return tables.length?json(db,tables.map((t,i)=>`SELECT ${i} AS position,count(*)::text AS records,md5(coalesce(string_agg(h,'' ORDER BY h),'')) AS fingerprint FROM (SELECT md5(row_to_json(t)::text) h FROM ${quote(t.schema)}.${quote(t.name)} t) s`).join(' UNION ALL ')):[];}
function unchanged(db,tables){return fingerprints(db,tables).every(r=>r.records===tables[r.position].records&&r.fingerprint===tables[r.position].fingerprint);}
function protection(){
  const dump=execFileSync('docker',['--context','desktop-linux','exec','npay-postgres','pg_dump','-w','--schema-only','-U','npay_admin','-d','npay_local'],{encoding:'utf8',maxBuffer:16*1024*1024,windowsHide:true});
  return {schema:createHash('sha256').update(dump.replace(/^\\(?:un)?restrict .*$/gm,'')).digest('hex'),catalog:json('npay_local',"SELECT datname,datdba,datacl::text,datallowconn,datistemplate FROM pg_database WHERE datname IN ('npay_local','postgres','template0','template1') ORDER BY datname")};
}
const inventory=JSON.parse(await readFile('test-results/provenance-before.json','utf8'));
const historical=JSON.parse(await readFile('test-results/historical-provenance.json','utf8'));
const allowed=JSON.parse(await readFile('test-results/database-audit-report.json','utf8')).retainedTestDatabases;
if(allowed.length!==9)throw new Error('Expected the nine explicitly retained databases');
const main=inventory.databases.find(d=>d.name==='npay_local'),before=protection(),decisions=[];
if(!unchanged('npay_local',main.tables))throw new Error('Main database changed since baseline');
async function save(){await writeFile('test-results/historical-cleanup.json',JSON.stringify({at:new Date().toISOString(),endpoint:'127.0.0.1:5433',before,decisions},null,2));}
for(const name of allowed){
  requireTest(name);
  const decision={name,action:'retained',reason:'Verification incomplete'};decisions.push(decision);
  try{
    const db=inventory.databases.find(d=>d.name===name),provenance=historical.databases.find(d=>d.name===name);
    if(!db||db.inspection||db.owner!=='npay_admin'||db.prepared?.length||db.subscriptions?.length||inventory.replicationSlots.some(s=>s.database===name))throw new Error('Uncertain inventory or recovery dependency');
    const [extra]=json(name,`SELECT (SELECT count(*) FROM pg_largeobject_metadata)::int AS large_objects,(SELECT count(*) FROM pg_foreign_server)::int AS foreign_servers,(SELECT count(*) FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('information_schema','public','npay','npay_meta','npay_private'))::int AS unexpected_schemas`);
    if(Object.values(extra).some(x=>x!==0))throw new Error('Unexpected stored objects or external dependencies');
    if(db.tables.some(t=>t.owner!=='npay_owner'||!main.tables.some(m=>m.schema===t.schema&&m.name===t.name)))throw new Error('Unexpected table ownership or schema');
    if(!db.tables.length){
      const [objects]=json(name,`SELECT (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema')::int AS relations,(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema')::int AS functions,(SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema')::int AS types,(SELECT count(*) FROM pg_namespace WHERE nspname IN ('npay','npay_private','npay_meta'))::int AS npay_schemas`);
      if(Object.values(objects).some(x=>x!==0))throw new Error('Unexplained objects in apparently empty database');
      decision.provenance='Empty npay_test fresh-provisioning target; exact initiating run unavailable, but no user objects or data exist';
    }else if(db.synthetic?.organizations===0){
      const nonempty=db.tables.filter(t=>Number(t.records)>0);
      if(nonempty.some(t=>!['npay.countries','npay.currencies','npay_meta.schema_migrations'].includes(t.schema+'.'+t.name)))throw new Error('Unexplained partial-run data');
      for(const name of ['countries','currencies']){
        const t=db.tables.find(t=>t.schema==='npay'&&t.name===name),m=main.tables.find(t=>t.schema==='npay'&&t.name===name);
        if(!t||t.records!==m.records||t.fingerprint!==m.fingerprint)throw new Error('Reference fixture differs');
      }
      if(db.migrations?.length!==5||db.migrations.some((m,i)=>m.sequence!==4+i))throw new Error('Unexpected partial migration history');
      const [runner]=json(name,"SELECT bool_and(runner_version='1') AS expected FROM npay_meta.schema_migrations");
      if(!runner.expected)throw new Error('Unknown migration runner');
      decision.provenance='Obsolete migration rehearsal: Npay runner 1, sequences 004-008; only six exact reference rows and five history rows; no customer or financial data. Historical 004 SQL bytes unavailable; not needed to preserve empty application tables.';
    }else{
      if(provenance.historicalMigrationCorroboration.some(m=>!m.matchingAuthenticatedArchives.length))throw new Error('Historical migrations not corroborated');
      if(provenance.namedArchives.length&&provenance.namedArchives.some(a=>!a.authenticated||!a.migrationsMatch||!a.tableCountsMatch))throw new Error('Named archive mismatch');
      const syn=db.synthetic;
      if(syn.organizations!==1||syn.synthetic_organizations!==1||syn.principals!==9||syn.synthetic_principals!==9)throw new Error('Unexpected fixture scope');
      const checks=["SELECT 'organization' AS kind,id::text AS id,name AS value FROM npay.organizations","SELECT 'principal',id::text,subject FROM npay.principals","SELECT 'profile',id::text,encode(encrypted_profile,'escape') FROM npay.customers","SELECT 'document',id::text,encode(ciphertext,'escape') FROM npay.kyc_documents","SELECT 'wallet',id::text,encode(encrypted_wallet,'escape') FROM npay.beneficiaries"];
      if(db.tables.some(t=>t.name==='beneficiary_versions'))checks.push("SELECT 'wallet',id::text,encode(encrypted_wallet,'escape') FROM npay.beneficiary_versions");
      const rows=json(name,checks.join(' UNION ALL ')),roles=['master','maker','checker','compliance','worker','reconciler','auditor','operator','operator2'];
      const synthetic=rows.every(r=>{
        if(r.kind==='organization')return r.id===id('org')&&r.value==='Synthetic Npay';
        if(r.kind==='principal')return roles.some(role=>r.id===id(role)&&r.value==='synthetic:'+role);
        const value=decrypt(r.value,process.env.NPAY_ENCRYPTION_KEY);
        if(r.kind==='profile')return (r.id===id('customer')&&JSON.stringify(value)==='{"name":"Synthetic fixture"}')||(r.id===id('unverified')&&value==='SYNTHETIC UNVERIFIED');
        if(r.kind==='document')return ['front','back'].some(side=>r.id===id(side)&&value==='SYNTHETIC '+side+' - NOT AN ID');
        return value==='SYNTH-WALLET';
      });
      if(!synthetic)throw new Error('Encrypted fixture verification failed');
      const source=inventory.databases.find(d=>d.name===name.replace(/_r$/,''));
      if(name.endsWith('_r')&&JSON.stringify(source?.tables)!==JSON.stringify(db.tables))throw new Error('Source/restore row fingerprints differ');
      decision.provenance=provenance.namedArchives.length?'Authenticated historical backup matches migration history and all table counts; synthetic encrypted fixtures verified; source/restore fingerprints match':'Historical migration checksums corroborated by authenticated archives; deterministic synthetic fixtures verified; partially completed workflow rehearsal';
      decision.archives=provenance.namedArchives.map(a=>a.file);
    }
    if(!unchanged(name,db.tables))throw new Error('Database changed during provenance check');
    const deps=json('npay_local',`SELECT 'routine' AS kind FROM pg_proc WHERE position('${name}' in prosrc)>0 UNION ALL SELECT 'foreign_server' FROM pg_foreign_server s WHERE EXISTS(SELECT FROM unnest(s.srvoptions) o WHERE position('${name}' in o)>0) UNION ALL SELECT 'subscription' FROM pg_subscription WHERE position('${name}' in subconninfo)>0`);
    if(deps.length)throw new Error('Persistent main-database dependency');
    decision.bytes=json('npay_local',`SELECT pg_database_size(oid)::text AS bytes FROM pg_database WHERE datname='${name}'`)[0].bytes;
    decision.reason='No runtime, active test, replication or required recovery dependency identified; retained archives are not deleted';
    if(process.argv.includes('--execute')){await dropDisposable(name);decision.action='deleted';}
    else decision.action='verified disposable';
  }catch(error){decision.reason=error.message==='Npay administrative SQL failed; private input suppressed'?'Administrative query/drop failed safely':error.message;}
  await save();console.log(name,decision.action,decision.reason);
}
const after=protection(),mainUnchanged=unchanged('npay_local',main.tables);
const report={at:new Date().toISOString(),endpoint:'127.0.0.1:5433',before,after,mainUnchanged,protectedCatalogAndSchemaUnchanged:JSON.stringify(before)===JSON.stringify(after),decisions,storageRecoveredBytes:decisions.filter(d=>d.action==='deleted').reduce((n,d)=>n+Number(d.bytes),0),remaining:json('npay_local','SELECT datname AS name,pg_get_userbyid(datdba) AS owner FROM pg_database ORDER BY datname')};
await writeFile('test-results/historical-cleanup.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({deleted:decisions.filter(d=>d.action==='deleted').length,mainUnchanged,protectedCatalogAndSchemaUnchanged:report.protectedCatalogAndSchemaUnchanged,remaining:report.remaining,storageRecoveredMiB:report.storageRecoveredBytes/1048576},null,2));
if(!mainUnchanged||!report.protectedCatalogAndSchemaUnchanged)process.exitCode=1;
