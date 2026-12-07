import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEnv} from 'node:util';
import {generateKeyPairSync, sign, verify} from 'node:crypto';
import {PhotonPayClient} from '../../packages/provider-photonpay/client.mjs';
import {providerSettings, routeProfile} from '../../packages/provider-photonpay/settings.mjs';
import {fromMajor, maxBodyBytes, toMajor, verifyPayoutNotification} from '../../packages/provider-photonpay/protocol.mjs';

const {privateKey, publicKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
const memberId = '9007199254740993', contactId = '9007199254740995';
const now = Date.UTC(2026, 0, 10), time = '2026-01-10T00:00:00';
const approved = Object.fromEntries(['BDT_BKASH', 'PHP_GCASH'].map(name => [name, {
  memberId, environment: 'sandbox', approvalRef: 'offline-profile', digitalWalletOperator: 'TestOperator',
  clearingNetworkName: 'TestRail', usePobo: 'N', feeBorneType: 'OUR', paymentPurpose: 'other_payout',
  fundingCurrency: name === 'BDT_BKASH' ? 'USD' : 'EUR'
}]));

function fixture(name = 'BDT_BKASH', options = {}) {
  const route = routeProfile(name, {...approved[name], ...options.profile}, memberId, 'sandbox');
  const config = {environment: 'sandbox', memberId, appId: 'offline-id', appSecret: 'offline-secret',
    privateKey, routes: {[name]: route}, ...options.config};
  const calls = [];
  const fetchImpl = async (url, init) => {
    assert.equal(url.origin, 'https://x-api.sandbox.photontech.cc');
    assert.equal(init.redirect, 'error');
    calls.push({url, init});
    let data;
    if (url.pathname.endsWith('/accessToken')) {
      assert.equal(init.headers.Authorization, 'basic ' + Buffer.from('offline-id/offline-secret').toString('base64'));
      data = {token: 'offline.token', expiresIn: now + 90000};
    } else {
      assert.equal(init.headers['X-PD-TOKEN'], 'offline.token');
      if (init.body) assert.equal(verify('RSA-MD5', Buffer.from(init.body), publicKey, Buffer.from(init.headers['X-PD-SIGN'], 'base64')), true);
      if (url.pathname.endsWith('/account/single')) data = {memberId, currency: url.searchParams.get('currency'),
        realTimeBalance: JSON.rawJSON('90071992547409.95'), accountType: 'FT10001', returnedAt: time};
      if (url.pathname.endsWith('/recipient/list')) data = [{memberId, accountType: 'individual', bankLocation: route.country,
        status: 'approved', currency: route.receive, contactId: JSON.rawJSON(contactId), requestNo: 'contact-1',
        paymentType: 'PTW', digitalWalletOperator: route.digitalWalletOperator}];
      if (url.pathname.endsWith('/payout')) data = {memberId, requestNo: 'transfer-1', receivedCurrency: route.receive,
        payoutCurrency: route.fundingCurrency, receivedAmount: 12.34, status: 'Success', payoutOrderNo: 'order-1',
        contactInfo: {contactId}, clearingNetworkName: route.clearingNetworkName, payoutAmount: 1, feeAmount: 0.01, feeCurrency: route.fundingCurrency};
    }
    const custom = options.reply?.(url, init, data);
    if (custom instanceof Response) return custom;
    return Response.json(custom ?? {code: '0000', data, ...(Array.isArray(data) && {total: data.length})});
  };
  const client = new PhotonPayClient(config, {fetchImpl, clock: options.clock ?? (() => now)});
  const instruction = {memberId, contactId, routeName: name, approvalRef: route.approvalRef, registrationNo: 'contact-1',
    requestNo: 'transfer-1', receiveMinor: '1234', receiveCurrency: route.receive, fundingCurrency: route.fundingCurrency,
    maxFundingDebitMinor: '150', expiresAt: new Date(now + 60000).toISOString()};
  return {client, instruction, calls};
}

test('exact JSON amounts retain BIGINT precision and reject fractional minor units, overflow and non-string commands', () => {
  assert.equal(fromMajor('USD', '92233720368547758.0700').amountMinor, '9223372036854775807');
  assert.equal(fromMajor('USD', '-92233720368547758.08', {signed: true}).amountMinor, '-9223372036854775808');
  assert.equal(JSON.stringify(toMajor('1')), '0.01');
  for (const major of ['1.005', '92233720368547758.08', '-1', '1e4', 0.1]) assert.throws(() => fromMajor('USD', major));
  for (const minor of [42, '0', '0002', '9223372036854775808']) assert.throws(() => toMajor(minor));
});

test('sandbox connection checks only authentication, merchant balance and indicative FX with empty routes', async () => {
  const {client, calls} = fixture(undefined, {config: {routes: {}, privateKey: undefined}, reply(url) {
    if (url.pathname.endsWith('/rate')) return {code: '0000', data: {memberId, currencyPair: 'AED/USD',
      requestNo: url.searchParams.get('requestNo'), ratedAt: time, rate: '0.27'}};
  }});
  assert.deepEqual(await client.checkSandboxConnection(), {environment: 'sandbox',
    checks: {authentication: 'passed', merchantAndUsdBalance: 'passed', indicativeAedUsdRate: 'passed'}});
  assert.deepEqual(calls.map(({url, init}) => [init.method, url.pathname]), [
    ['POST', '/oauth2/token/accessToken'], ['GET', '/wallet/openApi/v4/account/single'], ['GET', '/wallet/openApi/v4/exchange/rate']]);
});

test('sandbox connection identifies a failed step, skips dependent reads and refuses production before login', async () => {
  const rejected = fixture(undefined, {reply: () => new Response('private upstream message', {status: 401})});
  assert.deepEqual(await rejected.client.checkSandboxConnection(), {environment: 'sandbox', error: 'PROVIDER_TOKEN_REJECTED', httpStatus: 401,
    checks: {authentication: 'failed', merchantAndUsdBalance: 'skipped', indicativeAedUsdRate: 'skipped'}});
  assert.equal(rejected.calls.length, 1);
  const denied = fixture(undefined, {reply: () => ({code: 'union-oauth2-local:00291', msg: 'IP 192.0.2.7 is not on the whitelist'})});
  assert.deepEqual(await denied.client.checkSandboxConnection(), {environment: 'sandbox', error: 'PROVIDER_RESPONSE_REJECTED',
    httpStatus: 200, providerCode: 'union-oauth2-local:00291', reason: 'IP_ACCESS_DENIED',
    checks: {authentication: 'failed', merchantAndUsdBalance: 'skipped', indicativeAedUsdRate: 'skipped'}});
  const wrongMember = fixture(undefined, {reply: (url, _, data) => url.pathname.endsWith('/single') ?
    {code: '0000', data: {...data, memberId: '1'}} : undefined});
  assert.deepEqual(await wrongMember.client.checkSandboxConnection(), {environment: 'sandbox', error: 'MEMBER_MISMATCH',
    checks: {authentication: 'passed', merchantAndUsdBalance: 'failed', indicativeAedUsdRate: 'skipped'}});
  assert.equal(wrongMember.calls.length, 2);
  const noRate = fixture(undefined, {reply: url => url.pathname.endsWith('/rate') ? {code: '1001'} : undefined});
  assert.deepEqual(await noRate.client.checkSandboxConnection(), {environment: 'sandbox', error: 'PROVIDER_RESPONSE_REJECTED', httpStatus: 200, providerCode: '1001',
    checks: {authentication: 'passed', merchantAndUsdBalance: 'passed', indicativeAedUsdRate: 'failed'}});
  const prod = fixture(undefined, {config: {environment: 'production'}});
  await assert.rejects(prod.client.checkSandboxConnection(), {code: 'SANDBOX_REQUIRED'});
  assert.equal(prod.calls.length, 0);
});

test('discovery enumerates all merchant PTW pages, keeps recipient evidence separate from route approval and redacts PII', async () => {
  const {client, calls} = fixture(undefined, {config: {routes: {}, privateKey: undefined}, reply(url, init, data) {
    if (!url.pathname.endsWith('/recipient/list')) return;
    const query = url.searchParams;
    assert.deepEqual([...query.keys()].sort(), ['memberId', 'pageIndex', 'pageSize', 'paymentType', 'requestNo']);
    assert.equal(query.get('memberId'), memberId);
    assert.equal(query.get('paymentType'), 'PTW');
    assert.equal(query.get('pageSize'), '20');
    assert.match(query.get('requestNo'), /^[0-9a-f-]{36}$/);
    const pageIndex = Number(query.get('pageIndex'));
    const rows = Array.from({length: pageIndex === 1 ? 20 : 1}, (_, offset) => {
      const i = (pageIndex - 1) * 20 + offset;
      return {...data[0], contactId: JSON.rawJSON(String(BigInt(contactId) + BigInt(i))),
        email: 'sensitive-private@example.invalid', digitalWalletAccountId: 'sensitive-wallet', contactName: 'sensitive-name',
        status: i === 20 ? 'init' : 'approved', bankLocation: i === 0 ? 'PH' : 'BD',
        currency: i === 0 ? 'PHP, USD' : 'BDT', digitalWalletOperator: i === 0 ? 'GCash' : i === 20 ? 'bKash' : 'Rocket'};
    });
    return {code: '0000', total: 21, pageIndex, data: rows};
  }});
  const result = await client.discoverSandboxWallets();
  assert.equal(result.totalRecipients, 21);
  assert.deepEqual(result.recipients[0], {contactId: '[redacted]', country: 'PH', currencies: ['PHP','USD'],
    digitalWalletOperator: 'GCash', status: 'approved'});
  assert.equal(result.recipients[20].status, 'init');
  assert.doesNotMatch(JSON.stringify(result), /sensitive|900719925/);
  for (const [name, label] of [['PHP_GCASH', 'GCash'], ['BDT_BKASH', 'bKash']]) {
    assert.deepEqual(result.routes[name].observedOperators, [label]);
    assert.equal(result.routes[name].matchingContacts, 1);
    assert.equal(result.routes[name].localProfileValidated, false);
    await assert.rejects(client.beneficiaryRequirements(name), {code: 'ROUTE_APPROVAL_REQUIRED'});
  }
  assert.deepEqual(calls.map(({url, init}) => [init.method, url.pathname]), [
    ['POST', '/oauth2/token/accessToken'], ['GET', '/wallet/openApi/v4/account/single'],
    ['GET', '/wallet/openApi/v4/recipient/list'], ['GET', '/wallet/openApi/v4/recipient/list']]);
  assert.notEqual(calls[2].url.searchParams.get('requestNo'), calls[3].url.searchParams.get('requestNo'));
});

test('discovery retains exact contact IDs only on opt-in and supports a verified empty inventory', async () => {
  const local = await fixture().client.discoverSandboxWallets({showContactIds: true});
  assert.equal(local.recipients[0].contactId, contactId);
  const empty = fixture(undefined, {reply: url => url.pathname.endsWith('/recipient/list') ? {code: '0000', total: 0, data: []} : undefined});
  const result = await empty.client.discoverSandboxWallets();
  assert.equal(result.totalRecipients, 0);
  assert.deepEqual(result.recipients, []);
});

test('discovery refuses production, inconsistent pagination, wrong member and mixed payment types', async () => {
  const prod = fixture(undefined, {config: {environment: 'production'}});
  await assert.rejects(prod.client.discoverSandboxWallets(), {code: 'SANDBOX_REQUIRED'});
  assert.equal(prod.calls.length, 0);
  for (const [expected, mutate] of [
    ['MEMBER_MISMATCH', row => ({data: [{...row, memberId: '1'}]})],
    ['RECIPIENT_SCOPE_MISMATCH', row => ({data: [{...row, paymentType: 'PTA'}]})],
    ['INCONSISTENT_RECIPIENT_PAGE', row => ({total: 2, data: [row, row]})],
    ['INCONSISTENT_RECIPIENT_PAGE', () => ({total: 10, data: []})],
    ['INCONSISTENT_RECIPIENT_PAGE', () => ({pageIndex: 2})],
    ['INVALID_RECIPIENT_PAGE', () => ({total: 'invalid'})]
  ]) {
    const {client} = fixture(undefined, {reply: (url, _, data) => url.pathname.endsWith('/recipient/list') ?
      {code: '0000', total: 1, data, ...mutate(data[0])} : undefined});
    await assert.rejects(client.discoverSandboxWallets(), {code: expected});
  }
});

test('route config reports absent fields per wallet without treating filled invalid profiles as approved', () => {
  const env = {PHOTONPAY_MEMBER_ID: memberId, PHOTONPAY_ENV: 'sandbox', PHOTONPAY_ROUTES_JSON: JSON.stringify({
    PHP_GCASH: {...approved.PHP_GCASH, memberId: '1'}, BDT_BKASH: {environment: 'sandbox', memberId}
  })};
  const {report} = providerSettings(env, '.');
  assert.deepEqual(report.approvedRoutes, []);
  assert.deepEqual(report.missingRouteFields.PHP_GCASH, []);
  assert.deepEqual(report.missingRouteFields.BDT_BKASH, ['approvalRef', 'digitalWalletOperator', 'clearingNetworkName',
    'fundingCurrency', 'feeBorneType', 'usePobo', 'paymentPurpose']);
});

test('dotenv route drafts report missing fields after quoting and malformed input fails closed without leaking values', () => {
  const draft = JSON.stringify({PHP_GCASH: {memberId, environment: 'sandbox', fundingCurrency: 'USD',
    digitalWalletOperator: 'GCash', approvalRef: null}}, null, 2);
  const load = value => providerSettings(parseEnv('PHOTONPAY_ENV=sandbox\nPHOTONPAY_MEMBER_ID=' + memberId +
    '\nPHOTONPAY_ROUTES_JSON=' + value + '\nAFTER_ROUTE=ok\n'), '.');
  for (const value of ["'" + draft + "'", JSON.stringify(JSON.parse(draft))]) {
    const {config, report} = load(value);
    assert.equal(report.routeConfigReadable, true);
    assert.equal(report.routeConfigIssue, null);
    assert.deepEqual(report.missingRouteFields.PHP_GCASH, ['approvalRef','clearingNetworkName','feeBorneType','usePobo','paymentPurpose']);
    assert.equal(report.missingRouteFields.BDT_BKASH.length, 9);
    assert.deepEqual(Object.keys(config.routes), []);
  }
  for (const [value, issue] of [[draft, 'ONLY_OPENING_BRACE_LOADED'], ['private-test-value', 'INVALID_JSON_SYNTAX'],
    ['[]', 'EXPECTED_ROUTE_OBJECT'], ['null', 'EXPECTED_ROUTE_OBJECT']]) {
    const {config, report} = load(value);
    assert.equal(report.routeConfigReadable, false);
    assert.equal(report.routeConfigIssue, issue);
    assert.deepEqual(report.missingRouteFields, {BDT_BKASH: null, PHP_GCASH: null});
    assert.deepEqual(Object.keys(config.routes), []);
    assert.doesNotMatch(JSON.stringify(report), /private-test-value/);
  }
});

function gcashFixture(override, config = {}) {
  return fixture('PHP_GCASH', {config: {routes: {}, privateKey: undefined, ...config}, reply(url, init, data) {
    const custom = override?.(url, init);
    if (custom !== undefined) return custom;
    if (url.pathname.endsWith('/recipient/list')) return {code: '0000', total: 1, data: [{...data[0], digitalWalletOperator: 'GCash'}]};
    if (url.pathname.endsWith('/account/list')) return {code: '0000', total: 1, data: [{memberId, ownerNo: memberId,
      ownerType: 'member', accountNo: 'private-account', realTimeBalance: '123.45', currency: 'USD'}]};
    if (url.pathname.endsWith('/order/list')) return {code: '0000', total: 0, data: []};
    if (url.pathname.endsWith('/rate')) return {code: '0000', data: {memberId, requestNo: url.searchParams.get('requestNo'),
      currencyPair: 'USD/PHP', rate: JSON.rawJSON('50.000000000000001'), ratedAt: time}};
  }});
}

test('extended discovery matches exact GCash contacts across pages and reports historical terms, fees and an independent indicative rate', async () => {
  const {client, calls} = gcashFixture(url => {
    if (!url.pathname.endsWith('/order/list')) return;
    const pageIndex = Number(url.searchParams.get('pageIndex'));
    const rows = Array.from({length: pageIndex === 1 ? 20 : 1}, (_, offset) => {
      const index = (pageIndex - 1) * 20 + offset;
      return {memberId, payoutOrderNo: 'private-order-' + index, receivedCurrency: 'PHP',
        contactInfo: {contactId: index <= 1 || index === 20 ? JSON.rawJSON(contactId) : '1', bankLocation: index === 1 ? 'US' : 'PH',
          accountOwner: 'private-name'}, payoutCurrency: index === 0 ? 'EUR' : 'USD', status: index === 20 ? 'Success' : 'Fail',
        clearingNetworkName: 'fixture-rail', feeBorneType: 'OUR', usePobo: 'N', paymentPurpose: 'other_payout',
        feeAmount: index === 20 ? JSON.rawJSON('0.0100') : 0, feeCurrency: 'USD', orderDescription: 'private-details'};
    });
    return {code: '0000', total: 21, pageIndex, data: rows};
  });
  const result = await client.discoverSandboxWallets({gcash: true});
  const {payoutHistory, merchantAccounts, usdPhpIndicativeRate, payoutFeeInquiry} = result.gcash;
  assert.deepEqual(merchantAccounts.currencies, ['USD']);
  assert.equal(usdPhpIndicativeRate.rate, '50.000000000000001');
  assert.equal(payoutHistory.totalMerchantOrders, 21);
  assert.equal(payoutHistory.matchingOrders, 2);
  assert.equal(payoutHistory.unattributedPhpOrders, 19);
  assert.deepEqual(payoutHistory.valuesOnSuccessfulOrders, {clearingNetworkName: ['fixture-rail'],
    fundingCurrency: ['USD'], feeBorneType: ['OUR'], usePobo: ['N'], paymentPurpose: ['other_payout']});
  assert.equal(payoutHistory.orders[0].status, 'Fail');
  assert.deepEqual(payoutHistory.orders[1].historicalFee, {amountMajor: '0.0100', currency: 'USD'});
  assert.equal(payoutFeeInquiry.status, 'no_documented_wallet_fee_quote');
  assert.equal(result.gcash.merchantRouteApproval, 'not_established_by_discovery');
  assert.doesNotMatch(JSON.stringify(result), /private-|900719925|123\.45/);
  await assert.rejects(client.beneficiaryRequirements('PHP_GCASH'), {code: 'ROUTE_APPROVAL_REQUIRED'});
  assert.deepEqual(calls.map(({url, init}) => [init.method, url.pathname]), [
    ['POST','/oauth2/token/accessToken'], ...['account/single','recipient/list','account/list','payout/order/list',
      'payout/order/list','exchange/rate'].map(path => ['GET', '/wallet/openApi/v4/' + path])]);
  assert.equal(calls[3].url.searchParams.get('ownerType'), 'member');
  for (const call of calls.slice(3, 6)) assert.equal(call.url.searchParams.get('memberId'), memberId);
  assert.equal(calls[6].url.searchParams.get('currencyPair'), 'USD/PHP');
});

test('extended discovery preserves absent evidence, separates partial failure and rejects cross-merchant scope', async () => {
  const empty = (await gcashFixture().client.discoverSandboxWallets({gcash: true})).gcash;
  assert.equal(empty.payoutHistory.matchingOrders, 0);
  assert.deepEqual(empty.payoutHistory.valuesOnSuccessfulOrders.fundingCurrency, []);
  const {client} = gcashFixture(url => {
    if (url.pathname.endsWith('/order/list')) return {code: '0000', total: 2, data: []};
    if (url.pathname.endsWith('/rate')) return {code: '1001', msg: 'private-text'};
  });
  const partial = (await client.discoverSandboxWallets({gcash: true})).gcash;
  assert.equal(partial.payoutHistory.error, 'INCONSISTENT_DISCOVERY_PAGE');
  assert.equal(partial.usdPhpIndicativeRate.providerCode, '1001');
  assert.equal(partial.merchantAccounts.status, 'observed');
  assert.doesNotMatch(JSON.stringify(partial), /private-text/);
  const wrong = gcashFixture(url => url.pathname.endsWith('/order/list') ? {code: '0000', total: 1,
    data: [{memberId: '1', payoutOrderNo: 'private'}]} : undefined);
  await assert.rejects(wrong.client.discoverSandboxWallets({gcash: true}), {code: 'MEMBER_MISMATCH'});
  assert.equal(wrong.calls.some(call => call.url.pathname.endsWith('/rate')), false);
  const prod = gcashFixture(undefined, {environment: 'production'});
  await assert.rejects(prod.client.discoverSandboxWallets({gcash: true}), {code: 'SANDBOX_REQUIRED'});
  assert.equal(prod.calls.length, 0);
});

test('configuration binds routes to merchant and environment and supports DER verification keys', () => {
  const env = {PHOTONPAY_ENV: 'sandbox', PHOTONPAY_APP_ID: 'test', PHOTONPAY_APP_SECRET: 'test',
    PHOTONPAY_MEMBER_ID: memberId, PHOTONPAY_ROUTES_JSON: JSON.stringify(approved),
    PHOTONPAY_PUBLIC_KEY: publicKey.export({type: 'spki', format: 'der'}).toString('base64'),
    PHOTONPAY_RSA_PRIVATE_KEY: privateKey.export({type: 'pkcs8', format: 'pem'})};
  assert.deepEqual(providerSettings(env, '.').report.problems, []);
  for (const change of [{memberId: '1'}, {environment: 'production'}, {fundingCurrency: 'AED'}, {digitalWalletOperator: ''}]) {
    assert.throws(() => routeProfile('BDT_BKASH', {...approved.BDT_BKASH, ...change}, memberId, 'sandbox'));
  }
  assert.throws(() => new PhotonPayClient({environment: 'https://example.invalid', memberId, appId: 'a', appSecret: 'b'}));
  assert.deepEqual(providerSettings({...env, PHOTONPAY_ENV: 'production'}, '.').report.approvedRoutes, []);
});

test('concurrent balance reads reuse an access token, verify the merchant, and preserve the original decimal amount', async () => {
  let clock = now;
  const {client, calls} = fixture(undefined, {clock: () => clock});
  const [balance] = await Promise.all([client.balance('EUR'), client.balance('USD')]);
  assert.deepEqual(balance.available, {currency: 'EUR', amountMinor: '9007199254740995'});
  assert.equal(calls.filter(c => c.url.pathname.endsWith('/accessToken')).length, 1);
  clock += 65000;
  await client.balance('EUR');
  assert.equal(calls.filter(c => c.url.pathname.endsWith('/accessToken')).length, 2);
  const wrong = fixture(undefined, {reply: (url, _, data) => url.pathname.endsWith('/single') && data ?
    {code: '0000', data: {...data, memberId: '1'}} : undefined});
  await assert.rejects(wrong.client.balance('USD'), {code: 'MEMBER_MISMATCH'});
});

test('dynamic rate, signed FX quote and wallet field discovery check account and response bindings', async () => {
  const {client, calls} = fixture(undefined, {reply(url, init) {
    let data;
    if (url.pathname.endsWith('/rate')) data = {memberId, requestNo: url.searchParams.get('requestNo'),
      currencyPair: 'AED/USD', ratedAt: time, rate: JSON.rawJSON('0.27229410000000001')};
    if (url.pathname.endsWith('/quote')) {
      const body = JSON.parse(init.body);
      data = {...body, memberId, inquiryOrderNo: 'inquiry-1', buyAmount: 10, sellAmount: 37, rateTtl: 18, ratedAt: time, rate: '0.27027'};
    }
    if (url.pathname.endsWith('/front/end')) data = [{memberId, accountType: 'individual', bankLocation: 'BD',
      requiredFields: [{name: 'digitalWalletAccountId', validationRule: 'merchant-supplied'}]}];
    if (data) return {code: '0000', data};
  }});
  assert.equal((await client.indicativeRate('AED', 'USD')).rate, '0.27229410000000001');
  assert.equal((await client.exchangeQuote({sellCurrency: 'AED', buyCurrency: 'USD', buyMinor: '1000',
    deliveryDate: '2026-01-11'})).sell.amountMinor, '3700');
  assert.equal((await client.beneficiaryRequirements('BDT_BKASH'))[0].fields[0].name, 'digitalWalletAccountId');
  assert.equal(calls.some(c => c.url.pathname.endsWith('/submit')), false);
});

test('sandbox sell-side FX quotes bind the USD amount, response side, and PHP proceeds', async () => {
  const query = {sellCurrency: 'USD', buyCurrency: 'PHP', sellMinor: '1000', deliveryDate: '2026-12-05'};
  let overrides = {};
  const {client, calls} = fixture('PHP_GCASH', {reply(url, init) {
    if (!url.pathname.endsWith('/exchange/quote')) return;
    const body = JSON.parse(init.body);
    assert.equal(body.side, 'sell');
    assert.match(init.body.toString(), /"amount":10\.00[,}]/);
    return {code: '0000', data: {...body, memberId, buyAmount: '620.00', sellAmount: '10.00', rate: '62.00',
      rateTtl: 10, inquiryOrderNo: 'fixture-quote', ratedAt: time, ...overrides}};
  }});
  const result = await client.exchangeQuote(query);
  assert.deepEqual(result.sell, {currency: 'USD', amountMinor: '1000'});
  assert.deepEqual(result.buy, {currency: 'PHP', amountMinor: '62000'});
  for (overrides of [{sellAmount: '10.01'}, {side: 'buy'}, {buyAmount: '0.00'}]) {
    await assert.rejects(client.exchangeQuote(query), {code: 'INVALID_PROVIDER_DATA'});
  }
  assert.ok(calls.every(c => ['/oauth2/token/accessToken', '/wallet/openApi/v4/exchange/quote'].includes(c.url.pathname)));
  const offline = fixture();
  for (const input of [{...query, buyMinor: '62000'}, {...query, sellMinor: undefined}]) {
    await assert.rejects(offline.client.exchangeQuote(input), {code: 'INVALID_PROVIDER_DATA'});
  }
  assert.equal(offline.calls.length, 0);
  const production = fixture(undefined, {config: {environment: 'production'}});
  await assert.rejects(production.client.exchangeQuote(query), {code: 'PRODUCTION_OPERATION_DISABLED'});
  assert.equal(production.calls.length, 0);
});

