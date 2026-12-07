import test from 'node:test';
import assert from 'node:assert/strict';
import {FinxplorReads, FinxplorError, decodeCreateResponse} from './client.mts';
import {prepareCreateRequest, parseWire, quoteBody} from './transfers.mts';
import {submissionReadiness} from './preflight.mts';
import type {CreateInput, Money, ReceivingCurrency} from './transfers.mts';

const usd = (amountMinor: string): Money => ({currency:'USD', amountMinor});
const input: CreateInput = {
  source:usd('50000'), destination:'INR', deliveryMethod:'BankAccount', remittancePurpose:'Education',
  idempotencyKey:'offline-reservation-1',
  sender:{firstName:'Test',lastName:'Sender',email:'sender@example.invalid',phone:'0000001',phoneCode:'+999',
    dateOfBirth:'2000-01-01',address:'Fixture address',city:'Fixture city',state:'Fixture state',postcode:'00000',
    country:'United Arab Emirates',countryCodeIso2:'AE',countryCodeIso3:'ARE',idType:'fixture',idNumber:'test-id',
    idIssueDate:'2025-01-01',idExpiryDate:'2030-01-01'},
  beneficiary:{firstName:'Test',lastName:'Recipient',phone:'0000002',phoneCode:'+999',accountNumber:'00001234',
    bankName:'Fixture bank',address:'Fixture street',city:'Fixture city',country:'India',countryCodeIso2:'IN',countryCodeIso3:'IND'}
};
const ok = (data: unknown) => Response.json({success:true, data});

test('fixture preparation binds sender, recipient, method, option and destination without authorizing an indicative price',async()=>{
  const draft={id:'test-1',source:input.source,receive:{currency:'INR'},optionId:'test-option',deliveryMethod:'BankAccount',
    institution:input.beneficiary.bankName,senderFixture:'TEST-SENDER',recipientFixture:'TEST-RECIPIENT',review:'REVIEWED'};
  const row={senderRef:draft.senderFixture,recipientRef:draft.recipientFixture,optionId:draft.optionId,currency:'INR',
    deliveryMethod:'BankAccount',sender:input.sender,beneficiary:input.beneficiary,remittancePurpose:input.remittancePurpose};
  const bundle={environment:'sandbox',synthetic:true,cases:[row]};
  const ready=await submissionReadiness(draft,async()=>bundle);
  assert.deepEqual(ready,{id:draft.id,environment:'sandbox',submittable:false,blockers:['FIRM_PRICING_REQUIRED']});
  for(const invalid of [{...bundle,synthetic:false},{...bundle,environment:'production'},
    {...bundle,cases:[{...row,beneficiary:{...input.beneficiary,countryCodeIso2:'PK'}}]}]){
    assert.ok((await submissionReadiness(draft,async()=>invalid)).blockers.includes('INVALID_SANDBOX_FIXTURE'));
  }
  for(const cases of [[],[row,row],[{...row,optionId:'other'}],[{...row,recipientRef:'TEST-OTHER'}]]){
    assert.ok((await submissionReadiness(draft,async()=>({...bundle,cases}))).blockers.includes('MATCHING_FIXTURE_REQUIRED'));
  }
  assert.ok((await submissionReadiness(draft,async()=>null)).blockers.includes('SANDBOX_FIXTURE_FILE_REQUIRED'));
  const missing=await submissionReadiness({...draft,review:'DECLINED',recipientFixture:null},async()=>assert.fail('unexpected file access'));
  assert.deepEqual(missing.blockers,['DRAFT_DECLINED','FIXTURE_REFERENCES_REQUIRED','FIRM_PRICING_REQUIRED']);
});
type Call = {url: URL; init: RequestInit};
let fixtureId = 0;
function fixture(reply: (call: Call) => Response | Promise<Response>, key = 'test-key-' + ++fixtureId) {
  const calls: Call[] = [];
  const client = new FinxplorReads(key, async (url, init = {}) => {
    const call = {url:new URL(String(url)), init};
    assert.equal(call.url.origin, 'https://sandbox.finxplorconnect.com');
    calls.push(call);
    return reply(call);
  });
  return {client, calls};
}

