import https from 'node:https';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {productionSettings} from '../../packages/provider-photonpay/production.mjs';
import {productionCandidates} from '../../packages/provider-photonpay/route-candidates.mjs';
import {exactJSON, fromMajor, maxBodyBytes, productionAccessRejection, requireValue, signature} from '../../packages/provider-photonpay/protocol.mjs';

const origin = 'https://x-api.photonpay.com';
const wallet = '/wallet/openApi/v4/';
const paths = Object.freeze({
  login:'/oauth2/token/accessToken', single:wallet+'account/single', accounts:wallet+'account/list',
  recipients:wallet+'recipient/list', member:'/member/openApi/v4/photonPass/single',
  product:'/member/openApi/v4/wallet/status/query', rate:wallet+'exchange/rate'
});
const headersByMethod = {login:'Authorization', token:'X-PD-TOKEN', direct:'X-PD-AUTHORIZATION'};
const statuses = ['ENABLED','PENDING','CLOSED','INELIGIBLE','NOT_SUBSCRIBED'];
const sensitiveDebug = /\b(http2?|https|tls|net|\*)\b/i;

// Only these named inquiries can enter the transport. No redirects or shared/global proxy agent.
async function directHttps({endpoint, method, auth, params, body, signingKey}) {
  requireValue(Object.hasOwn(paths,endpoint) && Object.hasOwn(headersByMethod,method) &&
    ((method === 'login') === (endpoint === 'login')), 'INVALID_DIAGNOSTIC_REQUEST');
  const url = new URL(paths[endpoint],origin);
  url.search = new URLSearchParams(params).toString();
  const header = headersByMethod[method];
  const headers = {[header]:auth, Accept:'application/json', 'Content-Type':'application/json', 'Accept-Encoding':'identity'};
  let payload;
  if (endpoint === 'product') {
    payload = JSON.stringify(body);
    headers['X-PD-SIGN'] = signature(Buffer.from(payload),signingKey);
  }
  const post = endpoint === 'login' || endpoint === 'product';
  const agent = new https.Agent({keepAlive:false, proxyEnv:{}});
  try {
    return await new Promise((resolve,reject) => {
      const req = https.request(url,{method:post?'POST':'GET',headers,agent,family:4,
        minVersion:'TLSv1.2',rejectUnauthorized:true,signal:AbortSignal.timeout(20000)},res => {
        const chunks = [];
        let size = 0;
        res.on('error',reject);
        res.on('data',chunk => {
          size += chunk.length;
          if (size > maxBodyBytes) {res.destroy();reject(Error('RESPONSE_LIMIT'));return;}
          chunks.push(chunk);
        });
        res.on('end',() => {
          let json;
          try {json = exactJSON(Buffer.concat(chunks));} catch { /* Record the HTTP outcome separately. */ }
          resolve({http:res.statusCode,json,serverDate:Date.parse(res.headers.date??''),bodyType:json?'JSON':size?'non-JSON':'empty',
            challenge:res.headers['www-authenticate']??'',tls:res.socket?.getProtocol(),headerChecked:true});
        });
      });
      req.on('error',reject);
      if (!req.getRawHeaderNames().includes(header) || req.getHeader(header)!==auth) {
        req.destroy();reject(Error('HEADER_MISMATCH'));return;
      }
      req.end(payload);
    });
  } finally {agent.destroy();}
}