test('sandbox GCash candidate signs the configured operator as the payout network and keeps approvalRef local', async () => {
  const profile = {digitalWalletOperator: 'GCash', clearingNetworkName: 'GCash', fundingCurrency: 'USD',
    feeBorneType: 'OUR', usePobo: 'N', paymentPurpose: 'other_payout'};
  const {client, calls, instruction} = fixture('PHP_GCASH', {profile});
  const result = await client.submitReservedPayout(instruction, () => true);
  assert.equal(result.outcome, 'ACCEPTED');
  const submissions = calls.filter(call => call.url.pathname === '/wallet/openApi/v4/payout');
  assert.equal(submissions.length, 1);
  assert.equal(submissions[0].init.method, 'POST');
  const payload = JSON.parse(submissions[0].init.body, (_key, value, context) =>
    typeof value === 'number' ? context.source : value);
  assert.deepEqual(payload, {requestNo: instruction.requestNo, memberId, beneficiaryInfo: {contactId}, tradeInfo: {
    clearingNetworkName: 'GCash', feeBorneType: 'OUR', usePobo: 'N', paymentPurpose: 'other_payout',
    payoutCurrency: 'USD', receivedCurrency: 'PHP', receivedAmount: '12.34'}});
});

test('sandbox GCash candidate without a route approval stops before any transport or reservation callback', async () => {
  const draft = {memberId, environment: 'sandbox', digitalWalletOperator: 'GCash', clearingNetworkName: 'GCash',
    fundingCurrency: 'USD', feeBorneType: 'OUR', usePobo: 'N', paymentPurpose: 'other_payout'};
  for (const enabled of [false, true]) {
    const env = {PHOTONPAY_ENV: 'sandbox', PHOTONPAY_MEMBER_ID: memberId,
      PHOTONPAY_ROUTES_JSON: JSON.stringify({PHP_GCASH: {...draft, enabled}})};
    const {config, report} = providerSettings(env, '.');
    assert.deepEqual(report.missingRouteFields.PHP_GCASH, ['approvalRef']);
    const {client, calls, instruction} = fixture('PHP_GCASH', {config: {routes: config.routes}});
    await assert.rejects(client.submitReservedPayout(instruction, () => assert.fail('unapproved instruction armed')),
      {code: 'ROUTE_APPROVAL_REQUIRED'});
    assert.equal(calls.length, 0);
  }
});

