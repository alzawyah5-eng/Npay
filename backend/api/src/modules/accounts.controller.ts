import {Controller,Get,Post,Req,Res,HttpCode,HttpException,Inject,OnModuleInit} from '@nestjs/common';
import type {Request,Response} from 'express';
import {randomBytes} from 'node:crypto';
import type {Pool} from 'pg';
import {createAgentAccount,onboardingKey} from '../../../database/onboarding.mjs';
import {digest,hashPassword,matchesPassword} from '../../../database/accounts.mjs';
import {pollingSettings} from '../../../packages/provider-photonpay/production.mjs';
import {trackExistingOrder,administratorAlerts} from '../../../packages/provider-photonpay/reconciliation.mjs';
import {PhotonPayError} from '../../../packages/provider-photonpay/protocol.mjs';
import {payoutWalletKey} from '../../../database/payout-wallet-key.mjs';

const publicFields='id,role,name,email';
const cookie='npay_admin_session';
const cookieOptions={httpOnly:true,sameSite:'strict' as const,path:'/v1/admin',secure:false};
const invalid=(text:string,status=400)=>new HttpException(text,status);
const isWeb=(req:Request)=>req.path.startsWith('/v1/admin/');
const channel=(req:Request)=>isWeb(req)?'admin':'mobile';
function channelGuard(req:Request){
  const origin=req.get('Origin');
  if(origin&&(!isWeb(req)||!['http://localhost:3000','http://127.0.0.1:3000'].includes(origin)))throw invalid('Origin denied.',403);
}
function sessionToken(req:Request){
  const value=isWeb(req)?req.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1)
    :req.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if(!value||!/^[A-Za-z0-9_-]{43}$/.test(value))throw invalid('Sign in again.',401);
  return digest(value);
}

export async function authenticatedAccount(pool:Pool,req:Request,role?:string){
  channelGuard(req);
  const {rows:[a]}=await pool.query(`SELECT a.id,a.name,a.email,a.role FROM npay_app.sessions s JOIN npay_app.accounts a ON a.id=s.account_id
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
    if(!row||!matches||(isWeb(req)&&row.role!=='admin'))throw invalid('Invalid email or password.',401);
    const token=randomBytes(32).toString('base64url');
    await this.pool.query("INSERT INTO npay_app.sessions(token_digest,account_id,channel,expires_at) VALUES($1,$2,$3,now()+interval '8 hours')",[digest(token),row.id,channel(req)]);
    const principal={id:row.id,name:row.name,email:row.email,role:row.role};
    if(isWeb(req)){res.cookie(cookie,token,{...cookieOptions,maxAge:8*3600000});return {principal};}
    return {principal,token};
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
    return {agent:(await this.pool.query("SELECT "+publicFields+" FROM npay_app.accounts WHERE role='agent'")).rows[0]??null};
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
    const {rows:[topUp]}=await this.pool.query(`INSERT INTO npay_app.top_up_requests(account_id,request_key,amount_minor) VALUES($1,$2,$3)
      ON CONFLICT(account_id,request_key) DO UPDATE SET request_key=excluded.request_key
      WHERE npay_app.top_up_requests.amount_minor=excluded.amount_minor RETURNING id,status,currency,amount_minor::text AS "amountMinor"`,[agent.id,key,amount]);
    if(!topUp)throw invalid('Request already used for a different amount.',409);
    return topUp;
  }
}
@Controller('v1')
export class AccountHealthController {
  @Get('health') health(){return {status:'ready',application:'npay-accounts'};}
}
