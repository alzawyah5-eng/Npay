import {createHash, createPublicKey} from 'node:crypto';
import {requireValue} from './protocol.mjs';

export const productionPlatformPin = '0f464c01f0397f0c8d77c8038dae238d8e7570df103ea9cfba748e3093900e49';
// A security-reviewed release must add a member-specific, expiring approval here.
// Environment settings alone cannot authorize the legacy verification algorithm.
const approvedExceptions = Object.freeze([]);

// Pure decision evaluator. The runtime key loader always uses the reviewed records above.
export function activePlatformApproval(approvals, memberId, enabled, now) {
  if (enabled !== 'true' || typeof memberId !== 'string' || !/^[1-9]\d{0,18}$/.test(memberId)) return undefined;
  return approvals.find(a => a.memberId === memberId && a.fingerprint === productionPlatformPin &&
    typeof a.reference === 'string' && a.reference.trim() && Number.isFinite(Date.parse(a.expiresAt)) && now < Date.parse(a.expiresAt));
}

export function platformVerificationKey(value, {environment, memberId, enabled}) {
  const text = value?.replace(/\\r\\n|\\n/g, '\n').trim();
  requireValue(text && text.length <= 32768, 'PLATFORM_KEY_MISSING');
  const pem = /^-----BEGIN PUBLIC KEY-----\s+([A-Za-z0-9+/=\s]+?)\s+-----END PUBLIC KEY-----$/.exec(text);
  const encoded = (pem?.[1] ?? text).replace(/\s/g, '');
  requireValue(/^[A-Za-z0-9+/]+={0,2}$/.test(encoded), 'PLATFORM_KEY_FORMAT');
  const der = Buffer.from(encoded, 'base64');
  requireValue(der.toString('base64') === encoded, 'PLATFORM_KEY_FORMAT');
  const key = createPublicKey({key: der, format: 'der', type: 'spki'});
  requireValue(key.asymmetricKeyType === 'rsa' && key.export({format:'der',type:'spki'}).equals(der), 'PLATFORM_KEY_FORMAT');
  const fingerprint = createHash('sha256').update(der).digest('hex');
  const bits = key.asymmetricKeyDetails.modulusLength;
  if (environment === 'sandbox') {
    requireValue(bits >= 1024 && fingerprint !== productionPlatformPin, 'PLATFORM_KEY_SCOPE');
    return {key, status:'SANDBOX', bits, fingerprint};
  }
  requireValue(environment === 'production' && fingerprint === productionPlatformPin && bits === 1024, 'PLATFORM_KEY_PIN_MISMATCH');
  const approval = activePlatformApproval(approvedExceptions,memberId,enabled,Date.now());
  if (!approval) return {status:'PIN_MATCHED_EXCEPTION_DISABLED', fingerprint, bits};
  return {key, status:'APPROVED_VERIFY_ONLY', fingerprint, bits, expiresAt:approval.expiresAt};
}
