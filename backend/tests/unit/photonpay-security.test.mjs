import assert from 'node:assert/strict';
import test from 'node:test';
import {constants,createHash,createPublicKey,generateKeyPairSync,publicDecrypt,randomBytes,verify} from 'node:crypto';
import {platformVerificationKey,productionPlatformPin,activePlatformApproval} from '../../packages/provider-photonpay/platform-key.mjs';
import {providerSettings} from '../../packages/provider-photonpay/settings.mjs';
import {signature} from '../../packages/provider-photonpay/protocol.mjs';
import {PhotonPayClient} from '../../packages/provider-photonpay/client.mjs';
import {verifyExistingOrder,walletDigest} from '../../packages/provider-photonpay/reconciliation.mjs';
import {canonical} from '../../packages/security/index.mjs';
import {localRequestLimit} from '../../packages/security/request-limit.mjs';

const platform='MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQD18puqy38bh6bAdauzEMz5sFSvCKT1e/obbloXXmYys+dqJQ3O7qS2bNYWsnN34LX+QB+krf7lcwNzOkcyQtJLPYXEpeLR1AQzWhOkvgsfoH6lxPlPHsiHKZ2Mxttb/Nl2x805qHmh4SOT8tNQ0McSxIJhrxq8XwvfzBRSW5Gy8QIDAQAB';
const fixture=generateKeyPairSync('rsa',{modulusLength:2048});
const scope={environment:'production',memberId:'101',enabled:'true'};
const approval={memberId:'101',fingerprint:productionPlatformPin,reference:'unit-test-only',expiresAt:'2030-01-01T00:00:00Z'};
const clock=Date.UTC(2026,0,1);
test('dashboard PEM and Base64 normalize identically; activation requires pin, explicit opt-in and current member-specific approval',()=>{
  const pem=createPublicKey({key:Buffer.from(platform,'base64'),format:'der',type:'spki'}).export({format:'pem',type:'spki'});
  for(const value of [pem,pem.replaceAll('\n','\\n'),platform]){
    assert.equal(platformVerificationKey(value,scope).key,undefined);
    for(const approvals of [[{...approval,memberId:'102'}],[{...approval,fingerprint:'0'.repeat(64)}],[{...approval,expiresAt:'2000-01-01'}]]){
      assert.equal(activePlatformApproval(approvals,scope.memberId,scope.enabled,clock),undefined);
    }
    assert.equal(activePlatformApproval([approval],scope.memberId,'false',clock),undefined);
    assert.equal(activePlatformApproval([approval],scope.memberId,scope.enabled,clock),approval);
    assert.equal(platformVerificationKey(value,scope).bits,1024);
  }
  for(const other of [fixture.publicKey.export({format:'pem',type:'spki'}),platform+'AAAA', 'private/key.pem']){
    assert.throws(()=>platformVerificationKey(other,scope));
  }
  assert.throws(()=>platformVerificationKey(platform,{environment:'sandbox'}));
});
test('both environments and the signing primitive refuse a weak merchant key',()=>{
  const weak=generateKeyPairSync('rsa',{modulusLength:1024}).privateKey;
  for(const env of ['production','sandbox'])assert.equal(providerSettings({PHOTONPAY_ENV:env,
    PHOTONPAY_RSA_PRIVATE_KEY:weak.export({format:'pem',type:'pkcs8'})},'.').config.privateKey,undefined);
  assert.throws(()=>signature(Buffer.from('fixture'),weak),{code:'MERCHANT_SIGNING_KEY_REQUIRED'});
});

test("Npay signs the same digest and padding as PhotonPay's published request example", () => {
  // Public known-answer data from https://www.photonpay.com/helps/article/ano2003400014134521856
  const body = Buffer.from('{"requestId": "1001"}', 'utf8');
  const publicSpki = 'MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC9uxckN5T6syel5AKAj1xFTGGY' +
    '9TNeZryIJvo4y3va+AuBG5+0dZdDa/I6cZoKmrg3SXMq51yy9lElyFJDw5KFI5ex' +
    'dKYEugqd6nFphZ3Vth78Ir5rLbh1yCNlR0MHY7XiNI2WoV7g+RxRQXA31oqsCwup' +
    '4NaChq5Wvr+Rc42OpQIDAQAB';
  const publishedSignature = Buffer.from(
    'nDDsSzQvv3+ZCYRollFshmsuhJ7ppw6ygbGyJgTJhSKxZXPLBfN64o1wt8qdql4p8YNijKBq9iYhPyt' +
    'helVZw4Qad2ntsm8Ix9XJPSBvHXnI0NrV7nZMpLEgmIjHcGH54epZXFwDTf1rbiQpCC8eSeH/1ZFvnJ' +
    'v21lFX44sUtGE=', 'base64');
  const publishedKey = createPublicKey({key: Buffer.from(publicSpki, 'base64'), type: 'spki', format: 'der'});
  assert.equal(createHash('md5').update(body).digest('hex'), '83484ad4731c9da773143fc24070f82f');
  assert.equal(verify('RSA-MD5', body, publishedKey, publishedSignature), true);
  assert.equal(verify('RSA-MD5', Buffer.from('{"requestId":"1001"}'), publishedKey, publishedSignature), false);
  const padding = constants.RSA_PKCS1_PADDING;
  const npaySignature = Buffer.from(signature(body, fixture.privateKey), 'base64');
  assert.equal(npaySignature.length, 256);
  assert.deepEqual(publicDecrypt({key: fixture.publicKey, padding}, npaySignature),
    publicDecrypt({key: publishedKey, padding}, publishedSignature));
});

