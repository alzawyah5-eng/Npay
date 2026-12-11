import {createHash} from 'node:crypto';
import {isReceivingCurrency, numericToken, parseWire, quoteBody, readCreation, readQuote, receivingCurrency, record, text, transfersPath as transfers,WireNumber} from './transfers.mts';
import {currencies,eligibleDestination,exchange,pairCode,timestamp,wallet} from './discovery.mts';
import {sandboxOrigin as origin} from './settings.mts';
import type {CreateInput, ReceivingCurrency, Money} from './transfers.mts';

const maxBody = 1024 * 1024;
const minute = 60_000;
const recentByKey = new Map<string, number[]>();

export class FinxplorError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function takeReadSlot(keyHash: string) {
  const now = performance.now();
  for (const [key, times] of recentByKey) {
    while (times.length && times[0] <= now - minute) times.shift();
    if (times.length === 0) recentByKey.delete(key);
  }
  const times = recentByKey.get(keyHash) ?? [];
  if (times.length >= 10) throw new FinxplorError(429, 'LOCAL_RATE_LIMIT');
  times.push(now);
  recentByKey.set(keyHash, times);
}

export async function readEnvelope(response: Response) {
  if (response.status === 404 && /^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel().catch(() => {});
    throw new FinxplorError(404, 'HTML_NOT_FOUND');
  }
  let value: unknown;
  const reader = response.body?.getReader();
  if (reader) {
    try {
      if (Number(response.headers.get('content-length')) > maxBody) throw Error();
      let size = 0;
      const chunks: Uint8Array[] = [];
      for (;;) {
        const {done, value:chunk} = await reader.read();
        if (done) break;
        size += chunk.byteLength;
        if (size > maxBody) throw Error();
        chunks.push(chunk);
      }
      value = parseWire(new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks)));
    } catch {
      await reader.cancel().catch(() => {});
      throw new FinxplorError(response.status, response.ok ? 'INVALID_RESPONSE' : 'HTTP_ERROR');
    } finally { reader.releaseLock(); }
  }
  const envelope = record(value ?? {});
  if (!response.ok || envelope.success !== true) {
    const err = envelope.error;
    const code = envelope.code ?? (err && typeof err === 'object' ? (err as {code?: unknown}).code : undefined);
    const safeCode = typeof code === 'string' && (/^(AUTH|VAL|BUS)_\d{3}$/.test(code) || code === 'SYS_001');
    throw new FinxplorError(response.status, safeCode ? code : 'HTTP_ERROR');
  }
  return envelope;
}

export async function decodeCreateResponse(response: Response, expected: Pick<CreateInput, 'source' | 'destination'>) {
  return readCreation(await readEnvelope(response), expected);
}

function transactionId(value: unknown): string {
  const id = text(value);
  if (!/^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/.test(id) || ['payout-routes','quote'].includes(id)) throw Error('INVALID_TRANSACTION_ID');
  return id;
}

function pageNumber(value: unknown, min: number) {
  const n = value instanceof WireNumber && /^\d+$/.test(numericToken(value)) ? Number(value.digits) : value;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < min) throw Error('INVALID_PAGINATION');
  return n;
}

export interface TransferFilters {
  page?: number; limit?: number; status?: string; startDate?: string; endDate?: string; currencyPair?: string;
}

// Only the documented reads are reachable. Constructing the client does not contact the provider.
export class FinxplorReads {
  #apiKey: string;
  #keyHash: string;
  #fetch: typeof fetch;
  #timeout:number;
  #reserveSlot?:()=>Promise<void>;
  #saveQuote?:(value:ReturnType<typeof readQuote>)=>Promise<{npayQuoteId:string;observedAt:string}>;

  constructor(apiKey: string, fetchImpl: typeof fetch = fetch,timeout=10_000,reserveSlot?:()=>Promise<void>,
    saveQuote?:(value:ReturnType<typeof readQuote>)=>Promise<{npayQuoteId:string;observedAt:string}>) {
    if (typeof apiKey !== 'string' || !/^[\x21-\x7e]+$/.test(apiKey)) throw Error('INVALID_API_KEY');
    this.#apiKey = apiKey;
    this.#keyHash = createHash('sha256').update(apiKey).digest('hex');
    this.#fetch = fetchImpl;
    if(!Number.isInteger(timeout)||timeout<1000||timeout>30000)throw Error('INVALID_TIMEOUT');
    this.#timeout=timeout;
    this.#reserveSlot=reserveSlot;
    this.#saveQuote=saveQuote;
  }

