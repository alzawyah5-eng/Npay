import {execFileSync} from 'node:child_process';
import {writeFile,mkdir} from 'node:fs/promises';
import {verifyContainer} from './dedicated-container.mjs';

verifyContainer();
function sql(db,query){
  return execFileSync('docker',['--context','desktop-linux','exec','-i','npay-postgres','psql','-XqAtw','-v','ON_ERROR_STOP=1','-U','npay_admin','-d',db],{input:query,encoding:'utf8',timeout:60000,windowsHide:true,stdio:['pipe','pipe','pipe']}).trim();
}
const q=x=>'"'+x.replaceAll('"','""')+'"';
const json=(db,query)=>JSON.parse(sql(db,`SELECT coalesce(json_agg(r),'[]'::json) FROM (${query}) r;`));
const databases=json('npay_local',`SELECT datname AS name,pg_get_userbyid(datdba) AS owner,pg_database_size(oid)::text AS bytes,datallowconn AS allows_connections,datistemplate AS template,datacl::text AS permissions FROM pg_database ORDER BY datname`);
for(const db of databases){
  db.connections=json('npay_local',`SELECT pid,usename,application_name,state,backend_type FROM pg_stat_activity WHERE datname='${db.name.replaceAll("'","''")}' ORDER BY pid`);
  if(!db.allows_connections){db.inspection='Connections disabled; left unchanged';continue;}
  try{
    db.tables=json(db.name,`SELECT n.nspname AS schema,c.relname AS name,pg_get_userbyid(c.relowner) AS owner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','m','f') ORDER BY 1,2`);
    // Counts and aggregate fingerprints only: no record contents leave PostgreSQL.
    if(db.tables.length){
      const counts=json(db.name,db.tables.map((t,i)=>`SELECT ${i} AS position,count(*)::text AS records,md5(coalesce(string_agg(h,'' ORDER BY h),'')) AS fingerprint FROM (SELECT md5(row_to_json(t)::text) h FROM ${q(t.schema)}.${q(t.name)} t) s`).join(' UNION ALL '));
      for(const {position,...stats} of counts)Object.assign(db.tables[position],stats);
    }
    if(db.tables.some(t=>t.schema==='npay_meta'&&t.name==='schema_migrations'))db.migrations=json(db.name,'SELECT sequence,name,checksum FROM npay_meta.schema_migrations ORDER BY sequence');
    if(db.tables.some(t=>t.schema==='npay'&&t.name==='organizations')){
      db.synthetic=json(db.name,`SELECT (SELECT count(*) FROM npay.organizations)::int AS organizations,(SELECT count(*) FROM npay.organizations WHERE name='Synthetic Npay')::int AS synthetic_organizations,(SELECT count(*) FROM npay.principals)::int AS principals,(SELECT count(*) FROM npay.principals WHERE subject LIKE 'synthetic:%')::int AS synthetic_principals,(SELECT count(*) FROM npay.customers)::int AS customers`)[0];
    }
    db.prepared=json(db.name,`SELECT gid,owner FROM pg_prepared_xacts WHERE database=current_database()`);
    db.subscriptions=json(db.name,'SELECT subname,subenabled FROM pg_subscription WHERE subdbid=(SELECT oid FROM pg_database WHERE datname=current_database())');
  }catch{db.inspection='Incomplete inspection; retain';}
  console.log('Inspected:',db.name);
}
const report={at:new Date().toISOString(),databases,replicationSlots:json('npay_local','SELECT slot_name,database,active FROM pg_replication_slots')};
await mkdir('test-results',{recursive:true});
const destination=process.argv[2]||'test-results/database-audit-before.json';
await writeFile(destination,JSON.stringify(report,null,2));
console.log(JSON.stringify(databases.map(d=>({name:d.name,owner:d.owner,bytes:d.bytes,connections:d.connections.length,tables:d.tables?.length,records:d.tables?.reduce((n,t)=>n+Number(t.records),0),synthetic:d.synthetic,inspection:d.inspection})),null,2));
