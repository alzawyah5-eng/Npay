import {constants, sign, verify, createHash} from 'node:crypto';

export class PhotonPayError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export function requireValue(condition, code = 'INVALID_PROVIDER_DATA') {
  if (!condition) throw new PhotonPayError(code);
}

export const currencies = ['AED', 'USD', 'EUR', 'BDT', 'PHP'];
const maxMinor = 9223372036854775807n;
export const maxBodyBytes = 256 * 1024;

export function currency(value) {
  requireValue(currencies.includes(value));
  return value;
}

export function reference(value) {
  requireValue(typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value));
  return value;
}

export function positiveId(value) {
  requireValue(typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= maxMinor);
  return value;
}

export function fromMajor(code, value, {signed = false} = {}) {
  currency(code);
  requireValue(typeof value === 'string' && /^-?(0|[1-9]\d{0,16})(\.\d{1,2}0*)?$/.test(value));
  const negative = value.startsWith('-');
  requireValue(!negative || signed);
  const [whole, fraction = ''] = (negative ? value.slice(1) : value).split('.');
  const magnitude = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
  const minor = negative ? -magnitude : magnitude;
  requireValue(minor <= maxMinor && minor >= -maxMinor - 1n);
  return {currency: code, amountMinor: String(minor)};
}

export function toMajor(minor) {
  positiveId(minor);
  const value = minor.padStart(3, '0');
  return JSON.rawJSON(value.slice(0, -2).replace(/^0+(?=\d)/, '') + '.' + value.slice(-2));
}

export function exactJSON(raw) {
  try {
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(raw),
      (_key, value, context) => typeof value === 'number' ? context.source : value);
  } catch {
    throw new PhotonPayError('INVALID_PROVIDER_DATA');
  }
}

export function signature(bytes, key) {
  requireValue(key?.type === 'private' && key.asymmetricKeyType === 'rsa' &&
    key.asymmetricKeyDetails.modulusLength >= 2048, 'MERCHANT_SIGNING_KEY_REQUIRED');
  try {
    return sign('RSA-MD5', bytes, {key, padding: constants.RSA_PKCS1_PADDING}).toString('base64');
  } catch {
    throw new PhotonPayError('SIGNING_UNAVAILABLE');
  }
}

// An authenticated signal to look up the original order. The headers are not signed.
export function verifyPayoutNotification({raw, headers, publicKey, memberId}) {
  requireValue(publicKey && Buffer.isBuffer(raw) && raw.length <= maxBodyBytes, 'INVALID_NOTIFICATION');
  const fields = new Headers(headers);
  const sig = fields.get('x-pd-sign');
  requireValue(fields.get('x-pd-notification-catagory') === 'Payout' &&
    fields.get('x-pd-notification-type') === 'order' && sig && sig.length <= 2048 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(sig), 'INVALID_NOTIFICATION');
  let authentic = false;
  try {
    authentic = verify('RSA-MD5', raw, {key: publicKey, padding: constants.RSA_PKCS1_PADDING}, Buffer.from(sig, 'base64'));
  } catch { /* Invalid or unsupported key. */ }
  requireValue(authentic, 'INVALID_NOTIFICATION');
  const event = exactJSON(raw);
  requireValue(event && event.memberId === positiveId(memberId), 'MEMBER_MISMATCH');
  return {requestNo: reference(event.requestNo), payoutOrderNo: reference(event.payoutOrderNo),
    digest: createHash('sha256').update(raw).digest('hex')};
}

export function productionAccessRejection(httpStatus, providerCode, message) {
  if (httpStatus !== 401 && httpStatus !== 403) return;
  if (providerCode === 'union-oauth2-self:29509' && /\bapi\b/i.test(message) && /permission/i.test(message))
    return 'PROVIDER_API_PERMISSION_DENIED';
  if (providerCode === '1001' && /invalid.sign|signature.{0,16}(?:invalid|incorrect)/i.test(message))
    return 'PROVIDER_SIGNATURE_REJECTED';
}

export async function readReply(response) {
  const rejected = new PhotonPayError(response.status === 401 ? 'PROVIDER_TOKEN_REJECTED' : 'PROVIDER_RESPONSE_REJECTED');
  rejected.httpStatus = response.status;
  if (!response.body || Number(response.headers.get('content-length')) > maxBodyBytes) {
    await response.body?.cancel();
    throw rejected;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    requireValue(size <= maxBodyBytes, 'PROVIDER_RESPONSE_TOO_LARGE');
    chunks.push(chunk);
  }
  let reply;
  try { reply = exactJSON(Buffer.concat(chunks)); } catch (error) {
    if (response.ok) throw error;
    throw rejected;
  }
  if (!response.ok || reply?.code !== '0000' || reply.data == null) {
    if (typeof reply?.code === 'string' && /^(?:union-oauth2-(?:local|self):|[A-Z]{1,8})?[0-9]{3,6}$/.test(reply.code)) rejected.providerCode = reply.code;
    const message = typeof reply?.msg === 'string' ? reply.msg : '';
    const access = productionAccessRejection(response.status,rejected.providerCode,message);
    if (access) {
      const error = new PhotonPayError(access);
      error.httpStatus = response.status;
      error.providerCode = rejected.providerCode;
      throw error;
    }
    if (/\bIP\b/i.test(message) && /white\s*list|allow\s*list|not allowed|not authorized|forbidden/i.test(message)) {
      rejected.reason = 'IP_ACCESS_DENIED';
    } else if (/invalid (?:client|credentials)|incorrect (?:app|client) secret/i.test(message)) {
      rejected.reason = 'CREDENTIALS_REJECTED';
    } else if (/^invalid parameter\.?$/i.test(message)) {
      rejected.reason = 'INVALID_PARAMETER';
    }
    throw rejected;
  }
  return reply;
}
