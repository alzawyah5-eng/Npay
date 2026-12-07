import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {canonical} from '../security/index.mjs';
import {PhotonPayClient} from './client.mjs';
import {providerSettings} from './settings.mjs';

const backend = fileURLToPath(new URL(import.meta.url.includes('/dist/') ? '../../../' : '../../', import.meta.url));
export function sandboxRuntime(env = process.env) {
  if (env.PHOTONPAY_ENV !== 'sandbox' || env.NPAY_DISPOSABLE_DATABASE) return null;
  const {config} = providerSettings(env, backend);
  if (!config.memberId || !config.appId || !config.appSecret) return null;
  const profiles = Object.fromEntries(Object.entries(config.routes).map(([name, route]) => [name, {
    route, digest: createHash('sha256').update(canonical([config.environment, config.memberId, route])).digest('hex')
  }]));
  return {client: new PhotonPayClient(config), memberId: config.memberId, profiles, canSign: Boolean(config.privateKey)};
}

// The claim has already committed. All provider calls run outside the transaction retry loop.
export async function dispatchSandbox(db, actor, runtime) {
  if (!runtime) return false;
  const routes = runtime.canSign ? Object.keys(runtime.profiles) : [];
  const job = await db.transaction(actor, async c => {
    await c.query('SELECT npay_private.expire_sandbox_reservations($1)', [runtime.memberId]);
    return (await c.query(
    'SELECT * FROM npay_private.claim_sandbox_transfer($1,$2::text[],$3::text[])',
      [runtime.memberId, routes, routes.map(r => runtime.profiles[r].digest)])).rows[0];
  });
  if (!job) return false;

  let kind = 'UNKNOWN', result = {};
  if (job.operation === 'SUBMIT') {
    try {
      result = await runtime.client.submitReservedPayout({memberId: runtime.memberId, requestNo: job.request_no,
        routeName: job.route_name, registrationNo: job.registration_no, contactId: job.contact_id,
        receiveMinor: job.receive_minor, receiveCurrency: job.receive_currency, fundingCurrency: job.funding_currency,
        maxFundingDebitMinor: job.maximum_minor, approvalRef: job.approval_ref, expiresAt: job.expires_at.toISOString()},
        snapshot => db.transaction(actor, async c => (await c.query(
          'SELECT npay_private.arm_sandbox_submission($1,$2,$3,$4,$5) AS armed',
          [job.attempt_id,snapshot.available.currency,snapshot.available.amountMinor,snapshot.providerTime,snapshot.observedAt])).rows[0].armed));
      if (result.outcome === 'ACCEPTED' && result.requestNo === job.request_no) kind = 'ACCEPTED';
    } catch (error) {
      // Only explicit, pre-POST business rejections can retire a reservation. Unknown errors require lookup.
      if (['CONTACT_UNCONFIRMED','QUOTE_EXPIRED','INSTRUCTION_MISMATCH','INSUFFICIENT_PROVIDER_FUNDS'].includes(error?.code)) kind = 'NOT_SENT';
    }
  } else {
    try {
      result = await runtime.client.lookupPayout({requestNo: job.request_no, payoutOrderNo: job.order_no ?? undefined});
      if (result.outcome === 'OBSERVED' && result.requestNo === job.request_no) kind = 'OBSERVED';
    } catch { /* The provider may already have processed this reference. */ }
  }
  const args = [job.attempt_id, kind, result.payoutOrderNo, result.providerStatus, result.contactId, result.clearingNetworkName,
    result.funding?.currency, result.funding?.amountMinor, result.received?.currency, result.received?.amountMinor,
    result.fee?.currency, result.fee?.amountMinor];
  await db.transaction(actor, c => c.query(
    'SELECT npay_private.record_sandbox_result($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', args));
  return true;
}