for (const name of Object.keys(approved)) {
  test(name + ' sends exact signed recipient amount, approved contact and funding currency, and records only acceptance', async () => {
    const {client, instruction, calls} = fixture(name);
    assert.deepEqual(await client.submitReservedPayout(instruction, snapshot => snapshot.available.currency===approved[name].fundingCurrency), {outcome: 'ACCEPTED', requestNo: 'transfer-1', payoutOrderNo: 'order-1'});
    const submitted = calls.at(-1).init.body;
    assert.ok(submitted.includes('"contactId":' + contactId));
    assert.ok(submitted.includes('"receivedAmount":12.34'));
    assert.equal(JSON.parse(submitted).tradeInfo.payoutCurrency, approved[name].fundingCurrency);
  });
}

test('expired, unbound, production and unapproved-contact instructions fail before payout', async () => {
  const {client, instruction, calls} = fixture();
  await assert.rejects(client.submitReservedPayout({...instruction, expiresAt: time + 'Z'}), {code: 'QUOTE_EXPIRED'});
  await assert.rejects(client.submitReservedPayout({...instruction, fundingCurrency: 'AED'}), {code: 'INSTRUCTION_MISMATCH'});
  await assert.rejects(client.submitReservedPayout({...instruction, registrationNo: 'wrong'}), {code: 'CONTACT_UNCONFIRMED'});
  await assert.rejects(client.submitReservedPayout(instruction), {code:'SUBMISSION_NOT_ARMED'});
  await assert.rejects(client.submitReservedPayout(instruction,()=>false), {code:'SUBMISSION_NOT_ARMED'});
  assert.equal(calls.some(c => c.url.pathname.endsWith('/payout')), false);
  const prod = fixture(undefined, {config: {environment: 'production'}});
  await assert.rejects(prod.client.submitReservedPayout(instruction), {code: 'PRODUCTION_DISPATCH_UNAVAILABLE'});
  assert.equal(prod.calls.length, 0);
});

