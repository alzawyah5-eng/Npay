const text = (minLength,maxLength,pattern) => ({type:'string',minLength,maxLength,...(pattern?{pattern}:{})});
const uuid=text(36,36,'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
const time={type:'string',format:'date-time',pattern:'Z$'};
const integer={type:'integer',minimum:1,maximum:2147483647};
const amount=text(1,20,'^(0|-?[1-9][0-9]*)$');
const positive=text(1,12,'^[1-9][0-9]*$');
const option=(...values)=>({type:'string',enum:values});
const object=(properties,optional=[])=>({type:'object',properties,required:Object.keys(properties).filter(k=>!optional.includes(k)),additionalProperties:false});
const nullable=schema=>({anyOf:[schema,{type:'null'}]});
const money=object({currency:option('AED','BDT','PHP'),amountMinor:amount});
const aed=object({currency:option('AED'),amountMinor:positive});
const empty=object({});
const cursor=text(1,180,'^[a-zA-Z0-9_-]+$');
const period=object({fromInclusive:time,untilExclusive:time,timeZone:option('UTC')});
const list=items=>object({items:{type:'array',items,maxItems:100},nextCursor:nullable(cursor),period},['period']);
const state=option('DRAFT','QUOTED','CUSTOMER_CONFIRMED','PAYMENT_VERIFIED','RESERVED','SUBMITTING','PROVIDER_PENDING','COMPLETED','EXPIRED','CANCELLED','OUTCOME_UNKNOWN','DEFINITELY_FAILED','RETURN_PENDING','RETURNED','REFUND_PENDING','REFUNDED');
const transfer=object({id:uuid,reference:uuid,status:state,version:integer,createdAt:time,sendAmount:money,feeAmount:money,recipientAmount:money});
const allocation=object({id:uuid,agentId:uuid,status:option('REQUESTED','APPROVED','POSTED','REJECTED'),kind:option('ALLOCATE','RECOVER'),amount:money,version:integer,createdAt:time});
const topup=object({id:uuid,agentId:uuid,status:option('REQUESTED','IN_REVIEW','APPROVED','POSTED','REJECTED','CANCELLED'),amount:money,version:integer,createdAt:time});
const receipt=object({id:uuid,reference:uuid,agentId:uuid,kind:option('COMPLETED_RECEIPT'),status:option('COMPLETED'),sender:text(1,32),recipient:text(1,32),route:option('BDT_BKASH','PHP_GCASH'),sendAmount:money,feeAmount:money,recipientAmount:money,issuedAt:time});
const acknowledgement=object({...receipt.properties,kind:option('RESERVATION_ACKNOWLEDGEMENT'),status:option('RESERVED')});
const result=object({id:uuid,journalId:uuid,resultingBalance:money});
const idResult=object({id:uuid});
const key=text(8,128,'^[A-Za-z0-9._~-]+$');
const reference=text(1,64,'^[A-Za-z0-9][A-Za-z0-9._-]*$');
const digest=text(64,64,'^[a-f0-9]{64}$');
const rail=option('BDT_BKASH','PHP_GCASH');
const providerMoney=object({currency:option('USD','EUR'),amountMinor:positive});
const observedMoney=object({currency:text(3,3,'^[A-Z]{3}$'),amountMinor:amount});
const sandboxState=option('QUOTED','PAYMENT_VERIFIED','RESERVED','SUBMITTING','PROVIDER_PENDING','OUTCOME_UNKNOWN','COMPLETED','REVIEW','EXPIRED','CANCELLED');
const sandboxDetail=object({id:uuid,environment:option('sandbox'),status:sandboxState,termsDigest:digest,route:rail,
  beneficiaryId:uuid,beneficiaryVersion:integer,registrationNo:reference,contactId:text(1,19,'^[1-9][0-9]*$'),
  approvalRef:reference,network:text(1,64),sendAmount:money,fee:money,recipientAmount:money,maxFundingDebit:providerMoney,
  expiresAt:time,requestNo:nullable(uuid),providerStatus:nullable(text(1,48)),actualFunding:nullable(observedMoney),actualFee:nullable(observedMoney)});
const get=(id,path,access,response,page=false)=>({id,path,access,response,method:'GET',page,key:false,body:null});
const post=(id,path,access,body,response)=>({id,path,access,body,response,method:'POST',key:true,page:false});
export const endpoints=[
 get('health','health','public',object({status:option('ready'),synthetic:{const:true},live:{const:false}})),
 get('me','me','authenticated',object({principalId:uuid,agentId:nullable(uuid)})),
 get('wallet','agent/wallet','agent',object({agentId:uuid,available:money,reserved:money,ledgerVersion:text(1,12,'^[1-9][0-9]*$'),asOf:time})),
 get('agentTopups','agent/top-up-requests','agent',list(topup),true),
 get('beneficiaries','beneficiaries','agent',list(object({id:uuid,customerId:uuid,route:option('BDT_BKASH','PHP_GCASH'),version:integer,createdAt:time})),true),
 get('commissions','commissions','agent',list(object({id:uuid,transferId:uuid,accrued:money,reversed:money,createdAt:time})),true),
 get('notifications','agent/notifications','agent',list(object({id:uuid,allocationId:uuid,journalId:uuid,createdAt:time})),true),
 post('requestTopup','agent/top-up-requests','agent',object({amount:aed}),idResult),
 get('treasuryTopups','treasury/top-up-requests','staff',list(topup),true),
 get('allocations','treasury/allocations','staff',list(allocation),true),
 get('allocation','treasury/allocations/{id}','staff',object({...allocation.properties,approvalKey:key})),
 post('requestAllocation','treasury/allocations','maker',object({agentId:uuid,kind:option('ALLOCATE','RECOVER'),amount:aed,topupId:uuid},['topupId']),idResult),
 post('approveAllocation','treasury/allocations/{id}/approve','checker',object({expectedVersion:integer,agentId:uuid,kind:option('ALLOCATE','RECOVER'),amount:aed}),object({id:uuid,approvedVersion:integer})),
 post('postAllocation','treasury/allocations/{id}/post','maker/checker',empty,result),
 post('issueCapacity','treasury/funding/{id}/issue','checker',empty,result),
 post('reserveTransfer','transfers/{id}/reserve','agent',empty,result),
 post('prepareSandbox','treasury/sandbox-instructions','maker',object({beneficiaryId:uuid,servingAgentId:uuid,route:rail,sendAmount:aed,
   registrationNo:reference,contactId:text(1,19,'^[1-9][0-9]*$'),maxFundingDebit:providerMoney,expiresAt:time,sandboxPaymentRef:reference},['servingAgentId']),idResult),
 post('approveSandbox','treasury/sandbox-instructions/{id}/approve','checker',object({termsDigest:digest,sandboxPaymentRef:reference}),idResult),
 post('submitSandbox','transfers','agent',object({sandboxInstructionId:uuid,termsDigest:digest,sandboxConsentRef:reference}),idResult),
 get('sandboxTransfer','sandbox/transfers/{id}','authenticated',sandboxDetail),
 post('cancelSandbox','sandbox/transfers/{id}/cancel','agent',empty,idResult),
 post('recheckSandbox','treasury/sandbox-instructions/{id}/recheck','checker',empty,idResult),
 post('cancelTransfer','transfers/{id}/cancel','agent',empty,result),
 post('postRefund','treasury/adjustments/{id}/post','checker',empty,result),
 get('transfers','transfers','agent',list(transfer),true),
 get('transfer','transfers/{id}','agent',transfer),
 get('receipt','transfers/{id}/receipt','agent',{anyOf:[receipt,acknowledgement]}),
];
export const errorSchema=object({error:object({code:text(1,64),message:text(1,180),requestId:uuid,fieldErrors:{type:'array',items:object({field:text(1,80),code:text(1,40)})}})});
export const fields={uuid,key,cursor};
export function conforms(s,value){
 if(s.anyOf)return s.anyOf.some(v=>conforms(v,value));
 if('const' in s)return value===s.const;
 if(s.type==='null')return value===null;
 if(s.type==='integer')return Number.isSafeInteger(value)&&value>=s.minimum&&value<=s.maximum;
 if(s.type==='array')return Array.isArray(value)&&value.length<=(s.maxItems??100)&&value.every(v=>conforms(s.items,v));
 if(s.type==='object')return value!==null&&typeof value==='object'&&!Array.isArray(value)&&s.required.every(k=>Object.hasOwn(value,k))&&Object.keys(value).every(k=>Object.hasOwn(s.properties,k)&&conforms(s.properties[k],value[k]));
 if(typeof value!=='string'||value.length<(s.minLength??0)||value.length>(s.maxLength??512))return false;
 if(s.enum&&!s.enum.includes(value)||s.pattern&&!new RegExp(s.pattern).test(value))return false;
 if(s===amount&&(BigInt(value)<-(1n<<63n)||BigInt(value)>=(1n<<63n)))return false;
 return s.format!=='date-time'||Number.isFinite(Date.parse(value));
}
const routes=endpoints.map(e=>({endpoint:e,re:new RegExp('^/v1/'+e.path.replace('{id}','([^/]+)')+'$')}));
export function resolveRoute(method,path){for(const {endpoint,re} of routes){const match=re.exec(path);if(match&&method===endpoint.method)return {endpoint,id:match[1]};}}

