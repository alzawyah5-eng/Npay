import {readFile} from 'node:fs/promises';
import {prepareCreateRequest,record} from './transfers.mts';
import type {CreateInput,Money} from './transfers.mts';

type Destination = 'BDT'|'PKR'|'INR';
type Draft = {id:string; source:Money; receive:{currency:string}; optionId:string; deliveryMethod:string;
  institution:string; senderFixture:string|null; recipientFixture:string|null; review:string|null};
const countries = {BDT:['BD','BGD'],PKR:['PK','PAK'],INR:['IN','IND']} as const;
const file=new URL(import.meta.url.includes('/dist/integrations/')?'../../../private/finxplor-sandbox-fixtures.json':
  '../../private/finxplor-sandbox-fixtures.json',import.meta.url);
export async function localFixtures():Promise<unknown>{
  try{return JSON.parse(await readFile(file,'utf8'));}
  catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw Error('FIXTURE_FILE_INVALID');}
}

export async function submissionReadiness(draft:Draft,load:()=>Promise<unknown>=localFixtures){
  const blockers:string[]=[];
  if(draft.review==='DECLINED')blockers.push('DRAFT_DECLINED');
  if(!draft.senderFixture||!draft.recipientFixture)blockers.push('FIXTURE_REFERENCES_REQUIRED');
  else {
    try {
      const file=await load();
      if(file===null)blockers.push('SANDBOX_FIXTURE_FILE_REQUIRED');
      else {
        const bundle=record(file);
        if(bundle.environment!=='sandbox'||bundle.synthetic!==true||!Array.isArray(bundle.cases))throw Error();
        const matches=bundle.cases.map(record).filter(row=>row.senderRef===draft.senderFixture &&
          row.recipientRef===draft.recipientFixture && row.optionId===draft.optionId &&
          row.currency===draft.receive.currency && row.deliveryMethod===draft.deliveryMethod);
        if(matches.length!==1)blockers.push('MATCHING_FIXTURE_REQUIRED');
        else {
          const row=matches[0],beneficiary=record(row.beneficiary),sender=record(row.sender);
          const destination=draft.receive.currency as Destination;
          if(!Object.hasOwn(countries,destination)||beneficiary.countryCodeIso2!==countries[destination][0]||
             beneficiary.countryCodeIso3!==countries[destination][1]||beneficiary.bankName!==draft.institution)throw Error();
          // Validate the actual v1 create payload offline. Keep identity and account fields inside this process.
          prepareCreateRequest({source:draft.source,destination,deliveryMethod:draft.deliveryMethod,
            idempotencyKey:draft.id,remittancePurpose:row.remittancePurpose as string,
            beneficiary:beneficiary as CreateInput['beneficiary'],sender:sender as CreateInput['sender']});
        }
      }
    }catch{blockers.push('INVALID_SANDBOX_FIXTURE');}
  }
  // The documented quote supplies no fee, enforceable debit cap or price commitment.
  blockers.push('FIRM_PRICING_REQUIRED');
  return {id:draft.id,environment:'sandbox',submittable:false,blockers};
}
