import { displayQuestions } from '../../i18n/questionText';
import {initialRound} from '../../pwa/earlyRound';
import {fetchRound,temporary} from './availability';
import { roundRewards, reducedRewards } from '../../../../shared/src/rewardPolicy.ts';
// Daily snapshots are read-only. Optional extra predictions use a separate sandbox ledger.
import {getHomeView} from '../../state/homeView';
import {artwork,illustrationFrame} from '../../ui/editorial';
import type { DataMarket, DataRoom, DataSplit, Lang, Localized, Market, QText, ResultRow, Results, Today } from '../types';
import { DATA_MIN_PLAYERS } from '../../../../shared/src/dataRoom.ts';
import { displayMetric } from '../../../../staging/metric-copy.mjs';
import { topicVi, priceVi } from '../../../../staging/topic-vi.mjs';
import { ApiError } from '../errors';

export const QA_ROUND = import.meta.env.MODE === 'mock' && import.meta.env.VITE_API_MOCK === '1' && import.meta.env.VITE_QA_ROUND === '1';
const params=new URLSearchParams(typeof location==='undefined'?'':location.search);
const archive=params.get('round')||'';
export const archived=QA_ROUND && /^(world|replay)-\d{4}-\d{2}-\d{2}$/.test(archive);
export const ACTIVITY_ENABLED=!QA_ROUND && import.meta.env.VITE_API_MOCK!=='1' &&
  import.meta.env.VITE_WALLET_MOCK!=='1' && import.meta.env.VITE_ACTIVITY_ENABLED==='1';
export const FLASH_ENABLED=(QA_ROUND && !archived)||ACTIVITY_ENABLED;
const endpoint=archived?'/topics/round/'+archive+'.json':params.has('topics')?'/topics/round.json':'/round.json';
export let qaRoundId='';
export const qaRewards=()=>qaRoundId || import.meta.env.VITE_API_MOCK === '1' ? roundRewards(qaRoundId) : reducedRewards;
export let multi=false,stage='',roundKind='';
export let OPEN=0, CLOSE=0, CANDLE=0, RESOLVE=0, ROUND_DAY=0, CACHE_ID='';
export let payout:{wallets:number;points:number;ct:number;hits:number}|undefined;
export const clock=(t:number)=>new Date(t+9*3600_000).toISOString().slice(11,16);
function readRound(signal:AbortSignal){
  return fetchRound(endpoint,signal);
}
export async function connectRound(){
  const res=await initialRound(endpoint);
  const r=await res.json();
  if(res.status===202)return String(r.status);
  const start=Date.parse(r.openedAt),close=Date.parse(r.closesAt),end=Date.parse(r.resolvesAt);
  multi=r.source==='MULTI';
  roundKind=r.kind;
  if(!res.ok||!r.stagingOnly||(!multi&&r.source!=='OKX')||!(start<close&&close%60000===0&&(multi?end>close:end-close===60000)))throw Error('Invalid round');
  qaRoundId=r.id;
  OPEN=start;CLOSE=CANDLE=close;RESOLVE=end;
  ROUND_DAY=Math.floor(close/86400000);
  CACHE_ID='cojam.qa.'+OPEN;
  last=parseSnapshot(r);readAt=Date.now();
  // Start the lead illustration during account bootstrap, without delaying the round.
  const first=last[0];
  if(first && !archived && typeof Image!=='undefined' && ['/','/login'].includes(location.pathname) && getHomeView()==='card'){
    const frame=illustrationFrame(artwork(first.category??'crypto',first));
    if(frame){const img=new Image();img.fetchPriority='high';img.src=frame.src;}
  }
  return 'connected';
}
const symbols = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE'] as const;
type Coin = typeof symbols[number];
type Question = {
  key?:string;coin?:string;c?:string;variant?:number;
  symbol: string;
  t?: number;
  at?: number;
  source?: string;
  sourceUrl?: string;
  secondary?: string;
  category?:Market['category'];
  observed?:boolean;
  decision?:'pending'|'judging'|'verified'|'confirmed'|'held'|'retry';
  confirmedAt?:string;
  outcome?:1|2;
  focus?:Localized<string>;
  briefing?:Localized<string>;
  detail?:{winner?:string;goals?:number;homeScore?:number;awayScore?:number};
  threshold: number;
  price: number | null;
  votes: [number, number];
  text: Localized<QText>;
};
type Picks = Record<string, 1 | 2>;
export const marketId = (i: number) => String(ROUND_DAY * 5 + i);
const fmt = (v: number) => v.toLocaleString('en-US',{maximumFractionDigits:10});
export function qaSource(id:string){return multi?last?.find((_,i)=>marketId(i)===id):undefined}
const isPrice = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

