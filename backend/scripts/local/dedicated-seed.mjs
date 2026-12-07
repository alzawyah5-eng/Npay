import {verifyContainer} from './dedicated-container.mjs';
import {rolePool} from '../../database/target.mjs';
import {migrate} from '../../database/migrations.mjs';
import {seed} from '../../database/seeds/dedicated.mjs';
if(!process.argv.includes('--synthetic'))throw new Error('Pass --synthetic to populate a fresh dedicated Npay database');
process.loadEnvFile(new URL('../../.env',import.meta.url));verifyContainer();
const {pool,settings}=rolePool('migrator');
try{
  if((await migrate(pool,settings)).length)throw new Error('Migrations are pending');
  const c=await pool.connect();
  try{
    await c.query('BEGIN');await c.query('SET LOCAL ROLE npay_owner');
    await c.query('LOCK TABLE npay.organizations IN EXCLUSIVE MODE');
    if((await c.query('SELECT 1 FROM npay.organizations LIMIT 1')).rowCount)throw new Error('Refusing to seed a populated database');
    await seed(c);await c.query('COMMIT');console.log('Synthetic records created. No opening or allocation posted.');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}finally{await pool.end();}
