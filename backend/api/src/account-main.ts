import 'reflect-metadata';
import {Module} from '@nestjs/common';
import {NestFactory} from '@nestjs/core';
import type {NestExpressApplication} from '@nestjs/platform-express';
import {AccountsController,AccountHealthController,PayoutVerificationController} from './modules/accounts.controller.js';
import {accountPool,bootstrapAccounts} from '../../database/accounts.mjs';
import {localRequestLimit} from '../../packages/security/request-limit.mjs';
import {registerNotificationHandler} from '../../packages/provider-photonpay/notification-handler.mjs';
import {AgentFinxplorController,AdminFinxplorController} from './modules/finxplor.controller.js';
import {FinxplorService,sandboxReadClient} from './modules/finxplor.service.js';
const pool=accountPool(process.env);
@Module({controllers:[AccountsController,AccountHealthController,PayoutVerificationController,AgentFinxplorController,AdminFinxplorController],
  providers:[{provide:'NPAY_ACCOUNT_POOL',useValue:pool},{provide:'FINXPLOR_SANDBOX_READS',useFactory:sandboxReadClient,inject:['NPAY_ACCOUNT_POOL']},FinxplorService]})
class AccountModule { async onApplicationShutdown(){await pool.end();} }
export async function start(port=4100){
  const result=await bootstrapAccounts(pool,process.env);
  console.log('npay_local ready. Migrations applied: '+result.applied+'. Admin '+(result.adminSeeded?'seeded.':'present.'));
  const app=await NestFactory.create<NestExpressApplication>(AccountModule,{logger:['warn','error'],bodyParser:false,abortOnError:false});
  app.enableShutdownHooks();
  const express=app.getHttpAdapter().getInstance();
  express.use('/v1',localRequestLimit());
  registerNotificationHandler(express,pool,process.env);
  const {json}=await import('express');
  express.post(['/v1/admin/agent','/v1/mobile/agent'],json({limit:'12mb',strict:true,inflate:false}));
  app.useBodyParser('json',{limit:'12kb',strict:true,inflate:false});
  app.getHttpAdapter().getInstance().disable('x-powered-by');
  app.use((_req:unknown,res:{setHeader(k:string,v:string):void},next:()=>void)=>{res.setHeader('Cache-Control','no-store');next();});
  await app.listen(port,'127.0.0.1');
  console.log('Npay API ready at '+await app.getUrl()+'/v1');
  return app;
}
