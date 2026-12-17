import {Controller,Get,Post,Req,Res,HttpCode,HttpException,Inject,OnModuleInit} from '@nestjs/common';
import type {Request,Response} from 'express';
import {randomBytes} from 'node:crypto';
import type {Pool} from 'pg';
import {createAgentAccount,onboardingKey} from '../../../database/onboarding.mjs';
import {verifyAgentFactor} from './agent-access.controller.js';
import {digest,hashPassword,matchesPassword} from '../../../database/accounts.mjs';
import {pollingSettings} from '../../../packages/provider-photonpay/production.mjs';
import {trackExistingOrder,administratorAlerts} from '../../../packages/provider-photonpay/reconciliation.mjs';
import {PhotonPayError} from '../../../packages/provider-photonpay/protocol.mjs';
import {payoutWalletKey} from '../../../database/payout-wallet-key.mjs';
import {attachTopUpReceipt,createTopUp,downloadTopUpReceipt,missingTopUpReceipts} from './top-up-receipts.js';

const publicFields='id,role,name,email,agent_code AS "agentCode"';
const cookie='npay_admin_session';
const cookieOptions={httpOnly:true,sameSite:'strict' as const,path:'/v1/admin',secure:process.env.NODE_ENV==='production'};
const invalid=(text:string,status=400)=>new HttpException(text,status);
const isWeb=(req:Request)=>req.path.startsWith('/v1/admin/');
const channel=(req:Request)=>isWeb(req)?'admin':'mobile';
const adminOrigin=process.env.NPAY_ADMIN_ORIGIN?.trim()??'';
if(process.env.NODE_ENV==='production'){
  let parsed:URL|undefined;
  try{parsed=new URL(adminOrigin);}catch{}
  if(!parsed||parsed.origin!==adminOrigin||parsed.protocol!=='https:')throw new Error('NPAY_ADMIN_ORIGIN must be a bare HTTPS origin in production.');
}
export function dashboardOrigin(req:Request){
  const origin=req.get('Origin');
  return process.env.NPAY_ENV==='staging' ? origin===adminOrigin :
    origin==='http://localhost:3000'||origin==='http://127.0.0.1:3000';
}
export function channelGuard(req:Request){
  const origin=req.get('Origin');
  if(process.env.NPAY_ENV==='staging'){
    if(origin!==adminOrigin && (origin || (isWeb(req) && !['GET','HEAD','OPTIONS'].includes(req.method))))throw invalid('Origin denied.',403);
    return;
  }
  if (!origin) return;
  if (isWeb(req) && adminOrigin && origin === adminOrigin) return;
  const port = isWeb(req) ? 3000 : 4300;
  if (origin !== `http://localhost:${port}` && origin !== `http://127.0.0.1:${port}`) throw invalid('Origin denied.',403);
}
function sessionToken(req:Request){
  const value=isWeb(req)?req.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1)
    :req.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if(!value||!/^[A-Za-z0-9_-]{43}$/.test(value))throw invalid('Sign in again.',401);
  return digest(value);
}

export async function authenticatedAccount(pool:Pick<Pool,'query'>,req:Request,role?:string){
  channelGuard(req);
  const {rows:[a]}=await pool.query(`SELECT a.id,a.name,a.email,a.role,a.agent_code AS "agentCode" FROM npay_app.sessions s JOIN npay_app.accounts a ON a.id=s.account_id
    WHERE s.token_digest=$1 AND s.channel=$2 AND s.expires_at>clock_timestamp()`,[sessionToken(req),channel(req)]);
  if(!a)throw invalid('Sign in again.',401);
  if((role&&a.role!==role)||(isWeb(req)&&a.role!=='admin'))throw invalid('Access denied.',403);
  return a;
}

