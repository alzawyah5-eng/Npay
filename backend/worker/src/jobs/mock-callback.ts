import {createServer} from 'node:http';
import type {Persistence} from '../../../database/persistence.mjs';
import {record,scopes,verifyCallback} from './observations.js';
export function callbackServer(db:Persistence,key:string){
  const server=createServer({maxHeaderSize:4096,requestTimeout:5000,headersTimeout:5000},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    if(req.method!=='POST'||req.url!=='/v1/webhooks/mock'){res.writeHead(404).end();return;}
    if(req.headers.origin||req.headers['content-type']!=='application/json'){res.writeHead(403).end();return;}
    const chunks:Buffer[]=[];let size=0;
    try{
      for await(const chunk of req){size+=chunk.length;if(size>8192){res.writeHead(413).end();return;}chunks.push(chunk);}
      const event=verifyCallback(Buffer.concat(chunks),String(req.headers['x-npay-timestamp']??''),String(req.headers['x-npay-mock-signature']??''),key);
      for(const scope of await scopes(db)){
        if(await record(db,scope,event)){res.writeHead(202).end();return;}
      }
      res.writeHead(404).end();
    }catch(error:any){
      const status=error.message==='DENIED'?401:error.message==='INVALID'?400:error.code==='23505'?409:503;
      res.writeHead(status).end();
    }
  });
  server.maxConnections=32;server.setTimeout(6000,socket=>socket.destroy());
  return server;
}