test('registration uses account-specific requirements, excludes authority overrides and returns only contact references', async () => {
  const {client, calls} = fixture(undefined, {reply(url, init) {
    if (url.pathname.endsWith('/front/end')) return {code: '0000', data: [{memberId, accountType: 'individual', bankLocation: 'BD',
      requiredFields: [{name: 'digitalWalletAccountId', validationRule: 'merchant field'}]}]};
    if (url.pathname.endsWith('/recipient/insert')) return {code: '0000', data: {...JSON.parse(init.body), contactId: JSON.rawJSON(contactId)}};
  }});
  const details = {bankName: 'TEST', contactName: 'OFFLINE', digitalWalletAccountId: 'offline-wallet'};
  await assert.rejects(client.registerBeneficiary('BDT_BKASH', 'contact-1', {...details, memberId}), {code: 'CONTACT_FIELDS_REQUIRED'});
  assert.equal(calls.length, 0);
  const result = await client.registerBeneficiary('BDT_BKASH', 'contact-1', details);
  assert.deepEqual(result, {outcome: 'REGISTERED', registrationNo: 'contact-1', contactId});
});

test('ambiguous registration is queried by its original reference, including contacts still under review', async () => {
  const {client, calls} = fixture(undefined, {reply(url, _, data) {
    if (url.pathname.endsWith('/recipient/list')) {
      assert.equal(url.searchParams.get('requestNo'), 'contact-1');
      return {code: '0000', total: 1, data: [{...data[0], status: 'init'}]};
    }
  }});
  assert.deepEqual(await client.lookupBeneficiary('BDT_BKASH', 'contact-1'),
    {outcome: 'OBSERVED', registrationNo: 'contact-1', contactId, status: 'init'});
  await assert.rejects(client.approvedContact('BDT_BKASH', 'contact-1', contactId), {code: 'CONTACT_UNCONFIRMED'});
  assert.equal(calls.some(c => c.url.pathname.endsWith('/recipient/insert')), false);
});

