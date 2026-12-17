import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {verifyContainer} from '../../scripts/local/dedicated-container.mjs';
import {seal} from '../../database/onboarding.mjs';
import {decryptMobileKycDocument,decryptMobileKycProfile} from '../../dist/api/src/modules/admin-workspace.controller.js';

// Every fixture is generated in this transaction; the connection rolls all changes back.
verifyContainer();
const ids=Object.fromEntries(['org','foreign','admin','branch','mobile','maker','checker','reviewer','cust','kyc','request','front','back','funding','provider','topup','allocation','legacyRecovery','foreignMaker','otherCase'].map(k=>[k,randomUUID()]));
const id=k=>"'"+ids[k]+"'::uuid";
const proof=k=>"sha256(convert_to('"+ids[k]+"','UTF8'))";
const kycKey=await readFile(new URL('../../private/agent-onboarding-v1.key',import.meta.url));
const frontBytes=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.from('NPAY SYNTHETIC KYC FRONT')]);
const backBytes=Buffer.concat([Buffer.from('ffd8ff','hex'),Buffer.from('NPAY SYNTHETIC KYC BACK')]);
const testProfile={name:'Synthetic KYC Customer',phone:'+999000000001',emiratesId:'784000000000001',nationality:'ZZ',residence:'ZZ',dateOfBirth:'1990-01-01',issueDate:'2024-01-01',expiryDate:'2099-01-01',address:'Synthetic address',occupation:'Synthetic test'};
const frontCipher=seal(kycKey,frontBytes,ids.mobile+'/'+ids.request+'/front');
const backCipher=seal(kycKey,backBytes,ids.mobile+'/'+ids.request+'/back');
const profileCipher=seal(kycKey,Buffer.from(JSON.stringify(testProfile)),ids.mobile+'/'+ids.request+'/profile');
const hex=value=>value.toString('hex');
const o=id('org'),ad=id('admin'),mobile=id('mobile'),agent="(SELECT agent_id FROM npay_private.dashboard_agents WHERE account_id="+mobile+")";
const actor="(SELECT principal_id FROM npay_private.dashboard_agents WHERE account_id="+mobile+")";
const web='SET LOCAL SESSION AUTHORIZATION npay_accounts;',priv='RESET SESSION AUTHORIZATION;';
const verify=(condition,title)=>"DO $$ BEGIN IF ("+condition+") IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed'; END IF; END $$; SELECT 'PASS "+title+"';";
const denied=(stmt,exception,title)=>"DO $$ BEGIN BEGIN PERFORM "+stmt+"; RAISE EXCEPTION 'Unexpected success'; EXCEPTION WHEN "+exception+" THEN NULL; END; END $$; SELECT 'PASS "+title+"';";
const read=k=>"npay_private.dashboard_read("+ad+",'"+k+"',NULL,NULL)";
const registeredWallets=(accounts,at='NULL',after='NULL')=>
  "npay_private.dashboard_agent_wallets("+[ad,accounts,at,after].join(',')+")";
