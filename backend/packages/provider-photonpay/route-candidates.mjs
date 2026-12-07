import {readFileSync} from 'node:fs';
import {fromMajor, requireValue} from './protocol.mjs';
import {PhotonPayClient} from './client.mjs';

// Discovery configuration never becomes an approved dispatch profile.
export function productionCandidates() {
  const path = import.meta.url.includes('/dist/') ? '../../../packages/provider-photonpay/production-routes.json' : './production-routes.json';
  const candidates = JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  for (const [name, operator, network, country, receive] of [
    ['BDT_BKASH', 'bKash', 'GLOBAL_bKash', 'BD', 'BDT'],
    ['PHP_GCASH', 'GCash', 'GLOBAL_GCash', 'PH', 'PHP']
  ]) {
    const row = candidates[name];
    requireValue(row?.enabled === false && row.environment === 'production' && row.memberId === null &&
      row.approvalRef === null && row.feeBorneType === null && row.usePobo === null && row.paymentPurpose === null &&
      row.digitalWalletOperator === operator && row.clearingNetworkName === network && row.fundingCurrency === 'USD' &&
      row.preview?.country === country && row.preview.receivingCurrency === receive && row.preview.accountType === 'individual',
      'INVALID_ROUTE_CANDIDATE');
    fromMajor(receive, row.preview.maximumReceivingAmount);
  }
  return candidates;
}

export async function inspectProductionCandidates(settings, transport) {
  requireValue(settings.config.environment === 'production' && settings.report.balanceCredentialsConfigured,
    'PRODUCTION_CREDENTIALS_REQUIRED');
  const candidates = productionCandidates();
  const client = new PhotonPayClient(settings.config, transport);
  // Account ownership must be verified before any signed candidate inquiry.
  await client.balance('USD');
  const report = {merchantVerified:true, productionDispatchAvailable:false, routes:{}};
  for (const [name, row] of Object.entries(candidates)) {
    try {
      const requirements = await client.candidateRequirements({country:row.preview.country,
        receive:row.preview.receivingCurrency, digitalWalletOperator:row.digitalWalletOperator});
      report.routes[name] = {enabled:false, requirements, publicApiRouteCompatibility:'UNVERIFIED',
        dynamicPayoutPricing:'BLOCKED_NO_VERIFIED_PUBLIC_API', remittanceAuthorization:'UNVERIFIED'};
    } catch (error) {
      report.routes[name] = {enabled:false, error:error.code ?? 'PROVIDER_UNAVAILABLE',
        httpStatus:error.httpStatus, providerCode:error.providerCode};
    }
  }
  return report;
}