  async #read(path: string, params?: URLSearchParams, body?: string) {
    if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw Error('TLS_REQUIRED');
    const url = new URL(path, origin);
    if (params) url.search = params.toString();
    const headers: Record<string,string> = {'x-api-key':this.#apiKey, Accept:'application/json'};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    takeReadSlot(this.#keyHash);
    await this.#reserveSlot?.();
    let response: Response;
    try {
      response = await this.#fetch(url, {method:body === undefined ? 'GET' : 'POST', headers, body,
        credentials:'omit', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(this.#timeout)});
    } catch { throw new FinxplorError(0, 'TRANSPORT_ERROR'); }
    return readEnvelope(response);
  }

  async currencies(){return currencies(record((await this.#read('/api/v1/currencies')).data));}
  async wallet(){return wallet(record((await this.#read('/api/v1/wallet/balance')).data));}
  async exchangeRate(pair:string){
    const params=new URLSearchParams({currencyPair:pairCode(pair)});
    return exchange(record((await this.#read('/api/v1/exchange-rates',params)).data),pair);
  }
  createTransfer():never {throw new FinxplorError(409,'FINXPLOR_EXECUTION_BLOCKED');}

  async quote(source: Money, destination: ReceivingCurrency) {
    // Capture the original input before awaiting I/O.
    const amount = {...source};
    const reply = await this.#read(transfers + '/quote', undefined, quoteBody(amount, destination));
    const quote=readQuote(record(reply.data), amount, destination);
    if(this.#saveQuote)return {...quote,...await this.#saveQuote(quote),providerQuoteId:null};
    return quote;
  }

  async #catalogue(filters: {country?: string; currency?: ReceivingCurrency}) {
    const params = new URLSearchParams();
    if (filters.country !== undefined) params.set('country', text(filters.country));
    const selected = filters.currency;
    if (selected !== undefined) params.set('currency', receivingCurrency(selected));
    const reply = await this.#read(transfers + '/payout-routes', params);
    const rows = record(reply.data).payoutRoutes;
    if (!Array.isArray(rows)) throw Error('INVALID_RESPONSE');
    return rows.flatMap(value => {
      const row = record(value);
      const code = text(row.currency);
      if (!isReceivingCurrency(code) || (selected !== undefined && code !== selected)) return [];
      const methods = Object.entries(record(row.payoutTypes)).map(([deliveryMethod, options]) => {
        if (!Array.isArray(options)) throw Error('INVALID_RESPONSE');
        const entries = [];
        for (const item of options) {
          const label = typeof item === 'string' ? item : item?.bankName;
          if (typeof label !== 'string' || !label.trim()) continue;
          const branch = typeof item?.branchName === 'string' ? item.branchName.trim() : '';
          const identity = [row.country,code,deliveryMethod,label,branch,item?.branchCode ?? null,item?.id ?? null];
          const optionId = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
          entries.push({optionId,label:text(label),branch});
        }
        return {deliveryMethod, entries, unmappedOptions:options.length - entries.length};
      });
      return [{country:text(row.country), currency:code, methods}];
    });
  }

  async payoutRoutes(filters: {country?: string; currency?: ReceivingCurrency} = {}) {
    return (await this.#catalogue(filters)).map(row => ({...row,methods:row.methods.map(m => ({
      deliveryMethod:m.deliveryMethod,labels:m.entries.map(entry => entry.label),unmappedOptions:m.unmappedOptions
    }))}));
  }

  async transferOptions() {
    const countries = {BDT:'BANGLADESH',PKR:'PAKISTAN',INR:'INDIA'} as const;
    const options=(await this.#catalogue({})).flatMap(row => {
      const currency = row.currency;
      if (currency === 'PHP' || row.country.trim().toUpperCase() !== countries[currency]) return [];
      return row.methods.flatMap(({deliveryMethod,entries}) => {
        const enabled = currency === 'BDT' ? deliveryMethod === 'COTC' :
          deliveryMethod === 'BankAccount' || (currency === 'INR' && deliveryMethod === 'UPI');
        return enabled ? entries.map(entry => ({currency,deliveryMethod,...entry})) : [];
      });
    });
    if(new Set(options.map(o=>o.optionId)).size!==options.length)throw Error('AMBIGUOUS_CATALOGUE');
    return options;
  }

  async merchantCatalogue(){
    const rights=await this.currencies();
    const listed=await this.transferOptions();
    const options=listed.filter(option=>eligibleDestination(rights,option.currency));
    const estimateOptions=listed.filter(option=>rights.eligiblePairs.includes('USD/'+option.currency)&&!eligibleDestination(rights,option.currency));
    return {options,estimateOptions};
  }

  async merchantTransferOptions(){
    return (await this.merchantCatalogue()).options;
  }

  async status(id: string) {
    const expected = transactionId(id);
    const reply = await this.#read(transfers + '/' + expected);
    const row = record(record(reply.data).transaction);
    if (row.transactionId !== expected) throw Error('TRANSFER_MISMATCH');
    const providerStatus=text(row.status);
    if(!/^[A-Za-z][A-Za-z _-]{0,63}$/.test(providerStatus))throw Error('INVALID_PROVIDER_STATUS');
    if(row.createdAt!==undefined)timestamp(row.createdAt);
    return {transactionId:expected, providerStatus};
  }

  async list(filters: TransferFilters = {}) {
    const params = new URLSearchParams();
    for (const key of ['page','limit'] as const) {
      if (filters[key] !== undefined) params.set(key, String(pageNumber(filters[key], 1)));
    }
    for (const key of ['status','startDate','endDate','currencyPair'] as const) {
      if (filters[key] !== undefined) params.set(key, text(filters[key]));
    }
    if((filters.limit??50)>100 || (filters.page??1)>100000)throw Error('INVALID_PAGINATION');
    if(filters.currencyPair!==undefined)pairCode(filters.currencyPair);
    for(const date of [filters.startDate,filters.endDate])if(date!==undefined)timestamp(date.length===10?date+'T00:00:00Z':date);
    if(filters.startDate&&filters.endDate&&Date.parse(filters.startDate)>Date.parse(filters.endDate))throw Error('INVALID_DATE_RANGE');
    const reply = await this.#read(transfers, params);
    const p = record(reply.pagination);
    if (!Array.isArray(reply.data) || typeof p.hasNextPage !== 'boolean' || typeof p.hasPrevPage !== 'boolean')
      throw Error('INVALID_RESPONSE');
    const pagination = {page:pageNumber(p.page,1), limit:pageNumber(p.limit,1), total:pageNumber(p.total,0),
      totalPages:pageNumber(p.totalPages,0), hasNextPage:p.hasNextPage, hasPrevPage:p.hasPrevPage};
    if (pagination.page !== (filters.page ?? 1) || pagination.limit>100 ||
        (filters.limit!==undefined&&filters.limit!==pagination.limit) || reply.data.length > pagination.limit ||
        (pagination.total>0&&pagination.totalPages!==Math.ceil(pagination.total/pagination.limit)) ||
        (pagination.total===0&&pagination.totalPages>1) || pagination.page>Math.max(1,pagination.totalPages) ||
        pagination.hasNextPage!==(pagination.page<pagination.totalPages) || pagination.hasPrevPage!==(pagination.page>1) ||
        reply.data.length!==Math.min(pagination.limit,Math.max(0,pagination.total-(pagination.page-1)*pagination.limit)))
      throw Error('INVALID_PAGINATION');
    // The list example documents no row schema. Expose observed identifiers/statuses only.
    const rows = reply.data.map(value => {
      const row = record(value);
      const status=row.status===undefined?null:text(row.status);
      if(status!==null&&!/^[A-Za-z][A-Za-z _-]{0,63}$/.test(status))throw Error('INVALID_PROVIDER_STATUS');
      return {transactionId:row.transactionId === undefined ? null : transactionId(row.transactionId),providerStatus:status};
    });
    return {rows, pagination};
  }
}
