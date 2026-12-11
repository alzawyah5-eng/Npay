import {verifyContainer} from './dedicated-container.mjs';
import {accountPool} from '../../database/accounts.mjs';
import {rolePool,checkIdentity} from '../../database/target.mjs';
import {ready} from '../../database/migrations.mjs';
import {operatorKey,saveInvitation,readInvitation} from './operator-keystore.mjs';
import {startOperatorServer} from './operator-server.mjs';
import {hash,opaque} from '../../packages/security/local-passkeys.mjs';
import {createInterface} from 'node:readline/promises';

const [action,...args]=process.argv.slice(2);
async function memberships(c){
  return (await c.query(`SELECT p.id,p.role,p.subject,a.code AS agent,
    CASE WHEN NOT p.active OR (p.role='agent' AND a.status<>'ACTIVE') THEN 'INACTIVE'
         WHEN k.enrolled_at IS NOT NULL THEN 'ENROLLED' WHEN k.invite_until>clock_timestamp() THEN 'INVITED' ELSE 'UNENROLLED' END AS enrollment
    FROM npay.principals p LEFT JOIN npay.agents a ON a.id=p.agent_id LEFT JOIN npay_private.local_operator_keys k ON k.principal_id=p.id AND k.revoked_at IS NULL
    WHERE p.role IN ('maker','checker','agent','compliance') ORDER BY p.role,p.id`)).rows;
}
async function run(){
  process.loadEnvFile(new URL('../../.env',import.meta.url));
  if(process.env.NPAY_DISPOSABLE_DATABASE)throw Error('Local operator identity requires npay_local.');
  if(!['init','list','serve','invite','inbox','revoke'].includes(action))throw Error('Unknown operator command.');
  const toInbox=action==='invite'&&args.at(-1)==='--inbox';
  if(toInbox)args.pop();
  const interactiveInvite=action==='invite' && args.length===0;
  if((action==='inbox'||(action==='invite'&&!toInbox))&&!process.stdout.isTTY)throw Error('Display invitations only in a local interactive terminal.');
  if(interactiveInvite&&!process.stdin.isTTY)throw Error('Invitation setup needs an interactive terminal.');
  if(!interactiveInvite&&['invite','revoke'].includes(action)){
    if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(args[0]??''))throw Error('Use auth:operators to select the existing membership UUID.');
    if(action==='invite'&&(args.length!==2||!args[1]||args[1].trim()!==args[1]||args[1].length<2||args[1].length>100||/[\p{C}]/u.test(args[1])))throw Error('Provide the principal UUID and the named operator in quotes.');
    if(action==='revoke'&&args.length!==1)throw Error('Provide the principal UUID to revoke.');
  }else if(args.length)throw Error('Unexpected arguments.');
  verifyContainer();
  const workstationIssuer=action==='serve' && Boolean(process.env.N_PAY_DB_URL);
  const {pool,settings}=workstationIssuer?{pool:accountPool(process.env)}:rolePool(action==='serve'?'api':'migrator');
  try{
    if(action==='serve'){
      if(!workstationIssuer){const c=await pool.connect();try{await ready(c,settings);}finally{c.release();}}
      const secret=await operatorKey();
      // A mismatched issuer key fails at startup, before accepting enrollments.
      await pool.query('SELECT * FROM npay_private.local_passkey_invite($1,$2)',[secret,hash(opaque())]);
      const server=await startOperatorServer(pool,secret);
      console.log('Npay local operator sign-in: '+server.origin);
      await new Promise(resolve=>{process.once('SIGTERM',resolve);process.once('SIGINT',resolve);});
      await server.close();return;
    }
    const c=await pool.connect();let message;
    try{
      await checkIdentity(c,settings);
      if(interactiveInvite){
        await c.query('BEGIN READ ONLY');await c.query('SET LOCAL ROLE npay_owner');
        const choices=(await memberships(c)).filter(p=>p.enrollment==='UNENROLLED');
        await c.query('COMMIT');
        if(!choices.length)throw Error('There are no eligible unenrolled memberships.');
        console.table(choices.map((p,i)=>({number:i+1,role:p.role,subject:p.subject,agent:p.agent})));
        const prompt=createInterface({input:process.stdin,output:process.stdout});
        try{
          const choice=choices[Number(await prompt.question('Membership number: '))-1];
          if(!choice)throw Error('Select a listed membership.');
          const label=(await prompt.question('Name of the verified individual enrolling this passkey: ')).trim();
          if(label.length<2||label.length>100||/[\p{C}]/u.test(label))throw Error('Enter the name of the assigned operator.');
          args.push(choice.id,label);
        }finally{prompt.close();}
      }
      await c.query('BEGIN');await c.query('SET LOCAL ROLE npay_owner');
      if(action==='init'){
        await c.query('SELECT pg_advisory_xact_lock(668730)');
        const {rows:[old]}=await c.query("SELECT key_digest FROM npay_private.local_passkey_issuer WHERE name='npay-local'");
        const fingerprint=hash(await operatorKey(!old));
        if(old&&!fingerprint.equals(old.key_digest))throw Error('Stored issuer identity differs from this Windows account. Existing trust was preserved.');
        if(!old)await c.query("INSERT INTO npay_private.local_passkey_issuer(name,key_digest) VALUES('npay-local',$1)",[fingerprint]);
        message='Local passkey authority verified for npay_local.';
      }else if(action==='inbox'){
        const {rows}=await c.query(`SELECT k.id,k.operator_name,k.enrolled_role,k.invite_until,k.invite_digest
          FROM npay_private.local_operator_keys k WHERE k.invite_digest IS NOT NULL AND k.invite_until>clock_timestamp()
          AND npay_private.local_operator_active(k) ORDER BY k.created_at`);
        const invitations=[];
        for(const row of rows){
          const invitation=await readInvitation(row.id);
          if(invitation&&hash(invitation).equals(row.invite_digest))invitations.push(row.operator_name+' ('+row.enrolled_role+'), expires '+row.invite_until.toLocaleTimeString()+'\nhttp://localhost:4110/#invite='+invitation);
        }
        message=invitations.length?invitations.join('\n\n'):'No unexpired private inbox invitations. Run auth:invite to enroll an operator.';
      }else if(action==='list'){
        console.table(await memberships(c));
      }else{
        const {rows:[p]}=await c.query(`SELECT p.*,a.status AS agent_status FROM npay.principals p LEFT JOIN npay.agents a ON p.agent_id=a.id
          WHERE p.id=$1 AND p.role IN ('maker','checker','agent','compliance') FOR UPDATE OF p`,[args[0]]);
        if(!p)throw Error('Membership is unavailable.');
        if(action==='revoke'){
          const result=await c.query('UPDATE npay_private.local_operator_keys SET revoked_at=clock_timestamp() WHERE principal_id=$1 AND revoked_at IS NULL',[p.id]);
          message=result.rowCount?'Operator credential, pending invite and associated sessions revoked.':'No active enrollment to revoke.';
        }else{
          if(!p.active||(p.role==='agent'&&p.agent_status!=='ACTIVE'))throw Error('Membership is inactive.');
          const {rows:[k]}=await c.query('SELECT id,enrolled_at,invite_until>clock_timestamp() AS valid FROM npay_private.local_operator_keys WHERE principal_id=$1 AND revoked_at IS NULL FOR UPDATE',[p.id]);
          if(k&&(k.enrolled_at||k.valid))throw Error('This membership already has an active invitation or credential. Use the existing invitation, or explicitly revoke it before replacement.');
          if(k)await c.query('UPDATE npay_private.local_operator_keys SET revoked_at=clock_timestamp() WHERE id=$1',[k.id]);
          const invitation=opaque();
          const {rows:[issued]}=await c.query(`INSERT INTO npay_private.local_operator_keys(organization_id,principal_id,agent_id,enrolled_role,operator_name,invite_digest,invite_until)
            VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '10 minutes') RETURNING id`,[p.organization_id,p.id,p.agent_id,p.role,args[1],hash(invitation)]);
          if(toInbox){
            await saveInvitation(issued.id,invitation);
            message='Private invitation saved for '+args[1]+' ('+p.role+'). Open auth:inbox on this PC.';
          }else{
            message='Private single-use enrollment link for the '+p.role+' (10 minutes):\nhttp://localhost:4110/#invite='+invitation;
          }
        }
      }
      await c.query('COMMIT');if(message)console.log(message);
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }finally{await pool.end();}
}
run().catch(e=>{console.error(e.cmd?'Dedicated service inspection failed.':e.code?'Npay operator operation failed ('+e.code+').':e.message);process.exitCode=1;});
