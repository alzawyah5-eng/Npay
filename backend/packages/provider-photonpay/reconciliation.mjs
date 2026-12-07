import {createHash, createHmac, randomUUID} from 'node:crypto';
import {canonical} from '../security/index.mjs';
import {positiveId, reference, requireValue, verifyPayoutNotification} from './protocol.mjs';

const hash = value => createHash('sha256').update(canonical(value)).digest('hex');

// At most one verified notification can expedite a given order, including re-encoded deliveries.
export async function recordNotificationHint(pool, config, raw, headers) {
  requireValue(config.environment === 'production' && config.publicKey, 'NOTIFICATIONS_DISABLED');
  const event = verifyPayoutNotification({raw,headers,publicKey:config.publicKey,memberId:config.memberId});
  await pool.query(`WITH hint AS (
    INSERT INTO npay_app.payout_notification_hints(check_id,digest)
    SELECT id,$4 FROM npay_app.payout_checks WHERE member_id=$1 AND request_no=$2 AND order_no=$3
    ON CONFLICT DO NOTHING RETURNING check_id
  ) UPDATE npay_app.payout_check_schedule s SET next_at=least(s.next_at,clock_timestamp())
    FROM hint WHERE s.check_id=hint.check_id AND s.lease_id IS NULL`,
    [config.memberId,event.requestNo,event.payoutOrderNo,event.digest]);
}
export function walletDigest(key, member, request, account) {
  requireValue(Buffer.isBuffer(key) && key.length === 32 && typeof account === 'string' &&
    account.length > 0 && account.length <= 256, 'WALLET_ID_REQUIRED');
  const lookupKey = createHmac('sha256',key).update('npay/payout-wallet-key/v1').digest();
  return createHmac('sha256',lookupKey).update(canonical([member,request,account])).digest('hex');
}

function policy(settings, name) {
  const route = settings.config.routes[name];
  requireValue(settings.config.environment === 'production' && settings.report.balanceCredentialsConfigured, 'PRODUCTION_CREDENTIALS_REQUIRED');
  const termsDigest = settings.config.termsDigest;
  requireValue(settings.report.termsFilePresent && /^[a-f0-9]{64}$/.test(termsDigest) &&
    Object.hasOwn(settings.config.routes,name), 'ROUTE_APPROVAL_REQUIRED');
  return {route,digest:hash([route,termsDigest])};
}