test('insufficient backing blocks dispatch and a provider debit over the approved limit requires lookup', async () => {
  const {client, calls, instruction} = fixture();
  await assert.rejects(client.submitReservedPayout({...instruction, maxFundingDebitMinor: '9223372036854775807'}),
    {code: 'INSUFFICIENT_PROVIDER_FUNDS'});
  assert.equal(calls.some(c => c.url.pathname.endsWith('/payout')), false);
  assert.deepEqual(await client.submitReservedPayout({...instruction, maxFundingDebitMinor: '100'},()=>true),
    {outcome: 'OUTCOME_UNKNOWN', requestNo: 'transfer-1'});
});

test('payout timeout keeps its reference and recovery queries the original order without resubmission', async () => {
  const {client, instruction, calls} = fixture(undefined, {reply(url) {
    if (url.pathname.endsWith('/payout')) throw new Error('upstream with sensitive context');
    if (url.pathname.endsWith('/order/list')) {
      assert.equal(url.searchParams.get('payoutRequestNo'), 'transfer-1');
      return {code: '0000', total: 1, data: [{memberId, requestNo: 'transfer-1', payoutOrderNo: 'order-1',
        status: 'Refund', payoutCurrency: 'USD', payoutAmount: 1, receivedCurrency: 'BDT', receivedAmount: 12.34,
        feeCurrency: 'USD', feeAmount: 0.01, contactInfo: {contactId}}]};
    }
  }});
  const result = await client.submitReservedPayout(instruction,()=>true);
  assert.deepEqual(result, {outcome: 'OUTCOME_UNKNOWN', requestNo: 'transfer-1'});
  const found = await client.lookupPayout(result);
  assert.equal(found.providerStatus, 'Refund');
  assert.equal(found.fee.amountMinor, '1');
  assert.equal(calls.filter(c => c.url.pathname.endsWith('/payout')).length, 1);
});

