// Wire formats from the FinxplorConnect v1 transfer reference supplied to Npay.
// Keep major-unit JSON numbers exact on both sides of the HTTP boundary (Node 24).
export const receivingCurrencies = ['BDT', 'PHP', 'PKR', 'INR'] as const;
export type ReceivingCurrency = typeof receivingCurrencies[number];
export type Currency = 'AED' | 'USD' | 'EUR' | ReceivingCurrency;
export type Money = Readonly<{currency: Currency; amountMinor: string}>;
export const transfersPath = '/api/v1/transfers';
type Fields = Record<string, unknown>;
const currencies: readonly string[] = ['AED', 'USD', 'EUR', ...receivingCurrencies];
const maxMinor = 9223372036854775807n;
const exactJson = JSON as typeof JSON & {rawJSON(source: string): unknown};

export function record(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('INVALID_RESPONSE');
  return value as Fields;
}

export function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || /[\u0000-\u001f\u007f]/u.test(value)) throw Error('INVALID_TEXT');
  return value;
}

function currency(value: unknown): Currency {
  if (typeof value !== 'string' || !currencies.includes(value)) throw Error('UNSUPPORTED_CURRENCY');
  return value as Currency;
}

export function isReceivingCurrency(value: unknown): value is ReceivingCurrency {
  return receivingCurrencies.some(code => code === value);
}

export function receivingCurrency(value: unknown): ReceivingCurrency {
  if (!isReceivingCurrency(value)) throw Error('UNSUPPORTED_RECEIVING_CURRENCY');
  return value;
}

export function pair(source: Currency, destination: ReceivingCurrency): string {
  if (source === destination) throw Error('INVALID_CURRENCY_PAIR');
  return currency(source) + '/' + receivingCurrency(destination);
}

function amountNumber(source: Money): unknown {
  if (typeof source.amountMinor !== 'string' || !/^[1-9]\d{0,18}$/.test(source.amountMinor) ||
      BigInt(source.amountMinor) > maxMinor) throw Error('INVALID_AMOUNT');
  const padded = source.amountMinor.padStart(3, '0');
  return exactJson.rawJSON(padded.slice(0, -2) + '.' + padded.slice(-2));
}

// Preserve both the token type and its exact digits, including beyond Number.MAX_SAFE_INTEGER.
export class WireNumber {
  readonly digits:string;
  constructor(digits:string){this.digits=digits;}
  toJSON(){return this.digits;}
}
export function numericToken(value:unknown):string {
  if(!(value instanceof WireNumber))throw Error('INVALID_NUMERIC_TOKEN');
  return value.digits;
}
export function parseWire(body: string): unknown {
  try {
    return JSON.parse(body, (_key, value, context?: {source?: string}) =>
      typeof value === 'number' && context?.source ? new WireNumber(context.source) : value);
  } catch { throw Error('INVALID_RESPONSE_JSON'); }
}

export function scaledDecimal(value: unknown, digits: number): bigint {
  if (typeof value !== 'string' || value.length > 80) throw Error('INVALID_DECIMAL');
  const parts = /^(0|[1-9]\d*)(?:\.(\d+))?(?:[eE]([+-]?\d{1,3}))?$/.exec(value);
  if (!parts) throw Error('INVALID_DECIMAL');
  const fraction = parts[2] ?? '';
  const coefficient = BigInt(parts[1] + fraction);
  const shift = digits + Number(parts[3] ?? '0') - fraction.length;
  if (coefficient === 0n) return 0n;
  if (Math.abs(shift) > 96) throw Error('INVALID_DECIMAL');
  if (shift >= 0) return coefficient * 10n ** BigInt(shift);
  const divisor = 10n ** BigInt(-shift);
  if (coefficient % divisor !== 0n) throw Error('FRACTIONAL_PRECISION');
  return coefficient / divisor;
}

export function money(code: Currency, value: unknown, allowZero = false): Money {
  currency(code);
  const n = scaledDecimal(numericToken(value), 2);
  if (n > maxMinor || (!allowZero && n === 0n)) throw Error('INVALID_AMOUNT');
  return {currency: code, amountMinor: n.toString()};
}

export function rate(value: unknown): string {
  const digits=numericToken(value);
  if (scaledDecimal(digits, 18) <= 0n || scaledDecimal(digits,18)>=10n**58n) throw Error('INVALID_RATE');
  return digits;
}

// All admitted currency pairs currently have two minor digits on each leg.
function convertedMinor(sourceMinor:string,exchangeRate:string) {
  const scale=10n**18n;
  return (BigInt(sourceMinor)*scaledDecimal(exchangeRate,18)+scale/2n)/scale;
}

export function quoteBody(source: Money, destination: ReceivingCurrency): string {
  return JSON.stringify({currencyPair: pair(source.currency, destination), amount: amountNumber(source)});
}

