import {fetchRound} from '../api/mock/availability';

// The small startup script and the main bundle share one public GET per document.
// No account data, authentication, answers or balances cross this boundary.
type Pending = { url:string; at:number; response:Promise<Response> };
declare global {
  interface Window { cojamFirstRound?: Pending; cojamAppStarted?: boolean }
}
export function warmRound(url:string) {
  if (window.cojamAppStarted || window.cojamFirstRound) return;
  const response=fetchRound(url, AbortSignal.timeout(10000));
  window.cojamFirstRound={url,at:Date.now(),response};
  void response.catch(()=>{}); // The normal retry path handles a failed warmup.
}

export async function initialRound(url:string) {
  const pending=typeof window!=='undefined' && window.cojamFirstRound;
  if(pending){
    delete window.cojamFirstRound;
    if(pending.url===url && Date.now()-pending.at < 5000){
      try {
        const res=await pending.response;
        if(res.ok && res.status!==202)return res;
      } catch { /* Retry with the application's standard network handling. */ }
    }
  }
  return fetchRound(url,AbortSignal.timeout(10000));
}