test('empty, ambiguous and mismatched lookups retain unknown outcome', async () => {
  for (const result of [{total: 0, data: []}, {total: 2, data: [{}, {}]},
    {total: 1, data: [{memberId, payoutOrderNo: 'other', requestNo: 'wrong', status: 'Success'}]},
    {total: 1, data: [{memberId, payoutOrderNo: 'other', status: 'Success'}]}]) {
    const {client} = fixture(undefined, {reply: url => url.pathname.endsWith('/order/list') ? {code: '0000', ...result} : undefined});
    assert.deepEqual(await client.lookupPayout({requestNo: 'transfer-1'}), {outcome: 'OUTCOME_UNKNOWN', requestNo: 'transfer-1'});
  }
});

test('sandbox GCash lookup preserves the order rate with the fee, received amount and status', async () => {
  const {client, calls} = fixture('PHP_GCASH', {reply(url) {
    if (!url.pathname.endsWith('/order/list')) return;
    assert.equal(url.searchParams.get('payoutRequestNo'), 'fixture-gcash');
    assert.equal(url.searchParams.get('payoutOrderNo'), 'fixture-order');
    return {code: '0000', total: 1, data: [{memberId, requestNo: 'fixture-gcash', payoutOrderNo: 'fixture-order',
      status: 'Success', contactInfo: {contactId}, payoutCurrency: 'USD', payoutAmount: '1.00',
      receivedCurrency: 'PHP', receivedAmount: '60.12', feeCurrency: 'USD', feeAmount: '0.05',
      tradeRate: JSON.rawJSON('60.123456789012345678')}]};
  }});
  const observed = await client.lookupPayout({requestNo: 'fixture-gcash', payoutOrderNo: 'fixture-order'});
  assert.equal(observed.tradeRate, '60.123456789012345678');
  assert.equal(observed.providerStatus, 'Success');
  assert.deepEqual(observed.received, {currency: 'PHP', amountMinor: '6012'});
  assert.deepEqual(observed.fee, {currency: 'USD', amountMinor: '5'});
  assert.deepEqual(calls.map(call => call.url.pathname), ['/oauth2/token/accessToken', '/wallet/openApi/v4/payout/order/list']);
});

