import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FinxplorReads} from './client.mts';
import {eligibleDestination,exchange} from './discovery.mts';
import {parseWire,record,scaledDecimal} from './transfers.mts';
import {readSettings} from './settings.mts';
import {readJob} from './monitor.mjs';

let key=0;
function fixture(path:string,data:unknown){
  return new FinxplorReads('synthetic-'+(++key),async(url,options)=>{
    assert.equal(String(url),'https://sandbox.finxplorconnect.com/api/v1/'+path);
    assert.equal(options?.method,'GET');assert.equal(options?.redirect,'error');
    assert.ok(new Headers(options?.headers).has('x-api-key'));
    return Response.json({success:true,data});
  });
}
const balances={balance:1500,availableBalance:1450,currency:'USD',status:'active',holds:[],
  limits:{daily:10000,monthly:50000,perTransaction:5000},rateLimits:{transfers:{current:{minute:2,hour:15,day:45}}}};
const rate={currencyPair:'USD/INR',exchangeRate:83.25,masterRate:{buy:83.1,sell:83.3},margin:-0.05,
  effectiveFrom:'2025-11-14T00:00:00Z',validUntil:'2025-11-14T23:59:59Z'};
const cat={currencies:['USD','INR','NGN'],currencyPairs:['USD/USD','USD/INR','USD/NGN'],
  groupedPairs:{USD:['USD','INR','NGN']},permittedCurrencies:['USD','INR'],permittedCountries:['India']};
