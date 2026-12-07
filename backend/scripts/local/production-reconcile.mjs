import {setTimeout as delay} from 'node:timers/promises';
import {accountPool} from '../../database/accounts.mjs';
import {payoutWalletKey} from '../../database/payout-wallet-key.mjs';
import {pollingSettings} from '../../packages/provider-photonpay/production.mjs';
import {PhotonPayClient} from '../../packages/provider-photonpay/client.mjs';
import {pollDueOrder} from '../../packages/provider-photonpay/reconciliation.mjs';

process.loadEnvFile(new URL('../../.env',import.meta.url));
const pool = accountPool(process.env);
const once = process.argv.includes('--once');
const stop = new AbortController();
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,() => stop.abort());
const finxplor=process.env.FINXPLOR_WORKER_ENABLED==='true'&&!process.argv.includes('--check')
  ? import('./finxplor-worker.mjs').then(m=>m.runFinxplorWorker(process.env,stop.signal,once))
      .catch(()=>{console.error('Finxplor monitoring initialization failed.');if(once)process.exitCode=1;})
  : Promise.resolve();
try {
  if (process.argv.includes('--check')) {
    await pool.query('SELECT check_id FROM npay_app.payout_check_schedule LIMIT 0');
    console.log('Npay verification worker database ready.');
  } else {
    const settings = pollingSettings(process.env);
    const client = settings.report.balanceCredentialsConfigured ? new PhotonPayClient(settings.config) : null;
    const key = await payoutWalletKey();
    do {
      try {
        const checked = await pollDueOrder(pool,settings,client,key);
        if (once) console.log(checked ? 'One due verification processed.' : 'No due payout verifications.');
      } catch {
        console.error('Npay production verification poll failed; check database health and the administrator alert list.');
        if (once) process.exitCode=1;
      }
      if (!once && !stop.signal.aborted) await delay(5000,undefined,{signal:stop.signal}).catch(() => {});
    } while (!once && !stop.signal.aborted);
  }
} catch {
  console.error('Npay verification worker initialization failed.');
  process.exitCode=1;
} finally {stop.abort();await finxplor;await pool.end();}
