// Public Npay contracts only. No database/provider types or server secrets.
export const roles=['master','finance_maker','finance_checker','compliance','auditor','agent'];
export function validatePublicCommand(path,body) {
  const spec=commands.find(([template])=>new RegExp(`^${template.replaceAll('{id}','[^/]+')}$`).test(path));
  if(!spec)return;
  if(!body||typeof body!=='object'||Array.isArray(body))throw new Error('Expected a JSON object');
  for(const key of Object.keys(body))if(!(key in spec[1]))throw new Error(`Unexpected field: ${key}`);
  for(const [key,type] of Object.entries(spec[1])){if(type==='optional'&&body[key]===undefined)continue;const expected=type==='integer'?'number':type==='optional'?'string':type;if(typeof body[key]!==expected||(type==='integer'&&!Number.isSafeInteger(body[key])))throw new Error(`Invalid or missing field: ${key}`);if(typeof body[key]==='string'&&body[key].length>2048)throw new Error(`Field too long: ${key}`);}
}
export const commands=[
  ['compliance/customers/{id}/evidence',{purpose:'string'}],
  ['admin/agents/{id}/recovery',{reason:'string'}],
  ['auth/challenge',{email:'string'}],['auth/login',{challengeId:'string',password:'string',code:'string'}],['auth/activate',{activationToken:'string',emailCode:'string',phoneCode:'string',password:'string',code:'string'}],['auth/logout',{}],
  ['admin/agents',{name:'string',email:'string',phone:'string',physicalEvidence:'string',location:'string'}],['admin/agents/{id}/activation-invites',{}],['admin/agents/{id}/suspend',{}],['compliance/agents/{id}/approve',{}],
  ['treasury/funding',{amount:'string',evidence:'string'}],['treasury/funding/{id}/approve',{}],['treasury/allocations',{agentId:'string',amount:'string',kind:'string',topupId:'optional'}],['treasury/allocations/{id}/approve',{}],['treasury/allocations/{id}/post',{}],['treasury/top-up-requests/{id}/reject',{}],['agent/top-up-requests',{amount:'string'}],
  ['customers',{name:'string',phone:'string',consent:'boolean'}],['customers/{id}/verify-phone',{code:'string'}],['customers/{id}/identity',{idNumber:'string',name:'string',dob:'string',nationality:'string',issueDate:'string',expiryDate:'string',address:'string',residenceStatus:'string',countryOfBirth:'string',occupation:'string',expectedActivity:'string'}],['customers/{id}/documents',{side:'string',fixture:'string',quality:'string'}],['customers/{id}/submit-kyc',{}],['customers/{id}/beneficiaries',{route:'string',name:'string',wallet:'string'}],['compliance/customers/{id}/decisions',{decision:'string',reason:'string',reviewedRevision:'integer',discrepanciesResolved:'boolean'}],['compliance/documents/{id}/access',{purpose:'string'}],
  ['pricing',{route:'string',rateNumerator:'string',rateDenominator:'string',fee:'string',limit:'string',commissionBps:'string'}],['pricing/{id}/approve',{}],['quotes',{customerId:'string',beneficiaryId:'string',amount:'string'}],['payments',{quoteId:'string',evidence:'string'}],['transfers',{quoteId:'string',paymentId:'string',consent:'boolean',acceptedQuoteHash:'string',scenario:'optional'}],['transfers/{id}/compensations',{kind:'string',evidence:'string'}],['transfers/{id}/approve-compensation',{}],['settlements',{commissionId:'string',evidence:'string'}],['settlements/{id}/approve',{}],['reconciliation/runs',{}]
];
export const reads=['health','me','admin/agents','admin/staff','treasury/balances','treasury/funding','treasury/allocations','treasury/top-up-requests','agent/wallet','agent/wallet/journals','agent/top-up-requests','agent/notifications','customers','compliance/documents','beneficiaries','quotes','payments','transfers','transfers/{id}','transfers/{id}/receipt','pricing','commissions','settlements','reconciliation/runs','audit'];
