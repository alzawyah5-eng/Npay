import {createPrivateKey} from 'node:crypto';
import {platformVerificationKey} from './platform-key.mjs';
import {readFileSync, realpathSync, statSync} from 'node:fs';
import {isAbsolute, relative, resolve, sep} from 'node:path';
import {positiveId, reference, requireValue} from './protocol.mjs';

export const routes = Object.freeze({
  BDT_BKASH: {country: 'BD', receive: 'BDT', funding: ['USD']},
  PHP_GCASH: {country: 'PH', receive: 'PHP', funding: ['USD', 'EUR']}
});

const profileFields = ['memberId', 'environment', 'approvalRef', 'digitalWalletOperator', 'clearingNetworkName',
  'fundingCurrency', 'feeBorneType', 'usePobo', 'paymentPurpose'];

function readMerchantKey(backendDir, name) {
  const root = realpathSync(backendDir);
  const location = realpathSync(resolve(root, name));
  const rel = relative(root, location);
  requireValue(rel && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel));
  const file = statSync(location);
  requireValue(file.isFile() && file.size > 0 && file.size <= 32768);
  return readFileSync(location, 'utf8');
}

function merchantSigningKey(value) {
  const text = value.trim().replaceAll('\\n', '\n');
  const pem = text.startsWith('-----BEGIN ');
  if (pem) requireValue(text.startsWith('-----BEGIN PRIVATE KEY-----'));
  else requireValue(text.length <= 32768 && /^[A-Za-z0-9+/\s]+=*\s*$/.test(text));
  const key = createPrivateKey(pem ? text : {key: Buffer.from(text, 'base64'), format: 'der', type: 'pkcs8'});
  requireValue(key.asymmetricKeyType === 'rsa' && key.asymmetricKeyDetails.modulusLength >= 2048);
  return key;
}

export function routeProfile(name, profile, memberId, environment) {
  const route = Object.hasOwn(routes, name) && routes[name];
  requireValue(route && profile?.enabled !== false && profile?.memberId === memberId && profile.environment === environment &&
    route.funding.includes(profile.fundingCurrency) && ['OUR', 'SHARE'].includes(profile.feeBorneType) &&
    ['Y', 'N'].includes(profile.usePobo) && profile.paymentPurpose === 'other_payout',
    'ROUTE_APPROVAL_REQUIRED');
  for (const field of ['digitalWalletOperator', 'clearingNetworkName']) {
    const value = profile[field];
    requireValue(typeof value === 'string' && value.trim() === value && /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,63}$/.test(value),
      'ROUTE_APPROVAL_REQUIRED');
  }
  reference(profile.approvalRef);
  return Object.freeze({name, ...route, fundingCurrency: profile.fundingCurrency, approvalRef: profile.approvalRef,
    digitalWalletOperator: profile.digitalWalletOperator, clearingNetworkName: profile.clearingNetworkName,
    feeBorneType: profile.feeBorneType, usePobo: profile.usePobo, paymentPurpose: profile.paymentPurpose});
}

export function providerSettings(env, backendDir) {
  const problems = [];
  const environment = env.PHOTONPAY_ENV;
  const validEnvironment = ['sandbox', 'production'].includes(environment);
  if (!validEnvironment) problems.push('PHOTONPAY_ENV must be sandbox or production');
  for (const field of ['PHOTONPAY_APP_ID', 'PHOTONPAY_APP_SECRET']) {
    if (!env[field]?.trim() || /[\r\n]/.test(env[field])) problems.push(field + ' is missing or invalid');
  }
  let memberId, privateKey, platform;
  try { memberId = positiveId(env.PHOTONPAY_MEMBER_ID); } catch { problems.push('PHOTONPAY_MEMBER_ID is missing or invalid'); }
  try {
    requireValue(!(env.PHOTONPAY_RSA_PRIVATE_KEY && env.PHOTONPAY_RSA_PRIVATE_KEY_PATH));
    const key = env.PHOTONPAY_RSA_PRIVATE_KEY || readMerchantKey(backendDir, env.PHOTONPAY_RSA_PRIVATE_KEY_PATH);
    privateKey = merchantSigningKey(key);
  } catch { problems.push('Merchant signing key is missing, unreadable or invalid'); }
  try {
    platform = platformVerificationKey(env.PHOTONPAY_PUBLIC_KEY, {environment, memberId, enabled:env.PHOTONPAY_PLATFORM_RSA1024_ENABLED});
  } catch (error) {
    platform = {status: /^PLATFORM_KEY_/.test(error.code) ? error.code : 'PLATFORM_KEY_FORMAT'};
  }
  if (!platform.key) problems.push('PhotonPay verification key is unavailable: ' + platform.status);
  const routeText = env.PHOTONPAY_ROUTES_JSON || '{}';
  let profiles = {};
  let routeConfigIssue = null;
  try {
    const parsed = JSON.parse(routeText);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) profiles = parsed;
    else routeConfigIssue = 'EXPECTED_ROUTE_OBJECT';
  } catch {
    routeConfigIssue = typeof routeText === 'string' && routeText.trim() === '{' ? 'ONLY_OPENING_BRACE_LOADED' : 'INVALID_JSON_SYNTAX';
  }
  const routeConfigReadable = routeConfigIssue === null;
  if (!routeConfigReadable) problems.push('PHOTONPAY_ROUTES_JSON is invalid');
  const approved = {};
  const missingRouteFields = {};
  for (const name of Object.keys(routes)) {
    missingRouteFields[name] = routeConfigReadable ? profileFields.filter(field =>
      typeof profiles[name]?.[field] !== 'string' || !profiles[name][field].trim()) : null;
    try {
      requireValue(memberId && validEnvironment);
      approved[name] = routeProfile(name, profiles[name], memberId, environment);
    } catch { problems.push(name + ' account-specific route profile is missing or invalid'); }
  }
  return {
    config: {environment, appId: env.PHOTONPAY_APP_ID, appSecret: env.PHOTONPAY_APP_SECRET,
      memberId, privateKey, get publicKey() {
        return platform.expiresAt && Date.now() >= Date.parse(platform.expiresAt) ? undefined : platform.key;
      }, routes: approved},
    report: {environment: validEnvironment ? environment : 'unconfigured', problems, approvedRoutes: Object.keys(approved),
      platformKey: {status:platform.status, bits:platform.bits, fingerprint:platform.fingerprint}, routeConfigReadable, routeConfigIssue, missingRouteFields,
      configuredRoutes: Object.fromEntries(Object.keys(routes).filter(name => Object.hasOwn(profiles, name)).map(name =>
        [name, {clearingNetworkName: typeof profiles[name]?.clearingNetworkName === 'string' ? profiles[name].clearingNetworkName : null,
          explicitlyDisabled: profiles[name]?.enabled === false, approved: Object.hasOwn(approved, name)}])),
      ignoredSettings: ['PHOTONPAY_DEV_DEVICE_IP', 'PHOTONPAY_MASTER_ACCOUNT_EMAIL', 'PHOTONPAY_RELAY_URL',
        'PHOTONPAY_RELAY_SECRET', 'PHOTONPAY_SANDBOX_RELAY_URL', 'PHOTONPAY_SANDBOX_RELAY_SECRET',
        'PHOTONPAY_TOKEN_ENCRYPTION_KEY'].filter(name => env[name])}
  };
}
