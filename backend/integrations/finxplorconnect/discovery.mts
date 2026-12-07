import {money,numericToken,rate,record,scaledDecimal,text,WireNumber} from './transfers.mts';
import type {Currency} from './transfers.mts';

function code(value:unknown) {
  if(typeof value!=='string'||!(/^[A-Z]{3}$/).test(value))throw Error('INVALID_CURRENCY');
  return value;
}
export function pairCode(value:unknown){
  if(typeof value!=='string'||!(/^[A-Z]{3}\/[A-Z]{3}$/).test(value)||value.slice(0,3)===value.slice(4))throw Error('INVALID_CURRENCY_PAIR');
  return value;
}
function distinct(value:unknown,parse:(v:unknown)=>string){
  if(!Array.isArray(value)||value.length>4096)throw Error('INVALID_CATALOGUE');
  const values=value.map(parse);
  if(new Set(values).size!==values.length)throw Error('AMBIGUOUS_CATALOGUE');
  return values;
}
export function currencies(data:Record<string,unknown>){
  const listed=distinct(data.currencies,code),pairs=distinct(data.currencyPairs,v=>{
    if(typeof v!=='string'||!(/^[A-Z]{3}\/[A-Z]{3}$/).test(v))throw Error('INVALID_CURRENCY_PAIR');
    return v;
  });
  const grouped=Object.fromEntries(Object.entries(record(data.groupedPairs)).map(([source,values])=>[code(source),distinct(values,code)]));
  const permittedCurrencies=distinct(data.permittedCurrencies,code);
  const permittedCountries=distinct(data.permittedCountries,v=>{
    const name=text(v);
    if(name.length>100||name!==name.trim())throw Error('INVALID_COUNTRY');
    return name;
  });
  const consistentPairs=pairs.filter(p=>p.slice(0,3)!==p.slice(4)&&listed.includes(p.slice(0,3))&&listed.includes(p.slice(4))&&grouped[p.slice(0,3)]?.includes(p.slice(4)));
  const eligiblePairs=consistentPairs.filter(p=>permittedCurrencies.includes(p.slice(0,3))&&permittedCurrencies.includes(p.slice(4)));
  return {currencies:listed,currencyPairs:pairs,groupedPairs:grouped,permittedCurrencies,permittedCountries,eligiblePairs};
}
export type Entitlements=ReturnType<typeof currencies>;
export function eligibleDestination(entitlement:Entitlements,currency:string){
  const country:Record<string,string>={BDT:'BANGLADESH',PKR:'PAKISTAN',INR:'INDIA'};
  return Object.hasOwn(country,currency)&&entitlement.eligiblePairs.includes('USD/'+currency)&&
    entitlement.permittedCountries.some(value=>value.toUpperCase()===country[currency]);
}
export function timestamp(value:unknown){
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value))throw Error('INVALID_TIMESTAMP');
  const time=Date.parse(value);
  if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,19)!==value.slice(0,19))throw Error('INVALID_TIMESTAMP');
  return new Date(time).toISOString();
}
export function exchange(data:Record<string,unknown>,requested:string,at=Date.now()){
  const item=record(data.rate),master=record(item.masterRate);
  if(item.currencyPair!==pairCode(requested))throw Error('RATE_PAIR_MISMATCH');
  const margin=numericToken(item.margin);
  if(scaledDecimal(margin.replace(/^-/,''),18)>=10n**58n)throw Error('INVALID_MARGIN');
  const effectiveFrom=timestamp(item.effectiveFrom),validUntil=item.validUntil===null?null:timestamp(item.validUntil);
  if((validUntil!==null&&validUntil<=effectiveFrom)||!Number.isFinite(at))throw Error('INVALID_RATE_WINDOW');
  const validity=at<Date.parse(effectiveFrom)?'FUTURE':validUntil===null?'EXPIRY_UNKNOWN':at>=Date.parse(validUntil)?'EXPIRED':'CURRENT';
  return {currencyPair:requested,exchangeRate:rate(item.exchangeRate),masterBuy:rate(master.buy),masterSell:rate(master.sell),
    margin,effectiveFrom,validUntil,validity,observedAt:new Date(at).toISOString()};
}
export function wallet(data:Record<string,unknown>){
  const row=record(data.wallet),currency=code(row.currency) as Currency,limits=record(row.limits);
  if(!Array.isArray(row.holds))throw Error('INVALID_HOLDS');
  const count=record(record(record(row.rateLimits).transfers).current);
  const counter=(v:unknown)=>{
    const s=numericToken(v);
    if(!/^\d{1,15}$/.test(s))throw Error('INVALID_RATE_LIMIT');
    return s;
  };
  const status=text(row.status);
  if(!/^[a-zA-Z][a-zA-Z _-]{0,39}$/.test(status))throw Error('INVALID_WALLET_STATUS');
  const observed=(value:unknown)=>{
    const digits=numericToken(value),negative=digits.startsWith('-');
    // Validate the configured currency scale before interpreting a signed observation.
    const magnitude=money(currency,new WireNumber(digits.replace(/^-/ ,'')),true);
    return {...magnitude,amountMinor:negative&&magnitude.amountMinor!=='0'?'-'+magnitude.amountMinor:magnitude.amountMinor};
  };
  return {currency,status,balance:observed(row.balance),available:observed(row.availableBalance),
    limits:{daily:money(currency,limits.daily,true),monthly:money(currency,limits.monthly,true),
      perTransaction:limits.perTransaction===undefined?null:money(currency,limits.perTransaction,true)},
    holdCount:row.holds.length,current:{minute:counter(count.minute),hour:counter(count.hour),day:counter(count.day)}};
}