test('quote uses JSON numbers without rounding and reports Mobile Wallet as an indicative method', async () => {
  const {client, calls} = fixture(() => new Response('{"success":true,"data":{"currencyPair":"USD/PHP",' +
    '"sourceAmount":90071992547409.93,"sourceCurrency":"USD","destinationCurrency":"PHP","quotes":[' +
    '{"deliveryMethod":"Mobile Wallet","exchangeRate":6.123456789012345678e1,"destinationAmount":5515519542643067.40}]}}'));
  const result = await client.quote(usd('9007199254740993'), 'PHP');
  assert.equal(result.kind, 'indicative');
  assert.deepEqual(result.methods, [{deliveryMethod:'Mobile Wallet',receive:{currency:'PHP',amountMinor:'551551954264306740'},
    exchangeRate:'6.123456789012345678e1'}]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.pathname, '/api/v1/transfers/quote');
  assert.equal(calls[0].init.method, 'POST');
  assert.match(String(calls[0].init.body), /"amount":90071992547409\.93/);
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(calls[0].init.credentials, 'omit');
  const headers = new Headers(calls[0].init.headers);
  assert.match(headers.get('x-api-key')!, /^test-key-/);
  assert.equal(headers.get('Content-Type'), 'application/json');
  assert.equal(result.methods[0].receive.currency, 'PHP');
  assert.equal('totalDebit' in result, false);
});

test('quote verifies the source, destination and amount echoed by the provider', async () => {
  const data = {currencyPair:'USD/BDT',sourceAmount:1,sourceCurrency:'USD',destinationCurrency:'BDT',
    quotes:[{deliveryMethod:'Mobile Wallet',exchangeRate:100,destinationAmount:100}]};
  assert.equal((await fixture(() => ok(data)).client.quote(usd('100'),'BDT')).methods.length, 1);
  const half={deliveryMethod:'COTC',exchangeRate:119.505,destinationAmount:119.51};
  assert.equal((await fixture(()=>ok({...data,quotes:[half]})).client.quote(usd('100'),'BDT')).methods[0].receive.amountMinor,'11951');
  await assert.rejects(fixture(()=>ok({...data,quotes:[{...half,destinationAmount:119.50}]})).client.quote(usd('100'),'BDT'),/QUOTE_AMOUNT_MISMATCH/);
  for (const change of [{sourceAmount:2},{sourceCurrency:'AED'},{currencyPair:'USD/PHP'},{destinationCurrency:'PHP'},
    {quotes:[{deliveryMethod:'Mobile Wallet',exchangeRate:0,destinationAmount:1}]},
    {quotes:[{deliveryMethod:'Mobile Wallet',exchangeRate:100,destinationAmount:1.001}]}]) {
    await assert.rejects(fixture(() => ok({...data,...change})).client.quote(usd('100'),'BDT'));
  }
  for (const invalid of ['0','1.3','-1','01','9223372036854775808']) assert.throws(() => quoteBody(usd(invalid),'PHP'));
});

test('route discovery preserves provider delivery labels and does not guess unnamed wallet operators', async () => {
  const {client,calls} = fixture(() => ok({payoutRoutes:[{country:'Philippines',currency:'PHP',
    payoutTypes:{'Mobile Wallet':['Fixture wallet',{undocumented:'fixture-only'}],BankAccount:[]}}]}));
  assert.deepEqual(await client.payoutRoutes({country:'Philippines',currency:'PHP'}), [{country:'Philippines',currency:'PHP',
    methods:[{deliveryMethod:'Mobile Wallet',labels:['Fixture wallet'],unmappedOptions:1},
      {deliveryMethod:'BankAccount',labels:[],unmappedOptions:0}]}]);
  assert.equal(calls[0].url.pathname,'/api/v1/transfers/payout-routes');
  assert.equal(calls[0].url.searchParams.get('country'),'Philippines');
  assert.equal(calls[0].url.searchParams.get('currency'),'PHP');
  assert.equal(calls[0].init.method,'GET');
});

test('BDT catalogue labels retain their returned method and omit branch data', async () => {
  const {client} = fixture(() => ok({payoutRoutes:[{country:'BANGLADESH',currency:'BDT',
    payoutTypes:{COTC:[{id:'fixture',bankName:'Fixture institution',branchName:'private-fixture',branchCode:'123'},
      {id:'unlabelled'},null]}}]}));
  assert.deepEqual(await client.payoutRoutes({country:'BANGLADESH',currency:'BDT'}), [{country:'BANGLADESH',currency:'BDT',
    methods:[{deliveryMethod:'COTC',labels:['Fixture institution'],unmappedOptions:2}]}]);
});

test('duplicate provider options cannot become agent choices',async()=>{
  const option={id:'test',bankName:'Fixture institution'};
  const {client}=fixture(()=>ok({payoutRoutes:[{currency:'BDT',country:'Bangladesh',payoutTypes:{COTC:[option,option]}}]}));
  await assert.rejects(client.transferOptions(),/AMBIGUOUS_CATALOGUE/);
});

