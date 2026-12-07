import {verifyContainer} from './dedicated-container.mjs';
import {rolePool,checkIdentity} from '../../database/target.mjs';
import {positiveId} from '../../packages/provider-photonpay/protocol.mjs';

async function bindMerchant() {
  process.loadEnvFile(new URL('../../.env',import.meta.url));
  if(process.env.NPAY_DISPOSABLE_DATABASE || process.env.PHOTONPAY_ENV!=='sandbox') throw Error('Requires npay_local and the PhotonPay sandbox.');
  const member=positiveId(process.env.PHOTONPAY_MEMBER_ID);
  const org=process.argv[2];
  if(process.argv.length>3 || (org && !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(org))) throw Error('Expected an optional organization UUID.');
  verifyContainer();
  const {pool,settings}=rolePool('migrator');
  try {
    const c=await pool.connect();
    try {
      await checkIdentity(c,settings);
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE npay_owner');
      const {rows}=await c.query('SELECT id FROM npay.organizations WHERE $1::uuid IS NULL OR id=$1 ORDER BY id LIMIT 2',[org]);
      if(rows.length!==1)throw Error('Select exactly one existing organization by UUID.');
      const orgId=rows[0].id;
      await c.query('SELECT npay_private.lock_org($1)',[orgId]);
      const {rows:prior}=await c.query('SELECT organization_id=$1 AND member_id=$2 AS matches FROM npay_private.sandbox_merchants WHERE organization_id=$1 OR member_id=$2',[orgId,member]);
      if(prior.length && !(prior.length===1 && prior[0].matches)) throw Error('Conflicting sandbox merchant binding.');
      if(!prior.length)await c.query('INSERT INTO npay_private.sandbox_merchants(organization_id,member_id) VALUES($1,$2)',[orgId,member]);
      await c.query('COMMIT');
      console.log('npay_local sandbox merchant binding verified.');
    } catch(error){await c.query('ROLLBACK');throw error;} finally{c.release();}
  } finally {await pool.end();}
}
bindMerchant().catch(error=>{console.error(error.code ? 'Merchant binding failed ('+error.code+').' : error.cmd ? 'Dedicated Docker inspection failed.' : error.message);process.exitCode=1;});
