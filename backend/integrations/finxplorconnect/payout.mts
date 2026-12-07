// Npay's normalized adapter contract. Provider-specific HTTP mapping belongs in the adapter.
import {isReceivingCurrency} from './transfers.mts';
import type {ReceivingCurrency} from './transfers.mts';

type LegacyWallet = 'PHP_GCASH' | 'BDT_BKASH';
export type Route = LegacyWallet | ReceivingCurrency;
type Delivery = Readonly<{route: LegacyWallet; deliveryMethod?: 'Mobile Wallet'} |
  {route: ReceivingCurrency; deliveryMethod: string}>;
type Money = Readonly<{currency: string; amountMinor: string}>;
type Scope = Readonly<{provider: string; environment: 'sandbox' | 'production'; accountRef: string}>;
type Binding = Scope & Readonly<{requestRef: string; recipientRef: string}> & Delivery;
export type Intent = Binding & Readonly<{receive: Money; maxDebit: Money}>;
type Costs = Readonly<{principal: Money; fee: Money; totalDebit: Money}>;
export type Quote = Binding & Costs & Readonly<{
  kind: 'firm' | 'indicative'; quoteRef: string; receive: Money; expiresAt: string;
}>;
type Order = Binding & Readonly<{orderRef: string; evidenceRef: string}>;
export type Observation = Order & (
  | {status: 'pending'}
  | {status: 'paid'; receive: Money; principal: Money; fee: Money; totalDebit: Money}
  | {status: 'failed'; noDebit: boolean; noPayout: boolean}
);
export interface PayoutAdapter {
  readonly scope: Scope;
  quote(intent: Intent): Promise<Quote>;
  // The host must commit a single-use submission permit before invoking this operation.
  submit(intent: Intent, quote: Quote): Promise<{status: 'accepted'; requestRef: string; orderRef: string} | {status: 'unknown'}>;
  lookup(requestRef: string, orderRef?: string): Promise<Observation | undefined>;
}

const legacyWallets = {PHP_GCASH: 'PHP', BDT_BKASH: 'BDT'} as const;
const maxMinor = 9223372036854775807n;

function hasRef(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512 &&
    value === value.trim() && !/[\u0000-\u001f\u007f]/u.test(value);
}

function sameScope(left: Scope, right: Scope) {
  return left.provider === right.provider && left.accountRef === right.accountRef && left.environment === right.environment;
}

function methodFor(delivery: Delivery) {
  if (isReceivingCurrency(delivery.route)) return delivery.deliveryMethod;
  if (Object.hasOwn(legacyWallets, delivery.route) &&
      (delivery.deliveryMethod === undefined || delivery.deliveryMethod === 'Mobile Wallet')) return 'Mobile Wallet';
}

function sameBinding(left: Binding, right: Binding) {
  return sameScope(left, right) && left.requestRef === right.requestRef && left.recipientRef === right.recipientRef &&
    left.route === right.route && methodFor(left) === methodFor(right);
}

function minor(money: Money, currency: string, allowZero = false) {
  if (!money || money.currency !== currency || typeof money.amountMinor !== 'string' ||
      !/^(?:0|[1-9][0-9]{0,18})$/.test(money.amountMinor)) throw Error('INVALID_MONEY');
  const value = BigInt(money.amountMinor);
  if (value > maxMinor || (!allowZero && value === 0n)) throw Error('INVALID_MONEY');
  return value;
}

function validateTerms(intent: Intent, quote: Quote) {
  const currency = isReceivingCurrency(intent.route) ? intent.route : legacyWallets[intent.route];
  if (!hasRef(intent.provider) || !hasRef(intent.accountRef) || !hasRef(intent.requestRef) ||
      !hasRef(intent.recipientRef) || !isReceivingCurrency(currency) || !hasRef(methodFor(intent)) ||
      !['sandbox', 'production'].includes(intent.environment)) throw Error('INVALID_INTENT');
  if (!sameBinding(intent, quote) || !hasRef(quote.quoteRef)) throw Error('QUOTE_BINDING_MISMATCH');
  if (quote.kind !== 'firm') throw Error('FIRM_QUOTE_REQUIRED');
  const funding = intent.maxDebit.currency;
  if (typeof funding !== 'string' || !/^[A-Z]{3}$/.test(funding)) throw Error('INVALID_MONEY');
  if (minor(intent.receive, currency) !== minor(quote.receive, currency)) throw Error('RECEIVING_AMOUNT_MISMATCH');
  const total = minor(quote.totalDebit, funding);
  if (total !== minor(quote.principal, funding) + minor(quote.fee, funding, true)) throw Error('INCONSISTENT_TOTAL');
  if (total > minor(intent.maxDebit, funding)) throw Error('DEBIT_LIMIT_EXCEEDED');
  const expiry = Date.parse(quote.expiresAt);
  if (!Number.isFinite(expiry) || new Date(expiry).toISOString() !== quote.expiresAt) throw Error('INVALID_EXPIRY');
  return expiry;
}

