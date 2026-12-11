export type Money = {currency:string;amountMinor:string};
export function money(value:Money){
  const digits=value.amountMinor.replace(/^-/,'').padStart(3,'0');
  return value.currency+' '+(value.amountMinor.startsWith('-')?'-':'')+digits.slice(0,-2)+'.'+digits.slice(-2);
}
