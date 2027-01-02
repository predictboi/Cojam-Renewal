import {requestWithRecovery} from './availability';
import {useWalletStore,walletApi} from '../../wallet/wallet';
import {QA_ROUND,ACTIVITY_ENABLED,qaRoundId,marketId} from './qaRound';

// The embedded address scopes the React cache only. The server keys a signed-in
// player's journal exclusively by the verified Privy subject.
export function account(){
  const w=useWalletStore.getState();
  if(w.kind==='mock')return 'demo';
  return w.kind==='privy'&&w.authenticated&&w.address?w.address.toLowerCase():'pending';
}
function credential(){
  const name='cojam.extra.v1.demo';
  let token=localStorage.getItem(name);
  if(!token){
    token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
    localStorage.setItem(name,token);
  }
  return token;
}
export type Journal={referral?:{registered:number;inviter:string|null;week:number};points:number;revision:number;converted:number;spentToday:number;verified:boolean;
  answers:number[];entries:{id:string;at:number;amount:number}[]};
export type Balance=Journal&{operator?:boolean;dailyOpen?:boolean;enabled:boolean;newest:number|null};
const records=new Map<string,Journal>();
export function journal(){return records.get(account())}
export function dailyAnswers(){
  const picks:Record<string,1|2>={};
  journal()?.answers.forEach((n,i)=>{if(n===1||n===2)picks[marketId(i)]=n});
  return picks;
}
export function applyBalance(key:string,value:Journal){
  if(key!==account()||value.verified!==(key!=='demo'))return false;
  const old=records.get(key);
  if(old&&old.revision>value.revision)return false;
  // A slower read may have started before the latest immutable pick was submitted.
  if(old&&old.answers.some((n,i)=>n&&!value.answers[i]))return false;
  records.set(key,{...value,referral:value.referral??old?.referral});
  return old?.referral?.inviter!==value.referral?.inviter||old?.revision!==value.revision||old.answers.join()!==value.answers.join();
}
// Join overlapping dashboard reads only. No settled response is reused.
// A consumer unmounting must not abort a sibling's read. post supplies the deadline.
let reading: { key:string; round:string; request:Promise<Balance> } | undefined;
export function readBalance(key:string){
  if(key!==account()||key==='pending')return Promise.reject(Error('unauthorized'));
  if(reading?.key===key&&reading.round===qaRoundId)return reading.request;
  const request=post<Balance>(key,{action:'balance'}).finally(()=>{
    if(reading?.request===request)reading=undefined;
  });
  reading={key,round:qaRoundId,request};
  return request;
}
export async function post<T>(key:string,body:Record<string,unknown>,signal?:AbortSignal):Promise<T>{
  if(key!==account()||key==='pending')throw Error('unauthorized');
  if(body.action!=='balance')reading=undefined;
  if(!QA_ROUND){
    if(!ACTIVITY_ENABLED||key==='demo')throw Error('401');
    const {call}=await import('../client');
    const deadline=AbortSignal.timeout(12000);
    if(account()!==key)throw Error('401');
    try{
      const data=await call<T>('POST','/v1/activity',body,true,signal?AbortSignal.any([deadline,signal]):deadline);
      if(account()!==key)throw Error('401');
      return data;
    }catch(error){
      if(error instanceof Error && 'status' in error) throw Error(String(error.status));
      throw error;
    }
  }
  const headers:Record<string,string>={'content-type':'application/json','x-cojam-extra':'1'};
  const payload={...body,roundId:qaRoundId,...(key==='demo'?{token:credential()}:{})};
  if(key!=='demo'){
    const token=await walletApi().getAccessToken();
    if(!token||account()!==key)throw Error('401');
    headers.authorization='Bearer '+token;
  }
  const timeout=AbortSignal.timeout(body.action==='weeklyCoach'?32000:12000);
  const deadline=signal?AbortSignal.any([signal,timeout]):timeout;
  const res=await requestWithRecovery(()=>{
    if(account()!==key)throw Error('Account changed');
    return fetch('/qa/extra',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
      signal:deadline,headers,body:JSON.stringify(payload)});
  },deadline,String(body.action));
  if(account()!==key)throw Error('Account changed');
  if(body.action!=='balance')reading=undefined;
  if(!res.ok)throw Error(String(res.status));
  return res.json();
}
export async function syncJournal(action:Record<string,unknown>={action:'balance'}, joinRead=false){
  const key=account(),data=joinRead&&action.action==='balance'?await readBalance(key):await post<Journal>(key,action);
  if(data.verified!==(key!=='demo'))throw Error('401');
  applyBalance(key,data);
  return data;
}
