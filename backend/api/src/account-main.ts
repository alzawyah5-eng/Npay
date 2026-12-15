import 'reflect-metadata';
import {HttpException,Module} from '@nestjs/common';
import type {Request,Response,NextFunction} from 'express';
import {NestFactory} from '@nestjs/core';
import type {NestExpressApplication} from '@nestjs/platform-express';
import {AgentAccessController,AdminAgentAccessController} from './modules/agent-access.controller.js';
import {AgentRequestsController,AdminWalletTransferDraftsController,AdminAgentSupportController} from './modules/agent-requests.controller.js';
import {AgentWorkspaceController} from './modules/agent-workspace.controller.js';
import {AdminWorkspaceController} from './modules/admin-workspace.controller.js';
import {AccountsController,AccountHealthController,PayoutVerificationController,authenticatedAccount} from './modules/accounts.controller.js';
import {accountPool,bootstrapAccounts} from '../../database/accounts.mjs';
import {localRequestLimit} from '../../packages/security/request-limit.mjs';
import {registerNotificationHandler} from '../../packages/provider-photonpay/notification-handler.mjs';
import {AgentFinxplorController,AdminFinxplorController,AdminRateController} from './modules/finxplor.controller.js';
import {FinxplorService,sandboxReadClient} from './modules/finxplor.service.js';
import {createTrialWorkflow} from '../../integrations/finxplorconnect/trial.mjs';
const pool=accountPool(process.env);
@Module({controllers:[AgentAccessController,AdminAgentAccessController,AgentRequestsController,AdminWalletTransferDraftsController,AdminAgentSupportController,AgentWorkspaceController,AdminWorkspaceController,AccountsController,AccountHealthController,PayoutVerificationController,AgentFinxplorController,AdminFinxplorController,AdminRateController],
  providers:[{provide:'NPAY_ACCOUNT_POOL',useValue:pool},{provide:'FINXPLOR_SANDBOX_READS',useFactory:sandboxReadClient,inject:['NPAY_ACCOUNT_POOL']},
    {provide:'FINXPLOR_TRIAL',useFactory:()=>process.env.NPAY_ENV==='staging'?null:createTrialWorkflow(pool,process.env)},FinxplorService]})
class AccountModule { async onApplicationShutdown(){await pool.end();} }
export async function start(port=Number(process.env.PORT??4100)){
  if(!Number.isSafeInteger(port)||port<1||port>65535)throw new Error('PORT must be a valid TCP port.');
  const bindHost=process.env.NPAY_BIND_HOST??(process.env.NODE_ENV==='production'?'0.0.0.0':'127.0.0.1');
  const staging=process.env.NPAY_ENV==='staging';
  if(staging){
    const {assertStagingReady}=await import('../../database/staging-migrations.mjs');
    await assertStagingReady(pool);
  }else{
    const result=await bootstrapAccounts(pool,process.env);
    console.log('Local database ready. Migrations applied: '+result.applied);
  }
  const app=await NestFactory.create<NestExpressApplication>(AccountModule,{logger:['warn','error'],bodyParser:false,abortOnError:false});
  app.enableShutdownHooks();
  app.enableCors({
    origin:staging?process.env.NPAY_ADMIN_ORIGIN:['http://localhost:4300','http://127.0.0.1:4300','http://localhost:5000','http://127.0.0.1:5000'],
    methods:['GET','POST','OPTIONS'],
    allowedHeaders:['Content-Type','Authorization','Idempotency-Key'],
  });
  const express=app.getHttpAdapter().getInstance();
  if(staging)express.use((req:Request,res:Response,next:NextFunction)=>{
    const safeRead=req.method==='GET' && req.path.startsWith('/v1/admin/') &&
      !/^\/v1\/admin\/workspace\/topups\/[^/]+\/receipt\/?$/i.test(req.path);
    const sessionWrite=req.method==='POST' && ['/v1/admin/login','/v1/admin/logout'].includes(req.path);
    if(!(req.method==='GET' && req.path==='/v1/health')&&!safeRead&&!sessionWrite)return res.status(403).json({message:'Disabled in staging.'});
    if(sessionWrite&&req.get('origin')!==process.env.NPAY_ADMIN_ORIGIN)return res.sendStatus(403);
    next();
  });
  express.use('/v1',localRequestLimit());
  if(!staging)registerNotificationHandler(express,pool,process.env);
  const {json}=await import('express');
  express.post(['/v1/admin/agent','/v1/mobile/agent'],json({limit:'12mb',strict:true,inflate:false}));
  express.post(['/v1/mobile/top-ups','/v1/mobile/top-ups/:id/receipt'],
    async (req:Request,res:Response,next:NextFunction)=>{
      try {await authenticatedAccount(pool,req,'agent');next();}
      catch(e){res.status(e instanceof HttpException?e.getStatus():503).json({message:e instanceof HttpException?e.message:'Sign-in service unavailable.'});}
    },json({limit:'2800kb',strict:true,inflate:false}));
  express.post('/v1/mobile/workspace/customers',json({limit:'9mb',strict:true,inflate:false}));
  app.useBodyParser('json',{limit:'12kb',strict:true,inflate:false});
  app.getHttpAdapter().getInstance().disable('x-powered-by');
  app.use((_req:unknown,res:{setHeader(k:string,v:string):void},next:()=>void)=>{res.setHeader('Cache-Control','no-store');next();});
  await app.listen(port,bindHost);
  console.log('Npay API ready at '+await app.getUrl()+'/v1');
  return app;
}
