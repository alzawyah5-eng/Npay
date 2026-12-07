import assert from 'node:assert/strict';
import {generateKeyPairSync, verify} from 'node:crypto';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {inspectProduction, productionSettings} from '../../packages/provider-photonpay/production.mjs';

const sandbox = {PHOTONPAY_ENV: 'sandbox', PHOTONPAY_APP_ID: 'test-sandbox-id',
  PHOTONPAY_APP_SECRET: 'test-sandbox-secret', PHOTONPAY_MEMBER_ID: '111'};
const production = {...sandbox, PHOTONPAY_PRODUCTION_APP_ID: 'test-live-id',
  PHOTONPAY_PRODUCTION_APP_SECRET: 'test-live-secret', PHOTONPAY_PRODUCTION_MEMBER_ID: '222'};
const now = Date.UTC(2026, 0, 1);

function transport(memberId = '222', onRequirements) {
  const calls = [];
  return {calls, clock: () => now, async fetchImpl(url, init) {
    assert.equal(url.origin, 'https://x-api.photonpay.com');
    assert.equal(init.redirect, 'error');
    calls.push([init.method, url.pathname]);
    let data;
    if (url.pathname === '/oauth2/token/accessToken') {
      assert.equal(init.headers.Authorization, 'basic ' + Buffer.from('test-live-id/test-live-secret').toString('base64'));
      data = {token: 'offline-token', expiresIn: now + 90000};
    } else if (url.pathname === '/wallet/openApi/v4/account/single') {
      assert.equal(url.searchParams.get('currency'), 'USD');
      assert.equal(init.headers['X-PD-TOKEN'], 'offline-token');
      data = {memberId, currency: 'USD', accountType: 'FT10001', realTimeBalance: '12.34', returnedAt: '2026-01-01T00:00:00'};
    } else if (onRequirements && url.pathname === '/wallet/openApi/v4/recipient/front/end') {
      data = onRequirements(init);
    } else assert.fail('Unexpected provider operation');
    return Response.json({code: '0000', data});
  }};
}

test('production credentials are isolated from sandbox and missing inputs stop before any network call', async () => {
  for (const env of [sandbox, {...production, PHOTONPAY_PRODUCTION_APP_SECRET: sandbox.PHOTONPAY_APP_SECRET}]) {
    const settings = productionSettings(env, '.');
    const io = transport();
    assert.equal(settings.report.balanceCredentialsConfigured, false);
    assert.doesNotMatch(JSON.stringify(settings.report), /test-sandbox-secret|test-live-secret/);
    await assert.rejects(inspectProduction(settings, undefined, io), {code: 'PRODUCTION_CREDENTIALS_REQUIRED'});
    assert.deepEqual(io.calls, []);
  }
});

test('production balance uses only authentication and the merchant-bound USD account read', async () => {
  const settings = productionSettings(production, '.');
  const io = transport();
  const balance = await inspectProduction(settings, undefined, io);
  assert.equal(balance.environment, 'production');
  assert.deepEqual(balance.available, {currency: 'USD', amountMinor: '1234'});
  assert.equal(settings.report.productionDispatchAvailable, false);
  assert.equal(settings.report.termsFilePresent, false);
  assert.deepEqual(io.calls, [['POST','/oauth2/token/accessToken'], ['GET','/wallet/openApi/v4/account/single']]);
  await assert.rejects(inspectProduction(settings, undefined, transport('111')), {code: 'MEMBER_MISMATCH'});
  await assert.rejects(inspectProduction(settings, 'PHP_GCASH', io), {code: 'ROUTE_APPROVAL_REQUIRED'});
  assert.equal(io.calls.length, 2);
});

test('production beneficiary requirements bind the profile and signing key to the verified merchant', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'npay-prod-config-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  mkdirSync(join(dir, 'private'));
  const {privateKey, publicKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
  writeFileSync(join(dir, 'private', 'test.pem'), privateKey.export({type: 'pkcs8', format: 'pem'}));
  writeFileSync(join(dir, 'private', 'test-terms.txt'), 'Offline test fixture');
  const profile = {environment: 'production', memberId: '222', approvalRef: 'test-reference', fundingCurrency: 'USD',
    feeBorneType: 'OUR', usePobo: 'N', paymentPurpose: 'other_payout', digitalWalletOperator: 'test-wallet', clearingNetworkName: 'test-network'};
  const env = {...production, PHOTONPAY_PRODUCTION_ROUTES_JSON: JSON.stringify({PHP_GCASH: profile}),
    PHOTONPAY_PRODUCTION_PUBLIC_KEY: publicKey.export({type:'spki',format:'pem'}),
    PHOTONPAY_PRODUCTION_RSA_PRIVATE_KEY_PATH: 'private/test.pem', PHOTONPAY_PRODUCTION_TERMS_PATH: 'private/test-terms.txt'};
  const settings = productionSettings(env,dir);
  assert.equal(settings.report.merchantSigningKeyValid, true);
  assert.equal(settings.report.providerVerificationKeyValid, false);
  assert.equal(settings.report.platformKey.status, 'PLATFORM_KEY_PIN_MISMATCH');
  assert.equal(settings.report.termsFilePresent, true);
  assert.deepEqual(settings.report.locallyValidProfiles, ['PHP_GCASH']);
  const io = transport('222', init => {
    assert.equal(verify('RSA-MD5', Buffer.from(init.body), publicKey, Buffer.from(init.headers['X-PD-SIGN'], 'base64')), true);
    const body = JSON.parse(init.body);
    assert.equal(body.memberId, '222');
    assert.equal(body.digitalWalletOperator,'test-wallet');
    return [{...body, requiredFields: [{name:'firstName', validationRule:'required'}]}];
  });
  const result = await inspectProduction(settings,'PHP_GCASH',io);
  assert.equal(result.beneficiaryRequirements[0].fields[0].name, 'firstName');
  assert.equal(io.calls.length, 3);
  const wrong = {...env, PHOTONPAY_PRODUCTION_ROUTES_JSON: JSON.stringify({PHP_GCASH: {...profile, environment: 'sandbox'}})};
  assert.deepEqual(productionSettings(wrong, dir).report.locallyValidProfiles, []);
});
