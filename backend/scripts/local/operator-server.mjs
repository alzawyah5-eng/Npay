import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import {operatorCeremonies} from '../../packages/security/local-passkeys.mjs';

const style='*{box-sizing:border-box}body{font:17px/1.5 Inter,Segoe UI,sans-serif;background:#f4f7f7;color:#142e37;margin:0}main{max-width:32rem;margin:10vh auto;padding:2rem;background:white;border:1px solid #ccd9db;border-radius:12px}.brand{color:#176953;font-weight:700}h1{font-size:1.9rem;line-height:1.2}button{font:inherit;background:#155c49;color:white;border:0;border-radius:6px;padding:.6rem .9rem;cursor:pointer;margin:.15rem .35rem .15rem 0}button:disabled{opacity:.6}button:focus-visible{outline:3px solid #0b7598;outline-offset:3px}';
export async function startOperatorServer(db,key,port=4110,onError=()=>{},name='Npay local') {
  const [html,js]=await Promise.all(['operator-page.html','operator-page.js'].map(p=>readFile(new URL(p,import.meta.url))));
  const assets=new Map([['/',['text/html; charset=utf-8',name==='Npay staging'?html.toString().replace('class="brand">Npay','class="brand">Npay staging'):html]],['/operator.js',['text/javascript; charset=utf-8',js]],['/style.css',['text/css',style]]]);
  let origin,api,attempts=0,reset=0;
  const server=createServer({maxHeaderSize:8192,requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Permissions-Policy','publickey-credentials-create=(self), publickey-credentials-get=(self)');
    try{
      if(!api||req.headers.host!==new URL(origin).host){res.writeHead(403).end();return;}
      if(req.method==='GET'&&assets.has(req.url)){
        const [type,body]=assets.get(req.url);res.writeHead(200,{'Content-Type':type}).end(body);return;
      }
      const handlers={'/enroll/options':api.enrollOptions,'/enroll/finish':api.enroll,'/login/options':api.loginOptions,'/login/finish':api.login,'/logout':api.logout};
      if(req.method!=='POST'||!Object.hasOwn(handlers,req.url)){res.writeHead(404).end();return;}
      if(req.headers.origin!==origin||req.headers['content-type']?.split(';')[0]!=='application/json'){res.writeHead(403).end();return;}
      const now=Date.now();if(now>=reset){reset=now+60000;attempts=0;}
      if(++attempts>120){res.writeHead(429).end();return;}
      const chunks=[];let size=0;
      for await(const buf of req){size+=buf.length;if(size>32768){res.writeHead(413).end();return;}chunks.push(buf);}
      const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if(!data||typeof data!=='object'||Array.isArray(data)){res.writeHead(400).end();return;}
      const value=await handlers[req.url](data);
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(value));
    }catch(error){onError(error);res.writeHead(401,{'Content-Type':'application/json'}).end('{"error":"Operator authentication failed"}');}
  });
  server.listen(port,'127.0.0.1');await once(server,'listening');
  origin='http://localhost:'+server.address().port;
  api=operatorCeremonies(db,key,origin,name);
  return {origin,close:()=>new Promise((resolve,reject)=>{server.close(err=>err?reject(err):resolve());server.closeIdleConnections();})};
}
