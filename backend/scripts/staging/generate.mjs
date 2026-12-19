import {mkdir,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {resolve,relative,isAbsolute,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {stagingRoles} from '../../database/staging.mjs';

export function generate(host,origin,email,caFile,twilio) {
  if(!/^npay-staging(?:-[a-z0-9-]+)?\.[a-z0-9]+\.[a-z0-9-]+\.rds\.amazonaws\.com$/.test(host)||
    !/^https:\/\//.test(origin)||new URL(origin).origin!==origin||!/^\S+@\S+\.\S+$/.test(email))throw Error('Expected staging RDS hostname, bare HTTPS origin and staging admin email');
  const common={NPAY_ENV:'staging',NODE_ENV:'production',NPAY_PROVIDER_MODE:'sandbox',NPAY_ID_VERIFICATION_MODE:'manual',
    NPAY_AGENT_CASH_COLLECTION_ENABLED:'false',NPAY_LIVE_PAYOUTS_ENABLED:'false',NPAY_REAL_CUSTOMER_DATA_ENABLED:'true',
    NPAY_CUSTOMER_PHONE_VERIFICATION_REQUIRED:'true',
    NPAY_NONPROD_PHONE_TRANSFER_BYPASS:'false',NPAY_RDS_HOST:host,NPAY_RDS_CA_FILE:caFile};
  const urls={};
  for(const [key,user] of Object.values(stagingRoles))urls[key]='postgresql://'+user+':'+randomBytes(32).toString('hex')+'@'+host+':5432/npay_staging';
  const key=()=>randomBytes(32).toString('hex');
  const lookupKey=key();
  if(twilio){
    if(!/^AC[0-9a-f]{32}$/i.test(twilio.accountSid??'')||
       !/^[A-Za-z0-9]{32}$/.test(twilio.authToken??'')||
       !/^\+[1-9][0-9]{7,14}$/.test(twilio.from??''))throw Error('Invalid staging Twilio credentials');
    common.NPAY_TWILIO_ACCOUNT_SID=twilio.accountSid;
    common.NPAY_TWILIO_AUTH_TOKEN=twilio.authToken;
    common.NPAY_TWILIO_FROM=twilio.from;
  }
  else if(process.env.NPAY_TWILIO_ACCOUNT_SID||process.env.NPAY_TWILIO_AUTH_TOKEN||process.env.NPAY_TWILIO_FROM){
    const environmentTwilio={
      accountSid:process.env.NPAY_TWILIO_ACCOUNT_SID,
      authToken:process.env.NPAY_TWILIO_AUTH_TOKEN,
      from:process.env.NPAY_TWILIO_FROM,
    };
    if(!/^AC[0-9a-f]{32}$/i.test(environmentTwilio.accountSid??'')||
       !/^[A-Za-z0-9]{32}$/.test(environmentTwilio.authToken??'')||
       !/^\+[1-9][0-9]{7,14}$/.test(environmentTwilio.from??''))throw Error('Invalid staging Twilio credentials');
    common.NPAY_TWILIO_ACCOUNT_SID=environmentTwilio.accountSid;
    common.NPAY_TWILIO_AUTH_TOKEN=environmentTwilio.authToken;
    common.NPAY_TWILIO_FROM=environmentTwilio.from;
  }
  const migration={...common,NPAY_MIGRATION_DATABASE_URL:urls.NPAY_MIGRATION_DATABASE_URL};
  return {bootstrap:{...common,...urls},migration,initialize:{...migration,NPAY_ADMIN_EMAIL:email,NPAY_ADMIN_NAME:'Npay staging admin',NPAY_ADMIN_PASSWORD:key()},
    api:{...common,N_PAY_DB_URL:urls.N_PAY_DB_URL,NPAY_ADMIN_ORIGIN:origin,NPAY_BIND_HOST:'127.0.0.1',PORT:'4100',
      NPAY_LOOKUP_KEY:lookupKey,NPAY_ONBOARDING_KEY:key(),NPAY_PAYOUT_WALLET_KEY:key()},
    worker:{...common,NPAY_WORKER_DATABASE_URL:urls.NPAY_WORKER_DATABASE_URL,NPAY_ENCRYPTION_KEY:key(),NPAY_LOOKUP_KEY:lookupKey,NPAY_WEBHOOK_KEY:key()}};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [directory,host,origin,email]=process.argv.slice(2);
  if(!directory || !isAbsolute(directory)) throw Error('Choose a new absolute private directory outside the checkout');
  const repo=fileURLToPath(new URL('../../../',import.meta.url)), rel=relative(repo,resolve(directory));
  if(!rel.startsWith('..'+(process.platform==='win32'?'\\':'/'))&&!isAbsolute(rel))throw Error('Refusing to generate secrets inside the checkout');
  const groups=generate(host,origin,email,'/etc/npay/rds-ca.pem');
  await mkdir(directory,{mode:0o700});
  for(const [name,values] of Object.entries(groups))await writeFile(join(directory,name+'.json'),JSON.stringify(values),{mode:0o600,flag:'wx'});
  console.log('Generated staging secret bundles in the private directory. Store these once; retain keys across restarts.');
}
