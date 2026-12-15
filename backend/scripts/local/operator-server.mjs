import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import {operatorCeremonies} from '../../packages/security/local-passkeys.mjs';

export async function startOperatorServer(db,key,port=4110,onError=()=>{},name='Npay local',dashboardOrigin) {
  const staging=name==='Npay staging';
  const dashboards=staging?[dashboardOrigin]:['http://localhost:3000','http://127.0.0.1:3000'];
  const admin='../../../master-admin/';
  const files=[
    ['/','text/html; charset=utf-8','operator-page.html'],
    ['/operator.js','text/javascript; charset=utf-8','operator-page.js'],
    ['/style.css','text/css; charset=utf-8',admin+'src/app/operator-sign-in/operator.css'],
    ['/operator-font.ttf','font/ttf',admin+'src/app/fonts/Manrope-Variable.ttf'],
    ['/branding/npay-agent-logo.svg','image/svg+xml',admin+'public/branding/npay-agent-logo.svg'],
    ['/branding/npay-agent-app-icon.svg','image/svg+xml',admin+'public/branding/npay-agent-app-icon.svg'],
    ['/branding/apple-touch-icon.png','image/png',admin+'public/branding/apple-touch-icon.png'],
  ];
  const assets=new Map(await Promise.all(files.map(async ([path,type,file])=>{
    let body=await readFile(new URL(file,import.meta.url));
    if(path==='/')body=body.toString().replace('{{environment}}',staging?'Staging':'Local');
    if(path==='/style.css')body='@font-face{font-family:"Operator Manrope";src:url("/operator-font.ttf") format("truetype");font-display:swap;font-weight:200 800}\n'+body;
    return [path,[type,body]];
  })));
  let origin,api,attempts=0,reset=0;
  const server=createServer({maxHeaderSize:8192,requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Permissions-Policy','publickey-credentials-create=(self), publickey-credentials-get=(self)');
    try{
      if(!api||req.headers.host!==new URL(origin).host){res.writeHead(403).end();return;}
      if(req.url==='/ready' && ['OPTIONS','GET'].includes(req.method)){
        const caller=req.headers.origin;
        if(!caller||!dashboards.includes(caller)){res.writeHead(403).end();return;}
        res.setHeader('Vary','Origin');
        res.setHeader('Access-Control-Allow-Origin',caller);
        if(req.method==='OPTIONS'){
          if(req.headers['access-control-request-method']!=='GET'){res.writeHead(403).end();return;}
          res.setHeader('Access-Control-Allow-Methods','GET');
          if(req.headers['access-control-request-private-network']==='true')res.setHeader('Access-Control-Allow-Private-Network','true');
          res.writeHead(204).end();return;
        }
        try{await db.query('SELECT 1');}catch{res.writeHead(503).end();return;}
        res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({environment:staging?'staging':'local'}));return;
      }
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