const policy={name:'PHP_GCASH',receive:'PHP',fundingCurrency:'USD',country:'PH',feeBorneType:'OUR',
  paymentPurpose:'other_payout',usePobo:'N',clearingNetworkName:'fixture-network'};
const config={environment:'production',memberId:'101',appId:'fixture',appSecret:'fixture-test',privateKey:fixture.privateKey,routes:{PHP_GCASH:policy}};
const settings={config:{...config,termsDigest:'a'.repeat(64)},report:{termsFilePresent:true,balanceCredentialsConfigured:true}};
const secret=randomBytes(32);
const intent={member_id:'101',request_no:'npay-fixture',order_no:'provider-fixture',contact_id:'123',route:policy.name,
  funding_currency:'USD',receive_currency:'PHP',funding_minor:'100',receive_minor:'6200',fee_minor:'1',
  wallet_digest:walletDigest(secret,'101','npay-fixture','fixture-wallet'),
  policy_digest:createHash('sha256').update(canonical([policy,settings.config.termsDigest])).digest('hex')};
const order={memberId:'101',requestNo:'npay-fixture',payoutOrderNo:'provider-fixture',status:'Success',
  contactInfo:{contactId:'123',bankLocation:'PH',digtalWalletAccountId:'fixture-wallet'},payoutAmount:'1.00',payoutCurrency:'USD',
  receivedAmount:'62.00',receivedCurrency:'PHP',feeAmount:'0.01',feeCurrency:'USD',clearingNetworkName:policy.clearingNetworkName,
  feeBorneType:policy.feeBorneType,usePobo:policy.usePobo,paymentPurpose:policy.paymentPurpose};

