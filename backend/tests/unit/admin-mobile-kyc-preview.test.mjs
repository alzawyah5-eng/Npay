import test from 'node:test';
import assert from 'node:assert/strict';
import {createCipheriv,createHash,randomBytes} from 'node:crypto';
import {decryptMobileKycDocument,decryptMobileKycProfile} from '../../dist/api/src/modules/admin-workspace.controller.js';

function seal(key,plain,context){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(context));
  const data=Buffer.concat([cipher.update(plain),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),data]);
}
const digest=bytes=>createHash('sha256').update(bytes).digest();
const status=e=>e?.getStatus?.();
function caught(run){let error;try{run();}catch(e){error=e;}assert.ok(error,'expected the preview to fail closed');return error;}

test('admin KYC preview authenticates encrypted synthetic PNG and JPEG before returning bytes',()=>{
  const key=randomBytes(32),context='synthetic-account/synthetic-request/front';
  for(const [mime,signature] of [['image/png','89504e470d0a1a0a'],['image/jpeg','ffd8ff']]){
    const plain=Buffer.concat([Buffer.from(signature,'hex'),Buffer.from('NPAY SYNTHETIC TEST IMAGE')]);
    const result=decryptMobileKycDocument(key,seal(key,plain,context),digest(plain),context);
    assert.equal(result.mime,mime);
    assert.deepEqual(Buffer.from(result.image,'base64'),plain);
  }
});

test('admin KYC preview fails closed on wrong key context, modified ciphertext, digest, type, and size',()=>{
  const key=randomBytes(32),otherKey=randomBytes(32),context='synthetic-account/synthetic-request/back';
  const plain=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.from('NPAY SYNTHETIC TEST IMAGE')]);
  const encrypted=seal(key,plain,context),expected=digest(plain);
  for(const [candidate,hash,aad] of [
    [seal(otherKey,plain,context),expected,context],
    [seal(key,plain,context),randomBytes(32),context],
    [encrypted,expected,'wrong-case-or-side'],
    [seal(key,Buffer.from('not an image'),context),digest(Buffer.from('not an image')),context],
    [Buffer.alloc(28),expected,context],
  ]) assert.equal(status(caught(()=>decryptMobileKycDocument(key,candidate,hash,aad))),409);
  const modified=Buffer.from(encrypted);modified[modified.length-1]^=1;
  assert.equal(status(caught(()=>decryptMobileKycDocument(key,modified,expected,context))),409);
});

test('admin KYC profile preview authenticates and parses only encrypted synthetic object data',()=>{
  const key=randomBytes(32),context='synthetic-account/synthetic-request/profile';
  const profile=Buffer.from(JSON.stringify({name:'Synthetic Customer',nationality:'ZZ'}));
  assert.deepEqual(decryptMobileKycProfile(key,seal(key,profile,context),context),{name:'Synthetic Customer',nationality:'ZZ'});
  assert.equal(status(caught(()=>decryptMobileKycProfile(key,seal(key,profile,context),'wrong-context'))),409);
  assert.equal(status(caught(()=>decryptMobileKycProfile(key,seal(key,Buffer.from('[]'),context),context))),409);
});
