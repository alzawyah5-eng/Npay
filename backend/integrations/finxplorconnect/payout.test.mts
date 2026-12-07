import assert from 'node:assert/strict';
import {test} from 'node:test';
import {reconcile, submitSandboxOnce, validateQuote} from './payout.mts';
import type {Intent, Observation, PayoutAdapter, Quote, Route} from './payout.mts';

const now = Date.parse('2030-01-01T00:00:00.000Z');
const usd = (amountMinor: string) => ({currency: 'USD', amountMinor});

function fixture(route: Route = 'PHP_GCASH') {
  const scope = {provider: 'fixture-only', environment: 'sandbox', accountRef: 'test-account'} as const;
  const delivery = route === 'PHP_GCASH' || route === 'BDT_BKASH' ? {route} :
    {route, deliveryMethod: 'BankAccount'};
  const binding = {...scope, ...delivery, requestRef: 'test-request', recipientRef: 'test-recipient-revision-1'};
  const currency = route === 'PHP_GCASH' ? 'PHP' : route === 'BDT_BKASH' ? 'BDT' : route;
  const receive = {currency, amountMinor: '10000'};
  const intent: Intent = {...binding, receive, maxDebit: usd('1000')};
  const costs = {principal: usd('850'), fee: usd('150'), totalDebit: usd('1000')};
  const quote: Quote = {...binding, ...costs, receive, kind: 'firm', quoteRef: 'test-quote',
    expiresAt: new Date(now + 60_000).toISOString()};
  const paid: Observation = {...binding, ...costs, receive, status: 'paid', orderRef: 'test-order', evidenceRef: 'test-event'};
  return {scope, intent, quote, paid};
}

for (const route of ['PHP_GCASH', 'BDT_BKASH', 'BDT', 'PHP', 'PKR', 'INR'] as const) {
  test(route + ' accepts an exact fee-inclusive ceiling and independently confirmed delivery', async () => {
    const {scope, intent, quote, paid} = fixture(route);
    validateQuote(intent, quote, now);
    const result = await reconcile({scope, lookup: async () => paid}, intent, quote, paid.orderRef);
    assert.deepEqual(result, {state: 'COMPLETED', orderRef: paid.orderRef, evidenceRef: paid.evidenceRef});
  });
}

test('the approved delivery method must match through reconciliation', async () => {
  const {scope,intent,quote,paid} = fixture('INR');
  const other = {...quote,route:'INR',deliveryMethod:'UPI'} as const;
  assert.throws(() => validateQuote(intent,other,now), /QUOTE_BINDING_MISMATCH/);
  assert.throws(() => validateQuote({...intent,route:'INR',deliveryMethod:''},quote,now), /INVALID_INTENT/);
  const observed = {...paid,route:'INR',deliveryMethod:'UPI'} as const;
  assert.deepEqual(await reconcile({scope,lookup:async () => observed},intent,quote),
    {state:'OUTCOME_UNKNOWN',reason:'EVIDENCE_MISMATCH'});
  const wallet = fixture('PHP_GCASH');
  validateQuote(wallet.intent,{...wallet.quote,route:'PHP_GCASH',deliveryMethod:'Mobile Wallet'},now);
  assert.throws(() => validateQuote(wallet.intent,{...wallet.quote,deliveryMethod:'BankAccount'} as Quote,now),
    /QUOTE_BINDING_MISMATCH/);
});

test('money stays exact beyond the JavaScript safe integer range and within signed BIGINT', () => {
  const {intent, quote} = fixture();
  const total = usd('9007199254740993');
  const large = {...quote, totalDebit: total, principal: usd('9007199254740992'), fee: usd('1')};
  validateQuote({...intent, maxDebit: total}, large, now);
  assert.throws(() => validateQuote({...intent, maxDebit: usd('9007199254740992')}, large, now), /DEBIT_LIMIT/);
  for (const invalid of ['9223372036854775808', '-1', '1.50', '01', '1e2']) {
    assert.throws(() => validateQuote({...intent, maxDebit: usd(invalid)}, quote, now), /INVALID_MONEY/);
  }
});

test('rejects indicative, expired, unbound or inconsistently priced quotes', () => {
  const {intent, quote} = fixture();
  for (const change of [{kind:'indicative'}, {provider:'photonpay'}, {environment:'production'}, {accountRef:'different'},
    {requestRef:'different'}, {recipientRef:'different'}, {route:'BDT_BKASH'}, {quoteRef:''},
    {expiresAt:'2030-01-01T00:00:00.000Z'}, {expiresAt:'2030-02-31T00:00:00.000Z'},
    {receive:{currency:'BDT',amountMinor:'10000'}}, {receive:{currency:'PHP',amountMinor:'9999'}},
    {fee:{currency:'PHP',amountMinor:'150'}}, {totalDebit:usd('999')}]) {
    assert.throws(() => validateQuote(intent, {...quote, ...change} as Quote, now));
  }
});

