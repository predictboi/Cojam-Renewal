import type {Book} from './assetBook';

const year=365*86400000;
export const maxEstimateAge=60000;

// Values stay in micro-USDT. The fractional part is for display only.
export function liveYield(book:Book,elapsedMs:number){
  const {total,microFraction=0}=book.earnings;
  const position=book.invested+microFraction;
  const growth=Math.log1p(book.rate)/year;
  const elapsed=Math.min(maxEstimateAge,Math.max(0,elapsedMs));
  return total+microFraction+position*Math.expm1(growth*elapsed);
}

// Add smaller digits for small balances so a genuine change is visible.
export function extraDigits(book:Book){
  const perSecond=book.invested*Math.log1p(book.rate)*1000/year;
  return Math.min(6,Math.max(2,Math.ceil(Math.log10(15/perSecond))));
}

export function splitYield(micro:number,digits:number){
  const amount=Math.floor(micro);
  const tail=Math.floor((micro-amount)*10**digits);
  return {whole:Math.floor(amount/1e6),decimals:String(amount%1e6).padStart(6,'0'),
    tail:String(tail).padStart(digits,'0')};
}
