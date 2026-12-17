import {createCipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {accountInput,hashPassword} from './accounts.mjs';
import {stagingKey} from './staging.mjs';

const privateDir=new URL(import.meta.url.includes('/dist/database/')?'../../private/':'../private/',import.meta.url);
const keyPath=new URL('agent-onboarding-v1.key',privateDir);
const keyId=key=>createHash('sha256').update(key).digest('hex');

export async function onboardingKey(client){
  const {rows}=await client.query('SELECT key_id FROM npay_app.agent_onboarding UNION SELECT key_id FROM npay_app.top_up_receipts UNION SELECT key_id FROM npay_app.mobile_kyc_key');
  let key;
  if(process.env.NPAY_ENV==='staging')key=stagingKey(process.env,'NPAY_ONBOARDING_KEY');
  else try { key=await readFile(keyPath); }
  catch(error){
    if(error.code!=='ENOENT'||rows.length)throw Error('Restore the Npay onboarding encryption key before startup.');
    await mkdir(privateDir,{recursive:true});
    key=randomBytes(32);
    try { await writeFile(keyPath,key,{flag:'wx',mode:0o600}); }
    catch(e){ if(e.code!=='EEXIST')throw e; key=await readFile(keyPath); }
  }
  if(key.length!==32||rows.some(r=>r.key_id!==keyId(key)))throw Error('The Npay onboarding encryption key does not match the database.');
  return key;
}

const documentKinds=['idFront','idBack','tradeLicense','agreement'];
const invalid=message=>Object.assign(Error(message),{status:400});
function required(input,key,label,max){
  const value=typeof input?.[key]==='string'?input[key].trim():'';
  if(!value||value.length>max)throw invalid('Enter a valid '+label+'.');
  return value;
}
function expiry(input,key,label){
  const value=required(input,key,label,10);
  const date=new Date(value+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(date.valueOf())||date.toISOString().slice(0,10)!==value)throw invalid('Enter a valid '+label+'.');
  return value;
}
export function document(encoded){
  if(typeof encoded!=='string'||!encoded.length||encoded.length>2796204)throw invalid('Attach a PDF, JPEG or PNG of up to 2 MiB.');
  const bytes=Buffer.from(encoded,'base64');
  if(!bytes.length||bytes.length>2097152||bytes.toString('base64')!==encoded)throw invalid('Invalid document encoding or size.');
  const mime=bytes.subarray(0,5).equals(Buffer.from('%PDF-'))?'application/pdf':
    bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))?'image/png':
    bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))?'image/jpeg':null;
  if(!mime)throw invalid('Use a PDF, JPEG or PNG document.');
  return {bytes,mime};
}

export function seal(key,bytes,context){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(context));
  const data=Buffer.concat([cipher.update(bytes),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),data]);
}

export const insertAgent = "WITH account AS (INSERT INTO npay_app.accounts(id,name,email,password_hash,role) VALUES ($1,$2,$3,$4,'agent') ON CONFLICT (email) DO NOTHING RETURNING id,name,email,role,agent_code AS \"agentCode\"), "+
    "profile AS (INSERT INTO npay_app.agent_onboarding(account_id,created_by,profile_ciphertext,key_id) SELECT id,$5,$6,$7 FROM account RETURNING account_id), "+
    "docs AS (INSERT INTO npay_app.agent_documents(account_id,kind,mime_type,ciphertext) SELECT p.account_id,d.* FROM profile p CROSS JOIN unnest($8::text[],$9::text[],$10::bytea[]) d) SELECT * FROM account";

export async function createAgentAccount(pool,key,adminId,body){
  if(process.env.NPAY_ENV==='staging' && body?.syntheticConfirmation!=='confirmed')
    throw invalid('Confirm that the agent details and all four documents are synthetic.');
  const {name,email,password}=accountInput(body);
  const mobile=required(body,'mobile','mobile number',32);
  if(!/^\+?[0-9 ()-]+$/.test(mobile)||!(/^\d{7,15}$/).test(mobile.replace(/\D/g,'')))throw invalid('Enter a valid mobile number.');
  const emiratesId=required(body,'emiratesId','Emirates ID number',24).replace(/[- ]/g,'');
  if(!/^784\d{12}$/.test(emiratesId))throw invalid('Enter a 15-digit Emirates ID starting with 784.');
  const profile={mobile,emiratesId,nationality:required(body,'nationality','nationality',100),idExpiry:expiry(body,'idExpiry','Emirates ID expiry date'),
    address:required(body,'address','address',500),company:required(body,'company','company or shop name',200),
    licenseNumber:required(body,'licenseNumber','trade license number',100),licenseExpiry:expiry(body,'licenseExpiry','trade license expiry date'),
    businessAddress:required(body,'businessAddress','business address',500)};
  const documents=documentKinds.map(kind=>({kind,...document(body?.documents?.[kind])}));
  const agentId=randomUUID(),passwordHash=await hashPassword(password);
  const encryptedProfile=seal(key,Buffer.from(JSON.stringify(profile)),agentId+'/profile');
  const types=documents.map(d=>d.mime),encrypted=documents.map(d=>seal(key,d.bytes,agentId+'/'+d.kind));
  // Every insert depends on the previous RETURNING row. Conflicts produce no partial records.
  const {rows:[agent]}=await pool.query(
    process.env.NPAY_ENV==='staging' ? 'SELECT * FROM npay_app.create_staging_agent($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)' : insertAgent,
    [agentId,name,email,passwordHash,adminId,encryptedProfile,keyId(key),documentKinds,types,encrypted]);
  if(!agent)throw Object.assign(Error('An account already uses this email address.'),{status:409});
  return agent;
}