const safeCode = value => typeof value === 'string' && /^(?:[a-zA-Z][a-zA-Z0-9_.-]{0,40}:|[A-Z]{1,10}[-_]?)?-?\d{1,8}$/.test(value);
function decision(reply) {
  const json = reply.json;
  const code = [json?.code,json?.errorCode,json?.errCode,json?.error?.code].find(safeCode);
  const msg = [json?.msg,json?.message,json?.error_description,json?.error?.message,json?.error,reply.challenge]
    .filter(v=>typeof v==='string').join(' ').slice(0,2048);
  let reason;
  if (/too many requests|rate limit|account.{0,15}locked/i.test(msg) || reply.http===429) reason='THROTTLED_OR_LOCKED';
  else if (/\bip\b/i.test(msg) && /white.?list|allow.?list|forbidden|not allowed/i.test(msg)) reason='IP_RESTRICTED';
  else if (/insufficient.scope|permission denied|no permission|not authorized to access|not permitted to access/i.test(msg)) reason='PERMISSION_DENIED';
  else if (/not subscribed|product.{0,24}(?:inactive|disabled|not enabled|not activated)/i.test(msg)) reason='PRODUCT_ACCESS';
  else if (/invalid.token|token.{0,18}(?:invalid|expired)|expired.token/i.test(msg)) reason='TOKEN_REJECTED';
  else if (/invalid.sign|signature.{0,14}(invalid|incorrect)/i.test(msg)) reason='SIGNATURE_REJECTED';
  else if (/\btoken\b.{0,20}(?:missing|not found|not provided)|(?:missing|no) (?:access )?token/i.test(msg)) reason='TOKEN_MISSING';
  else if (/access.denied|unauthori[sz]ed/i.test(msg)) reason='ACCESS_DENIED_UNSPECIFIED';
  const oauth=[json?.error,json?.error?.code,/\berror="([a-z_]+)"/i.exec(reply.challenge??'')?.[1]]
    .find(value=>['invalid_token','insufficient_scope','invalid_client','access_denied','invalid_request'].includes(value));
  reason??=productionAccessRejection(reply.http,code,msg);
  const success=reply.http>=200 && reply.http<300 && code==='0000' && json?.data!=null;
  return {http:reply.http,code:code??null,reason:reason??(success?'SUCCESS':'UNCLASSIFIED'),success,
    ...(oauth&&{oauth}),bodyType:reply.bodyType,tls:reply.tls,headerChecked:reply.headerChecked};
}

function assertOwner(data,memberId) {
  requireValue(data?.memberId===memberId,'MEMBER_MISMATCH');
}
function page(reply,index) {
  requireValue(Array.isArray(reply.data) && /^\d{1,8}$/.test(reply.total) &&
    (reply.pageIndex==null||String(index)===reply.pageIndex),'INVALID_PAGE');
  const total=Number(reply.total);
  requireValue(reply.data.length===Math.min(20,Math.max(0,total-(index-1)*20)),'INVALID_PAGE');
  return total;
}

