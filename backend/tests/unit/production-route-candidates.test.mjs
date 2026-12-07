import assert from 'node:assert/strict';
import {generateKeyPairSync, verify} from 'node:crypto';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {productionSettings} from '../../packages/provider-photonpay/production.mjs';
import {productionCandidates, inspectProductionCandidates} from '../../packages/provider-photonpay/route-candidates.mjs';
import {routeProfile} from '../../packages/provider-photonpay/settings.mjs';
import {fromMajor} from '../../packages/provider-photonpay/protocol.mjs';

test('example inline production JSON matches the existing artifact and never loads sandbox routes', () => {
  const example = parseEnv(readFileSync(new URL('../../.env.example', import.meta.url), 'utf8'));
  assert.deepEqual(JSON.parse(example.PHOTONPAY_PRODUCTION_ROUTES_JSON), productionCandidates());
  const sandboxProfile = {memberId:'123', environment:'production', approvalRef:'fixture',
    digitalWalletOperator:'sandbox-wallet', clearingNetworkName:'sandbox-network', fundingCurrency:'USD',
    feeBorneType:'OUR', usePobo:'N', paymentPurpose:'other_payout'};
  const env = {...example, PHOTONPAY_PRODUCTION_MEMBER_ID:'123',
    PHOTONPAY_ROUTES_JSON:JSON.stringify({PHP_GCASH:sandboxProfile})};
  const settings = productionSettings(env, '.');
  assert.deepEqual(settings.report.configuredRoutes, {
    BDT_BKASH:{clearingNetworkName:'GLOBAL_bKash', explicitlyDisabled:true, approved:false},
    PHP_GCASH:{clearingNetworkName:'GLOBAL_GCash', explicitlyDisabled:true, approved:false}
  });
  assert.deepEqual(settings.config.routes, {});
  delete env.PHOTONPAY_PRODUCTION_ROUTES_JSON;
  assert.deepEqual(productionSettings(env, '.').report.configuredRoutes, {});
  assert.deepEqual(productionSettings(env, '.').config.routes, {});
});

test('disabled previews cannot grant approval, even with otherwise valid approval fields', () => {
  const candidates = productionCandidates();
  for (const [name, row] of Object.entries(candidates)) {
    assert.throws(() => routeProfile(name, {...row, memberId:'123', approvalRef:'test',
      feeBorneType:'OUR', usePobo:'Y', paymentPurpose:'other_payout'}, '123', 'production'),
    {code:'ROUTE_APPROVAL_REQUIRED'});
  }
  assert.deepEqual(fromMajor('BDT', candidates.BDT_BKASH.preview.maximumReceivingAmount),
    {currency:'BDT', amountMinor:'12187500'});
  assert.equal(fromMajor('PHP', candidates.PHP_GCASH.preview.maximumReceivingAmount).amountMinor, '50000000');
});

test('candidate inspection binds merchant, signs exact operators and never calls mutation or portal APIs', async () => {
  const {privateKey, publicKey} = generateKeyPairSync('rsa', {modulusLength:2048});
  const settings = {config:{environment:'production', memberId:'123', appId:'test', appSecret:'test', privateKey, routes:{}},
    report:{balanceCredentialsConfigured:true}};
  const calls = [];
  const io = {async fetchImpl(url, init) {
    assert.equal(url.origin, 'https://x-api.photonpay.com');
    assert.equal(init.redirect, 'error');
    calls.push(url.pathname);
    let data;
    if (url.pathname === '/oauth2/token/accessToken') data = {token:'fixture', expiresIn:String(Date.now()+90000)};
    else if (url.pathname === '/wallet/openApi/v4/account/single') data = {memberId:'123', accountType:'FT10001',
      currency:'USD', realTimeBalance:'0.00', returnedAt:'2026-12-04T12:00:00Z'};
    else {
      assert.equal(url.pathname, '/wallet/openApi/v4/recipient/front/end');
      assert.equal(verify('RSA-MD5', Buffer.from(init.body), publicKey, Buffer.from(init.headers['X-PD-SIGN'],'base64')),true);
      const body = JSON.parse(init.body);
      assert.equal(body.digitalWalletOperator, body.bankLocation === 'BD' ? 'bKash' : 'GCash');
      assert.equal(body.memberId,'123');
      data = [{...body, requiredFields:[{name:'firstName', validationRule:'required'}]}];
    }
    return new Response(JSON.stringify({code:'0000', data}));
  }};
  const result = await inspectProductionCandidates(settings, io);
  assert.equal(calls.length,4);
  assert.equal(result.productionDispatchAvailable,false);
  assert.deepEqual(settings.config.routes,{});
  for (const row of Object.values(result.routes)) {
    assert.equal(row.enabled,false);
    assert.equal(row.publicApiRouteCompatibility,'UNVERIFIED');
    assert.equal(row.dynamicPayoutPricing,'BLOCKED_NO_VERIFIED_PUBLIC_API');
  }
});

test('merchant mismatch stops candidate inquiries before signing', async () => {
  let calls=0;
  const settings={config:{environment:'production', memberId:'123', appId:'test', appSecret:'test', routes:{}},
    report:{balanceCredentialsConfigured:true}};
  await assert.rejects(inspectProductionCandidates(settings,{async fetchImpl() {
    calls++;
    return new Response(JSON.stringify({code:'0000', data:calls===1 ?
      {token:'fixture', expiresIn:String(Date.now()+90000)} : {memberId:'999'}}));
  }}),{code:'MEMBER_MISMATCH'});
  assert.equal(calls,2);
});
