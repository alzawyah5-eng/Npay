import pg from 'pg';
import { Domain } from '../packages/domain/index.mjs';
export class Repository {
  constructor(url,keys) {this.pool=new pg.Pool({connectionString:url,max:8,connectionTimeoutMillis:5000});this.keys=keys;}
  async transaction(fn,now=Date.now()) {
    const client=await this.pool.connect();
    try {
      await client.query('BEGIN');
      // One aggregate lock is intentionally conservative: serializes all financial commands.
      // It also gives deterministic ordering for every involved wallet/account.
      const result=await client.query('SELECT data FROM npay_state WHERE singleton=true FOR UPDATE');
      if(!result.rows.length)throw new Error('Database is not seeded');
      const state=result.rows[0].data,oldJournal=state.journals.length,oldAudit=state.audit.length;
      const output=await fn(new Domain(state,this.keys,now));
      for(const j of state.journals.slice(oldJournal))await client.query('INSERT INTO ledger_journals(id,reference,currency,actor,recorded_at,lines) VALUES($1,$2,$3,$4,$5,$6)',[j.id,j.reference,j.currency,j.actor,new Date(j.at),JSON.stringify(j.lines)]);
      for(const a of state.audit.slice(oldAudit))await client.query('INSERT INTO audit_events(id,actor,action,object_ref,recorded_at) VALUES($1,$2,$3,$4,$5)',[a.id,a.actor,a.action,a.object,new Date(a.at)]);
      for(const e of state.outbox)await client.query('INSERT INTO outbox_events(id,transfer_id,kind,status,attempts,payload) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status,attempts=EXCLUDED.attempts,payload=EXCLUDED.payload',[e.id,e.transferId,e.kind,e.status,e.attempts,JSON.stringify(e)]);
      for(const e of state.inbox)await client.query('INSERT INTO webhook_inbox(id,payload_hash,recorded_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[e.id,e.hash,new Date(e.at)]);
      await client.query('UPDATE npay_state SET data=$1,revision=revision+1 WHERE singleton=true',[JSON.stringify(state)]);await client.query('COMMIT');return output;
    } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
  }
  async close(){await this.pool.end();}
}
