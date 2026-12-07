import { randomBytes, createHash, createHmac, scryptSync, timingSafeEqual, createCipheriv, createDecipheriv } from 'node:crypto';
export const token = () => randomBytes(32).toString('hex');
export function enrollmentUri(email,secretHex){let bits=0,value=0,output='';const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';for(const byte of Buffer.from(secretHex,'hex')){value=(value<<8)|byte;bits+=8;while(bits>=5){output+=alphabet[(value>>>(bits-5))&31];bits-=5;}}if(bits)output+=alphabet[(value<<(5-bits))&31];return `otpauth://totp/${encodeURIComponent(`NpaySynthetic:${email}`)}?secret=${output}&issuer=NpaySynthetic&digits=6&period=30`;}
export const digest = value => createHash('sha256').update(value).digest('hex');
export function canonical(value) { if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;if(value!==null&&typeof value==='object')return `{${Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>`${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;return JSON.stringify(value); }
export const keyed = (value,key) => createHmac('sha256',key).update(value).digest('hex');
export function passwordHash(password) {
  if (typeof password !== 'string' || password.length < 14 || password.length > 128) throw new Error('Password must be 14–128 characters');
  const salt = token(); return `${salt}:${scryptSync(password,salt,64).toString('hex')}`;
}
export function passwordMatches(password,hash) {
  if (typeof password !== 'string' || password.length > 128 || !hash) return false;
  const [salt,value] = hash.split(':'); return timingSafeEqual(scryptSync(password,salt,64), Buffer.from(value,'hex'));
}
export function encrypt(value,key) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()]);
  return [iv.toString('hex'),cipher.getAuthTag().toString('hex'),data.toString('base64')].join('.');
}
export function decrypt(value,key) {
  const [iv,tag,data] = value.split('.'); const cipher = createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),Buffer.from(iv,'hex')); cipher.setAuthTag(Buffer.from(tag,'hex'));
  return JSON.parse(Buffer.concat([cipher.update(Buffer.from(data,'base64')),cipher.final()]).toString());
}
export function totp(secret,time=Date.now()) {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(time/30000)));
  const hash = createHmac('sha1',Buffer.from(secret,'hex')).update(counter).digest(), offset=hash[19]&15;
  return String((hash.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
export function validTotp(secret,code,time) { return typeof code==='string' && [-30000,0,30000].some(d => totp(secret,time+d)===code); }
export function signature(body,key) { return createHmac('sha256',key).update(body).digest('hex'); }
export function verifySignature(body,sig,key) { return /^[a-f0-9]{64}$/.test(sig||'') && timingSafeEqual(Buffer.from(signature(body,key),'hex'),Buffer.from(sig,'hex')); }
