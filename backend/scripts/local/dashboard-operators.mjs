import {createInterface} from 'node:readline/promises';
import {verifyContainer} from './dedicated-container.mjs';
import {adminSQL} from './bootstrap-dedicated.mjs';
import {operatorKey} from './operator-keystore.mjs';
import {hash,opaque} from '../../packages/security/local-passkeys.mjs';

// Workstation administration only. No HTTP endpoint issues an operator invitation.
const scope = `FROM npay.principals p
  JOIN npay_private.dashboard_scopes s ON s.organization_id=p.organization_id
  JOIN npay_app.accounts admin ON admin.role='admin' AND admin.id=s.admin_id
  LEFT JOIN npay_private.local_operator_keys k ON k.principal_id=p.id AND k.revoked_at IS NULL
  WHERE p.active AND p.role IN ('maker','checker','compliance')`;
async function run(){
  const action=process.argv[2]??'list';
  if(process.argv.length>3||!['invite','list'].includes(action))throw Error('Use list or invite.');
  if(action==='invite'&&!(process.stdout.isTTY&&process.stdin.isTTY))throw Error('Open an interactive local terminal to enroll a named operator.');
  verifyContainer();
  const memberships=JSON.parse(adminSQL('npay_local',`SELECT coalesce(json_agg(r ORDER BY r.role,r.id),'[]') FROM (
    SELECT p.id,p.role,CASE WHEN k.enrolled_at IS NOT NULL THEN 'ENROLLED' WHEN k.invite_until>now() THEN 'INVITED' ELSE 'UNENROLLED' END AS status ${scope}
  ) r`));
  console.table(memberships.map(({id,role,status},i)=>({number:i+1,membership:id,role,status})));
  if(action==='list')return;
  const prompt=createInterface({input:process.stdin,output:process.stdout});
  try{
    const p=memberships[Number(await prompt.question('Membership number to enroll: '))-1];
    if(!p||p.status!=='UNENROLLED'||!/^[a-f0-9-]{36}$/.test(p.id))throw Error('Select an unenrolled membership.');
    const label=(await prompt.question('Verified name of the person who will enroll this passkey: ')).trim();
    if(label.length<2||label.length>100||/[\p{C}]/u.test(label))throw Error('Use a name of 2 to 100 characters.');
    const issuerDigest=hash(await operatorKey()).toString('hex');
    const invite=opaque(),digest=hash(invite).toString('hex');
    // All interpolated SQL input is a validated UUID or hex. Only the digest reaches PostgreSQL.
    adminSQL('npay_local',`BEGIN;
      SET LOCAL statement_timeout='10s'; SET LOCAL lock_timeout='3s';
      DO $$ DECLARE org uuid; assigned_role text; BEGIN
        IF NOT EXISTS(SELECT FROM npay_private.local_passkey_issuer WHERE name='npay-local' AND key_digest=decode('${issuerDigest}','hex')) THEN RAISE insufficient_privilege; END IF;
        SELECT p.organization_id,p.role INTO STRICT org,assigned_role ${scope} AND p.id='${p.id}' FOR UPDATE OF p;
        IF EXISTS(SELECT FROM npay_private.local_operator_keys WHERE principal_id='${p.id}' AND revoked_at IS NULL AND (enrolled_at IS NOT NULL OR invite_until>now())) THEN RAISE unique_violation; END IF;
        UPDATE npay_private.local_operator_keys SET revoked_at=now() WHERE principal_id='${p.id}' AND revoked_at IS NULL AND enrolled_at IS NULL AND invite_until<=now();
        INSERT INTO npay_private.local_operator_keys(organization_id,principal_id,enrolled_role,operator_name,invite_digest,invite_until)
          VALUES(org,'${p.id}',assigned_role,convert_from(decode('${Buffer.from(label).toString('hex')}','hex'),'UTF8'),decode('${digest}','hex'),now()+interval '10 minutes');
      END $$; COMMIT;`);
    console.log('Private enrollment link for the selected person (single use, 10 minutes):\nhttp://localhost:4110/#invite='+invite);
  }finally{prompt.close();}
}
run().catch(e=>{console.error(e.cmd?'Npay local workstation unavailable.':e.message);process.exitCode=1;});
