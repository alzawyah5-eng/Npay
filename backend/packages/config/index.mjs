import {connectionSettings} from '../../database/target.mjs';
import {verifyStaging} from '../../database/staging.mjs';
export function config(env = process.env,role='api') {
  const required = { NPAY_ENV:'local', NPAY_PROVIDER_MODE:'mock', NPAY_ID_VERIFICATION_MODE:'mock', NPAY_LIVE_PAYOUTS_ENABLED:'false', NPAY_REAL_CUSTOMER_DATA_ENABLED:'false', NPAY_AGENT_CASH_COLLECTION_ENABLED:'false' };
  if(env.NPAY_ENV==='staging')verifyStaging(env);
  else for (const [key,value] of Object.entries(required)) if (env[key] !== value) throw new Error(`Unsafe or missing ${key}; only isolated synthetic local mode is implemented`);
  connectionSettings(role,env);
  for (const key of ['NPAY_ENCRYPTION_KEY','NPAY_LOOKUP_KEY','NPAY_WEBHOOK_KEY']) if (!/^[a-f0-9]{64}$/.test(env[key] || '')) throw new Error(`Missing generated local key: ${key}`);
  if (env.NPAY_PHOTONPAY_SECRET_REFERENCE || env.NPAY_IDP_ISSUER) throw new Error('External integrations are not authorized in this build');
  return { database:env.NPAY_DATABASE_URL, workerDatabase:env.NPAY_WORKER_DATABASE_URL, encryptionKey:env.NPAY_ENCRYPTION_KEY, lookupKey:env.NPAY_LOOKUP_KEY, webhookKey:env.NPAY_WEBHOOK_KEY, port:Number(env.NPAY_PORT || 4100) };
}
