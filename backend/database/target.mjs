import pg from 'pg';
import {stagingSettings, stagingPool, verifyStaging} from './staging.mjs';

export const databaseRoles = Object.freeze({
  api: ['NPAY_DATABASE_URL', 'npay_api'],
  worker: ['NPAY_WORKER_DATABASE_URL', 'npay_worker'],
  migrator: ['NPAY_MIGRATION_DATABASE_URL', 'npay_migrator'],
  reconciler: ['NPAY_RECONCILER_DATABASE_URL', 'npay_reconciler'],
  auditor: ['NPAY_AUDITOR_DATABASE_URL', 'npay_auditor'],
});

export function verifyLocalMode(env=process.env) {
  // Real identity records may be enabled explicitly for local onboarding. Keep
  // provider/identity integrations mocked, live payouts off, and the DB target
  // restricted to npay_local; never infer permission from an unset flag.
  const expected={NPAY_ENV:'local',NPAY_PROVIDER_MODE:'mock',NPAY_ID_VERIFICATION_MODE:'mock',NPAY_LIVE_PAYOUTS_ENABLED:'false',NPAY_AGENT_CASH_COLLECTION_ENABLED:'false'};
  for(const [key,value] of Object.entries(expected)) if(env[key]!==value) throw new Error('Refusing unsafe or missing '+key);
  if(!['true','false'].includes(env.NPAY_REAL_CUSTOMER_DATA_ENABLED)) throw new Error('Set NPAY_REAL_CUSTOMER_DATA_ENABLED explicitly for local onboarding.');
  if(env.NPAY_PHOTONPAY_SECRET_REFERENCE || env.NPAY_IDP_ISSUER) throw new Error('External integrations are disabled in the local database configuration');
}

export function connectionSettings(role, env = process.env, database = env.NPAY_DISPOSABLE_DATABASE || 'npay_local') {
  if(env.NPAY_ENV==='staging'){
    if(arguments.length>2 && database!=='npay_staging')throw Error('Unexpected staging database override');
    return stagingSettings(role,env);
  }
  if(env.NPAY_DISPOSABLE_DATABASE && (env.NPAY_DISPOSABLE_DATABASE!==database || env.NPAY_TEST_MODE!=='explicit-disposable' || !/^npay_test_[a-z0-9][a-z0-9_]{0,40}$/.test(database))) throw new Error('Invalid explicit disposable test target');
  if (database !== 'npay_local' && !/^npay_test_[a-z0-9][a-z0-9_]{0,40}$/.test(database)) {
    throw new Error('Expected the dedicated Npay database or an explicitly named Npay test database');
  }
  const [key, user] = databaseRoles[role];
  let value = env[key];
  if (role === 'migrator' && env.NPAY_MIGRATION_URL) {
    if (value && value !== env.NPAY_MIGRATION_URL) throw new Error('Conflicting migration connection variables');
    value = env.NPAY_MIGRATION_URL;
  }
  // Never include a URL parser exception: its input may contain a password.
  try {
    const url = new URL(value);
    if (!['postgresql:', 'postgres:'].includes(url.protocol) ||
        url.hostname !== '127.0.0.1' || url.port !== '5433' ||
        url.pathname !== '/' + database || url.username !== user ||
        !url.password || url.search || url.hash) throw new Error();
    return {
      host: '127.0.0.1', port: 5433, database, user,
      password: decodeURIComponent(url.password), ssl: false,
      application_name: 'npay-' + role, connectionTimeoutMillis: 5000,
      statement_timeout: role === 'migrator' ? 60000 : 10000, query_timeout: role === 'migrator' ? 90000 : 12000, lock_timeout: 3000,
      idle_in_transaction_session_timeout: 15000, options: '-c search_path=pg_catalog',
    };
  } catch {
    throw new Error(key + ' must specify ' + user + ' on 127.0.0.1:5433/' + database + ' using an encoded password');
  }
}

export async function checkIdentity(client, settings) {
  const { rows: [row] } = await client.query(`
    SELECT current_database() AS database, current_user AS role, session_user AS login,
           current_setting('server_version') AS version,
           current_setting('server_version_num')::int / 10000 AS major,
           inet_server_port() AS internal_port, rolsuper, rolcreatedb, rolcreaterole,
           rolreplication, rolbypassrls, rolcanlogin
      FROM pg_catalog.pg_roles WHERE rolname = current_user`);
  if (row?.database !== settings.database || row.role !== settings.user ||
      row.login !== settings.user || row.major !== 17 || row.internal_port !== 5432 ||
      row.rolsuper || row.rolcreatedb || row.rolcreaterole || row.rolreplication ||
      row.rolbypassrls || !row.rolcanlogin) throw new Error('Unexpected Npay database identity or role privileges');
  if (row.role !== 'npay_migrator') {
    const { rows: [privileges] } = await client.query(`
      SELECT EXISTS (
        SELECT FROM pg_roles WHERE (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls
          OR rolname IN ('npay_owner','npay_migrator','npay_admin'))
          AND pg_has_role(current_user,oid,'MEMBER')
      ) OR EXISTS (
        SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname IN ('public','npay','npay_private','npay_meta')
          AND pg_has_role(current_user,c.relowner,'MEMBER')
      ) AS elevated`);
    if (privileges.elevated) throw new Error('Npay runtime has privileged role membership or owns application objects');
  }
  return { database: row.database, role: row.role, version: row.version, internalPort: row.internal_port };
}

export function rolePool(role, env = process.env) {
  if(env.NPAY_ENV==='staging')verifyStaging(env);else verifyLocalMode(env);
  const settings = connectionSettings(role, env);
  const pool = env.NPAY_ENV==='staging'?stagingPool(settings):new pg.Pool({ ...settings, max: 8, idleTimeoutMillis: 30000 });
  pool.on('error', () => console.error('Npay idle database connection lost'));
  return { pool, settings };
}
