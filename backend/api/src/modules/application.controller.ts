import { All, Controller, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { Repository } from '../../../database/repository.mjs';
import { config } from '../../../packages/config/index.mjs';
import { Domain, Fault, ensure } from '../../../packages/domain/index.mjs';
import { verifySignature } from '../../../packages/security/index.mjs';
import { safeError } from '../../../packages/observability/index.mjs';
import { validatePublicCommand } from '../../../packages/contracts/public.mjs';
const cfg=config(), repository=new Repository(cfg.database,cfg);
const windows=new Map<string,{count:number;until:number}>();
@Controller('v1')
export class ApplicationController {
  @All('{*path}')
  async dispatch(@Req() req:Request,@Res() res:Response) {
    const correlationId=randomUUID();res.setHeader('X-Correlation-Id',correlationId);res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    try {
      const ip=req.socket.remoteAddress||'unknown',now=Date.now(),rateKey=`${ip}:${req.path.startsWith('/v1/auth')?'auth':'api'}`;
      if(windows.size>10000)for(const [key,value] of windows)if(value.until<now)windows.delete(key);
      let window=windows.get(rateKey);if(!window||window.until<now){window={count:0,until:now+60000};windows.set(rateKey,window);}ensure(++window.count<=(rateKey.endsWith('auth')?15:300),'Rate limit exceeded',429);
      const path=req.path.replace(/^\/v1\//,''),method=req.method,b=req.body||{},key=req.header('Idempotency-Key')||'';
      if(method==='POST'){try{validatePublicCommand(path,b);}catch(e:any){throw new Fault(e.message);}}
      ensure(!req.headers.origin||req.headers.origin==='http://localhost:3000','Untrusted origin',403);
      const output=await repository.transaction((d:Domain)=>{
        if(method==='GET'&&path==='health')return {status:'ready',synthetic:true,live:false};
        if(method==='POST'&&path==='auth/challenge')return d.challenge(b.email);
        if(method==='POST'&&path==='auth/login'){try{return d.login(b);}catch(e:any){if(!e.status)throw e;return {_authError:e.message,_status:e.status};}}
        if(method==='POST'&&path==='auth/activate')return d.activate(b);
        if(method==='POST'&&path==='webhooks/photonpay') {
          // This is a LOCAL MOCK signature contract, not a PhotonPay signing implementation.
          const raw=(req as Request & {rawBody?:Buffer}).rawBody?.toString()||'';
          ensure(verifySignature(raw,req.header('X-Npay-Mock-Signature'),cfg.webhookKey),'Invalid mock signature',401);return d.webhook(b);
        }
        const actor=d.authenticate(req.header('Authorization')?.replace(/^Bearer /,''));
        if(method==='GET'&&path==='me')return actor;
        if(method==='POST'&&path==='auth/logout'){d.s.sessions.find((s:any)=>s.id===actor.sessionId)!.revoked=true;d.event(actor,'session.revoked',actor.id);return {revoked:true};}
        if(method==='GET'&&path==='agent/wallet')return d.wallet(actor);
        if(method==='GET'&&path==='agent/notifications'){d.role(actor,'agent');return (d.s.notifications||[]).filter((n:any)=>n.agentId===actor.agentId);}
        if(method==='GET'&&path==='agent/wallet/journals'){d.role(actor,'agent');return d.s.journals.filter((j:any)=>j.lines.some((l:any)=>l.account.startsWith(`${actor.agentId}:`)));}
        const resources:Record<string,string>={'admin/agents':'agents','treasury/balances':'treasury','treasury/allocations':'allocations','treasury/funding':'funding','treasury/top-up-requests':'topups','agent/top-up-requests':'topups','customers':'customers','compliance/documents':'documents','beneficiaries':'beneficiaries','quotes':'quotes','payments':'payments','transfers':'transfers','pricing':'policies','audit':'audit','reconciliation/runs':'reconciliations','commissions':'commissions','settlements':'settlements','admin/staff':'staff'};
        if(method==='GET'&&resources[path])return d.view(actor,resources[path]);
        if(method==='POST'&&path==='admin/agents')return d.createAgent(actor,b,key);
        if(method==='POST'&&path==='treasury/funding')return d.backing(actor,b,key);
        if(method==='POST'&&path==='treasury/allocations')return d.allocation(actor,b,key);
        if(method==='POST'&&path==='agent/top-up-requests')return d.topup(actor,b,key);
        if(method==='POST'&&path==='customers')return d.registerCustomer(actor,b,key);
        if(method==='POST'&&path==='quotes')return d.quote(actor,b,key);
        if(method==='POST'&&path==='payments')return d.payment(actor,b,key);
        if(method==='POST'&&path==='transfers')return d.transfer(actor,b,key);
        if(method==='POST'&&path==='pricing')return d.pricing(actor,b,key);
        if(method==='POST'&&path==='settlements')return d.settlement(actor,b,key);
        if(method==='POST'&&path==='reconciliation/runs')return d.reconcile(actor);
        const parts=path.split('/');
        if(method==='POST'&&parts[0]==='admin'&&parts[1]==='agents'){
          if(parts[3]==='approve')return d.approveAgent(actor,parts[2]);
          if(parts[3]==='activation-invites')return d.invite(actor,parts[2]);
          if(parts[3]==='suspend')return d.suspend(actor,parts[2]);
          if(parts[3]==='recovery')return d.requestRecovery(actor,parts[2],b);
        }
        if(method==='POST'&&parts[0]==='treasury') {
          if(parts[1]==='funding'&&parts[3]==='approve')return d.approveBacking(actor,parts[2]);
          if(parts[1]==='allocations'&&parts[3]==='approve')return d.approveAllocation(actor,parts[2]);
          if(parts[1]==='allocations'&&parts[3]==='post')return d.postAllocation(actor,parts[2]);
          if(parts[1]==='top-up-requests'&&parts[3]==='reject'){d.role(actor,'finance_checker');d.step(actor);const t=d.s.topups.find((t:any)=>t.id===parts[2]);ensure(t&&t.status==='REQUESTED'&&!d.s.allocations.some((a:any)=>a.topupId===t.id),'Cannot reject');t.status='REJECTED';d.event(actor,'topup.rejected',t.id);return t;}
        }
        if(method==='POST'&&parts[0]==='pricing'&&parts[2]==='approve')return d.approvePricing(actor,parts[1]);
        if(method==='POST'&&parts[0]==='settlements'&&parts[2]==='approve')return d.approveSettlement(actor,parts[1]);
        if(parts[0]==='customers'&&method==='POST') {
          if(parts[2]==='verify-phone')return d.verifyPhone(actor,parts[1],b.code);
          if(parts[2]==='identity')return d.identity(actor,parts[1],b);
          if(parts[2]==='documents')return d.document(actor,parts[1],b);
          if(parts[2]==='submit-kyc')return d.submitKyc(actor,parts[1]);
          if(parts[2]==='beneficiaries')return d.beneficiary(actor,parts[1],b,key);
        }
        if(method==='POST'&&parts[0]==='compliance'&&parts[1]==='customers'&&parts[3]==='decisions')return d.review(actor,parts[2],b);
        if(method==='POST'&&parts[0]==='compliance'&&parts[1]==='customers'&&parts[3]==='evidence')return d.identityEvidence(actor,parts[2],b.purpose);
        if(method==='POST'&&parts[0]==='compliance'&&parts[1]==='agents'&&parts[3]==='approve')return d.approveAgent(actor,parts[2]);
        if(method==='POST'&&parts[0]==='compliance'&&parts[1]==='documents'&&parts[3]==='access')return d.readDocument(actor,parts[2],b.purpose);
        if(parts[0]==='transfers') {
          if(method==='GET'&&parts[2]==='receipt')return d.receipt(actor,parts[1]);
          if(method==='GET')return d.view(actor,'transfers').find((t:any)=>t.id===parts[1])||(()=>{throw new Fault('Not found',404);})();
          if(method==='POST'&&parts[2]==='compensations')return d.compensate(actor,parts[1],b);
          if(method==='POST'&&parts[2]==='approve-compensation')return d.approveCompensation(actor,parts[1]);
        }
        throw new Fault('Endpoint not found',404);
      });
      if(output&&typeof output==='object'&&'_authError' in output)throw new Fault(String(output._authError),Number(output._status));
      res.status(200).json(output);
    }catch(error:any){console.error(JSON.stringify(safeError(error,correlationId)));res.status(error.status||500).json({error:error.status?error.message:'Service unavailable',correlationId});}
  }
}
