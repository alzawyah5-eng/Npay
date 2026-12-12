import pg from 'pg';
import {verifyContainer} from './dedicated-container.mjs';
import {checkIdentity, connectionSettings, databaseRoles, rolePool} from '../../database/target.mjs';
import {accountMigrationPlan,accountPool,bootstrapAccounts} from '../../database/accounts.mjs';
import {migrate,ready} from '../../database/migrations.mjs';

async function inspectRole(role, inventory) {
  const { pool, settings } = rolePool(role);
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      const identity = await checkIdentity(client, settings);
      console.log(role, identity);
      if (action === 'verify' && role !== 'migrator') await ready(client,settings);
      if (inventory) {
        const tables = await client.query(`SELECT n.nspname AS schema,c.relname AS object,c.relkind AS kind
          FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
            AND c.relkind IN ('r','p','f','m','v','S') ORDER BY 1,2`);
        console.table(tables.rows);
        const history = await client.query("SELECT to_regclass('npay_meta.schema_migrations') AS history");
        if (history.rows[0].history) {
          const result = await client.query('SELECT name,checksum FROM npay_meta.schema_migrations ORDER BY name');
          console.table(result.rows);
        }
      }
    } finally {
      try { await client.query('ROLLBACK'); } finally { client.release(); }
    }
  } finally { await pool.end(); }
}

const action = process.argv[2];
try {
  if (!['up','check','status','plan','migrate','verify'].includes(action)) throw new Error('Unknown Npay database command');
  verifyContainer({start: action === 'up'});
  if (action !== 'up') {
    process.loadEnvFile(new URL('../../.env', import.meta.url));
    if(process.env.NPAY_DISPOSABLE_DATABASE)throw new Error('Dedicated database commands require npay_local');
    if(process.env.N_PAY_DB_URL){
      if(process.env.NPAY_ENV!=='local')throw new Error('Dedicated database commands require NPAY_ENV=local');
      // The account API and the financial/KYC schema have separate migration
      // owners. Never let N_PAY_DB_URL (npay_accounts) silently stand in for
      // the DDL-only npay_migrator connection.
      const settings=connectionSettings('migrator',process.env,'npay_local');
      const corePool=new pg.Pool({...settings,max:1});
      try{
        // Account-owned storage and its narrow grants must exist before a
        // dedicated SECURITY DEFINER migration can safely reference it.
        if(action==='migrate'){
          const accountDb=accountPool(process.env);
          try{const result=await bootstrapAccounts(accountDb,process.env);console.log('Account schema applied',result.applied);}
          finally{await accountDb.end();}
        }
        const changes=await migrate(corePool,settings,action==='migrate');
        console.log('Dedicated schema '+(action==='migrate'?'applied':'pending'),changes.length,changes.join(', '));
        if(action==='verify'&&changes.length)throw Error('Pending dedicated schema migrations.');
      }finally{await corePool.end();}

      const accountDb=accountPool(process.env);
      try{
        const {rows:[target]}=await accountDb.query('SELECT current_database() AS database,current_user AS role,version() AS version');
        console.log('Account schema target',target);
        if(action==='migrate'){const pending=await accountMigrationPlan(accountDb);console.log('Account schema pending',pending.length);}
        else{const pending=await accountMigrationPlan(accountDb);console.log('Account schema pending',pending.length,pending.map(p=>p.file).join(', '));if(action==='verify'&&pending.length)throw Error('Pending account schema migrations.');}
      }finally{await accountDb.end();}
    }else{
    if (action === 'check' || action === 'verify') {
      for (const role of Object.keys(databaseRoles)) await inspectRole(role, false);
    }
    if (action !== 'check') {
      await inspectRole('migrator', action==='status');
      const {pool,settings}=rolePool('migrator');
      try { const changes=await migrate(pool,settings,action==='migrate');
        console.log(action==='migrate'?'Applied':'Pending',changes.length,changes.join(', '));
        if(action==='verify' && changes.length) throw new Error('Pending database migrations');
      } finally { await pool.end(); }
    }
    }
  }
} catch (error) {
  // Raw driver/Docker diagnostics can contain private configuration.
  if (error.code || error.cmd || error.stderr) {
    console.error('Npay database check failed (' + (error.code || 'Docker inspection') + ').');
  } else { console.error(error.message); }
  process.exitCode = 1;
}