test('two concurrent calls share one submission permit and one request reference', async () => {
  const {scope, intent, quote} = fixture();
  const sent: string[] = [];
  let available = true;
  const takePermit = async () => {
    const claimed = available;
    available = false;
    return claimed;
  };
  const adapter = {scope, submit: async (request: Intent) => {
    sent.push(request.requestRef);
    return {status:'accepted', requestRef:request.requestRef, orderRef:'provider-order'} as const;
  }};
  const attempt = () => submitSandboxOnce(adapter, intent, quote, takePermit, () => now);
  const results = await Promise.all([attempt(), attempt()]);
  assert.deepEqual(sent, [intent.requestRef]);
  assert.equal(results.filter(row => row.orderRef === 'provider-order').length, 1);
  assert.ok(results.every(row => row.action === 'LOOKUP' && row.requestRef === intent.requestRef));
});

test('a timeout after acceptance recovers by lookup on the original provider', async () => {
  const {scope, intent, quote, paid} = fixture();
  let writes = 0;
  const adapter: PayoutAdapter = {scope, quote: async () => quote,
    submit: async () => { writes++; throw Error('simulated lost response'); },
    lookup: async (ref, order) => {assert.equal(ref, intent.requestRef); assert.equal(order, undefined); return paid;}
  };
  const next = await submitSandboxOnce(adapter, intent, quote, async () => true, () => now);
  assert.deepEqual(next, {action:'LOOKUP', requestRef:intent.requestRef});
  assert.equal((await reconcile(adapter, intent, quote, next.orderRef)).state, 'COMPLETED');
  assert.equal(writes, 1);
});

test('a mismatched acknowledgement cannot bind another order to the reserved payout', async () => {
  const {scope, intent, quote} = fixture();
  const adapter = {scope, submit: async () => ({status:'accepted', requestRef:'another-request',
    orderRef:'another-order'} as const)};
  assert.deepEqual(await submitSandboxOnce(adapter, intent, quote, async () => true, () => now),
    {action:'LOOKUP', requestRef:intent.requestRef});
});

test('a failed durable claim makes no submission', async () => {
  const {scope, intent, quote} = fixture();
  const adapter = {scope, submit: async () => assert.fail('unexpected submit')};
  await assert.rejects(submitSandboxOnce(adapter, intent, quote, async () => {throw Error('claim failed');},
    () => now), /claim failed/);
});

test('rejects a production or wrong-provider submit and rechecks quote expiry after claiming', async () => {
  const {scope, intent, quote} = fixture();
  const adapter = {scope, submit: async () => assert.fail('unexpected submit')};
  const neverClaim = async () => assert.fail('unexpected claim');
  await assert.rejects(submitSandboxOnce({...adapter, scope:{...scope, provider:'other'}}, intent, quote, neverClaim), /SCOPE/);
  const production = {...scope, environment:'production'} as const;
  await assert.rejects(submitSandboxOnce({...adapter, scope:production}, {...intent,...production},
    {...quote,...production}, neverClaim), /SCOPE/);
  let time = now;
  await assert.rejects(submitSandboxOnce(adapter, intent, quote, async () => {
    time = Date.parse(quote.expiresAt); return true;
  }, () => time), /QUOTE_EXPIRED/);
});

test('a missing, contradictory or misdirected lookup stays unresolved', async () => {
  const {scope, intent, quote, paid} = fixture();
  const lookup = (row?: Observation) => reconcile({scope, lookup:async () => row}, intent, quote, paid.orderRef);
  assert.equal((await lookup()).state, 'OUTCOME_UNKNOWN');
  const unavailable = await reconcile({scope, lookup:async () => {throw Error('timeout');}}, intent, quote);
  assert.deepEqual(unavailable, {state:'OUTCOME_UNKNOWN', reason:'LOOKUP_UNAVAILABLE'});
  for (const change of [{provider:'other'}, {environment:'production'}, {accountRef:'other'}, {orderRef:'other'},
    {requestRef:'other'}, {recipientRef:'other'}, {route:'BDT_BKASH'}, {evidenceRef:''}, {status:'unrecognized'},
    {receive:{currency:'PHP',amountMinor:'9999'}}, {fee:usd('0')}, {principal:usd('849')}, {totalDebit:usd('999')}]) {
    assert.equal((await lookup({...paid,...change} as Observation)).state, 'OUTCOME_UNKNOWN');
  }
  const other = {scope:{...scope,provider:'other'}, lookup:async () => assert.fail('wrong provider was contacted')};
  await assert.rejects(reconcile(other, intent, quote), /SCOPE/);
});

test('pending and authoritative no-debit/no-payout failure are separate outcomes', async () => {
  const {scope, intent, quote, paid} = fixture();
  const result = (row: Observation) => reconcile({scope, lookup:async () => row}, intent, quote);
  assert.equal((await result({...paid, status:'pending'})).state, 'PROVIDER_PENDING');
  for (const noDebit of [false,true]) for (const noPayout of [false,true]) {
    const state = (await result({...paid, status:'failed',noDebit,noPayout})).state;
    assert.equal(state, noDebit && noPayout ? 'DEFINITELY_FAILED' : 'OUTCOME_UNKNOWN');
  }
});