test('currency discovery intersects catalogues, pairs and explicit merchant permissions',async()=>{
  const result=await fixture('currencies',cat).currencies();assert.deepEqual(result.eligiblePairs,['USD/INR']);
  assert.ok(eligibleDestination(result,'INR'));assert.ok(!eligibleDestination({...result,permittedCountries:['United Arab Emirates']},'INR'));
  for(const change of [{groupedPairs:[]},{currencyPairs:['USD?INR']},{currencies:['INR','INR']},{permittedCurrencies:null}]){
    await assert.rejects(fixture('currencies',{...cat,...change}).currencies());
  }
});
test('wallet reads retain signed observations, limits and transfer counters without unrelated product data',async()=>{
  const result=await fixture('wallet/balance',{wallet:{...balances,availableBalance:-0.01,extra:'redacted'}}).wallet();
  assert.deepEqual(result.available,{currency:'USD',amountMinor:'-1'});
  assert.equal(result.limits.daily.amountMinor,'1000000');assert.deepEqual(result.current,{minute:'2',hour:'15',day:'45'});
  assert.ok(!JSON.stringify(result).includes('redacted'));
  for(const change of [{balance:'1500'},{availableBalance:0.001},{currency:'JPY'},{rateLimits:{}},{holds:null}])
    await assert.rejects(fixture('wallet/balance',{wallet:{...balances,...change}}).wallet());
});
test('FX rates validate exact decimals, effective dates and expiry without implying a lock',async()=>{
  const result=await fixture('exchange-rates?currencyPair=USD%2FINR',{rate}).exchangeRate('USD/INR');
  assert.equal(result.validity,'EXPIRED');assert.equal(result.margin,'-0.05');
  const parse=(change:object,at:string)=>exchange(record(parseWire(JSON.stringify({rate:{...rate,...change}}))),'USD/INR',Date.parse(at));
  assert.equal(parse({},'2025-11-14T00:00:00Z').validity,'CURRENT');
  assert.equal(parse({},'2025-11-13T00:00:00Z').validity,'FUTURE');
  assert.equal(parse({validUntil:null},'2025-11-14T01:00:00Z').validity,'EXPIRY_UNKNOWN');
  for(const c of [{exchangeRate:0},{exchangeRate:'83.25'},{currencyPair:'AED/INR'},{effectiveFrom:'2025-02-31T00:00:00Z'}])
    assert.throws(()=>parse(c,'2025-11-14T01:00:00Z'));
  for(const [fx,minor] of [['83.7942','4189710'],['83.25','4162500']])assert.equal(scaledDecimal(fx,4)*500n/100n,BigInt(minor));
});
test('external create cannot reach transport regardless of flags, fake pricing or authorization',()=>{
  let calls=0;
  const api=new FinxplorReads('test-no-execution',async()=>{calls++;throw Error('UNEXPECTED_CALL');});
  const env={NPAY_ENV:'local',FINXPLOR_SANDBOX_API_KEY:'fixture'};
  for(const changes of [{FINXPLOR_ENV:'production'},{FINXPLOR_EXECUTION_ENABLED:'true'},{FINXPLOR_BASE_URL:'https://example.invalid'},
    {FINXPLOR_BASE_URL:'https://sandbox.finxplorconnect.com@evil.invalid'}, {FINXPLOR_PRODUCTION_ENABLED:'true'},{FINXPLOR_TIMEOUT_MS:'0'}]){
    assert.throws(()=>readSettings({...env,...changes}),/CONFIGURATION_REQUIRED/);
  }
  for(const value of ['execution','bindingPrice','maxDebit','approvedRoute','beneficiary','operator','entitlement','production']){
    assert.throws(()=>Reflect.apply(api.createTransfer,api,[{[value]:true}]),/EXECUTION_BLOCKED/);
  }
  assert.equal(calls,0);
});
test('list rejects contradictory pagination and stops on repeated, changing or unidentifiable scans',async()=>{
  const p={page:1,limit:50,total:150,totalPages:3,hasNextPage:true,hasPrevPage:false};
  const c=new FinxplorReads('pagination-fixture',async()=>Response.json({success:true,data:[],pagination:p}));
  await assert.rejects(c.list(),/INVALID_PAGINATION/);
  const job={kind:'history',checkpoint:{},polls:0};
  const call=(ids:(string|null)[],checkpoint:object,total=100)=>readJob({list:async()=>({
    pagination:{...p,total},rows:ids.map(transactionId=>({transactionId}))})},{...job,checkpoint});
  const first=await call(['A'],{});
  await assert.rejects(call(['A'],first.checkpoint),/DUPLICATE_LIST_REFERENCE/);
  await assert.rejects(call(['B'],first.checkpoint,101),/SCAN_TOTAL_CHANGED/);
  await assert.rejects(call([null],{}),/UNIDENTIFIABLE_LIST_PAGE/);
  await assert.rejects(call(['C'],{},501),/SCAN_BOUND/);
});
test('status polling never posts on Completed, an unknown value, or a contradictory observation',async()=>{
  const check=(status:string,checkpoint:object={})=>readJob({status:async()=>({transactionId:'T1',providerStatus:status})},
    {kind:'status',subject:'T1',checkpoint,polls:0});
  assert.equal((await check('Processing')).pause,false);
  assert.equal((await check('Completed')).code,'COMPLETION_REQUIRES_EVIDENCE');
  assert.equal((await check('Novel')).code,'UNKNOWN_PROVIDER_STATUS');
  assert.equal((await check('Processing',{lastStatus:'Completed'})).code,'CONTRADICTORY_STATUS');
});
test('a removed route or unverified destination raises a monitoring alert',async()=>{
  const sandbox=await fixture('currencies',cat).currencies();
  const routes=[{optionId:'fixture',currency:'INR'}];
  const read=(permittedCountries:string[],options:typeof routes,checkpoint:object)=>readJob({
    currencies:async()=>({...sandbox,permittedCountries}),transferOptions:async()=>options
  },{kind:'routes',checkpoint,polls:0});
  const first=await read(['India'],routes,{});
  assert.equal(first.code,'OBSERVED');
  assert.equal((await read(['India'],[],first.checkpoint)).code,'ROUTE_REMOVED');
  assert.equal((await read(['United Arab Emirates'],routes,{})).code,'DESTINATION_PERMISSION_UNVERIFIED');
});
