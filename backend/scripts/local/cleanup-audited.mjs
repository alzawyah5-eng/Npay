import {execFileSync} from 'node:child_process';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {verifyContainer} from './dedicated-container.mjs';
import {dropDisposable,requireTest} from './dedicated-backup.mjs';
import {decrypt} from '../../packages/security/index.mjs';
import {id} from '../../database/seeds/dedicated.mjs';
verifyContainer();process.loadEnvFile(new URL('../../.env',import.meta.url));
function sql(db,query){return execFileSync('docker',['--context','desktop-linux','exec','-i','npay-postgres','psql','-XqAtw','-v','ON_ERROR_STOP=1','-U','npay_admin','-d',db],{input:query,encoding:'utf8',timeout:60000,windowsHide:true,stdio:['pipe','pipe','pipe']}).trim();}
const json=(db,query)=>JSON.parse(sql(db,`SELECT coalesce(json_agg(r),'[]'::json) FROM (${query}) r;`));
function schema(){
  const dump=execFileSync('docker',['--context','desktop-linux','exec','npay-postgres','pg_dump','-w','--schema-only','-U','npay_admin','-d','npay_local'],{encoding:'utf8',maxBuffer:16*1024*1024,windowsHide:true});
  return createHash('sha256').update(dump.replace(/^\\(?:un)?restrict .*$/gm,'')).digest('hex');
}
const inventory=JSON.parse(await readFile('test-results/database-audit-fast.json','utf8'));
const original=inventory.databases.find(d=>d.name==='npay_local');
const protectedBefore={schema:schema(),databases:json('npay_local',"SELECT datname,datdba,datacl::text,datallowconn,datistemplate FROM pg_database WHERE datname IN ('npay_local','postgres','template0','template1') ORDER BY datname")};
const decisions=[];
const manifest=JSON.parse(await readFile('backend/database/dedicated/manifest.json','utf8'));
const archives=await readdir('backend/private/backups');
for(const db of inventory.databases.filter(d=>d.name.startsWith('npay_test_'))){
  const decision={name:db.name,bytes:db.bytes,action:'retained',reason:'Purpose or contents not conclusively verified'};
  decisions.push(decision);
  requireTest(db.name);
  if(db.inspection||!db.tables){decision.reason='Incomplete audit';continue;}
  try{
    const exists=json('npay_local',`SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname='${db.name}'`);
    if(!exists.length){decision.action='already absent';decision.reason='Removed outside this cleanup; storage not credited';continue;}
    if(exists[0].owner!=='npay_admin')continue;
    if(db.prepared?.length||db.subscriptions?.length||inventory.replicationSlots.some(s=>s.database===db.name)){decision.reason='Recovery or replication dependency';continue;}
    const histories=db.migrations||[];
    const knownHistory=histories.length>0&&histories.every(h=>manifest.some(m=>m.sequence===h.sequence&&m.filename===h.name&&m.sha256===h.checksum));
    const synthetic=db.synthetic;
    if(!synthetic||synthetic.organizations!==1||synthetic.synthetic_organizations!==1||synthetic.principals!==9||synthetic.synthetic_principals!==9){decision.reason='Empty/partial or unverified fixture lineage';continue;}
    const expected=new Set(['npay','npay_private','npay_meta']);
    if(db.tables.some(t=>!expected.has(t.schema)||!original.tables.some(o=>o.schema===t.schema&&o.name===t.name))){decision.reason='Unexpected application table/schema';continue;}
    const checks=[
      `SELECT 'organization' AS kind,id::text AS id,name AS value FROM npay.organizations`,
      `SELECT 'principal' AS kind,id::text AS id,subject AS value FROM npay.principals`,
      `SELECT 'profile' AS kind,id::text AS id,encode(encrypted_profile,'escape') AS value FROM npay.customers`,
      `SELECT 'document' AS kind,id::text AS id,encode(ciphertext,'escape') AS value FROM npay.kyc_documents`,
      `SELECT 'wallet' AS kind,id::text AS id,encode(encrypted_wallet,'escape') AS value FROM npay.beneficiaries`
    ];
    if(db.tables.some(t=>t.name==='beneficiary_versions'))checks.push(`SELECT 'wallet' AS kind,id::text AS id,encode(encrypted_wallet,'escape') AS value FROM npay.beneficiary_versions`);
    const values=json(db.name,checks.join(' UNION ALL '));
    const roles=['master','maker','checker','compliance','worker','reconciler','auditor','operator','operator2'];
    const verified=values.every(r=>{
      if(r.kind==='organization')return r.id===id('org')&&r.value==='Synthetic Npay';
      if(r.kind==='principal')return roles.some(role=>r.id===id(role)&&r.value==='synthetic:'+role);
      const value=decrypt(r.value,process.env.NPAY_ENCRYPTION_KEY);
      if(r.kind==='profile')return (r.id===id('customer')&&JSON.stringify(value)===JSON.stringify({name:'Synthetic fixture'}))||(r.id===id('unverified')&&value==='SYNTHETIC UNVERIFIED');
      if(r.kind==='document')return ['front','back'].some(side=>r.id===id(side)&&value==='SYNTHETIC '+side+' - NOT AN ID');
      return value==='SYNTH-WALLET';
    });
    // Older migrations may no longer match current SQL: do not infer provenance from names alone.
    if(!verified||!knownHistory){decision.reason=verified?'Synthetic markers verified but historical migration provenance uncertain':'Fixture verification did not match';continue;}
    const currentCounts=json(db.name,db.tables.map((t,i)=>`SELECT ${i} AS position,count(*)::text AS records,md5(coalesce(string_agg(h,'' ORDER BY h),'')) AS fingerprint FROM (SELECT md5(row_to_json(t)::text) h FROM "${t.schema}"."${t.name}" t) s`).join(' UNION ALL '));
    if(currentCounts.some(t=>t.records!==db.tables[t.position].records||t.fingerprint!==db.tables[t.position].fingerprint)){decision.reason='Data changed since inventory; retain for review';continue;}
    decision.syntheticVerified=true;decision.migrationVerified=true;
    decision.archivePresent=archives.some(a=>a.startsWith(db.name+'-'));
    decision.reason=db.name.includes('handoff')?'Verified synthetic handoff restore; disposal authorized; archives retained':'Verified synthetic integration/restore fixture; no runtime or recovery dependency';
    if(process.argv.includes('--execute')){await dropDisposable(db.name);decision.action='deleted';}
    else decision.action='verified disposable';
  }catch{decision.reason='Inspection or safe drop failed; retained';}
  console.log(decision.name,decision.action,decision.reason);
}
const protectedAfter={schema:schema(),databases:json('npay_local',"SELECT datname,datdba,datacl::text,datallowconn,datistemplate FROM pg_database WHERE datname IN ('npay_local','postgres','template0','template1') ORDER BY datname")};
const counts=json('npay_local',original.tables.map((t,i)=>`SELECT ${i} AS position,count(*)::text AS records,md5(coalesce(string_agg(h,'' ORDER BY h),'')) AS fingerprint FROM (SELECT md5(row_to_json(t)::text) h FROM "${t.schema}"."${t.name}" t) s`).join(' UNION ALL '));
const rowsUnchanged=counts.every(t=>t.records===original.tables[t.position].records&&t.fingerprint===original.tables[t.position].fingerprint);
const report={at:new Date().toISOString(),decisions,storageRecoveredBytes:decisions.filter(d=>d.action==='deleted').reduce((n,d)=>n+Number(d.bytes),0),protectedBefore,protectedAfter,mainRowsUnchanged:rowsUnchanged,protectedCatalogsUnchanged:JSON.stringify(protectedBefore)===JSON.stringify(protectedAfter),remaining:json('npay_local','SELECT datname,pg_get_userbyid(datdba) AS owner,pg_database_size(oid)::text AS bytes FROM pg_database ORDER BY datname')};
await writeFile('test-results/database-cleanup.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
if(!rowsUnchanged||!report.protectedCatalogsUnchanged)process.exitCode=1;
