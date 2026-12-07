import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {auditWallet} from '../../scripts/local/production-wallet-audit.mjs';
import {PhotonPayClient} from '../../packages/provider-photonpay/client.mjs';
import {readReply} from '../../packages/provider-photonpay/protocol.mjs';

const memberId='10000001', access='fixture-access-token', secret='fixture-app-secret';
const config={environment:'production',memberId,appId:'fixture-app',appSecret:secret,routes:{},privateKey:{}};
const settings={config,report:{productionDispatchAvailable:false,balanceCredentialsConfigured:true,routeConfigReadable:true}};
const login=()=>({data:{token:access,refreshToken:'fixture-refresh',expiresIn:String(Date.now()+3600000)}});
const ok=body=>({http:200,json:{code:'0000',...body},headerChecked:true,bodyType:'JSON'});
const denied={http:401,json:{code:'union-gateway:00289',msg:'Unauthorized'},bodyType:'JSON',headerChecked:true};

test('the regular PhotonPay client sends the exact documented access token on the wire',async()=>{
  const received=[];
  const server=createServer((req,res)=>{
    const isLogin=req.url.startsWith('/oauth2/');
    received.push({login:isLogin,token:req.headers['x-pd-token'],basic:req.headers.authorization});
    const answer=isLogin?login():{data:{memberId,currency:'USD',accountType:'FT10001',realTimeBalance:'1.23',returnedAt:'2026-12-05T08:00:00Z'}};
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify({code:'0000',...answer}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const client=new PhotonPayClient(config,{fetchImpl:(url,opts)=>{
      assert.equal(url.origin,'https://x-api.photonpay.com');
      return fetch('http://127.0.0.1:'+server.address().port+url.pathname+url.search,opts);
    }});
    assert.equal((await client.balance('USD')).available.amountMinor,'123');
    assert.deepEqual(received,[{login:true,token:undefined,basic:'basic '+Buffer.from(config.appId+'/'+secret).toString('base64')},
      {login:false,token:access,basic:undefined}]);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('one token and both documented authentication methods are compared across independent reads',async()=>{
  const calls=[];
  const result=await auditWallet(settings,async spec=>{
    calls.push([spec.endpoint,spec.method]);
    assert.equal(spec.auth,spec.method==='token'?access:'basic '+Buffer.from(config.appId+'/'+secret).toString('base64'));
    if(spec.endpoint==='login')return ok(login());
    if(spec.endpoint==='recipients'&&spec.method==='direct')return ok({total:'1',pageIndex:'1',data:[{memberId,contactId:'private-contact-id',paymentType:'PTW',bankLocation:'PH',currency:'PHP',digitalWalletOperator:'GCash',status:'approved'}]});
    if(spec.endpoint==='member'&&spec.method==='direct')return ok({data:{memberId,cardHolder:'private holder'}});
    return denied;
  });
  assert.equal(calls.filter(([name])=>name==='login').length,1);
  assert.equal(calls.filter(([,method])=>method==='token').length,5);
  assert.deepEqual(result.mainMemberVerifiedBy,['direct']);
  assert.equal(result.rows.find(r=>r.endpoint==='recipients'&&r.method==='direct').approvedInScannedRows.PHP_GCASH,1);
  const serialized=JSON.stringify(result);
  for(const hidden of [access,secret,memberId,'private holder','private-contact-id','fixture-refresh'])assert.ok(!serialized.includes(hidden));
  assert.ok(result.rows.some(r=>r.code==='union-gateway:00289'));
});

test('wrong member, rate limits and explicit IP denials stop subsequent traffic',async()=>{
  for(const first of [ok({data:{memberId:'999'}}),{http:429},{http:403,json:{code:'1002',msg:'IP not allowed'}}]){
    let sent=0;
    const result=await auditWallet(settings,async({endpoint})=>{sent++;return endpoint==='login'?ok(login()):first;});
    assert.equal(sent,2);
    assert.deepEqual(result.mainMemberVerifiedBy,[]);
  }
});

test('an expired or whitespace-bearing access token is never put on the wire',async()=>{
  for(const bad of [{token:access,expiresIn:'1000000000000'},{token:' '+access,expiresIn:String(Date.now()+3600000)}]){
    const methods=[];
    const result=await auditWallet(settings,async({endpoint,method})=>{methods.push(method);return endpoint==='login'?ok({data:bad}):denied;});
    assert.ok(!methods.includes('token'));
    assert.equal(result.rows[0].reason,'INVALID_TOKEN_RESPONSE');
  }
});

test('provider permission and signature refusals preserve their codes and keep the current token',async()=>{
  for(const [code,msg,expected] of [
    ['union-oauth2-self:29509','API access permission required','PROVIDER_API_PERMISSION_DENIED'],
    ['1001','invalid sign','PROVIDER_SIGNATURE_REJECTED']
  ]){
    let logins=0;
    const client=new PhotonPayClient(config,{fetchImpl:async url=>{
      if(url.pathname.endsWith('/accessToken')){logins++;return Response.json({code:'0000',...login()});}
      return Response.json({code,msg},{status:401});
    }});
    for(let i=0;i<2;i++)await assert.rejects(client.balance('USD'),{code:expected,httpStatus:401,providerCode:code});
    assert.equal(logins,1);
  }
  await assert.rejects(readReply(Response.json({code:'union-oauth2-self:29509'},{status:401})),
    {code:'PROVIDER_TOKEN_REJECTED',providerCode:'union-oauth2-self:29509'});
});

test('explicit member scope gets one direct comparison after matching gateway denials',async()=>{
  const calls=[];
  const result=await auditWallet(settings,async request=>{
    calls.push(request);
    return request.endpoint==='login'?ok(login()):{http:401,json:{code:'union-oauth2-self:29509',msg:'API access permission required'}};
  });
  assert.equal(calls.filter(r=>r.endpoint==='login').length,1);
  const scoped=calls.filter(r=>r.endpoint==='single'&&r.params.memberId===memberId);
  assert.equal(scoped.length,1);
  assert.equal(scoped[0].method,'direct');
  assert.equal(result.rows.at(-1).reason,'PROVIDER_API_PERMISSION_DENIED');
});