export async function auditWallet(settings,send=directHttps) {
  const {config,report}=settings;
  requireValue(config.environment==='production' && report.productionDispatchAvailable===false &&
    report.balanceCredentialsConfigured && Object.keys(config.routes).length===0,'PRODUCTION_PREFLIGHT_FAILED');
  const candidates=productionCandidates();
  const basic='basic '+Buffer.from(config.appId+'/'+config.appSecret,'utf8').toString('base64');
  const rows=[];
  const summary={origin, startedAt:new Date().toISOString(), rows, token:null,
    profilesReadable:report.routeConfigReadable, configuredProfileNames:Object.keys(report.configuredRoutes??{}),
    approvedProfiles:Object.keys(config.routes),
    disabledCandidates:Object.keys(candidates), dispatchEnabled:false};
  let token,expiry,halt;
  const verified=new Set();
  async function inquire(endpoint,method,params={},body) {
    const row={endpoint,method};
    rows.push(row);
    if(halt || (method==='token' && (!token || Date.now()>=expiry)) ||
       (endpoint==='product' && !config.privateKey)){
      row.reason=halt??(endpoint==='product'&&!config.privateKey?'SIGNING_KEY_UNAVAILABLE':'NO_VALID_TOKEN');
      return {row};
    }
    try {
      const result=await send({endpoint,method,params,body,auth:method==='token'?token:basic,signingKey:config.privateKey});
      Object.assign(row,decision(result));
      if(['IP_RESTRICTED','THROTTLED_OR_LOCKED'].includes(row.reason))halt=row.reason;
      return {row,reply:row.success?result.json:undefined,serverDate:result.serverDate};
    } catch(e){
      row.reason=['ABORT_ERR','ECONNRESET','ENOTFOUND','ETIMEDOUT','ECONNREFUSED','MERCHANT_SIGNING_KEY_REQUIRED','SIGNING_UNAVAILABLE'].includes(e.code)?e.code:'TRANSPORT_OR_LOCAL_FAILURE';
      return {row};
    }
  }
  const login=await inquire('login','login');
  if(login.reply){
    const data=login.reply.data;
    const clean=typeof data.token==='string' && /^[\x21-\x7e]{1,8192}$/.test(data.token);
    const validExpiry=typeof data.expiresIn==='string' && /^\d{13}$/.test(data.expiresIn) && Number(data.expiresIn)>Date.now();
    summary.token={field:'data.token',visibleAsciiWithoutWhitespace:clean,expiryIsFuture:validExpiry,
      ...(Number.isFinite(login.serverDate)&&{validAtProviderTime:Number(data.expiresIn)>login.serverDate}),
      ...(validExpiry&&{expiresAt:new Date(Number(data.expiresIn)).toISOString()})};
    if(clean&&validExpiry&&summary.token.validAtProviderTime!==false){token=data.token;expiry=Number(data.expiresIn);}
    else {login.row.reason='INVALID_TOKEN_RESPONSE';login.row.success=false;}
  }
  for(const method of ['token','direct']){
    for(const endpoint of ['single','accounts','member','product','recipients']){
      let params={};
      if(endpoint==='single')params={currency:'USD',accountType:'FT10001'};
      if(endpoint==='accounts')params={ownerType:'member',pageIndex:'1',pageSize:'20'};
      if(endpoint==='recipients')params={memberId:config.memberId,paymentType:'PTW',requestNo:randomUUID(),pageIndex:'1',pageSize:'20'};
      const body=endpoint==='product'?{memberId:config.memberId,productCode:'PhotonWallet'}:undefined;
      const {row,reply}=await inquire(endpoint,method,params,body);
      if(!reply)continue;
      try{
        if(endpoint==='accounts'||endpoint==='recipients'){
          const total=page(reply,1);
          const counts=Object.fromEntries(Object.keys(candidates).map(name=>[name,0]));
          const seen=new Set();
          let current=reply,index=1;
          for(;;){
            for(const item of current.data){
              assertOwner(item,config.memberId);
              const id=endpoint==='accounts'?item.accountNo:item.contactId;
              requireValue(typeof id==='string' && id.length>0 && !seen.has(id),'INVALID_PAGE');
              seen.add(id);
              if(endpoint==='accounts'){
                requireValue(item.ownerType==='member' && (!item.ownerNo||item.ownerNo===config.memberId),'MEMBER_MISMATCH');
              }else{
                requireValue(item.paymentType==='PTW','RECIPIENT_SCOPE_MISMATCH');
                for(const [name,candidate] of Object.entries(candidates)){
                  if(item.bankLocation===candidate.preview.country && String(item.currency).split(',').map(c=>c.trim()).includes(candidate.preview.receivingCurrency) &&
                     item.digitalWalletOperator===candidate.digitalWalletOperator && item.status==='approved')counts[name]++;
                }
              }
            }
            // Account-list access is a first-page check. Only the first successful
            // recipient scan needs subsequent pages to establish corridor counts.
            if(endpoint==='accounts'||seen.size>=total||index>=10||summary.completeRecipientScan)break;
            const next=await inquire(endpoint,method,{...params,requestNo:randomUUID(),pageIndex:String(++index)});
            if(!next.reply)break;
            requireValue(page(next.reply,index)===total,'INVALID_PAGE');current=next.reply;
          }
          row.total=total;row.rowsVerified=seen.size;
          if(endpoint==='accounts'&&seen.size)verified.add(method);
          if(endpoint==='recipients'){row.approvedInScannedRows=counts;row.complete=seen.size===total;
            if(row.complete)summary.completeRecipientScan=true;}
        }else{
          assertOwner(reply.data,config.memberId);
          if(endpoint==='single'){
            requireValue(reply.data.currency==='USD'&&reply.data.accountType==='FT10001','BALANCE_SCOPE_MISMATCH');
            row.balance=fromMajor('USD',reply.data.realTimeBalance,{signed:true});
          }
          if(endpoint==='product'){
            requireValue(reply.data.productCode==='PhotonWallet'&&statuses.includes(reply.data.productAccessStatus),'INVALID_PRODUCT');
            row.productStatus=reply.data.productAccessStatus;
          }
          if(endpoint==='single'||endpoint==='member')verified.add(method);
          row.memberMatches=true;
        }
      }catch(e){
        row.reason=e.code??'INVALID_PROVIDER_DATA';row.success=false;
        if(row.reason==='MEMBER_MISMATCH')halt='STOPPED_MEMBER_MISMATCH';
      }
    }
  }
  const singleChecks=rows.filter(row=>row.endpoint==='single');
  if(!halt && singleChecks.length===2 && singleChecks.every(row=>row.http===401&&row.code==='union-oauth2-self:29509')){
    // Compare the default-member result with the documented explicit-member form once.
    const {row,reply}=await inquire('single','direct',{currency:'USD',accountType:'FT10001',memberId:config.memberId});
    row.scope='explicitMember';
    if(reply){
      try{
        assertOwner(reply.data,config.memberId);
        requireValue(reply.data.currency==='USD'&&reply.data.accountType==='FT10001','BALANCE_SCOPE_MISMATCH');
        row.balance=fromMajor('USD',reply.data.realTimeBalance,{signed:true});
        row.memberMatches=true;
      }catch(e){
        row.success=false;row.reason=e.code??'INVALID_PROVIDER_DATA';
        if(row.reason==='MEMBER_MISMATCH')halt='STOPPED_MEMBER_MISMATCH';
      }
    }
  }
  if(verified.size&&!halt){
    const method=[...verified][0];
    for(const candidate of Object.values(candidates)){
      const pair='USD/'+candidate.preview.receivingCurrency,requestNo=randomUUID();
      const {row,reply}=await inquire('rate',method,{requestNo,currencyPair:pair,memberId:config.memberId});
      row.pair=pair;
      if(!reply)continue;
      if(reply.data?.memberId!==config.memberId){row.success=false;row.reason='MEMBER_MISMATCH';break;}
      if(reply.data.requestNo!==requestNo||reply.data.currencyPair!==pair||!/^\d{1,15}(?:\.\d{1,18})?$/.test(reply.data.rate)||!/[1-9]/.test(reply.data.rate)){
        row.success=false;row.reason='RATE_SCOPE_MISMATCH';continue;
      }
      row.indicativeRate=reply.data.rate;
    }
  }
  summary.mainMemberVerifiedBy=[...verified];
  return summary;
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    requireValue(process.argv.length===2 && process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0' &&
      !sensitiveDebug.test(process.env.NODE_DEBUG??'') && !process.env.SSLKEYLOGFILE &&
      !/--tls-keylog|--trace-tls/i.test(process.env.NODE_OPTIONS??''),'UNSAFE_DIAGNOSTIC_ENVIRONMENT');
    const env=parseEnv(readFileSync(new URL('../../.env',import.meta.url),'utf8'));
    const settings=productionSettings(env,fileURLToPath(new URL('../../',import.meta.url)));
    const audit=await auditWallet(settings);
    console.log(JSON.stringify(audit,null,2));
    if(!audit.rows.some(r=>r.endpoint==='single'&&r.balance))process.exitCode=2;
  }catch {console.error('Npay production wallet audit could not complete.');process.exitCode=1;}
}
