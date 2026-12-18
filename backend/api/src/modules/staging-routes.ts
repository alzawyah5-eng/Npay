import type {Request,Response,NextFunction} from 'express';

// Keep provider execution, notification callbacks, SMS and real registration closed.
// Route handlers still enforce the session, actor, resource scope and ledger proof.
const writes = [
  /^\/v1\/mobile\/finxplor\/customers\/[a-f0-9-]{36}\/recipients$/,
  /^\/v1\/admin\/(login|logout|agent|finxplor\/pricing|workspace\/wallets\/open)$/,
  /^\/v1\/admin\/agent-access\/[a-f0-9-]{36}\/(issue|revoke)$/,
  /^\/v1\/admin\/finxplor\/drafts\/[a-f0-9-]{36}\/review$/,
  /^\/v1\/admin\/workspace\/kyc\/[a-f0-9-]{36}\/(decision|mobile-profile|mobile-document|evidence|requirement)$/,
  /^\/v1\/admin\/workspace\/topups\/[a-f0-9-]{36}\/(prepare|approve|post|reject)$/,
  /^\/v1\/admin\/workspace\/wallets\/[a-f0-9-]{36}\/allocations\/[a-f0-9-]{36}$/,
  /^\/v1\/mobile\/(login|logout|refresh|top-ups|workspace\/language|workspace\/staging-customer)$/,
  /^\/v1\/mobile\/top-ups\/[a-f0-9-]{36}\/receipt$/,
  /^\/v1\/mobile\/agent-access\/(enrollment|confirm|disable|request-recovery|redeem)$/,
  /^\/v1\/mobile\/agent-requests\/(support|drafts|quote-review|wallet-quotes|wallet-quotes\/[a-f0-9-]{36}\/steps)$/,
  /^\/v1\/mobile\/finxplor\/(estimates|drafts|delivery-requests)$/,
  /^\/v1\/mobile\/finxplor\/simulation-quotes(?:\/[a-f0-9-]{36}\/steps)?$/,
  /^\/v1\/mobile\/workspace\/customers\/[a-f0-9-]{36}\/beneficiaries$/,
];

export function stagingRoutes(req:Request,res:Response,next:NextFunction) {
  const path=req.path;
  const read=req.method==='GET' && (path==='/v1/health' || path.startsWith('/v1/admin/') ||
    /^\/v1\/mobile\/(me$|top-ups\/missing-receipts$|agent-access\/security$|agent-requests\/drafts$|workspace\/|finxplor\/)/.test(path));
  const write=req.method==='POST' && writes.some(pattern=>pattern.test(path));
  if(!read&&!write)return res.status(403).json({message:'Disabled in staging.'});
  const origin=req.get('Origin');
  if((origin || (write && path.startsWith('/v1/admin/'))) && origin!==process.env.NPAY_ADMIN_ORIGIN)
    return res.sendStatus(403);
  next();
}
