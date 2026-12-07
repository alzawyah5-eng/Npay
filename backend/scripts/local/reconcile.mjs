import {pathToFileURL} from 'node:url';
import {Persistence} from '../../database/persistence.mjs';
import {id} from '../../database/seeds/dedicated.mjs';
import {verifyContainer} from './dedicated-container.mjs';

export async function readReconciliation(db){
  return db.withConnection(async c=>{
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await c.query('SELECT npay_private.bind_actor($1::uuid)',[id('reconciler')]);
    const {rows:books}=await c.query(`
      WITH reconstructed AS (
        SELECT a.id,a.book,a.currency,a.balance_minor,
          coalesce(sum(e.signed_minor),0)*CASE WHEN a.code IN ('OPENING_EQUITY','CAPACITY_SOURCE') THEN -1 ELSE 1 END AS rebuilt
        FROM npay.ledger_accounts a LEFT JOIN npay.entries e ON e.account_id=a.id GROUP BY a.id
      )
      SELECT book,currency,count(*)::int AS accounts,count(*) FILTER(WHERE rebuilt<>balance_minor)::int AS mismatches
      FROM reconstructed GROUP BY book,currency ORDER BY book,currency`);
    const {rows:observations}=await c.query(`
      SELECT DISTINCT ON (s.provider_id,s.currency) s.provider_id,s.currency,s.available_minor,s.as_of,
        s.as_of BETWEEN statement_timestamp()-interval '5 minutes' AND statement_timestamp() AS fresh
      FROM (SELECT b.*,p.currency FROM npay.balance_snapshots b JOIN npay.provider_accounts p ON p.id=b.provider_id) s
      ORDER BY s.provider_id,s.currency,s.as_of DESC,s.created_at DESC,s.id DESC`);
    const {rows:[exceptions]}=await c.query('SELECT count(*)::text AS unresolved FROM npay.reconciliation_items WHERE resolved_at IS NULL');
    return {synthetic:true,asOf:(await c.query('SELECT transaction_timestamp() AS instant')).rows[0].instant.toISOString(),
      books,observations:observations.map(r=>({providerId:r.provider_id,available:{currency:r.currency,amountMinor:r.available_minor},observedAt:r.as_of.toISOString(),fresh:r.fresh})),
      unresolved:exceptions.unresolved};
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  process.loadEnvFile(new URL('../../.env',import.meta.url));verifyContainer();
  const db=new Persistence('reconciler');
  try{
    await db.ready();const report=await readReconciliation(db);console.log(JSON.stringify(report,null,2));
    if(report.books.some(b=>b.mismatches!==0))process.exitCode=1;
  }finally{await db.close();}
}