test('transfer catalogue exposes only the four requested currencies and honors the currency filter locally', async () => {
  const codes = ['EUR','BDT','PHP','PKR','INR','USD'];
  const {client} = fixture(() => ok({payoutRoutes:codes.map(currency =>
    ({country:'Fixture',currency,payoutTypes:{BankAccount:[]}}))}));
  assert.deepEqual((await client.payoutRoutes()).map(row => row.currency), ['BDT','PHP','PKR','INR']);
  assert.deepEqual((await client.payoutRoutes({currency:'PKR'})).map(row => row.currency), ['PKR']);
});

test('quotes and offline orders accept the four receiving currencies and keep exact minor units', async () => {
  for (const destination of ['BDT','PHP','PKR','INR'] as const) {
    const currencyPair = 'USD/' + destination;
    const {client,calls} = fixture(() => ok({currencyPair,sourceAmount:1,sourceCurrency:'USD',
      destinationCurrency:destination,quotes:[{deliveryMethod:'BankAccount',destinationAmount:10.01,exchangeRate:10.01}]}));
    const result = await client.quote(usd('100'),destination);
    assert.deepEqual(result.methods[0].receive, {currency:destination,amountMinor:'1001'});
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), {currencyPair,amount:1});
    assert.equal(JSON.parse(prepareCreateRequest({...input,destination}).body).currencyPair, currencyPair);
  }
});

test('unsupported receiving currencies are rejected before a request can be made or an order prepared', async () => {
  const {client,calls} = fixture(() => assert.fail('unexpected provider call'));
  for (const invalid of ['USD','AED','EUR','GBP','pkr','']) {
    const destination = invalid as ReceivingCurrency;
    await assert.rejects(client.payoutRoutes({currency:destination}), /UNSUPPORTED_RECEIVING_CURRENCY/);
    await assert.rejects(client.quote({currency:'INR',amountMinor:'100'},destination), /UNSUPPORTED_RECEIVING_CURRENCY/);
    assert.throws(() => prepareCreateRequest({...input,destination}), /UNSUPPORTED_RECEIVING_CURRENCY|INVALID_CURRENCY_PAIR/);
  }
  assert.equal(calls.length,0);
});

test('status binds the requested ID and limits output even when the provider says Completed', async () => {
  const {client,calls} = fixture(() => ok({transaction:{transactionId:'TXN-fixture',status:'Completed',
    quote:{},beneficiary:{accountNumber:'private-fixture'},sender:{name:'private-fixture'}}}));
  assert.deepEqual(await client.status('TXN-fixture'), {transactionId:'TXN-fixture',providerStatus:'Completed'});
  for (const id of ['../bad','payout-routes','/','https://example.invalid','%2e%2e']) await assert.rejects(client.status(id));
  assert.equal(calls.length,1);
  assert.equal(calls[0].url.pathname,'/api/v1/transfers/TXN-fixture');
  await assert.rejects(client.status('TXN-other'),/TRANSFER_MISMATCH/);
});

test('list sends the documented filters and bounds its redacted response to one page', async () => {
  const pagination = {page:2,limit:2,total:3,totalPages:2,hasNextPage:false,hasPrevPage:true};
  const {client,calls} = fixture(() => Response.json({success:true,pagination,data:[{transactionId:'TXN-a',status:'Processing',
    idempotencyKey:'irrelevant',beneficiary:{name:'private-fixture'}}]}));
  const result = await client.list({page:2,limit:2,status:'Processing',startDate:'2026-01-01',endDate:'2026-02-01',currencyPair:'USD/PHP'});
  assert.deepEqual(result,{rows:[{transactionId:'TXN-a',providerStatus:'Processing'}],pagination});
  assert.deepEqual(Object.fromEntries(calls[0].url.searchParams),{page:'2',limit:'2',status:'Processing',
    startDate:'2026-01-01',endDate:'2026-02-01',currencyPair:'USD/PHP'});
  assert.equal(calls[0].init.method,'GET');
  await assert.rejects(client.list({page:1}),/INVALID_PAGINATION/);
});

test('offline create maps all documented parties and the stable idempotency key; no extra or private fields leak in', () => {
  const built = prepareCreateRequest({...input, beneficiary:{...input.beneficiary,email:'r@example.invalid',branchCode:'0002',
    state:'Fixture state',postcode:'00000',undocumented:'must-never-appear'} as CreateInput['beneficiary']});
  assert.equal(built.path,'/api/v1/transfers');
  assert.equal(built.method,'POST');
  assert.equal(built.contentType,'application/json');
  assert.doesNotMatch(built.body,/must-never-appear/);
  const body = JSON.parse(built.body);
  assert.equal(body.amount,500);
  assert.deepEqual(body.sender,input.sender);
  assert.deepEqual(body.beneficiary,{...input.beneficiary,email:'r@example.invalid',branchCode:'0002',
    state:'Fixture state',postcode:'00000'});
  assert.equal(body.idempotencyKey,input.idempotencyKey);
  assert.deepEqual(prepareCreateRequest(input),prepareCreateRequest(input));
  assert.throws(() => prepareCreateRequest({...input,sender:{...input.sender,idIssueDate:'2025-02-30'}}));
  assert.throws(() => prepareCreateRequest({...input,beneficiary:{...input.beneficiary,accountNumber:''}}));
});

