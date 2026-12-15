import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {generateRegistrationOptions,generateAuthenticationOptions,verifyRegistrationResponse,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {decodeAttestationObject} from '@simplewebauthn/server/helpers';

export const hash=value=>createHash('sha256').update(value).digest();
export const opaque=()=>randomBytes(32).toString('base64url');
const fail=()=>{throw Error('Operator authentication failed');};

export function operatorCeremonies(db,issuerKey,origin,rpName='Npay local') {
  const challenges=new Map();
  const expectedRPID='localhost',supportedAlgorithmIDs=[-7,-257];
  async function row(sql,args){return (await db.query(sql,args)).rows[0];}
  function remember(options,action,extra={}){
    const now=Date.now();
    for(const [id,c] of challenges)if(c.until<=now)challenges.delete(id);
    if(challenges.size>=100)fail();
    const ceremony=randomUUID();
    challenges.set(ceremony,{action,challenge:options.challenge,until:now+120000,...extra});
    return {ceremony,options};
  }
  function take(id,action){
    const c=challenges.get(id);
    challenges.delete(id);
    if(!c||c.until<=Date.now()||action!==c.action)fail();
    return {c,checks:{expectedOrigin:origin,expectedRPID,expectedChallenge:c.challenge,requireUserVerification:true}};
  }
  return {
    async enrollOptions({invitation}){
      if(typeof invitation!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(invitation))fail();
      const invite=hash(invitation);
      const user=await row('SELECT * FROM npay_private.local_passkey_invite($1,$2)',[issuerKey,invite]);
      if(!user)fail();
      const options=await generateRegistrationOptions({rpName,rpID:expectedRPID,
        userID:Buffer.from(user.id),userName:user.operator_name,userDisplayName:user.operator_name,
        attestationType:'none',supportedAlgorithmIDs,timeout:120000,authenticatorSelection:{residentKey:'required',userVerification:'required'}});
      return remember(options,'enroll',{handle:user.id,invite});
    },
    async enroll({ceremony,response}){
      const {c,checks}=take(ceremony,'enroll');
      // This issuer requests anonymous attestation and does not perform vendor certificate lookups.
      const attestation=decodeAttestationObject(Buffer.from(response.response.attestationObject,'base64url'));
      if(attestation.get('fmt')!=='none')fail();
      const verified=await verifyRegistrationResponse({...checks,response,supportedAlgorithmIDs});
      if(!verified.verified||!verified.registrationInfo?.userVerified)fail();
      const credential=verified.registrationInfo.credential;
      await db.query('SELECT npay_private.local_passkey_enroll($1,$2,$3,$4,$5,$6)',
        [issuerKey,c.handle,c.invite,credential.id,Buffer.from(credential.publicKey),credential.counter]);
      return {enrolled:true};
    },
    async loginOptions(){
      return remember(await generateAuthenticationOptions({rpID:expectedRPID,userVerification:'required',timeout:120000}),'login');
    },
    async login({ceremony,response}){
      const {c,checks}=take(ceremony,'login');
      if(typeof response?.id!=='string'||!/^[A-Za-z0-9_-]{1,1400}$/.test(response.id))fail();
      const k=await row('SELECT * FROM npay_private.local_passkey_lookup($1,$2)',[issuerKey,response.id]);
      if(!k||response.response?.userHandle!==Buffer.from(k.id).toString('base64url'))fail();
      const verified=await verifyAuthenticationResponse({...checks,response,credential:{
        id:response.id,publicKey:new Uint8Array(k.public_key),counter:Number(k.sign_count)}});
      if(!verified.verified||!verified.authenticationInfo.userVerified)fail();
      const token=opaque();
      const session=await row('SELECT * FROM npay_private.issue_local_operator_session($1,$2,$3,$4,$5,$6,$7)',
        [issuerKey,k.id,response.id,k.sign_count,verified.authenticationInfo.newCounter,hash(c.challenge),hash(token)]);
      return {token,role:session.operator_role,expiresAt:session.expires_at.toISOString()};
    },
    async logout({token}){
      if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))fail();
      await db.query('SELECT npay_private.end_local_operator_session($1)',[hash(token)]);
      return {signedOut:true};
    }
  };
}
