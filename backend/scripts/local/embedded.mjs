// Optional Windows-only PostgreSQL fallback. All state stays in backend/private.
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile,access} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {config} from '../../packages/config/index.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');process.loadEnvFile(resolve(root,'.env'));config();
const require=createRequire(import.meta.url),binaryRoot=resolve(dirname(require.resolve('@embedded-postgres/windows-x64')),'../native');
const data=resolve(root,'private/postgres'),command=process.argv[2];
await mkdir(resolve(root,'private'),{recursive:true});
const run=(name,args)=>{const result=spawnSync(resolve(binaryRoot,'bin',`${name}.exe`),args,{encoding:'utf8',timeout:30000});if(result.status!==0)throw new Error(result.stderr||result.stdout||result.error?.message);console.log(result.stdout);};
if(command==='start'){
  try{await access(resolve(data,'PG_VERSION'));}catch{
    const pw=resolve(root,'private/init-password');await writeFile(pw,process.env.NPAY_MIGRATOR_PASSWORD,{mode:0o600});
    run('initdb',['-D',data,'-U','npay_migrator','--pwfile',pw,'--auth=scram-sha-256','--encoding=UTF8','--locale=C']);
  }
  run('pg_ctl',['-D',data,'-l',resolve(root,'private/postgres.log'),'-o','-h 127.0.0.1 -p 55432','-w','start']);
  const pg=(await import('pg')).default;const url=new URL(process.env.NPAY_MIGRATION_URL);url.pathname='/postgres';const db=new pg.Client({connectionString:url.toString()});await db.connect();
  try{const existing=await db.query("SELECT 1 FROM pg_database WHERE datname='npay_local_disposable'");if(!existing.rows.length)await db.query('CREATE DATABASE npay_local_disposable');}finally{await db.end();}
}else if(command==='stop')run('pg_ctl',['-D',data,'-m','fast','-w','stop']);else throw new Error('Use start or stop');
