import {readFile} from 'node:fs/promises';

const file = new URL(import.meta.url.includes('/dist/database/') ? '../../private/payout-wallet-hmac-v1.key' :
  '../private/payout-wallet-hmac-v1.key',import.meta.url);

export async function payoutWalletKey() {
  const key = await readFile(file);
  if (key.length !== 32) throw Error('Invalid Npay payout wallet lookup key.');
  return key;
}
