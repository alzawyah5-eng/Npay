import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { connectionSettings, checkIdentity } from '../../database/target.mjs';

const migration=await readFile(new URL('../../database/dedicated/039_kyc_checklist_corrections.sql',import.meta.url),'utf8');
const kycNames=['link_kyc_correction_response','dashboard_mobile_review_checklist','dashboard_kyc_with_corrections','dashboard_kyc_review_state','mobile_case_revision_data'];
const expectedBody=name=>migration.match(new RegExp(`CREATE FUNCTION npay_private\\.${name}\\([\\s\\S]*?AS \\$\\$([\\s\\S]*?)\\$\\$;`,'i'))?.[1]?.trim()??null;
const settings = connectionSettings('migrator', process.env, 'npay_local');
const pool = new pg.Pool({ ...settings, max: 1 });
try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const identity = await checkIdentity(client, settings);
    const query = async (sql) => (await client.query(sql)).rows;
    const result = {
      identity,
      migrationFunctionComparison: await Promise.all(kycNames.map(async name=>{
        const {rows:[row]}=await client.query(`SELECT p.prosrc FROM pg_proc p WHERE p.pronamespace='npay_private'::regnamespace AND p.proname=$1`,[name]);
        const expected=expectedBody(name),actual=row?.prosrc??'';
        let offset=0;while(offset<expected?.length&&offset<actual.length&&expected[offset]===actual[offset])offset++;
        return {name,exact:actual.trim()===expected,lengthInDatabase:actual.trim().length,lengthInFile:expected?.length??null,firstDifferenceOffset:actual.trim()===expected?null:offset};
      })),
      tables: await query(`SELECT c.relname name,
        (SELECT count(*) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped)::int columns,
        c.relrowsecurity rls,c.relforcerowsecurity forceRls,pg_get_userbyid(c.relowner) owner
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='npay' AND c.relname LIKE 'kyc_%' AND c.relkind='r' ORDER BY c.relname`),
      indexes: await query(`SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='npay' AND tablename LIKE 'kyc_%' ORDER BY indexname`),
      policies: await query(`SELECT tablename,policyname,roles::text,cmd FROM pg_policies
        WHERE schemaname='npay' AND tablename LIKE 'kyc_%' ORDER BY tablename,policyname`),
      triggers: await query(`SELECT n.nspname||'.'||c.relname tableName,t.tgname name,pg_get_triggerdef(t.oid) definition
        FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE NOT t.tgisinternal AND (c.relname LIKE 'kyc_%' OR t.tgname='link_mobile_kyc_correction') ORDER BY 1,2`),
      functions: await query(`SELECT p.proname name,pg_get_function_identity_arguments(p.oid) arguments,
        pg_get_function_result(p.oid) result,pg_get_userbyid(p.proowner) owner,p.proconfig,
        has_function_privilege('npay_accounts',p.oid,'EXECUTE') accounts,
        has_function_privilege('npay_api',p.oid,'EXECUTE') api,length(p.prosrc) sourceLength
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='npay_private' AND p.proname IN ('link_kyc_correction_response',
          'dashboard_mobile_review_checklist','dashboard_kyc_with_corrections','dashboard_kyc_review_state',
          'mobile_case_revision_data') ORDER BY p.proname`),
      constraints: await query(`SELECT conrelid::regclass::text tableName,contype type,count(*)::int count,
        bool_and(convalidated) validated FROM pg_constraint
        WHERE conrelid::regclass::text LIKE 'npay.kyc_%' GROUP BY 1,2 ORDER BY 1,2`),
    };
    console.log(JSON.stringify(result, null, 2));
    await client.query('ROLLBACK');
  } finally { client.release(); }
} finally { await pool.end(); }