function suppliedVi(text: Localized<QText>): QText | undefined {
  const vi = text.vi;
  return vi && [vi.title, vi.left, vi.right, vi.rule, vi.settle].every(v => typeof v === 'string' && v.trim()) ? vi : undefined;
}

function parseSnapshot(payload: unknown): Question[] {
  const input=payload as {settlement?:string;stage:string;openedAt:string;closesAt:string;resolvesAt:string;source:string;quote:string;payout?:typeof payout;markets:Question[]};
  const bad=()=>new ApiError('BAD_RESPONSE','Wrong QA round');
  if (!input || Date.parse(input.openedAt)!==OPEN || Date.parse(input.closesAt)!==CLOSE || Date.parse(input.resolvesAt)!==RESOLVE ||
    (multi?input.source!=='MULTI':input.source!=='OKX'||input.quote!=='USDT') || !Array.isArray(input.markets) || input.markets.length!==symbols.length) throw bad();
  payout=input.payout;stage=input.stage;
  if(multi){
    if(new Set(input.markets.map(m=>m.category)).size!==5)throw bad();
    for(const q of input.markets){
      if(!q.category||!q.source||!q.sourceUrl?.startsWith('https://')||q.secondary&&!q.secondary.startsWith('https://')||
        !q.at||q.at<=CLOSE||!Number.isFinite(q.threshold)||q.votes.length!==2||!q.votes.every(v=>Number.isSafeInteger(v)&&v>=0)||q.votes[0]+q.votes[1]!==30)throw bad();
      for(const lang of ['ko','en','ja'] as Lang[])if(!q.text[lang]?.title||!q.text[lang].rule)throw bad();
      if(input.settlement==='per-market'){
        if((q.decision==='confirmed')!==(q.outcome!=null))throw bad();
        if(q.outcome!=null&&(!q.observed||!['closed','paying','settled','held'].includes(stage)||
          !(Date.parse(q.confirmedAt??'')>=q.at)))throw bad();
      }else if(q.outcome!=null&&stage!=='settled')throw bad();
      if(q.outcome!=null&&(!Number.isFinite(q.price)||q.outcome!==(q.price!>q.threshold?2:1)))throw bad();
    }
    // A cached or archived publication may predate Vietnamese. Derive its display
    // text from the structured event so the signed payload stays untouched.
    return input.markets.map(q => {
      const text = {...q.text, vi: suppliedVi(q.text) ?? topicVi(q) ?? q.text.en};
      return {...q, text: displayQuestions(displayMetric(q, text))};
    });
  }
  return symbols.map(symbol=>{
    const raw=input.markets.find(m=>m?.symbol===symbol);
    if (!raw || !isPrice(raw.threshold)) throw bad();
    const votes=raw.votes??[0,0];
    if (!Array.isArray(votes) || votes.length!==2 || !votes.every(n=>Number.isSafeInteger(n) && n>=0) || votes[0]+votes[1]>30) throw bad();
    const price=isPrice(raw.price) && Date.now()>=RESOLVE ? raw.price : null;
    for(const lang of ['ko','en','ja'] as Lang[]){
      const t=raw.text?.[lang];
      if(!t||!t.title?.includes(symbol)||!t.left||!t.right||!t.rule)throw bad();
    }
    return {symbol,threshold:raw.threshold,price,votes,text:{...raw.text,vi:suppliedVi(raw.text) ?? priceVi(raw,CANDLE)}};
  });
}
let last: Question[] | undefined;
let readAt=0;
let inflight: Promise<Question[]> | undefined;
export function canPick(now=Date.now()) { return now>=OPEN && now<CLOSE; }
export function outcome(q: Question): 1|2|null {
  if(multi)return q.outcome??null;
  return Date.now()<RESOLVE || q.price==null ? null : q.price>q.threshold ? 2 : 1;
}

async function freshRound() {
  let response: Response;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),8000);
  try {
    response=await readRound(controller.signal);
    if(temporary(response.status)&&last)return last;
  } catch {
    if (last) return last;
    try { return parseSnapshot(JSON.parse(localStorage.getItem(CACHE_ID) || 'null')); }
    catch { throw new ApiError('NETWORK','No QA round snapshot'); }
  } finally { clearTimeout(timer); }
  if (!response.ok) throw new ApiError('NETWORK','QA round unavailable',response.status);
  const snapshot=await response.json();
  if(snapshot.stagingOnly&&['OKX','MULTI'].includes(snapshot.source)&&Date.parse(snapshot.openedAt)>OPEN){
    // A new round gets its own local wallet state and query cache.
    location.reload();
    throw new ApiError('NETWORK','Starting the next round');
  }
  const questions=parseSnapshot(snapshot);
  readAt=Date.now();
  const safe={settlement:snapshot.settlement,openedAt:new Date(OPEN),closesAt:new Date(CLOSE),resolvesAt:new Date(RESOLVE),source:multi?'MULTI':'OKX',stage,quote:'USDT',payout,markets:questions};
  try { localStorage.setItem(CACHE_ID,JSON.stringify(safe)); } catch { /* private mode */ }
  return questions;
}