export function readQuote(data: Fields, source: Money, destination: ReceivingCurrency) {
  if (data.currencyPair !== pair(source.currency, destination) || data.sourceCurrency !== source.currency ||
      data.destinationCurrency !== destination || money(source.currency, data.sourceAmount).amountMinor !== source.amountMinor ||
      !Array.isArray(data.quotes)) throw Error('QUOTE_MISMATCH');
  if(data.quotes.length>64)throw Error('INVALID_QUOTE_METHODS');
  const seen=new Set<string>();
  return {kind: 'indicative' as const, source, destination, methods: data.quotes.map(raw => {
    const item = record(raw);
    const deliveryMethod=text(item.deliveryMethod);
    if(deliveryMethod.length>100||seen.has(deliveryMethod))throw Error('INVALID_QUOTE_METHODS');
    seen.add(deliveryMethod);
    const receive=money(destination,item.destinationAmount),exchangeRate=rate(item.exchangeRate);
    if(convertedMinor(source.amountMinor,exchangeRate)!==BigInt(receive.amountMinor))throw Error('QUOTE_AMOUNT_MISMATCH');
    return {deliveryMethod,receive,exchangeRate};
  })};
}

const senderRequired = ['firstName','lastName','email','phone','phoneCode','dateOfBirth','address','city','state','postcode',
  'country','countryCodeIso2','countryCodeIso3','idType','idNumber','idIssueDate','idExpiryDate'] as const;
const beneficiaryRequired = ['firstName','lastName','phone','phoneCode','accountNumber','bankName','address','city',
  'country','countryCodeIso2','countryCodeIso3'] as const;
const beneficiaryOptional = ['email','branchCode','state','postcode'] as const;

type Sender = Record<typeof senderRequired[number], string>;
type Beneficiary = Record<typeof beneficiaryRequired[number], string> & Partial<Record<typeof beneficiaryOptional[number], string>>;
export interface CreateInput {
  source: Money; destination: ReceivingCurrency; deliveryMethod: string; remittancePurpose: string;
  sender: Sender; beneficiary: Beneficiary; idempotencyKey: string;
}

function party(fields: Fields, required: readonly string[], optional: readonly string[] = []) {
  const result: Record<string, string> = {};
  for (const key of required) result[key] = text(fields[key]);
  for (const key of optional) if (fields[key] !== undefined) result[key] = text(fields[key]);
  if (!/^[A-Z]{2}$/.test(result.countryCodeIso2) || !/^[A-Z]{3}$/.test(result.countryCodeIso3)) throw Error('INVALID_COUNTRY_CODE');
  return result;
}

// Offline serializer only. This operation creates AND executes a transfer at the provider.
export function prepareCreateRequest(input: CreateInput) {
  const sender = party(input.sender, senderRequired);
  for(const date of [sender.idIssueDate,sender.idExpiryDate]){
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date) throw Error('INVALID_ID_DATE');
  }
  if(sender.idExpiryDate<sender.idIssueDate)throw Error('INVALID_ID_DATE');
  const body = JSON.stringify({currencyPair: pair(input.source.currency, input.destination), amount: amountNumber(input.source),
    deliveryMethod: text(input.deliveryMethod), remittancePurpose: text(input.remittancePurpose), sender,
    beneficiary: party(input.beneficiary, beneficiaryRequired, beneficiaryOptional), idempotencyKey: text(input.idempotencyKey)});
  return {method:'POST', path:transfersPath, contentType:'application/json', body} as const;
}

// Decode an already-obtained, successful create response. Its pricing arrives after execution.
export function readCreation(reply: Fields, expected: Pick<CreateInput, 'source' | 'destination'>) {
  const data = record(reply.data);
  const quote = record(data.quote);
  const transactionId = text(data.transactionId);
  const providerStatus=text(data.status);
  if(!/^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/.test(transactionId)||!/^[A-Za-z][A-Za-z _-]{0,63}$/.test(providerStatus))
    throw Error('INVALID_RESPONSE');
  if (reply.success !== true || reply.resourceId !== transactionId ||
      quote.currencyPair !== pair(expected.source.currency, expected.destination)) throw Error('TRANSFER_MISMATCH');
  const principal = money(expected.source.currency, quote.sourceAmount);
  const fee = money(expected.source.currency, quote.transactionFee, true);
  const totalDebit = money(expected.source.currency, quote.totalClientPays);
  const wallet=record(data.wallet);
  const previous=money(expected.source.currency,wallet.previousBalance,true),current=money(expected.source.currency,wallet.currentBalance,true);
  const mismatches:string[]=[];
  const receive=money(expected.destination,quote.destinationAmount),exchangeRate=rate(quote.exchangeRate);
  const rounded=convertedMinor(principal.amountMinor,exchangeRate);
  if(rounded!==BigInt(receive.amountMinor))mismatches.push('RATE_AMOUNT');
  if(principal.amountMinor!==expected.source.amountMinor)mismatches.push('SOURCE_AMOUNT');
  if(BigInt(principal.amountMinor)+BigInt(fee.amountMinor)!==BigInt(totalDebit.amountMinor))mismatches.push('FEE_TOTAL');
  if(BigInt(previous.amountMinor)-BigInt(current.amountMinor)!==BigInt(totalDebit.amountMinor))mismatches.push('WALLET_MOVEMENT');
  return {transactionId, resourceId:transactionId,providerStatus, principal, fee, totalDebit,
    receive,exchangeRate,
    previous,current,mismatches};
}
