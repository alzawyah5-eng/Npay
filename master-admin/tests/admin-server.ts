import {test as base} from '@playwright/test';
import {createServer} from 'node:http';
import {once} from 'node:events';
import type {AddressInfo} from 'node:net';
import next from 'next';

async function serve(port:number,use:(url:string)=>Promise<void>){
  const host='127.0.0.1',server=createServer();
  try{
    server.listen(port,host);await once(server,'listening');
  }catch(e){
    if(port!==3000||(e as NodeJS.ErrnoException).code!=='EADDRINUSE')throw e;
    // Only the seeded-login smoke uses the registered administrator origin.
    const url='http://127.0.0.1:3000',options={redirect:'error',signal:AbortSignal.timeout(15000)} as const;
    const page=await fetch(url,options),identity=await fetch(url+'/v1/admin/me',options);
    if(!page.ok||!/Npay/i.test(await page.text())||identity.status!==401||
      (await identity.json()).message!=='Sign in again.')throw Error('Registered Npay administrator origin unavailable.');
    await use(url);return;
  }
  const app=next({dev:false,hostname:host,dir:process.cwd()});
  try{
    await app.prepare();
    server.on('request',app.getRequestHandler());
    await use('http://'+host+':'+(server.address() as AddressInfo).port);
  }finally{
    server.closeAllConnections();
    if(server.listening)await new Promise<void>(resolve=>server.close(()=>resolve()));
    await app.close();
  }
}
export const test=base.extend<object,{adminOrigin:string;loginOrigin:string}>({
  adminOrigin:[async({browserName:_browserName},use)=>serve(0,use),{scope:'worker'}],
  loginOrigin:[async({browserName:_browserName},use)=>serve(3000,use),{scope:'worker'}],
});
