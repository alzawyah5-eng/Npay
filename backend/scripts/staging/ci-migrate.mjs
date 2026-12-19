import {readFile} from 'node:fs/promises';
import {stagingPool,stagingSettings} from '../../database/staging.mjs';
import {assertStagingWorkflowCapabilitiesAsOwner,migrateStaging,pendingStagingMigrations} from '../../database/staging-migrations.mjs';

const [secretFile,portText]=process.argv.slice(2);
if(!secretFile||!/^\d{4,5}$/.test(portText??''))throw Error('Usage: ci-migrate.mjs <private-secret-file> <forwarded-port>');
const secret=JSON.parse(await readFile(secretFile,'utf8'));
const env={...secret,...process.env,NPAY_RDS_CA_FILE:process.env.NPAY_RDS_CA_FILE};
if(!env.NPAY_RDS_CA_FILE)throw Error('RDS CA bundle path is required.');
const base=stagingSettings('migrator',env);
const pool=stagingPool({...base,host:'127.0.0.1',port:Number(portText),application_name:'npay-github-staging-migration'});
try{
 const applied=await migrateStaging(pool);
 const client=await pool.connect();
 try{
  await client.query('BEGIN READ ONLY');
  await client.query('SET LOCAL ROLE npay_app_owner');
  const pending=await pendingStagingMigrations(client);
  if(pending.length)throw Error('Staging migrations remain pending: '+pending.join(', '));
  await assertStagingWorkflowCapabilitiesAsOwner(client);
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
 finally{client.release();}
 console.log(`Staging migrations verified; newly applied migrations: ${applied}.`);
}finally{await pool.end();}