// This enrolls an already-issued external order for observation. It cannot initiate an order or credit a wallet.
export async function trackExistingOrder(pool, settings, adminId, input, key) {
  const {route,digest} = policy(settings,input.route);
  const member = positiveId(settings.config.memberId);
  const request = reference(input.requestNo), order = reference(input.payoutOrderNo);
  const contact = positiveId(input.contactId);
  const amount = (v, currency, zeroAllowed = false) => {
    requireValue(v?.currency === currency && typeof v.amountMinor === 'string', 'INVALID_EXPECTATION');
    return zeroAllowed && v.amountMinor === '0' ? '0' : positiveId(v.amountMinor);
  };
  const args = [adminId, member, request, order, route.name, digest, contact,
    walletDigest(key,member,request,input.walletAccountId), route.fundingCurrency, route.receive,
    amount(input.funding,route.fundingCurrency),amount(input.received,route.receive),amount(input.fee,route.fundingCurrency,true)];
  const conn = await pool.connect();
  try {
    await conn.query('BEGIN');
    const actor = await conn.query("SELECT id FROM npay_app.accounts WHERE id=$1 AND role='admin'",[adminId]);
    requireValue(actor.rowCount === 1, 'ACCESS_DENIED');
    await conn.query(`INSERT INTO npay_app.payout_checks(created_by,member_id,request_no,order_no,route,policy_digest,
      contact_id,wallet_digest,funding_currency,receive_currency,funding_minor,receive_minor,fee_minor)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT DO NOTHING`,args);
    const {rows:[row]} = await conn.query(`SELECT id FROM npay_app.payout_checks WHERE
      (created_by,member_id,request_no,order_no,route,policy_digest,contact_id,wallet_digest,funding_currency,
       receive_currency,funding_minor,receive_minor,fee_minor)=($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,args);
    requireValue(row, 'ORDER_REFERENCE_CONFLICT');
    await conn.query('INSERT INTO npay_app.payout_check_schedule(check_id) VALUES($1) ON CONFLICT DO NOTHING',[row.id]);
    await conn.query('COMMIT');
    return {id:row.id};
  } catch (error) {await conn.query('ROLLBACK'); throw error;} finally {conn.release();}
}

export async function verifyExistingOrder(client, settings, intent, key) {
  const pending = (reason, digest = null) => ({outcome:'PENDING',reason,digest});
  try {
    const {route,digest:policyDigest} = policy(settings,intent.route);
    if (settings.config.memberId !== intent.member_id || policyDigest !== intent.policy_digest) return pending('POLICY_CHANGED');
    // Independently identify the authenticated token's default merchant. Both reads occur outside a database transaction.
    await client.balance(intent.funding_currency);
    const observed = await client.lookupPayout({requestNo:intent.request_no,payoutOrderNo:intent.order_no},
      value => walletDigest(key,intent.member_id,intent.request_no,value));
    if (observed.outcome !== 'OBSERVED') return pending('ORDER_UNCONFIRMED');
    const digest = hash(observed);
    if (observed.memberId !== intent.member_id || observed.requestNo !== intent.request_no ||
      observed.payoutOrderNo !== intent.order_no || observed.contactId !== intent.contact_id ||
      observed.walletDigest !== intent.wallet_digest || observed.country !== route.country ||
      observed.clearingNetworkName !== route.clearingNetworkName || observed.feeBorneType !== route.feeBorneType ||
      observed.paymentPurpose !== route.paymentPurpose || observed.usePobo !== route.usePobo ||
      observed.funding.currency !== intent.funding_currency || observed.funding.amountMinor !== intent.funding_minor ||
      observed.received.currency !== intent.receive_currency || observed.received.amountMinor !== intent.receive_minor ||
      observed.fee.currency !== intent.funding_currency || observed.fee.amountMinor !== intent.fee_minor) return pending('TERMS_MISMATCH',digest);
    if (observed.adjustmentReported) return pending('ADJUSTMENT_REVIEW',digest);
    if (observed.providerStatus !== 'Success') return pending('PROVIDER_NOT_SUCCESS',digest);
    return {outcome:'VERIFIED',reason:'MATCHED',digest};
  } catch(error) {
    return pending(['PRODUCTION_CREDENTIALS_REQUIRED','ROUTE_APPROVAL_REQUIRED','MEMBER_MISMATCH','TLS_VERIFICATION_REQUIRED'].includes(error.code) ?
      error.code : 'PROVIDER_CHECK_FAILED');
  }
}

export async function pollDueOrder(pool, settings, client, key, checkId = null) {
  const lease = randomUUID();
  // One short SQL statement claims work. The expiring lease fences stale replies.
  const {rows:[intent]} = await pool.query(`WITH due AS (
    SELECT check_id FROM npay_app.payout_check_schedule WHERE next_at<=clock_timestamp() AND ($2::uuid IS NULL OR check_id=$2)
    ORDER BY next_at,check_id LIMIT 1 FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE npay_app.payout_check_schedule s SET lease_id=$1,next_at=clock_timestamp()+interval '2 minutes'
    FROM due WHERE s.check_id=due.check_id RETURNING s.check_id
  ) SELECT i.* FROM claimed JOIN npay_app.payout_checks i ON i.id=claimed.check_id`,[lease,checkId]);
  if (!intent) return false;
  const result = await verifyExistingOrder(client,settings,intent,key);
  // Fencing, rescheduling and immutable evidence insertion commit together.
  const saved = await pool.query(`WITH finished AS (
    UPDATE npay_app.payout_check_schedule SET lease_id=NULL, next_at=clock_timestamp()+
      CASE WHEN $3='VERIFIED' THEN interval '1 day' ELSE interval '5 minutes' END
    WHERE check_id=$1 AND lease_id=$2 AND next_at>clock_timestamp() RETURNING check_id
  ) INSERT INTO npay_app.payout_check_events(check_id,lease_id,outcome,reason,evidence_digest)
    SELECT check_id,$2,$3,$4,$5 FROM finished`,[intent.id,lease,result.outcome,result.reason,result.digest]);
  if (saved.rowCount && result.outcome === 'PENDING') console.warn('Npay payout verification pending',intent.id,result.reason);
  return true;
}

export async function administratorAlerts(pool) {
  const {rows} = await pool.query(`SELECT i.id, CASE WHEN e.outcome='PENDING' THEN e.reason ELSE 'POLL_OVERDUE' END AS reason,
      CASE WHEN e.outcome='PENDING' THEN e.recorded_at ELSE s.next_at END AS "observedAt"
    FROM npay_app.payout_check_schedule s JOIN npay_app.payout_checks i ON i.id=s.check_id
    LEFT JOIN LATERAL (SELECT outcome,reason,recorded_at FROM npay_app.payout_check_events
      WHERE check_id=i.id ORDER BY id DESC LIMIT 1) e ON true
    WHERE e.outcome='PENDING' OR s.next_at < clock_timestamp()-interval '3 minutes'
    ORDER BY "observedAt" DESC,i.id LIMIT 100`);
  return {alerts:rows};
}