const fund=(role,action,v,reason='NULL',minor=2000)=>"npay_private.dashboard_funding("+[ad,proof(role),"'"+action+"'",id('topup'),v,mobile,minor,reason].join(',')+")";
const review="(npay_private.dashboard_topups("+ad+",NULL,NULL)->'items'->0)";
const evidence="npay_private.dashboard_topup_evidence("+ad+","+id('topup')+")";
const verdict=(version,decision='APPROVED')=>"npay_private.dashboard_kyc("+[ad,proof('reviewer'),id('kyc'),version,"'"+decision+"'","'Fixture assessment'"].join(',')+")";
const kycRequirementKeys=['profile_name','profile_phone','profile_emirates_id','profile_nationality','profile_residence','profile_date_of_birth','profile_issue_date','profile_expiry_date','profile_address','profile_occupation','front_document','back_document','government_id','aml_review','identity_match','sanctions_screening','phone_verification','consent'];
const checklistPayload=(overrides={})=>JSON.stringify(Object.fromEntries(kycRequirementKeys.map(key=>[key,{result:overrides[key]??'PASS',reason:'Synthetic reviewer evidence'}]))).replaceAll("'","''");
const checklistCall=(key,overrides={})=>`npay_private.dashboard_mobile_review_checklist(${ad},${proof('reviewer')},${id('kyc')},'${checklistPayload(overrides)}'::jsonb,'Synthetic compliance checklist','${key}'::uuid)`;
const firstChecklistKey=randomUUID(),finalChecklistKey=randomUUID();
const link="npay_private.dashboard_wallet_link("+ad+","+mobile+")";
const direct=(who,op,amount,v)=>"npay_private.dashboard_allocation("+[ad,proof(who),link,id('allocation'),"'"+op+"'",amount,v].join(',')+")";
const legacy=(who,op,amount,v)=>"npay_private.dashboard_allocation("+[ad,proof(who),link,id('legacyRecovery'),"'"+op+"'",amount,v].join(',')+")";
const sql=`BEGIN;
SET LOCAL statement_timeout='30s';
INSERT INTO npay.organizations(id,name) VALUES(${o},'Rollback-only Npay workspace test'),(${id('foreign')},'Other isolated scope');
INSERT INTO npay.branches(id,organization_id,name,country) VALUES(${id('branch')},${o},'Fixture','AE');
INSERT INTO npay_private.dashboard_scopes(admin_id,organization_id) VALUES(${ad},${o});
INSERT INTO npay_app.accounts(id,role,name,email,password_hash) VALUES(${id('mobile')},'agent','Synthetic KYC agent',${id('mobile')}::text||'@example.invalid','TEST-NO-LOGIN');
${['maker','checker','reviewer'].map(r=>"INSERT INTO npay.principals(id,organization_id,subject,role) VALUES("+id(r)+","+o+",'fixture-"+r+"','"+(r==='reviewer'?'compliance':r)+"'); INSERT INTO npay.sessions(organization_id,principal_id,token_digest,mfa_at,expires_at) VALUES("+o+","+id(r)+","+proof(r)+",now(),now()+interval '5 minutes');").join('\n')}
INSERT INTO npay.principals(id,organization_id,subject,role) VALUES(${id('foreignMaker')},${id('foreign')},'fixture-foreign-maker','maker');
INSERT INTO npay.sessions(organization_id,principal_id,token_digest,mfa_at,expires_at) VALUES(${id('foreign')},${id('foreignMaker')},${proof('foreignMaker')},now(),now()+interval '5 minutes');
INSERT INTO npay.provider_accounts(id,organization_id,account_ref,currency) VALUES(${id('provider')},${o},'SYNTHETIC-NO-NETWORK','AED');
INSERT INTO npay.balance_snapshots(organization_id,provider_id,available_minor,as_of,settled_watermark,actor_id,source,digest)
 VALUES(${o},${id('provider')},200000,now(),0,${id('maker')},'ROLLBACK_FIXTURE',${proof('provider')});
INSERT INTO npay.funding_evidence(id,organization_id,amount_minor,actor_id,checker_id,verified_at,source,digest) VALUES
 (${id('funding')},${o},100000,${id('maker')},${id('checker')},now(),'ROLLBACK_FIXTURE',${proof('funding')});
INSERT INTO npay.ledger_accounts(organization_id,code,book,currency) SELECT ${o},unnest(ARRAY['CAPACITY_SOURCE','TREASURY_AVAILABLE','CAPACITY_CONSUMED']),'CAPACITY','AED';
SET LOCAL SESSION AUTHORIZATION npay_api;
SELECT npay_private.bind_actor(${id('checker')}); SELECT npay_private.issue_capacity(${id('funding')},'issue-test-fixture');
${priv}
${web}
${denied("npay_private.dashboard_read("+id('foreign')+",'kyc',NULL,NULL)",'no_data_found','Unknown web account denied')}
SELECT npay_private.dashboard_open_wallet(${ad},${mobile},${id('branch')},40000);
SELECT npay_private.dashboard_open_wallet(${ad},${mobile},${id('branch')},40000);
${verify("jsonb_array_length("+read('wallets')+"->'items')=1 AND "+read('wallets')+"->'items'->0->>'availableMinor'='0'",'Wallet opens once with zero capacity')}
SAVEPOINT wallet_directory;
${priv}
INSERT INTO npay.agents(organization_id,branch_id,code,status,limit_minor,created_at)
 SELECT ${o},${id('branch')},'historical-'||n,'ACTIVE',10000,now()+interval '1 minute'
 FROM generate_series(1,55) n;
${web}
SELECT npay_private.dashboard_open_wallet(${ad},${id('otherCase')},${id('branch')},10000);
${verify("jsonb_array_length("+registeredWallets("ARRAY["+mobile+"]")+"->'items')=1 AND "+registeredWallets("ARRAY["+mobile+"]")+"->'items'->0->>'accountId'="+mobile+"::text",'Directory filters registered IDs and wallet links before pagination')}
${verify("jsonb_array_length("+registeredWallets("ARRAY[]::uuid[]")+"->'items')=0",'Empty agent directory returns no wallets')}
${verify(`(WITH allowed AS (SELECT ARRAY[${mobile},${id('otherCase')}] AS ids),
  first_page AS (SELECT ids, ${registeredWallets('ids')}->'items' AS items FROM allowed)
  SELECT jsonb_array_length(items)=2 AND
    ${registeredWallets('ids',"(items->0->>'createdAt')::timestamptz","(items->0->>'id')::uuid")}->'items'=jsonb_build_array(items->1)
  FROM first_page)`,'Wallet cursor advances between registered wallets with the same timestamp')}
ROLLBACK TO wallet_directory;
${denied("(SELECT count(*) FROM npay.customers)",'insufficient_privilege','Account runtime denied direct customer table access')}
${denied("(SELECT count(*) FROM npay_private.local_passkey_lookup("+proof('admin')+",'fixture-unknown'))",'insufficient_privilege','Account runtime cannot use passkey lookup without issuer proof')}
${denied(fund('foreignMaker','prepare',1),'insufficient_privilege','Valid maker from another organization denied')}
${denied(fund('admin','prepare',1),'insufficient_privilege','Unrecognized operator proof denied')}
SAVEPOINT insufficient_funding;
SELECT ${fund('maker','prepare',1,'NULL',100001)};
SELECT ${fund('checker','approve',2)};
${denied(fund('checker','post',3),'check_violation','Insufficient treasury blocks posting')}
${verify(evidence+"->>'shortfallMinor'='1'",'Preview reports exact treasury shortfall in minor units')}
${verify(review+"->>'status'='APPROVED' AND "+review+"->>'journalId' IS NULL AND "+read('wallets')+"->'items'->0->>'availableMinor'='0'",'Unfunded posting leaves the original approval open and wallet unchanged')}
ROLLBACK TO insufficient_funding;
${verify(fund('maker','prepare',1)+"='IN_REVIEW'",'Mobile request attached to its mapped wallet')}
${verify(evidence+"->>'backingStatus'='CURRENT' AND "+evidence+"->'recentFunding'->0->>'issuanceJournalId' IS NOT NULL",'Evidence shows usable snapshot and independent treasury issuance')}
${denied("npay_private.dashboard_topup_evidence("+ad+","+id('foreign')+")",'no_data_found','Unknown request cannot reveal treasury evidence')}
SAVEPOINT foreign_scope;
${priv}
INSERT INTO npay_private.dashboard_scopes(admin_id,organization_id) VALUES(${id('foreignMaker')},${id('foreign')});
${web}
${denied("npay_private.dashboard_topup_evidence("+id('foreignMaker')+","+id('topup')+")",'no_data_found','Another scoped administrator cannot view request evidence')}
ROLLBACK TO foreign_scope;
${verify(review+"->>'allocationStatus'='REQUESTED' AND "+review+"->>'status'='IN_REVIEW'",'Register exposes the linked allocation for review')}
SAVEPOINT reject_review;
${denied(fund('checker','reject',1,"'Duplicate request'"),'check_violation','Stale rejection denied')}
${verify(fund('checker','reject',2,"'Duplicate request'")+"='REJECTED'",'Rejecting a prepared request closes its allocation')}
${verify(fund('checker','reject',2,"'Duplicate request'")+"='REJECTED'",'Exact rejection replay succeeds')}
${denied(fund('checker','reject',2,"'Changed reason'"),'check_violation','Conflicting rejection replay denied')}
${verify(review+"->>'reason'='Duplicate request' AND "+review+"->>'allocationStatus'='REJECTED' AND "+review+"->>'journalId' IS NULL",'Reason retained and no journal for rejection')}
${denied(fund('checker','approve',3),'check_violation','Rejected funding cannot be approved')}
ROLLBACK TO reject_review;
${denied(fund('maker','approve',2),'insufficient_privilege','Maker cannot approve')}
${verify(fund('checker','approve',2)+"='APPROVED' AND "+read('wallets')+"->'items'->0->>'availableMinor'='0'",'Independent approval does not credit capacity')}
SAVEPOINT failed_post;
${priv}
UPDATE npay.topup_requests SET status='POST_FAILED' WHERE id=${id('topup')};
${web}
${verify(fund('checker','post',3)+"='POSTED'",'Post-failed recovery uses the original approved intent')}
${verify(fund('maker','post',3)+"='POSTED' AND "+read('wallets')+"->'items'->0->>'availableMinor'='2000'",'Posting replay by another authorized operator cannot double credit')}
ROLLBACK TO failed_post;
${verify(fund('checker','post',3)+"='POSTED'",'Ledger posts approved allocation')}
${priv}
INSERT INTO npay.balance_snapshots(organization_id,provider_id,available_minor,as_of,settled_watermark,actor_id,source,digest)
 VALUES(${o},${id('provider')},100000,clock_timestamp(),0,${id('maker')},'ROLLBACK_FIXTURE',${proof('otherCase')});
${web}
${verify(evidence+"->>'backingStatus'='USED_AT_POSTING' AND "+evidence+"->'snapshot'->>'sha256'=encode("+proof('provider')+",'hex')",'Posted review retains original snapshot even after newer observation')}
${verify(fund('checker','post',3)+"='POSTED' AND "+read('wallets')+"->'items'->0->>'availableMinor'='2000'",'Posting replay preserves balance')}
${denied("npay_private.dashboard_wallet_activity("+ad+","+id('foreign')+")",'no_data_found','Unscoped wallet history denied')}
${verify(direct('maker','RECOVER',500,'NULL')+"='REQUESTED'",'Recovery opens a separate intent')}
${denied(direct('maker','RECOVER',600,'NULL'),'unique_violation','Request replay cannot change recovery amount')}
${verify(direct('checker','approve','NULL',1)+"='POSTED'",'Independent checker approval atomically recovers unused capacity')}
${verify(direct('checker','approve','NULL',1)+"='POSTED' AND "+read('wallets')+"->'items'->0->>'availableMinor'='1500'",'Recovery approval replay leaves exact wallet balance')}
${priv}
${verify("(SELECT count(*) FROM npay.journals WHERE organization_id="+o+" AND event_ref='allocation/'||"+id('allocation')+"::text)=1 AND (SELECT balance_minor FROM npay.ledger_accounts WHERE organization_id="+o+" AND code='TREASURY_AVAILABLE' AND agent_id IS NULL)=98500",'Recovery creates one wallet-to-treasury journal without provider funding evidence')}
${web}
${verify(legacy('maker','RECOVER',500,'NULL')+"='REQUESTED'",'Legacy approved recovery starts as an independent request')}
${priv}
UPDATE npay.allocations SET status='APPROVED',checker_id=${id('checker')},version=version+1 WHERE id=${id('legacyRecovery')};
${web}
${verify(legacy('checker','post','NULL',2)+"='POSTED'",'Previously approved recovery completes without Treasury funding evidence')}
${verify(legacy('checker','post','NULL',2)+"='POSTED' AND "+read('wallets')+"->'items'->0->>'availableMinor'='1000'",'Recovery completion retry is idempotent and leaves the exact balance')}
${priv}
${verify("(SELECT count(*) FROM npay.journals WHERE organization_id="+o+" AND event_ref='allocation/'||"+id('legacyRecovery')+"::text)=1",'Legacy recovery posts one immutable journal')}
${web}
${verify("jsonb_array_length(npay_private.dashboard_wallet_activity("+ad+","+link+")->'allocations')=3 AND NOT EXISTS(SELECT FROM jsonb_array_elements(npay_private.dashboard_wallet_activity("+ad+","+link+")->'allocations') i WHERE i->>'journalId' IS NULL)",'History contains all posted allocation and recovery journals')}
${priv}
INSERT INTO npay.customers(id,organization_id,agent_id,uin,actor_id,encrypted_profile,key_version,dedup_version,identifier_hmac,phone_verified_at,consent_at)
 VALUES(${id('cust')},${o},${agent},gen_random_uuid(),${actor},decode('01','hex'),1,1,${proof('cust')},now(),now());
INSERT INTO npay.kyc_cases(id,organization_id,agent_id,customer_id,dob,issued_on,valid_until,status,submitted_by,screening_clear)
 VALUES(${id('kyc')},${o},${agent},${id('cust')},'1990-01-01',current_date-20,current_date+365,'COMPLIANCE_REVIEW',${actor},true);
${web}
${denied(verdict(1),'check_violation','KYC blocks incomplete evidence')}
${priv}
INSERT INTO npay.kyc_documents(organization_id,agent_id,case_id,side,ciphertext,quality_pass,key_version,actor_id,source,digest)
 VALUES(${o},${agent},${id('kyc')},'front',decode('${hex(frontCipher)}','hex'),false,1,${actor},'NPAY_MOBILE_CAPTURE',decode('${createHash('sha256').update(frontBytes).digest('hex')}','hex')),
       (${o},${agent},${id('kyc')},'back',decode('${hex(backCipher)}','hex'),false,1,${actor},'NPAY_MOBILE_CAPTURE',decode('${createHash('sha256').update(backBytes).digest('hex')}','hex'));
INSERT INTO npay_private.mobile_registrations(account_id,request_id,digest,case_id)
 VALUES(${id('mobile')},${id('request')},${proof('request')},${id('kyc')});
INSERT INTO npay_app.mobile_case_profiles(account_id,request_id,case_id,payload_digest,profile_ciphertext)
 VALUES(${id('mobile')},${id('request')},${id('kyc')},${proof('request')},decode('${hex(profileCipher)}','hex'));
${web}
SELECT 'KYC_DOC:'||'front'||':'||encode(ciphertext,'hex')||':'||encode(digest,'hex')||':'||account_id||':'||request_id
 FROM npay_private.dashboard_mobile_document(${ad},${proof('reviewer')},${id('kyc')},'front');
SELECT 'KYC_DOC:'||'back'||':'||encode(ciphertext,'hex')||':'||encode(digest,'hex')||':'||account_id||':'||request_id
 FROM npay_private.dashboard_mobile_document(${ad},${proof('reviewer')},${id('kyc')},'back');
SELECT 'KYC_PROFILE:'||encode(p.profile_ciphertext,'hex')||':'||m.account_id||':'||m.request_id
 FROM unnest(ARRAY[${id('kyc')}]::uuid[]) x(id)
 CROSS JOIN LATERAL npay_private.dashboard_mobile_profile(${ad},${proof('reviewer')},x.id) m
 JOIN npay_app.mobile_case_profiles p ON p.account_id=m.account_id AND p.request_id=m.request_id AND p.case_id=x.id;
SELECT npay_private.dashboard_mobile_review_evidence(${ad},${proof('reviewer')},${id('kyc')},true,true,true,true,true,true,'Synthetic mobile KYC review');
SELECT ${checklistCall(firstChecklistKey,{profile_name:'REVIEW'})};
SELECT ${checklistCall(firstChecklistKey,{profile_name:'REVIEW'})};
${denied(checklistCall(firstChecklistKey),'unique_violation','KYC review idempotency key rejects changed payload')}
${priv}
${verify("(SELECT count(*) FROM npay.access_events a JOIN npay.kyc_documents d ON d.id=a.document_id WHERE d.case_id="+id('kyc')+" AND a.actor_id="+id('reviewer')+" AND a.purpose='COMPLIANCE_REVIEW')=2 AND (SELECT count(*) FROM npay.kyc_document_reviews WHERE case_id="+id('kyc')+")=2 AND (SELECT count(*) FROM npay.identity_checks WHERE case_id="+id('kyc')+" AND passed)=3",'Compliance opened both audited ID sides and recorded six bounded checks')}
${web}
${denied(verdict(2),'check_violation','Stale KYC version rejected')}
${denied(verdict(1),'check_violation','A pending per-requirement review blocks approval')}
SELECT ${checklistCall(finalChecklistKey)};
SELECT ${checklistCall(finalChecklistKey)};
${verify("(SELECT jsonb_array_length(history)=36 AND (SELECT count(DISTINCT entry->>'requirement') FROM jsonb_array_elements(history) entry WHERE entry->>'requirement'<>'overall_decision')=18 FROM npay_private.dashboard_kyc_review_state("+ad+",ARRAY["+id('kyc')+"]::uuid[]))",'Per-requirement statuses append without overwriting earlier review history')}
${verify(verdict(1)+"='APPROVED'",'Compliance decision verified and recorded')}
${verify(verdict(1)+"='APPROVED' AND NOT ("+read('customers')+"->'items'->0 ? 'encrypted_profile')",'Exact decision replay and masked directory')}
${denied(checklistCall(randomUUID()),'check_violation','Closed KYC case rejects checklist edits and requires a new submission')}
${priv}
${verify("(SELECT count(*) FROM npay.kyc_decisions WHERE case_id="+id('kyc')+")=1 AND (SELECT count(*) FROM npay.allocation_notifications WHERE organization_id="+o+")=3",'Single durable decision and one notification per posted allocation')}
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;`;
try{
 const output=execFileSync('docker',['--context','desktop-linux','exec','-i','npay-postgres','psql','-XqAtw','-v','ON_ERROR_STOP=1','-U','npay_admin','-d','npay_local'],{input:sql,encoding:'utf8',windowsHide:true,stdio:['pipe','pipe','pipe']});
 const evidenceLines=output.split(/\r?\n/),documentRows=evidenceLines.filter(l=>l.startsWith('KYC_DOC:')),
  profileRow=evidenceLines.find(l=>l.startsWith('KYC_PROFILE:'));
 if(documentRows.length!==2||!profileRow)throw Error('Synthetic mobile KYC preview rows were not returned.');
 for(const line of documentRows){
  const [tag,side,cipher,digest,accountId,requestId]=line.split(':');
  const result=decryptMobileKycDocument(kycKey,Buffer.from(cipher,'hex'),Buffer.from(digest,'hex'),accountId+'/'+requestId+'/'+side);
  const expected=side==='front'?frontBytes:backBytes;
  if(result.image!==expected.toString('base64'))throw Error('Synthetic mobile KYC image preview did not round-trip.');
 }
 const [,profileHex,accountId,requestId]=profileRow.split(':');
 if(JSON.stringify(decryptMobileKycProfile(kycKey,Buffer.from(profileHex,'hex'),accountId+'/'+requestId+'/profile'))!==JSON.stringify(testProfile))
  throw Error('Synthetic mobile KYC profile preview did not round-trip.');
 const lines=evidenceLines.filter(l=>l.startsWith('PASS '));
 console.log(lines.join('\n')+'\nPASS encrypted synthetic mobile ID images and profile preview round-trip through scoped KYC evidence.\n'+lines.length+' database assertions passed; fixtures rolled back.');
}catch(e){console.error(String(e.stdout??'').split(/\r?\n/).filter(l=>l.startsWith('PASS ')).slice(-1).join(''));const errors=String(e.stderr??'').split(/\r?\n/).filter(l=>l.startsWith('ERROR:'));console.error(errors.join('\n')||'Local rehearsal failed.');process.exitCode=1;}
