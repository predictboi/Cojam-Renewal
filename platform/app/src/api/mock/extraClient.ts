import {useWalletStore} from '../../wallet/wallet';
import {qaRoundId} from './qaRound';

// Staging points are scoped to the same browser and wallet as the five demo picks.
// The server receives only an opaque random credential, never an address or a key.
export function account(){
  const w=useWalletStore.getState();
  return w.kind==='privy' ? w.address?.toLowerCase()||'pending' : 'demo';
}
function credential(key:string){
  const name='cojam.extra.v1.'+key;
  let token=localStorage.getItem(name);
  if(!token){
    token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
    localStorage.setItem(name,token);
  }
  return token;
}
const points=new Map<string,number>();
export const extraPoints=()=>points.get(account())??0;
export function applyBalance(key:string,value:number){
  if(key!==account()||points.get(key)===value)return false;
  points.set(key,value);return true;
}
export async function post<T>(key:string,body:Record<string,unknown>,signal?:AbortSignal):Promise<T>{
  if(key!==account()||key==='pending')throw Error('unauthorized');
  const res=await fetch('/qa/extra',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000),
    headers:{'content-type':'application/json','x-cojam-extra':'1'},
    body:JSON.stringify({...body,token:credential(key),roundId:qaRoundId})});
  if(!res.ok)throw Error(String(res.status));
  return res.json();
}
