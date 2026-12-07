import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type {NestExpressApplication} from '@nestjs/platform-express';
import type {Request,Response,NextFunction} from 'express';
import {randomUUID} from 'node:crypto';
import { PersistenceController } from './modules/persistence.controller.js';
import { config } from '../../packages/config/index.mjs';
@Module({controllers:[PersistenceController]})
class ApiModule {}
const settings=config();
const app=await NestFactory.create<NestExpressApplication>(ApiModule,{bodyParser:false,logger:['error','warn']});
app.enableShutdownHooks();
app.enableCors({origin:'http://localhost:3000',methods:['GET','POST','OPTIONS'],allowedHeaders:['Authorization','Content-Type','Idempotency-Key']});
app.useBodyParser('json',{limit:'16kb',strict:true,inflate:false});
app.use((error:{status?:number},_req:Request,res:Response,_next:NextFunction)=>{
  const requestId=randomUUID(),status=error.status===413?413:400;
  res.set({'X-Correlation-Id':requestId,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.status(status).json({error:{requestId,code:status===413?'BODY_TOO_LARGE':'INVALID_REQUEST',message:status===413?'Reduce the request size.':'Send a valid JSON object.',fieldErrors:[]}});
});
app.getHttpAdapter().getInstance().disable('x-powered-by');
await app.listen(settings.port,'127.0.0.1');
console.log('Npay synthetic API listening on loopback');