function clientFor(row, opts={}) {
  return new PhotonPayClient(opts.config??config,{clock:()=>clock,fetchImpl:async (url,init)=>{
    assert.equal(url.origin,'https://x-api.photonpay.com');assert.equal(init.redirect,'error');
    opts.calls?.push(url.pathname);
    if(url.pathname==='/oauth2/token/accessToken')return Response.json({code:'0000',data:{token:'unit-test',expiresIn:String(clock+120000)}});
    const json=data=>Response.json({code:'0000',data});
    if(url.pathname.endsWith('/account/single'))return json({memberId:'101',currency:url.searchParams.get('currency'),realTimeBalance:'2.00',accountType:'FT10001',returnedAt:'2026-01-01 00:00:00'});
    if(url.pathname.endsWith('/wallet/status/query')){
      assert.ok(verify('RSA-MD5',Buffer.from(init.body),fixture.publicKey,Buffer.from(init.headers['X-PD-SIGN'],'base64')));
      if(opts.signatureRejected)return Response.json({code:'1001',msg:'invalid sign'},{status:401});
      return json({memberId:'101',productCode:'PhotonWallet',productAccessStatus:opts.productStatus??'ENABLED'});
    }
    if(url.pathname.endsWith('/account/list'))return Response.json({code:'0000',data:[],total:0});
    if(url.pathname.endsWith('/recipient/front/end'))return json([{...JSON.parse(init.body),requiredFields:[{name:'firstName',validationRule:'required'}]}]);
    assert.equal(url.pathname,'/wallet/openApi/v4/payout/order/list');
    assert.equal(url.searchParams.get('payoutRequestNo'),intent.request_no);
    assert.equal(url.searchParams.get('payoutOrderNo'),intent.order_no);
    assert.equal(init.headers['X-PD-TOKEN'],'unit-test');
    if(opts.timeout)throw new DOMException('Timed out','TimeoutError');
    return Response.json({code:'0000',data:[row],total:opts.total??1});
  }});
}
test('authenticated order status verifies all stored terms independently of webhooks',async()=>{
  const result=await verifyExistingOrder(clientFor(order),settings,intent,secret);
  assert.equal(result.outcome,'VERIFIED');assert.match(result.digest,/^[a-f0-9]{64}$/);
});
for(const [field,value] of Object.entries({memberId:'102',requestNo:'wrong',payoutOrderNo:'wrong',payoutAmount:'1.01',
  receivedAmount:'60',payoutCurrency:'AED',receivedCurrency:'BDT',feeAmount:'0.02',feeCurrency:'PHP',
  contactInfo:{...order.contactInfo,digtalWalletAccountId:'different'},status:'Processing',refundAmount:'1',clearingNetworkName:'wrong'})){
  test('reconciliation stays pending for changed '+field,async()=>{
    assert.equal((await verifyExistingOrder(clientFor({...order,[field]:value}),settings,intent,secret)).outcome,'PENDING');
  });
}
test('ambiguous, timed out and unapproved orders stay pending',async()=>{
  for(const options of [{total:2},{timeout:true}])assert.equal((await verifyExistingOrder(clientFor(order,options),settings,intent,secret)).outcome,'PENDING');
  assert.equal((await verifyExistingOrder(null,{...settings,report:{...settings.report,termsFilePresent:false}},intent,secret)).reason,'ROUTE_APPROVAL_REQUIRED');
  assert.equal((await verifyExistingOrder(null,{...settings,config:{...settings.config,termsDigest:'b'.repeat(64)}},intent,secret)).reason,'POLICY_CHANGED');
});
test('signed readiness inquiry and currencies use allowlisted read paths; payout submissions always fail in production',async()=>{
  const c=clientFor(order);const result=await c.productionReadiness();
  assert.equal(result.signedWalletStatus.value,'ENABLED');assert.deepEqual(result.accountCurrencies.value,{currencies:[]});
  for(let i=0;i<2;i++)await assert.rejects(c.submitReservedPayout({}),{code:'PRODUCTION_DISPATCH_UNAVAILABLE'});
});

function discoveryTransport(environment, fault) {
  const memberId = environment === 'sandbox' ? '202' : '101';
  const localConfig = {...config, environment, memberId, appId: environment + '-app',
    appSecret: environment + '-secret', routes: {}};
  const calls = [];
  const origin = environment === 'sandbox' ? 'https://x-api.sandbox.photontech.cc' : 'https://x-api.photonpay.com';
  const token = environment + '-test-token';
  const client = new PhotonPayClient(localConfig, {clock: () => clock, fetchImpl: async (url, init) => {
    assert.equal(url.origin, origin);
    const req = new Request(url, init);
    const step = url.pathname.split('/').slice(-2).join('/');
    calls.push(step);
    if (step === 'token/accessToken') {
      assert.equal(req.method, 'POST');
      assert.equal(req.headers.get('authorization'), 'basic ' + Buffer.from(localConfig.appId + '/' + localConfig.appSecret).toString('base64'));
      return Response.json({code: '0000', data: {token, expiresIn: String(clock + 120000)}});
    }
    assert.equal(req.headers.get('x-pd-token'), token);
    const reply = (data, extra = {}) => Response.json({code: '0000', data, ...extra});
    if (fault === step) return Response.json({code: 'union-oauth2-self:29509', msg: 'No API permission'}, {status: 401});
    if (step === 'status/query') {
      assert.equal(req.method, 'POST');
      assert.deepEqual(await req.json(), {memberId, productCode: 'PhotonWallet'});
      return reply({memberId, productCode: 'PhotonWallet', productAccessStatus: fault === 'product' ? 'PENDING' : 'ENABLED'});
    }
    assert.equal(req.method, 'GET');
    assert.equal(req.headers.has('x-pd-sign'), false);
    if (step === 'account/single') {
      assert.deepEqual(Object.fromEntries(url.searchParams), {currency: 'USD', accountType: 'FT10001'});
      return reply({memberId, currency: 'USD', accountType: 'FT10001', realTimeBalance: '2.00', returnedAt: '2026-01-01 00:00:00'});
    }
    if (step === 'recipient/list') {
      assert.equal(url.searchParams.get('memberId'), memberId);
      assert.equal(url.searchParams.get('paymentType'), 'PTW');
      assert.equal(url.searchParams.get('status'), environment === 'production' ? 'approved' : null);
      assert.ok(url.searchParams.get('requestNo'));
      return reply([{memberId: fault === 'member' ? '999' : memberId, contactId: '987654321',
        paymentType: 'PTW', bankLocation: 'PH', currency: 'PHP', digitalWalletOperator: fault === 'operator' ? 'other' : 'GCash',
        status: fault === 'status' ? 'rejected' : 'approved', contactName: 'private recipient fixture'}], {total: '1', pageIndex: '1'});
    }
    assert.equal(step, 'exchange/rate');
    assert.equal(url.searchParams.get('currencyPair'), 'USD/PHP');
    return reply({memberId, requestNo: url.searchParams.get('requestNo'), currencyPair: 'USD/PHP',
      rate: '63.123456', ratedAt: '2026-01-01 00:00:00'});
  }});
  return {client, calls};
}