test('an absent, zero or malformed order rate leaves the sandbox receipt rate unavailable', async () => {
  for (const tradeRate of [undefined, '0.00', 'unknown']) {
    const {client} = fixture('PHP_GCASH', {reply(url) {
      if (url.pathname.endsWith('/order/list')) return {code: '0000', total: 1, data: [{memberId,
        payoutOrderNo: 'fixture-order', status: 'Processing', contactInfo: {contactId}, payoutCurrency: 'USD',
        payoutAmount: '1.00', receivedCurrency: 'PHP', receivedAmount: '60.00', feeCurrency: 'USD', feeAmount: '0', tradeRate}]};
    }});
    const observed = await client.lookupPayout({requestNo: 'fixture-gcash', payoutOrderNo: 'fixture-order'});
    assert.equal(observed.providerStatus, 'Processing');
    assert.equal(observed.tradeRate, null);
  }
});

test('order list recovers a lost submission response through its exact merchant and payoutRequestNo filter',async()=>{
  const {client}=fixture(undefined,{reply(url){
    if(!url.pathname.endsWith('/order/list'))return;
    assert.equal(url.searchParams.get('payoutRequestNo'),'lost-ack');
    assert.equal(url.searchParams.get('memberId'),memberId);
    return {code:'0000',total:1,data:[{memberId,payoutOrderNo:'found-order',status:'Success',clearingNetworkName:'offline-network',
      payoutCurrency:'USD',payoutAmount:1,receivedCurrency:'BDT',receivedAmount:12.34,feeCurrency:'USD',feeAmount:0.01,contactInfo:{contactId}}]};
  }});
  const result=await client.lookupPayout({requestNo:'lost-ack'});
  assert.equal(result.outcome,'OBSERVED');assert.equal(result.payoutOrderNo,'found-order');assert.equal(result.requestNo,'lost-ack');
});