export function getRound(): Promise<Question[]> {
  // Share one request among the mounted queries. Always recheck on crossing the price publication time.
  if (last && Date.now()-readAt<5000 && !(readAt<RESOLVE && Date.now()>=RESOLVE)) return Promise.resolve(last);
  if (!inflight) inflight=freshRound().then(q=>{last=q;return q;}).finally(()=>{inflight=undefined;});
  return inflight;
}

export function watchRollover(){
  let timer:number;
  const tick=()=>{
    clearTimeout(timer);
    if(Date.now()>=CLOSE&&document.visibilityState==='visible')void getRound().catch(()=>{});
    timer=window.setTimeout(tick,Math.max(10000,CLOSE-Date.now()));
  };
  document.addEventListener('visibilitychange',tick);
  window.addEventListener('pageshow',tick);
  tick();
}

export function qaRefresh(): number | false {
  const now=Date.now();
  if (now<CLOSE) return CLOSE-now+50;
  if (multi) return stage==='held'||last?.every(q=>outcome(q)) ? false : 15000;
  if (now<RESOLVE) return RESOLVE-now+50;
  return last?.every(q=>outcome(q)) ? false : 15000;
}

export function split(q: Question): DataSplit {
  const [left,right]=q.votes, players=left+right;
  return {players,rightShare:players<DATA_MIN_PLAYERS ? null : Math.round(right/players*100),topRightShare:null};
}
export function qaToday(picks: Picks, paid: boolean): Today {
  const markets=(last||[]).map((q,slot):Market=>{
    const id=marketId(slot);
    const choice=picks[id]||0;
    return {marketId:id,slot,n:slot+1,category:q.category??'crypto',imageUrl:artwork(q.category??'crypto',q),closesAt:CLOSE,resolvesAt:q.at??RESOLVE,
            text:q.text,choice:{chain:choice},...(choice?{split:split(q)}:{})};
  });
  return {dayId:ROUND_DAY,checkedAt:readAt,opensAt:OPEN,nextOpenAt:CLOSE,state:canPick()?'open':'closed',
    markets,completed:paid,welcomePaid:false,inviterName:null};
}

export function qaHits(picks: Picks) {
  return (last||[]).filter((q,i)=>outcome(q)===picks[marketId(i)]).length;
}
export function qaResults(picks: Picks, paid: boolean): Results {
  const rows:ResultRow[]=[];
  for (const [i,q] of (last||[]).entries()) {
    const id=marketId(i), choice=picks[id];
    if (!choice) continue;
    const answer=outcome(q);
    rows.push({marketId:id,category:q.category??'crypto',text:q.text,choice:choice===1?'l':'r',
      outcome:answer===null?'wait':answer===choice?'hit':'miss',expectedAt:q.at??RESOLVE,split:split(q),
      ...(answer===null?{}:{answer:answer===1?'l':'r',briefing:q.briefing,evidenceUrl:q.sourceUrl,setAt:q.confirmedAt?Date.parse(q.confirmedAt):RESOLVE})});
  }
  const {completionPoints,hitPoints}=qaRewards();
  const hits=qaHits(picks), points=(paid?completionPoints:0)+hits*hitPoints, answered=rows.length;
  const settled=rows.filter(r=>r.answer).length;
  return {days:answered?[{dayId:ROUND_DAY,date:OPEN,answered,completed:paid,points,pendingPoints:0,rows}]:[],
    summary:{week:{points,hits,answered,settled},all:{points,hitRate:settled?Math.round(hits/settled*100):null},pending:{points:0,landsAt:null}},nextCursor:null};
}

export function qaData(): DataRoom {
  if (Date.now()<CLOSE) return {crowd:{rightPercent:null,questions:0},days:[],nextCursor:null};
  const markets=(last||[]).map((q,slot):DataMarket=>{
    const tx=(lang:Lang)=>({title:q.text[lang].title,a:q.text[lang].left,b:q.text[lang].right});
    const count=split(q), result=outcome(q);
    const crowdRight=!result || count.rightShare===null || count.rightShare===50 ? null : (count.rightShare>50)===(result===2);
    return {marketId:marketId(slot),slot,category:q.category??'crypto',text:{ko:tx('ko'),en:tx('en'),ja:tx('ja'),vi:tx('vi')},split:count,outcome:result,crowdRight};
  });
  const judged=markets.filter(m=>m.crowdRight!==null);
  return {crowd:{questions:judged.length,rightPercent:judged.length?Math.round(judged.filter(m=>m.crowdRight).length/judged.length*100):null},
    days:[{dayId:ROUND_DAY,closedAt:CLOSE/1000,markets}],nextCursor:null};
}
