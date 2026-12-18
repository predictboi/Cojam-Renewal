import {randomInt} from 'node:crypto';
const identity=m=>[m.symbol,m.coin??m.c??m.key??''].join('/');
// Choose once, before writing the publication. Do not regenerate on reads or retries.
export function chooseArt(m,recent=[]){
  const old=recent.find(r=>identity(r)===identity(m));
  const choices=[0,1,2].filter(n=>!old||n!==(old.variant??0));
  return choices[randomInt(choices.length)];
}