export function validateQuote(intent: Intent, quote: Quote, now = Date.now()): void {
  const expiry = validateTerms(intent, quote);
  if (!Number.isFinite(now) || now >= expiry) throw Error('QUOTE_EXPIRED');
}

// A future host supplies the existing maker/checker-approved reservation and a durable atomic claim.
// A consumed permit or ambiguous reply always leads to lookup on the original provider.
export async function submitSandboxOnce(
  adapter: Pick<PayoutAdapter, 'scope' | 'submit'>, reserved: Intent, approvedQuote: Quote,
  takePermit: (intent: Intent, quote: Quote) => Promise<boolean>, clock = Date.now
): Promise<{action: 'LOOKUP'; requestRef: string; orderRef?: string}> {
  const intent = structuredClone(reserved);
  const quote = structuredClone(approvedQuote);
  if (intent.environment !== 'sandbox' || !sameScope(intent, adapter.scope)) throw Error('ADAPTER_SCOPE_MISMATCH');
  validateQuote(intent, quote, clock());
  const lookup = {action: 'LOOKUP', requestRef: intent.requestRef} as const;
  if (await takePermit(structuredClone(intent), structuredClone(quote)) !== true) return lookup;
  validateQuote(intent, quote, clock());
  try {
    const ack = await adapter.submit(intent, quote);
    if (ack.status === 'accepted' && ack.requestRef === lookup.requestRef && hasRef(ack.orderRef))
      return {...lookup, orderRef: ack.orderRef};
  } catch { /* The provider may already have accepted the payout. */ }
  return lookup;
}

type Reconciliation =
  | {state: 'OUTCOME_UNKNOWN'; reason: 'LOOKUP_UNAVAILABLE' | 'NO_MATCH' | 'EVIDENCE_MISMATCH' | 'UNCONFIRMED_FAILURE'}
  | {state: 'COMPLETED' | 'DEFINITELY_FAILED' | 'PROVIDER_PENDING'; orderRef: string; evidenceRef: string};

// Lookup is the only adapter capability available here, including after a timeout or restart.
export async function reconcile(
  adapter: Pick<PayoutAdapter, 'scope' | 'lookup'>, intent: Intent, quote: Quote, orderRef?: string
): Promise<Reconciliation> {
  validateTerms(intent, quote); // Already submitted orders remain observable after a quote expires.
  if (!sameScope(intent, adapter.scope)) throw Error('ADAPTER_SCOPE_MISMATCH');
  if (orderRef !== undefined && !hasRef(orderRef)) throw Error('INVALID_ORDER_REFERENCE');
  let row: Observation | undefined;
  try { row = await adapter.lookup(intent.requestRef, orderRef); }
  catch { return {state: 'OUTCOME_UNKNOWN', reason: 'LOOKUP_UNAVAILABLE'}; }
  if (!row) return {state: 'OUTCOME_UNKNOWN', reason: 'NO_MATCH'};
  const mismatch = {state: 'OUTCOME_UNKNOWN', reason: 'EVIDENCE_MISMATCH'} as const;
  if (!sameBinding(intent, row) || !hasRef(row.orderRef) || !hasRef(row.evidenceRef) ||
      (orderRef !== undefined && orderRef !== row.orderRef)) return mismatch;
  const refs = {orderRef: row.orderRef, evidenceRef: row.evidenceRef};
  if (row.status === 'pending') return {state: 'PROVIDER_PENDING', ...refs};
  if (row.status === 'failed') {
    return row.noDebit === true && row.noPayout === true ? {state: 'DEFINITELY_FAILED', ...refs} :
      {state: 'OUTCOME_UNKNOWN', reason: 'UNCONFIRMED_FAILURE'};
  }
  if (row.status !== 'paid') return mismatch;
  for (const field of ['receive', 'principal', 'fee', 'totalDebit'] as const) {
    if (row[field]?.currency !== quote[field].currency || row[field]?.amountMinor !== quote[field].amountMinor) return mismatch;
  }
  return {state: 'COMPLETED', ...refs};
}
