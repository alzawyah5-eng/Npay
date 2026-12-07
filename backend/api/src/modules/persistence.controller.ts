import {All,Controller,Req,Res} from '@nestjs/common';
import type {Request,Response} from 'express';
import {createHash,randomUUID} from 'node:crypto';
import {Persistence} from '../../../database/persistence.mjs';
import {conforms,fields,resolveRoute} from '../../../packages/contracts/dedicated.mjs';
import {ApiFault,execute,pagination} from './operations.js';

function publicError(error:any){
  if(error instanceof ApiFault)return error;
  switch(error?.code){
    case 'NP401':return new ApiFault(401,'UNAUTHENTICATED','Sign in again.');
    case '42501':return new ApiFault(403,'FORBIDDEN','Access denied.');
    case 'P0002':return new ApiFault(404,'RESOURCE_NOT_FOUND','The resource or required evidence is unavailable.');
    case '23505':return new ApiFault(409,'IDEMPOTENCY_CONFLICT','This key or reference already identifies another operation.');
    case '23514':case '23503':return new ApiFault(409,'STATE_CONFLICT','Current state or evidence does not permit this operation.');
    case '22003':case '22023':case '22P02':return new ApiFault(400,'INVALID_REQUEST','Check the request fields.');
    default:return new ApiFault(503,'UNAVAILABLE','The service is temporarily unavailable.');
  }
}
@Controller('v1')
export class PersistenceController {
  private readonly db=new Persistence('api');
  private readonly windows=new Map<string,{count:number,until:number}>();
  async onModuleInit(){await this.db.ready();}
  async onApplicationShutdown(){await this.db.close();}
  private rate(key:string,limit:number){
    const now=Date.now();
    if(this.windows.size>=10000){
      for(const [name,entry] of this.windows)if(entry.until<=now)this.windows.delete(name);
      if(this.windows.size>=10000&&!this.windows.has(key))throw new ApiFault(429,'RATE_LIMITED','Try again later.');
    }
    let entry=this.windows.get(key);
    if(!entry||entry.until<=now){entry={count:0,until:now+60000};this.windows.set(key,entry);}
    if(++entry.count>limit)throw new ApiFault(429,'RATE_LIMITED','Try again later.');
  }
  @All('{*path}')
  async handle(@Req() req:Request,@Res() res:Response){
    const requestId=randomUUID();
    res.set({'Cache-Control':'no-store','X-Correlation-Id':requestId,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
    try{
      this.rate('ip:'+req.socket.remoteAddress,300);
      if(req.headers.origin&&req.headers.origin!=='http://localhost:3000')throw new ApiFault(403,'ORIGIN_DENIED','Origin is unavailable.');
      const route=resolveRoute(req.method,req.path);
      const match=/^Bearer ([A-Za-z0-9._~-]{16,512})$/.exec(req.header('Authorization')??'');
      if(route?.endpoint.access!=='public'&&!match)throw new ApiFault(401,'UNAUTHENTICATED','Sign in again.');
      if(!route)throw new ApiFault(404,'ENDPOINT_UNAVAILABLE','This endpoint is unavailable.');
      const {endpoint,id}=route;
      const page=pagination(req.query,endpoint.page);
      if(id!==undefined&&!conforms(fields.uuid,id))throw new ApiFault(400,'INVALID_REQUEST','A valid resource ID is required.');
      if(endpoint.access==='public'){await this.db.ready();return res.json({status:'ready',synthetic:true,live:false});}
      const digest=createHash('sha256').update(match![1]).digest();
      const key=req.header('Idempotency-Key')??'';
      if(endpoint.key&&!conforms(fields.key,key))throw new ApiFault(400,'IDEMPOTENCY_KEY_REQUIRED','Provide an Idempotency-Key of 8 to 128 characters.');
      if(endpoint.body&&(!req.is('application/json')||!conforms(endpoint.body,req.body)))throw new ApiFault(400,'INVALID_REQUEST','Check the request fields.');
      if(!endpoint.body&&req.body&&Object.keys(req.body).length)throw new ApiFault(400,'INVALID_REQUEST','A request body is unexpected.');
      const sandboxAccess=['me','prepareSandbox','approveSandbox','submitSandbox','sandboxTransfer','cancelSandbox','recheckSandbox'].includes(endpoint.id);
      const result=await this.db.authenticated(digest,async client=>{
        const {rows:[who]}=await client.query('SELECT npay_private.principal_id() AS id');
        this.rate(who.id+'/'+endpoint.id,endpoint.key?60:180);
        const value=await execute(client,endpoint.id,endpoint.access,id,req.body,key,page);
        if(!conforms(endpoint.response,value))throw new ApiFault(500,'INVALID_RESPONSE','The operation could not be completed.');
        return value;
      },sandboxAccess);
      return res.json(result);
    }catch(error){
      const fault=publicError(error);
      if(fault.status>=500)console.error(JSON.stringify({event:'request.failed',requestId,code:fault.code}));
      return res.status(fault.status).json({error:{code:fault.code,message:fault.message,requestId,fieldErrors:[]}});
    }
  }
}
