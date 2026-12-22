import {vault} from './earn.mjs';

const day=86400000;
const host='https://api.superearn.io/v1/';
const validNumber=value=>typeof value==='string'&&value.trim()!==''&&Number.isFinite(Number(value));

// Keep the last actual observation for each UTC day. Never substitute share supply or
// totalAssets (denominated in seCDV) for the provider's USD valuation.
export function dailySeries(pages,kind,start,end){
  const samples=new Map();
  for(const page of pages){
    const scope=page?.meta?.scope?.vaults;
    if(scope?.length!==1||scope[0]!==vault||!Array.isArray(page.data))throw Error('Wrong vault');
    for(const row of page.data){
      const at=Date.parse(row.at);
      if(!Number.isFinite(at)||at<start||at>=end)continue;
      const bucket=Math.floor(at/day);
      if((samples.get(bucket)?.at??-1)>=at)continue;
      if(kind==='apy'){
        if(row.quality?.status!=='complete'||!validNumber(row.apy))continue;
        samples.set(bucket,{at,value:Number(row.apy)});
      }else{
        if(row.vault!==vault||row.tvl?.unit!=='USD'||!validNumber(row.tvl.value)||Number(row.tvl.value)<0)continue;
        const count=Number(row.depositorCount);
        samples.set(bucket,{at,value:Number(row.tvl.value),count:row.depositorCount!=null&&Number.isSafeInteger(count)&&count>=0?count:null});
      }
    }
  }
  return Array.from(samples.values()).sort((a,b)=>a.at-b.at);
}

async function series(kind,start,end){
  const url=new URL(kind==='apy'?'apy':'vaults/'+vault+'/state',host);
  if(kind==='apy')url.searchParams.set('vault',vault);
  url.searchParams.set('start',new Date(start).toISOString());
  url.searchParams.set('end',new Date(end).toISOString());
  url.searchParams.set('limit','1000');
  const pages=[],signal=AbortSignal.timeout(8500);
  for(let i=0;i<4;i++){
    const r=await fetch(url,{signal,redirect:'error'});
    if(!r.ok)throw Error('Unavailable');
    const page=await r.json();
    pages.push(page);
    if(!page.page?.hasMore)return dailySeries(pages,kind,start,end);
    if(!page.page.nextCursor)break;
    url.searchParams.set('cursor',page.page.nextCursor);
  }
  throw Error('Incomplete history');
}

let cached,expires=0,inflight;
export async function earnMetrics(){
  if(Date.now()<expires)return cached;
  if(!inflight){
    const end=Math.floor(Date.now()/1000)*1000,start=Math.floor(end/day)*day-29*day;
    inflight=Promise.all(['tvl','apy'].map(k=>series(k,start,end).catch(()=>[])))
      .then(([tvl,apy])=>{
        cached={tvl,apy,asOf:end};
        expires=Date.now()+(tvl.length&&apy.length?300000:30000);
        return cached;
      }).finally(()=>{inflight=null});
  }
  return inflight;
}