test('GCash discovery uses the sandbox login, account, recipient and indicative FX protocol in production', async () => {
  const sandbox = discoveryTransport('sandbox');
  const historical = await sandbox.client.discoverSandboxWallets();
  const rate = await sandbox.client.indicativeRate('USD', 'PHP');
  const prod = discoveryTransport('production');
  const result = await prod.client.discoverProductionGcash();
  assert.deepEqual(sandbox.calls, ['token/accessToken', 'account/single', 'recipient/list', 'exchange/rate']);
  assert.deepEqual(prod.calls, ['token/accessToken', 'status/query', ...sandbox.calls.slice(1)]);
  assert.equal(result.approvedGcashRecipients, historical.routes.PHP_GCASH.matchingContacts);
  assert.deepEqual(result.indicativeUsdPhp, rate);
  assert.deepEqual(result.balance.available, {currency: 'USD', amountMinor: '200'});
  assert.doesNotMatch(JSON.stringify(result), /987654321|private recipient fixture|test-token/);
  await assert.rejects(prod.client.indicativeRate('USD', 'PHP'), {code: 'PRODUCTION_OPERATION_DISABLED'});
  await assert.rejects(prod.client.submitReservedPayout({}), {code: 'PRODUCTION_DISPATCH_UNAVAILABLE'});
  assert.equal(prod.calls.length, 5);
});

