import {readFile,readdir,writeFile} from 'node:fs/promises';
import {createDecipheriv} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {verifyContainer} from './dedicated-container.mjs';
verifyContainer();
process.loadEnvFile(new URL('../../.env',import.meta.url));
const folder=new URL('../../private/backups/',import.meta.url),archives=[];
for(const file of (await readdir(folder)).filter(f=>f.endsWith('.gcm'))){
  try{
    const bytes=await readFile(new URL(file,folder));
    const cipher=createDecipheriv('aes-256-gcm',Buffer.from(process.env.NPAY_ENCRYPTION_KEY,'hex'),bytes.subarray(0,12));
    cipher.setAuthTag(bytes.subarray(12,28));
    const plain=Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]);
    const version=plain.subarray(0,4).toString();
    let evidence=version==='NPY2'?JSON.parse(plain.subarray(8,8+plain.readUInt32BE(4)).toString()):null;
    if(!evidence){
      // pg_restore writes SQL to stdout only; it never connects to a database.
      const data=execFileSync('docker',['--context','desktop-linux','exec','-i','npay-postgres','pg_restore','--data-only','--file=-'],{input:plain,encoding:'utf8',maxBuffer:16*1024*1024,timeout:60000,windowsHide:true,stdio:['pipe','pipe','pipe']});
      evidence={history:[],counts:{}};
      for(const match of data.matchAll(/^COPY ([\w."]+) \(([^\n]+)\) FROM stdin;\r?\n([\s\S]*?)^\\\.\r?$/gm)){
        const table=match[1].replaceAll('"',''),lines=match[3].length?match[3].replace(/\r?\n$/,'').split(/\r?\n/):[];
        evidence.counts[table]=String(lines.length);
        if(table==='npay_meta.schema_migrations'){
          const columns=match[2].split(',').map(x=>x.trim());
          evidence.history=lines.map(line=>{const fields=line.split('\t');return {sequence:Number(fields[columns.indexOf('sequence')]),name:fields[columns.indexOf('name')],checksum:fields[columns.indexOf('checksum')]};}).sort((a,b)=>a.sequence-b.sequence);
        }
      }
    }
    archives.push({file,authenticated:true,version:version==='NPY2'?'NPY2':'legacy pg_dump',evidence});
  }catch{archives.push({file,authenticated:false});}
}
// Catalog manifests contain counts, grants, constraints, migrations and projection
// verification metadata. Never print or save decrypted dumps or row contents.
const inventory=JSON.parse(await readFile('test-results/provenance-before.json','utf8'));
const results=inventory.databases.filter(d=>d.name.startsWith('npay_test_')).map(db=>{
  const source=db.name.replace(/_r$/,'');
  const named=archives.filter(a=>a.file.startsWith(source+'-'));
  return {name:db.name,namedArchives:named.map(a=>({file:a.file,authenticated:a.authenticated,version:a.version,migrationsMatch:!!a.evidence&&JSON.stringify(a.evidence.history)===JSON.stringify(db.migrations),tableCountsMatch:!!a.evidence&&db.tables.every(t=>a.evidence.counts[t.schema+'.'+t.name]===t.records)})),historicalMigrationCorroboration:(db.migrations||[]).map(h=>({name:h.name,sequence:h.sequence,matchingAuthenticatedArchives:archives.filter(a=>a.authenticated&&a.evidence?.history.some(x=>x.name===h.name&&x.sequence===h.sequence&&x.checksum===h.checksum)).map(a=>a.file)}))};
});
await writeFile('test-results/historical-provenance.json',JSON.stringify({at:new Date().toISOString(),archives:archives.map(({file,authenticated,version})=>({file,authenticated,version})),databases:results},null,2));
console.log(JSON.stringify(results.map(r=>({name:r.name,namedArchives:r.namedArchives,uncorroboratedMigrations:r.historicalMigrationCorroboration.filter(m=>!m.matchingAuthenticatedArchives.length).map(m=>m.name)})),null,2));
