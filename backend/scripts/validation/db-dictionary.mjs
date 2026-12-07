import {writeFile} from 'node:fs/promises';
import {rolePool} from '../../database/target.mjs';
import {migrate} from '../../database/migrations.mjs';
import {verifyContainer} from '../local/dedicated-container.mjs';

process.loadEnvFile(new URL('../../.env',import.meta.url));verifyContainer();
const {pool,settings}=rolePool('migrator');
const doc=new URL('../../docs/database-dictionary.md',import.meta.url);
const schemas="('npay','npay_private','npay_meta')";
try{
  if((await migrate(pool,settings)).length)throw new Error('Migrate before generating the dictionary');
  const c=await pool.connect();
  try {
    await c.query('BEGIN READ ONLY');await c.query('SET LOCAL ROLE npay_owner');
    const tables=(await c.query("SELECT oid,oid::regclass::text AS name,pg_get_userbyid(relowner) AS owner,relforcerowsecurity AS forced,relacl::text AS acl FROM pg_class WHERE relnamespace IN (SELECT oid FROM pg_namespace WHERE nspname IN "+schemas+") AND relkind='r' ORDER BY name")).rows;
    const lines=['# Npay PostgreSQL data dictionary','','Generated from the verified PostgreSQL 17 catalog. UTC event instants use timestamptz. FK definitions include their delete action. ACL letters follow PostgreSQL GRANT notation.','', '## Entity relationships','','The diagram groups duplicate foreign keys between the same two relations. The tables below specify every component of each key.','','```mermaid','erDiagram'];
    const edges=(await c.query("SELECT DISTINCT t.relname AS child,r.relname AS parent FROM pg_constraint f JOIN pg_class t ON t.oid=f.conrelid JOIN pg_class r ON r.oid=f.confrelid WHERE f.contype='f' AND f.connamespace IN (SELECT oid FROM pg_namespace WHERE nspname IN "+schemas+") ORDER BY 1,2")).rows;
    for(const {child,parent} of edges)lines.push('  '+parent+' ||--o{ '+child+' : references');
    lines.push('```');
    for(const t of tables){
      lines.push('','## '+t.name,'','Owner `'+t.owner+'`. FORCE RLS '+t.forced+'. Grants `'+(t.acl??'owner only')+'`.','','| Column | SQL type | Required | Default or generated expression |','|---|---|---|---|');
      const {rows:cols}=await c.query('SELECT a.attname,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS required,pg_get_expr(d.adbin,d.adrelid) AS expr FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=$1 AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum',[t.oid]);
      for(const a of cols)lines.push('| '+a.attname+' | '+a.type+' | '+a.required+' | '+(a.expr??'').replaceAll('|','&#124;')+' |');
      lines.push('','```sql');
      for(const query of ["SELECT conname||' '||pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid=$1 ORDER BY conname","SELECT pg_get_indexdef(indexrelid) AS def FROM pg_index WHERE indrelid=$1 ORDER BY def","SELECT pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgrelid=$1 AND NOT tgisinternal ORDER BY tgname","SELECT polname||' USING ('||coalesce(pg_get_expr(polqual,polrelid),'')||') WITH CHECK ('||coalesce(pg_get_expr(polwithcheck,polrelid),'')||')' AS def FROM pg_policy WHERE polrelid=$1 ORDER BY polname"]){
        for(const r of (await c.query(query,[t.oid])).rows)lines.push(r.def);
      }
      lines.push('```');
    }
    lines.push('','## Functions and grants','','| Function | Result | Owner | Security definer | ACL |','|---|---|---|---|---|');
    for(const r of (await c.query("SELECT oid::regprocedure::text AS signature,pg_get_function_result(oid) AS result,pg_get_userbyid(proowner) AS owner,prosecdef,proacl::text AS acl FROM pg_proc WHERE pronamespace='npay_private'::regnamespace ORDER BY 1")).rows)lines.push('| `'+r.signature+'` | '+r.result+' | '+r.owner+' | '+r.prosecdef+' | '+(r.acl??'catalog default')+' |');
    await c.query('COMMIT');await writeFile(doc,lines.join('\n')+'\n');console.log(tables.length+' tables documented in backend/docs/database-dictionary.md');
  }finally{c.release();}
}finally{await pool.end();}