test('production GCash discovery stops on the first failed prerequisite without a retry or FX fallback', async () => {
  for (const [fault, error, last] of [
    ['status/query', 'PROVIDER_API_PERMISSION_DENIED', 'status/query'],
    ['product', 'WALLET_PRODUCT_NOT_ENABLED', 'status/query'],
    ['account/single', 'PROVIDER_API_PERMISSION_DENIED', 'account/single'],
    ['recipient/list', 'PROVIDER_API_PERMISSION_DENIED', 'recipient/list'],
    ['member', 'MEMBER_MISMATCH', 'recipient/list'], ['status', 'RECIPIENT_SCOPE_MISMATCH', 'recipient/list'],
    ['operator', 'NO_APPROVED_GCASH_RECIPIENT', 'recipient/list'],
    ['exchange/rate', 'PROVIDER_API_PERMISSION_DENIED', 'exchange/rate']
  ]) {
    const {client, calls} = discoveryTransport('production', fault);
    await assert.rejects(client.discoverProductionGcash(), {code: error});
    const sequence = ['token/accessToken', 'status/query', 'account/single', 'recipient/list', 'exchange/rate'];
    assert.deepEqual(calls, sequence.slice(0, sequence.indexOf(last) + 1));
  }
});
test('the standalone signed inquiry verifies the exact HTTP entity and makes only one product request', async () => {
  const calls = [];
  const expected = Buffer.from('{"memberId":"101","productCode":"PhotonWallet"}', 'utf8');
  const client = new PhotonPayClient(config, {clock: () => clock, fetchImpl: async (url, init) => {
    calls.push(url.pathname);
    if (url.pathname === '/oauth2/token/accessToken') {
      return Response.json({code: '0000', data: {token: 'fixture-token', expiresIn: String(clock + 60000)}});
    }
    const request = new Request(url, init);
    assert.equal(request.method, 'POST');
    assert.equal(request.headers.get('Content-Type'), 'application/json');
    assert.equal(request.headers.get('X-PD-TOKEN'), 'fixture-token');
    const bytes = Buffer.from(await request.arrayBuffer());
    assert.ok(Buffer.isBuffer(init.body));
    assert.deepEqual(bytes, expected);
    const signed = Buffer.from(request.headers.get('X-PD-SIGN'), 'base64');
    assert.equal(verify('RSA-MD5', bytes, fixture.publicKey, signed), true);
    assert.equal(verify('RSA-MD5', Buffer.concat([bytes, Buffer.from('\n')]), fixture.publicKey, signed), false);
    return Response.json({code: '1001', msg: 'invalid sign'}, {status: 401});
  }});
  await assert.rejects(client.productionWalletStatus(), {code: 'PROVIDER_SIGNATURE_REJECTED', providerCode: '1001'});
  assert.deepEqual(calls, ['/oauth2/token/accessToken', '/member/openApi/v4/wallet/status/query']);
});
test('payout readiness stops at a disabled wallet or a rejected merchant signature',async()=>{
  const expectedPaths=['/oauth2/token/accessToken','/wallet/openApi/v4/account/single','/member/openApi/v4/wallet/status/query'];
  for(const productStatus of ['PENDING','CLOSED','INELIGIBLE','NOT_SUBSCRIBED']){
    const calls=[];
    const result=await clientFor(order,{productStatus,calls}).productionReadiness();
    assert.deepEqual(result.signedWalletStatus,{passed:false,error:'WALLET_PRODUCT_NOT_ENABLED',value:productStatus});
    assert.equal(result.accountCurrencies,'skipped');
    assert.deepEqual(calls,expectedPaths);
  }
  const calls=[];
  const result=await clientFor(order,{signatureRejected:true,calls}).productionReadiness();
  assert.equal(result.signedWalletStatus.passed,false);
  assert.equal(result.signedWalletStatus.error,'PROVIDER_SIGNATURE_REJECTED');
  assert.equal(result.signedWalletStatus.providerCode,'1001');
  assert.deepEqual(calls,expectedPaths);
});
test('a named corridor needs a configured route and terms before making any provider call',async()=>{
  const calls=[];
  const transport={fetchImpl:async url=>{calls.push(url.pathname);throw Error('Unexpected call');}};
  const inputs=[
    [{...config,routes:{}},['ROUTE_APPROVAL_REQUIRED','PRODUCTION_TERMS_REQUIRED']],
    [config,['PRODUCTION_TERMS_REQUIRED']],
    [{...config,termsDigest:'a'.repeat(64),routes:{}},['ROUTE_APPROVAL_REQUIRED']]
  ];
  for(const [input,blockers] of inputs){
    const report=await new PhotonPayClient(input,transport).productionReadiness('PHP_GCASH');
    assert.deepEqual(report.routeConfiguration,{route:'PHP_GCASH',passed:false,blockers});
    assert.equal(report.authentication,'skipped');
  }
  await assert.rejects(new PhotonPayClient(config,transport).productionReadiness('UNKNOWN'),{code:'UNKNOWN_ROUTE'});
  assert.deepEqual(calls,[]);
});
test('a configured corridor checks its funding currency and requests only its own beneficiary fields',async()=>{
  const calls=[];
  const profiles={PHP_GCASH:{...policy,fundingCurrency:'EUR',digitalWalletOperator:'GCash'},
    BDT_BKASH:{...policy,name:'BDT_BKASH',country:'BD',receive:'BDT',digitalWalletOperator:'bKash'}};
  const client=clientFor(order,{calls,config:{...config,routes:profiles,termsDigest:'a'.repeat(64)}});
  const report=await client.productionReadiness('PHP_GCASH');
  assert.deepEqual(report.routeConfiguration,{route:'PHP_GCASH',passed:true,blockers:[]});
  assert.deepEqual(report.fundingBalance.value,{currency:'EUR',amountMinor:'200'});
  assert.equal(report.PHP_GCASH.passed,true);
  assert.equal(report.BDT_BKASH,undefined);
  assert.equal(calls.filter(name=>name.endsWith('/recipient/front/end')).length,1);
  assert.equal(report.productionDispatchAvailable,false);
});
test('rate limiting rejects excess calls before processing and recovers in the next window',()=>{
  let now=0,accepted=0,code;const limit=localRequestLimit(2,()=>now);
  const res={setHeader(){},status(c){code=c;return this;},json(){}};
  for(let i=0;i<3;i++)limit({},res,()=>accepted++);assert.equal(code,429);assert.equal(accepted,2);
  now=60000;limit({},res,()=>accepted++);assert.equal(accepted,3);
});
test('production refuses disabled TLS verification before transmitting credentials',async()=>{
  const previous=process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  process.env.NODE_TLS_REJECT_UNAUTHORIZED='0';
  try {
    let calls=0;
    const c=new PhotonPayClient(config,{fetchImpl:async()=>{calls++;throw Error('No network expected');}});
    await assert.rejects(c.balance('USD'),{code:'TLS_VERIFICATION_REQUIRED'});
    assert.equal(calls,0);
  } finally {
    if(previous===undefined)delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    else process.env.NODE_TLS_REJECT_UNAUTHORIZED=previous;
  }
});
