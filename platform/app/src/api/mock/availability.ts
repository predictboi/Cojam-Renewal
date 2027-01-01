// Only replay idempotent reads. A dropped response never tells us whether a write committed.
const safe=new Set(['participation','operations','opsAlerts','opsAnalytics','opsMember','opsAppeals','opsIdentity','forecast','balance','pointHistory','history']);
const listeners=new Set<()=>void>();
let down=false;
export const isReconnecting=()=>down;
export function subscribeAvailability(listener:()=>void){
  listeners.add(listener);
  return ()=>{listeners.delete(listener)};
}
function setDown(next:boolean){
  if(next===down)return;
  down=next;
  listeners.forEach(fn=>fn());
}
export function recovered(){setDown(false)}
export function temporary(status:number){return status===502||status===503||status===504}
function pause(ms:number,signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted();
    const stop=()=>{clearTimeout(timer);reject(signal.reason)};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve()},ms);
    signal.addEventListener('abort',stop,{once:true});
  });
}
export async function requestWithRecovery(send:()=>Promise<Response>,signal:AbortSignal,action:string){
  const canRetry=action==='round'||safe.has(action);
  for(let attempt=0;;attempt++){
    signal.throwIfAborted();
    try{
      const response=await send();
      if(!temporary(response.status)){
        if(response.ok&&canRetry)setDown(false);
        return response;
      }
      // A market's own quote may be temporarily unavailable even when the server is healthy.
      if(response.status!==503||canRetry)setDown(true);
      if(!canRetry||attempt>=1)return response;
      void response.body?.cancel().catch(()=>{});
    }catch(error){
      if(signal.aborted||!(error instanceof TypeError))throw error;
      setDown(true);
      if(!canRetry||attempt>=1)throw error;
    }
    await pause(600+Math.random()*500,signal);
  }
}

// Give a stalled public round GET one fresh connection attempt. Stop the
// short timer as soon as headers arrive so it cannot abort a large JSON body.
export function fetchRound(endpoint:string,signal:AbortSignal){
  let first=true;
  return requestWithRecovery(async()=>{
    const options={cache:'no-store',credentials:'omit',redirect:'error',signal} as const;
    if(!first||typeof AbortSignal.any!=='function')return fetch(endpoint,options);
    first=false;
    const deadline=new AbortController();
    const timer=setTimeout(()=>deadline.abort(),2000);
    try{
      return await fetch(endpoint,{...options,signal:AbortSignal.any([signal,deadline.signal])});
    }catch(error){
      if(deadline.signal.aborted&&!signal.aborted)throw new TypeError('round header timeout');
      throw error;
    }finally{clearTimeout(timer)}
  },signal,'round');
}
