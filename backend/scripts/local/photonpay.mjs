import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';
import {PhotonPayClient} from '../../packages/provider-photonpay/client.mjs';
import {PhotonPayError} from '../../packages/provider-photonpay/protocol.mjs';
import {providerSettings} from '../../packages/provider-photonpay/settings.mjs';
import {inspectProduction, productionSettings} from '../../packages/provider-photonpay/production.mjs';
import {inspectProductionCandidates} from '../../packages/provider-photonpay/route-candidates.mjs';

const [command = 'check', ...args] = process.argv.slice(2);
async function main() {
  const env = parseEnv(readFileSync(new URL('../../.env', import.meta.url), 'utf8'));
  const backendDir = fileURLToPath(new URL('../../', import.meta.url));
  if (command.startsWith('production-')) {
    const settings = productionSettings(env, backendDir);
    let result;
    if (command === 'production-route-candidates' && args.length === 0) {
      result = await inspectProductionCandidates(settings);
      if (Object.values(result.routes).some(route => route.error)) process.exitCode = 2;
    } else if (command === 'production-check' && args.length === 0) {
      result = settings.report;
      if (!result.balanceCredentialsConfigured) process.exitCode = 2;
    } else if (command === 'production-wallet-status' && args.length === 0) {
      if (!settings.report.balanceCredentialsConfigured) throw new PhotonPayError('PRODUCTION_CREDENTIALS_REQUIRED');
      const productAccessStatus = await new PhotonPayClient(settings.config).productionWalletStatus();
      result = {environment: 'production', productAccessStatus};
      if (productAccessStatus !== 'ENABLED') process.exitCode = 2;
    } else if (command === 'production-gcash-discovery' && args.length === 0) {
      if (!settings.report.balanceCredentialsConfigured) throw new PhotonPayError('PRODUCTION_CREDENTIALS_REQUIRED');
      result = await new PhotonPayClient(settings.config).discoverProductionGcash();
    } else if (command === 'production-readiness' && args.length <= 1) {
      if (!settings.report.balanceCredentialsConfigured) throw new PhotonPayError('PRODUCTION_CREDENTIALS_REQUIRED');
      result = await new PhotonPayClient(settings.config).productionReadiness(args[0]);
      result.platformKey = settings.report.platformKey;
      if (Object.values(result).some(v => v?.passed === false)) process.exitCode = 2;
    } else if (command === 'production-balance' && args.length === 0) {
      result = await inspectProduction(settings);
    } else if (command === 'production-requirements' && args.length === 1) {
      result = await inspectProduction(settings, args[0]);
    } else throw new PhotonPayError('Use production-check, production-wallet-status, production-gcash-discovery, production-readiness [ROUTE], production-balance or production-requirements ROUTE');
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (env.PHOTONPAY_ENV !== 'sandbox') throw new PhotonPayError('USE_EXPLICIT_PRODUCTION_COMMAND');
  const {config, report} = providerSettings(env, backendDir);
  if (command === 'check' && !args.length) {
    console.log(JSON.stringify({...report, connected: false, productionDispatchAvailable: false}, null, 2));
    if (report.problems.length) process.exitCode = 2;
  } else {
    const client = new PhotonPayClient(config);
    let result;
    if (command === 'sandbox-connection' && !args.length) {
      result = await client.checkSandboxConnection();
      if (result.error) process.exitCode = 1;
    } else if (command === 'sandbox-discovery' && new Set(args).size === args.length &&
        args.every(arg => ['--gcash', '--show-contact-ids'].includes(arg))) {
      result = await client.discoverSandboxWallets({showContactIds: args.includes('--show-contact-ids'), gcash: args.includes('--gcash')});
      if (result.gcash && [result.gcash.merchantAccounts, result.gcash.payoutHistory, result.gcash.usdPhpIndicativeRate]
        .some(check => check.status === 'unavailable')) process.exitCode = 1;
      result.routeConfigReadable = report.routeConfigReadable;
      if (report.routeConfigIssue) result.routeConfigIssue = report.routeConfigIssue;
      for (const [name, route] of Object.entries(result.routes)) {
        route.missingProfileFields = report.missingRouteFields[name];
      }
    } else if (command === 'balance' && args.length === 1) result = await client.balance(args[0]);
    else if (command === 'rate' && args.length === 2) result = await client.indicativeRate(...args);
    else if (command === 'requirements' && args.length === 1) result = await client.beneficiaryRequirements(args[0]);
    else if (command === 'register-sandbox-contact' && args.length === 2 && config.environment === 'sandbox') {
      if(process.stdin.isTTY)throw new PhotonPayError('CONTACT_JSON_REQUIRED_ON_STDIN');
      const chunks=[];let size=0;
      for await (const chunk of process.stdin) {
        size+=chunk.length;
        if(size>16384)throw new PhotonPayError('CONTACT_JSON_TOO_LARGE');
        chunks.push(chunk);
      }
      const details=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      result=await client.registerBeneficiary(args[0],args[1],details);
    } else if (command === 'contact-status' && args.length === 2) {
      const {contactId, ...status} = await client.lookupBeneficiary(args[0], args[1]);
      result = config.environment==='sandbox' && contactId ? {...status,contactId} : status;
    }
    else if (['quote', 'quote-sell'].includes(command) && args.length === 4) {
      const [sellCurrency, buyCurrency, minor, deliveryDate] = args;
      const amount = command === 'quote-sell' ? {sellMinor: minor} : {buyMinor: minor};
      result = await client.exchangeQuote({sellCurrency, buyCurrency, deliveryDate, ...amount});
    } else if (command === 'lookup' && [1, 2].includes(args.length)) {
      const observed = await client.lookupPayout({requestNo: args[0], payoutOrderNo: args[1]});
      const {contactId, ...display} = observed;
      result = display;
    } else throw new PhotonPayError('Use check, sandbox-connection, sandbox-discovery [--gcash] [--show-contact-ids], balance CURRENCY, rate SELL BUY, requirements ROUTE, register-sandbox-contact ROUTE REGISTRATION_NO (JSON on stdin), contact-status ROUTE REGISTRATION_NO, quote SELL BUY BUY_MINOR YYYY-MM-DD, quote-sell SELL BUY SELL_MINOR YYYY-MM-DD, or lookup REQUEST_NO [ORDER_NO]');
    console.log(JSON.stringify(result, null, 2));
  }
}
try {
  await main();
} catch (error) {
  if ((command === 'sandbox-discovery' || command.startsWith('production-')) && error instanceof PhotonPayError) {
    console.error(JSON.stringify({error: error.code, httpStatus: error.httpStatus, providerCode: error.providerCode, reason: error.reason}));
  } else console.error(error instanceof PhotonPayError ? error.code : 'PhotonPay configuration or operation failed');
  process.exitCode = 1;
}
