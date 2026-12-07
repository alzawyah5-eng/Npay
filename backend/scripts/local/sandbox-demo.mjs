import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';
import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {fixture,prepared} from '../../packages/test-fixtures/index.mjs';
import {canonical,digest} from '../../packages/security/index.mjs';
import {providerSettings} from '../../packages/provider-photonpay/settings.mjs';

// Deliberately imports no provider client or database. All state is synthetic and memory-only.
export function demoSession() {
  const f=fixture({encryptionKey:randomBytes(32).toString('hex'),lookupKey:randomBytes(32).toString('hex'),webhookKey:randomBytes(32).toString('hex')});
  let sequence=0;
  const view=()=>({mode:'LOCAL_SIMULATION',wallet:f.d.wallet(f.agent),transfers:f.state.transfers.map(t=>({id:t.id,status:t.status,reference:t.reference})),reconciliation:f.d.reconcile(f.staff.checker).status});
  return {
    view,
    quote({route,amountMinor}={}) {
      if(!['BDT_BKASH','PHP_GCASH'].includes(route)||typeof amountMinor!=='string') throw Error('Select a supported corridor and amount.');
      if(!/^[1-9][0-9]{0,6}$/.test(amountMinor))throw Error('Enter a positive AED amount, up to AED 99,999.99.');
      const {q,p}=prepared(f,route,String(++sequence),amountMinor);
      return {quote:q,paymentId:p.id,acceptedQuoteHash:digest(canonical(q))};
    },
    submit({quoteId,paymentId,acceptedQuoteHash,requestId}={}) {
      if(typeof requestId!=='string'||! /^[A-Za-z0-9_-]{8,80}$/.test(requestId))throw Error('A stable request reference is required.');
      const t=f.d.transfer(f.agent,{quoteId,paymentId,acceptedQuoteHash,consent:true,scenario:'success'},requestId);
      f.d.workerTick();f.d.workerTick();
      return {receipt:f.d.receipt(f.agent,t.id),...view()};
    }
  };
}

async function main(){
  const command=process.argv[2]??'serve';
  if(command==='check'){
    const env=parseEnv(await readFile(new URL('../../.env',import.meta.url),'utf8'));
    const {report}=providerSettings(env,fileURLToPath(new URL('../../',import.meta.url)));
    console.log(JSON.stringify({selectedPath:'sandbox',localSimulationAvailable:true,providerEnvironment:report.environment,
      providerSandboxConfigured:env.PHOTONPAY_ENV==='sandbox'&&report.problems.length===0,
      blockers:report.problems,approvedRoutes:report.approvedRoutes,productionDispatchAvailable:false,connected:false},null,2));
    return;
  }
  if(command==='rehearse'){
    const demo=demoSession(),receipts=[];
    for(const route of ['BDT_BKASH','PHP_GCASH']){
      const {quote,...rest}=demo.quote({route,amountMinor:'10000'});
      receipts.push(demo.submit({quoteId:quote.id,...rest,requestId:'rehearsal-'+route}).receipt);
    }
    console.log(JSON.stringify({synthetic:true,providerConnected:false,receipts,...demo.view()},null,2));return;
  }
  if(command!=='serve')throw Error('Use serve, rehearse or check.');
  const demo=demoSession(),token=randomBytes(24).toString('hex');
  const html=(await readFile(new URL('./sandbox-demo.html',import.meta.url),'utf8')).replace('__TOKEN__',token);
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if(req.headers.host!=='127.0.0.1:4200'){res.writeHead(403).end();return;}
    if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
    if(req.headers['x-sandbox-token']!==token){res.writeHead(403).end();return;}
    res.setHeader('Content-Type','application/json');
    try{
      if(req.method==='GET'&&req.url==='/state'){res.end(JSON.stringify(demo.view()));return;}
      if(req.method!=='POST'||!['/quote','/submit'].includes(req.url)){res.writeHead(404).end('{}');return;}
      let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>4096)throw Error('Request too large.');}
      const input=JSON.parse(body);
      const result=req.url==='/quote'?demo.quote(input):demo.submit(input);
      res.end(JSON.stringify(result));
    }catch(error){res.writeHead(400).end(JSON.stringify({error:error.message}));}
  });
  server.listen(4200,'127.0.0.1',()=>console.log('Local synthetic sandbox: http://127.0.0.1:4200 — memory only; no PhotonPay calls.'));
  server.on('error',()=>{console.error('Sandbox could not bind to 127.0.0.1:4200.');process.exitCode=1;});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  main().catch(()=>{console.error('Sandbox operation failed. Check local configuration and file access.');process.exitCode=1;});
}