test('successful creation returns observed costs only and rejects conflicting IDs, currencies and totals', async () => {
  const quote = {currencyPair:'USD/INR',exchangeRate:83.25,sourceAmount:500,destinationAmount:41625,transactionFee:5,totalClientPays:505};
  const decode = (resourceId: string, overrides: object) => decodeCreateResponse(Response.json({success:true,resourceId,
    data:{transactionId:'TXN-a',status:'Processing',quote:{...quote,...overrides},wallet:{previousBalance:1000,currentBalance:495},
      sender:{name:'private-fixture'}}}),input);
  assert.deepEqual(await decode('TXN-a',{}), {transactionId:'TXN-a',resourceId:'TXN-a',providerStatus:'Processing',principal:usd('50000'),
    previous:usd('100000'),current:usd('49500'),mismatches:[],fee:usd('500'),totalDebit:usd('50500'),receive:{currency:'INR',amountMinor:'4162500'},exchangeRate:'83.25'});
  for (const change of [{sourceAmount:501},{totalClientPays:503}])assert.ok((await decode('TXN-a',change)).mismatches.length);
  for (const change of [{currencyPair:'USD/PHP'},{transactionFee:-1}])
    await assert.rejects(decode('TXN-a',change));
  await assert.rejects(decode('TXN-b',{}),/TRANSFER_MISMATCH/);
});

test('provider errors including duplicate key and throttling are redacted and never retried', async () => {
  for (const [status,code] of [[401,'AUTH_001'],[400,'VAL_001'],[400,'BUS_001'],[400,'BUS_002'],[409,'BUS_011'],[500,'SYS_001'],[429,'HTTP_ERROR']] as const) {
    const {client,calls} = fixture(() => Response.json({success:false,error:{code,message:'private-fixture'}},{status}));
    await assert.rejects(client.status('TXN-a'), err => err instanceof FinxplorError && err.code === code &&
      err.status === status && !err.message.includes('private-fixture'));
    assert.equal(calls.length,1);
  }
  await assert.rejects(decodeCreateResponse(Response.json({code:'BUS_011'},{status:409}),input),/BUS_011/);
  const unexpected = fixture(() => Response.json({code:'SYS_001: private-fixture'},{status:500}));
  await assert.rejects(unexpected.client.status('TXN-a'),err =>
    err instanceof FinxplorError && err.code === 'HTTP_ERROR' && err.status === 500 && err.message === 'HTTP_ERROR');
  const broken = fixture(() => {throw Error('private-fixture');});
  await assert.rejects(broken.client.list(),/TRANSPORT_ERROR/);
  assert.equal(broken.calls.length,1);
});

test('a website 404 is reported distinctly and its HTML is never exposed or retried', async () => {
  const {client,calls} = fixture(() => new Response('<html>private-fixture</html>',
    {status:404,headers:{'Content-Type':'text/html; charset=utf-8'}}));
  await assert.rejects(client.payoutRoutes(), err =>
    err instanceof FinxplorError && err.status === 404 && err.message === 'HTML_NOT_FOUND');
  assert.equal(calls.length,1);
});

test('the ten-per-minute read limit is shared by clients using the same API key', async () => {
  const first = fixture(() => ok({payoutRoutes:[]}), 'fixture-shared-rate');
  const second = fixture(() => ok({payoutRoutes:[]}), 'fixture-shared-rate');
  await Promise.all(Array.from({length:10},(_,i)=>(i%2 ? first : second).client.payoutRoutes()));
  await assert.rejects(first.client.payoutRoutes(),/LOCAL_RATE_LIMIT/);
  assert.equal(first.calls.length+second.calls.length,10);
});

test('invalid credentials, oversized replies and malformed JSON produce field-safe errors', async () => {
  assert.throws(() => new FinxplorReads('bad\nkey'));
  const large = fixture(() => new Response('secret fixture',{headers:{'Content-Length':'1500000'}}));
  await assert.rejects(large.client.list(),/INVALID_RESPONSE/);
  assert.throws(() => parseWire('private malformed upstream response'),/INVALID_RESPONSE_JSON/);
});
