import {readFileSync, realpathSync, statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {isAbsolute, relative, resolve, sep} from 'node:path';
import {PhotonPayClient} from './client.mjs';
import {positiveId, requireValue} from './protocol.mjs';
import {providerSettings, routes} from './settings.mjs';

function hasPrivateFile(backendDir, path) {
  if (!path || isAbsolute(path)) return false;
  try {
    const file = realpathSync(resolve(backendDir, path));
    const rel = relative(realpathSync(resolve(backendDir, 'private')), file);
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return false;
    const stat = statSync(file);
    return stat.isFile() && stat.size > 0;
  } catch { return false; }
}

export function productionSettings(env, backendDir) {
  const prefix = 'PHOTONPAY_PRODUCTION_';
  const isolated = {PHOTONPAY_ENV: 'production'};
  for (const key of ['APP_ID','APP_SECRET','MEMBER_ID','PUBLIC_KEY','ROUTES_JSON','PLATFORM_RSA1024_ENABLED']) {
    isolated['PHOTONPAY_' + key] = env[prefix + key];
  }
  if (hasPrivateFile(backendDir, env[prefix + 'RSA_PRIVATE_KEY_PATH'])) {
    isolated.PHOTONPAY_RSA_PRIVATE_KEY_PATH = env[prefix + 'RSA_PRIVATE_KEY_PATH'];
  }
  const {config, report} = providerSettings(isolated, backendDir);
  // Re-read the approval document when tracking and polling, including after a worker restart.
  // Only its digest becomes part of a stored policy binding.
  Object.defineProperty(config,'termsDigest',{get() {
    const file = env[prefix+'TERMS_PATH'];
    if (!/\.(pdf|txt|md|docx?)$/i.test(file ?? '') || !hasPrivateFile(backendDir,file)) return undefined;
    const resolved = realpathSync(resolve(backendDir,file));
    if (statSync(resolved).size > 8*1024*1024) return undefined;
    return createHash('sha256').update(readFileSync(resolved)).digest('hex');
  }});
  const balanceConfigurationIssues = [];
  for (const key of ['APP_ID','APP_SECRET']) {
    const value = env[prefix + key];
    if (typeof value !== 'string' || !value.trim() || value !== value.trim() || /[\r\n]/.test(value)) {
      balanceConfigurationIssues.push(prefix + key);
    }
  }
  try { positiveId(config.memberId); } catch { balanceConfigurationIssues.push(prefix + 'MEMBER_ID'); }
  if (config.appSecret && config.appSecret === env.PHOTONPAY_APP_SECRET) {
    balanceConfigurationIssues.push('PRODUCTION_SECRET_MATCHES_SANDBOX');
  }
  return {config, report: {environment: 'production', balanceConfigurationIssues,
    balanceCredentialsConfigured: balanceConfigurationIssues.length === 0,
    merchantSigningKeyValid: Boolean(config.privateKey), providerVerificationKeyValid: Boolean(config.publicKey),
    termsFilePresent: hasPrivateFile(backendDir, env[prefix + 'TERMS_PATH']),
    routeConfigReadable: report.routeConfigReadable, routeConfigIssue: report.routeConfigIssue,
    configuredRoutes: report.configuredRoutes,
    locallyValidProfiles: report.approvedRoutes, missingRouteFields: report.missingRouteFields,
    platformKey: report.platformKey, productionDispatchAvailable: false}};
}

// The reconciliation service never needs the merchant private signing key.
export function pollingSettings(env) {
  const backendDir = fileURLToPath(new URL(import.meta.url.includes('/dist/') ? '../../../' : '../../',import.meta.url));
  return productionSettings({...env, PHOTONPAY_PRODUCTION_RSA_PRIVATE_KEY_PATH:undefined},backendDir);
}

export async function inspectProduction(settings, routeName, transport) {
  const {config, report} = settings;
  requireValue(config.environment === 'production' && report.balanceCredentialsConfigured, 'PRODUCTION_CREDENTIALS_REQUIRED');
  if (routeName !== undefined) {
    requireValue(Object.hasOwn(routes, routeName) && Object.hasOwn(config.routes, routeName), 'ROUTE_APPROVAL_REQUIRED');
    requireValue(config.privateKey, 'MERCHANT_SIGNING_KEY_REQUIRED');
  }
  const client = new PhotonPayClient(config, transport);
  // Verify the token's main member even when querying requirements for a configured merchant.
  const balance = await client.balance('USD');
  if (routeName === undefined) return {environment: 'production', merchantVerified: true, ...balance};
  return {environment: 'production', merchantVerified: true, route: routeName,
    beneficiaryRequirements: await client.beneficiaryRequirements(routeName)};
}