@Controller(['v1/admin/payout-verification','v1/mobile/payout-verification'])
export class PayoutVerificationController {
  constructor(@Inject('NPAY_ACCOUNT_POOL') private readonly pool:Pool) {}
  @Get('alerts')
  async verificationAlerts(@Req() req:Request){
    if(!isWeb(req))throw invalid('Master admin access required.',403);
    await authenticatedAccount(this.pool,req,'admin');
    return administratorAlerts(this.pool);
  }
  @Post() @HttpCode(200)
  async trackPayout(@Req() req:Request){
    if(!isWeb(req))throw invalid('Master admin access required.',403);
    const admin=await authenticatedAccount(this.pool,req,'admin');
    try{return await trackExistingOrder(this.pool,pollingSettings(process.env),admin.id,req.body??{},await payoutWalletKey());}
    catch(e){if(e instanceof PhotonPayError){
      const code=(e as Error & {code:string}).code;
      throw invalid(code,['PRODUCTION_CREDENTIALS_REQUIRED','ORDER_REFERENCE_CONFLICT','ROUTE_APPROVAL_REQUIRED'].includes(code)?409:400);
    }throw e;}
  }
}

@Controller(['v1/admin','v1/mobile'])
export class AccountsController implements OnModuleInit {
  constructor(@Inject('NPAY_ACCOUNT_POOL') private readonly pool:Pool) {}
  private dummy='';
  private encryptionKey!:Buffer;
  private loginAttempts=0;
  private windowUntil=0;
  async onModuleInit(){
    this.encryptionKey=await onboardingKey(this.pool);
    this.dummy=await hashPassword(randomBytes(32).toString('hex'));
  }
  private async actor(req:Request,role?:string){
    return authenticatedAccount(this.pool,req,role);
  }
  @Post('login') @HttpCode(200)
  async login(@Req() req:Request,@Res({passthrough:true}) res:Response){
    channelGuard(req);
    if(Date.now()>=this.windowUntil){this.windowUntil=Date.now()+60000;this.loginAttempts=0;}
    if(++this.loginAttempts>40)throw invalid('Try signing in again in a minute.',429);
    const {email,password}=req.body??{};
    if(typeof email!=='string'||email.length>254||typeof password!=='string'||!password||password.length>128)throw invalid('Invalid email or password.',401);
    const {rows:[row]}=await this.pool.query('SELECT '+publicFields+',password_hash FROM npay_app.accounts WHERE email=$1',[email.trim().toLowerCase()]);
    const matches=await matchesPassword(password,row?.password_hash??this.dummy);
    if(!row||!matches||(isWeb(req)&&row.role!=='admin')||(process.env.NPAY_ENV==='staging'&&!isWeb(req)&&row.role!=='agent'))throw invalid('Invalid email or password.',401);
    const token=randomBytes(32).toString('base64url');
    const refreshToken=!isWeb(req)&&row.role==='agent'&&req.body?.refreshSession===true
      ?randomBytes(32).toString('base64url'):undefined;
    const db=await this.pool.connect();
    try{
      await db.query('BEGIN');
      const locked=await db.query(process.env.NPAY_ENV==='staging'
        ?'SELECT id FROM npay_app.lock_staging_login($1,$2) AS id'
        :'SELECT id FROM npay_app.accounts WHERE id=$1 AND password_hash=$2 FOR UPDATE',[row.id,row.password_hash]);
      if(!locked.rowCount)throw invalid('Sign in again.',401);
      if(row.role==='agent')await verifyAgentFactor(db,row.id,this.encryptionKey,req.body?.code);
      await db.query(`INSERT INTO npay_app.sessions(token_digest,account_id,channel,expires_at,refresh_digest,refresh_until)
        VALUES ($1,$2,$3,now()+CASE WHEN $4::bytea IS NULL THEN interval '8 hours' ELSE interval '15 minutes' END,
          $4,CASE WHEN $4::bytea IS NULL THEN NULL WHEN $5::boolean THEN 'infinity'::timestamptz ELSE now()+interval '30 days' END)`,
        [digest(token),row.id,channel(req),refreshToken?digest(refreshToken):null,req.body?.rememberDevice===true]);
      await db.query('COMMIT');
    }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
    const principal={id:row.id,name:row.name,email:row.email,role:row.role,agentCode:row.agentCode};
    if(isWeb(req)){res.cookie(cookie,token,{...cookieOptions,maxAge:8*3600000});return {principal};}
    res.set('Cache-Control','no-store');
    return {principal,token,refreshToken};
  }
  @Post('refresh') @HttpCode(200)
  async refresh(@Req() req:Request,@Res({passthrough:true}) res:Response){
    channelGuard(req);
    const presented=req.body?.refreshToken;
    if(isWeb(req)||typeof presented!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(presented))throw invalid('Sign in again.',401);
    const token=randomBytes(32).toString('base64url'),refreshToken=randomBytes(32).toString('base64url');
    const result=await this.pool.query(`UPDATE npay_app.sessions s
      SET token_digest=$2,refresh_digest=$3,expires_at=least(refresh_until,now()+interval '15 minutes')
      FROM npay_app.accounts a WHERE s.account_id=a.id AND a.role='agent' AND s.channel='mobile'
      AND refresh_digest=$1 AND refresh_until>clock_timestamp()`,[digest(presented),digest(token),digest(refreshToken)]);
    if(!result.rowCount)throw invalid('Sign in again.',401);
    res.set('Cache-Control','no-store');
    return {token,refreshToken};
  }
  @Get('me') me(@Req() req:Request){return this.actor(req);}
  @Post('logout') @HttpCode(200)
  async logout(@Req() req:Request,@Res({passthrough:true}) res:Response){
    channelGuard(req);
    await this.pool.query('DELETE FROM npay_app.sessions WHERE token_digest=$1 AND channel=$2',[sessionToken(req),channel(req)]);
    if(isWeb(req))res.clearCookie(cookie,cookieOptions);
    return {signedOut:true};
  }
  @Get('agent')
  async agent(@Req() req:Request){
    await this.actor(req,'admin');
    // Older mobile admin clients expect the original enrolled account.
    return {agent:(await this.pool.query("SELECT "+publicFields+" FROM npay_app.accounts WHERE role='agent' ORDER BY created_at,id LIMIT 1")).rows[0]??null};
  }
  @Get('agents')
  async agents(@Req() req:Request){
    await this.actor(req,'admin');
    const {rows}=await this.pool.query("SELECT "+publicFields+" FROM npay_app.accounts WHERE role='agent' ORDER BY created_at DESC,id DESC");
    return {agents:rows};
  }
  @Post('agent') @HttpCode(201)
  async createAgent(@Req() req:Request){
    const admin=await this.actor(req,'admin');
    try{return {agent:await createAgentAccount(this.pool,this.encryptionKey,admin.id,req.body)};}
    catch(error){const e=error as Error & {status?:number};if(e.status===400||e.status===409)throw invalid(e.message,e.status);throw error;}
  }
  @Post('top-ups') @HttpCode(200)
  async requestTopUp(@Req() req:Request){
    const agent=await this.actor(req,'agent');
    const amount=req.body?.amountMinor,key=req.get('Idempotency-Key');
    if(typeof amount!=='string'||!/^[1-9][0-9]{0,11}$/.test(amount)||!key||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key))throw invalid('Enter a positive AED amount.');
    return createTopUp(this.pool,agent.id,amount,key,req.body?.document,this.encryptionKey);
  }
  @Get('top-ups/missing-receipts')
  async missingReceipts(@Req() req:Request){
    return missingTopUpReceipts(this.pool,(await this.actor(req,'agent')).id);
  }
  @Post('top-ups/:id/receipt') @HttpCode(200)
  async attachReceipt(@Req() req:Request){
    const agent=await this.actor(req,'agent');
    return attachTopUpReceipt(this.pool,agent.id,this.requestId(req),req.body?.document,this.encryptionKey);
  }
  @Get('workspace/topups/:id/receipt')
  async downloadReceipt(@Req() req:Request,@Res() res:Response){
    if(!isWeb(req))throw invalid('Use the admin dashboard.',403);
    const admin=await this.actor(req,'admin'),id=this.requestId(req);
    const file=await downloadTopUpReceipt(this.pool,admin.id,id,this.encryptionKey);
    const extension=file.mime==='application/pdf'?'pdf':file.mime==='image/png'?'png':'jpg';
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",
      'Content-Type':file.mime,'Content-Disposition':'attachment; filename="top-up-'+id+'.'+extension+'"',
      'X-Receipt-SHA256':file.hash}).send(file.bytes);
  }
  private requestId(req:Request){
    const id=req.params.id;
    if(typeof id!=='string'||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw invalid('Invalid request reference.');
    return id.toLowerCase();
  }
}
@Controller('v1')
export class AccountHealthController {
  @Get('health') health(){return {status:'ready',application:'npay-accounts',features:{aedDeliveryQuotes:true}};}
}