test('notification verification uses original bytes and merchant binding, and exposes only a lookup signal', () => {
  const raw = Buffer.from(JSON.stringify({memberId, requestNo: 'transfer-1', payoutOrderNo: 'order-1', status: 'Success'}));
  const headers = {'x-pd-notification-catagory': 'Payout', 'x-pd-notification-type': 'order',
    'x-pd-sign': sign('RSA-MD5', raw, privateKey).toString('base64')};
  const input = {raw, headers, memberId, publicKey};
  const signal = verifyPayoutNotification(input);
  assert.deepEqual(Object.keys(signal).sort(), ['digest', 'payoutOrderNo', 'requestNo']);
  assert.deepEqual(verifyPayoutNotification(input), signal);
  assert.throws(() => verifyPayoutNotification({...input, raw: Buffer.concat([raw, Buffer.from(' ')])}));
  assert.throws(() => verifyPayoutNotification({...input, memberId: '1'}));
});

test('provider HTTP errors and oversized response bodies do not surface upstream content', async () => {
  for (const response of [new Response('sensitive upstream message', {status: 400}), new Response('x'.repeat(maxBodyBytes + 1))]) {
    const {client} = fixture(undefined, {reply: () => response});
    await assert.rejects(client.balance('USD'), error => error.message.startsWith('PROVIDER_') && !error.message.includes('sensitive'));
  }
});
