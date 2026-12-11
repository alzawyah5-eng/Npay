import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {AdminWorkspaceController} from '../../dist/api/src/modules/admin-workspace.controller.js';

// Exercise the HTTP controller's transaction boundary. The real SQL and scoped
// journal snapshot lookup are covered by the rollback-only admin-workspace suite.
for (const sameSnapshot of [true, false]) {
  test(sameSnapshot ? 'Reviewed snapshot commits the posting' : 'Snapshot substitution rolls the entire posting back', async () => {
    const reviewed = randomUUID(), requestId = randomUUID(), calls = [];
    const client = {
      async query(sql) {
        calls.push(sql);
        if (sql.includes('FROM npay_app.sessions')) return {rows:[{id:randomUUID(),role:'admin'}]};
        if (sql.includes('FROM npay_app.top_up_requests')) return {rows:[]};
        if (sql.includes('dashboard_funding(')) return {rows:[{status:'POSTED'}]};
        if (sql.includes('dashboard_topup_evidence(')) return {rows:[{snapshot:sameSnapshot ? reviewed : randomUUID()}]};
        assert.ok(['BEGIN','COMMIT','ROLLBACK'].includes(sql));
        return {rows:[]};
      },
      release() { calls.push('release'); },
    };
    const controller = new AdminWorkspaceController({connect:async () => client});
    const req = {path:'/v1/admin/workspace/topups/'+requestId+'/post',is:() => true,
      get(name) {return name==='Origin' ? 'http://127.0.0.1:3000' : 'npay_admin_session='+'a'.repeat(43);}};
    const command = controller.funding(req,requestId,'post',{version:3,operatorToken:'synthetic-operator',reviewedSnapshotId:reviewed});
    if (sameSnapshot) assert.deepEqual(await command,{status:'POSTED'});
    else await assert.rejects(command,e => e.getStatus()===409);
    assert.deepEqual(calls.slice(-2),[sameSnapshot ? 'COMMIT' : 'ROLLBACK','release']);
  });
}
