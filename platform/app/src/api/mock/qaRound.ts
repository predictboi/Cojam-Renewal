// Only the explicit staging demo reads this public snapshot. There are no credentials or write requests.
import type { DataMarket, DataRoom, DataSplit, Lang, Localized, Market, QText, ResultRow, Results, Today } from '../types';
import { DATA_MIN_PLAYERS } from '../../../../shared/src/dataRoom.ts';
import { ApiError } from '../errors';

export const QA_ROUND = import.meta.env.MODE === 'mock' && import.meta.env.VITE_API_MOCK === '1' && import.meta.env.VITE_QA_ROUND === '1';
export const OPEN = Date.parse('2026-12-17T21:16:51Z');
export const CLOSE = OPEN + 6 * 3600_000;
export const CANDLE = Math.ceil(CLOSE / 60_000) * 60_000;
export const RESOLVE = CANDLE + 60_000;
// Use one set ID across 00:00 UTC. The normal 09:00 KST reset must not replace picks mid-round.
export const ROUND_DAY = Math.floor(CLOSE / 86400_000);
export const CACHE_ID = 'cojam.qa.' + OPEN;
const symbols = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE'] as const;
type Coin = typeof symbols[number];
type Question = {
  symbol: Coin;
  threshold: number;
  price: number | null;
  votes: [number, number];
  text: Localized<QText>;
};
type Picks = Record<string, 1 | 2>;
export const marketId = (i: number) => String(ROUND_DAY * 5 + i);
const fmt = (v: number) => v.toLocaleString('en-US',{maximumFractionDigits:10});
export const evidence = (coin: Coin) => 'https://api.binance.com/api/v3/klines?symbol=' + coin + 'USDT&interval=1m&startTime=' + CANDLE + '&limit=1';
const isPrice = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

function questionText(symbol: Coin, threshold: number): Localized<QText> {
  const n = fmt(threshold);
  return {
    ko: { title: '12월 18일(금) 낮 12시 18분, '+symbol+' 가격이 '+n+' USDT를 넘을까요?', left:'아니요', right:'예',
      rule:'바이낸스 '+symbol+'/USDT 현물 12:17 1분봉 종가', settle:'12월 18일(금) 낮 12시 18분' },
    en: { title: 'Will '+symbol+' exceed '+n+' USDT at 12:18 KST on Fri, Dec 18?', left:'No', right:'Yes',
      rule:'Binance '+symbol+'/USDT spot, 12:17 KST 1m candle close', settle:'12:18 KST on Fri, Dec 18' },
    ja: { title: '12月18日(金)12時18分、'+symbol+'は'+n+' USDTを超える？', left:'超えない', right:'超える',
      rule:'Binance '+symbol+'/USDT 現物の12時17分の1分足終値', settle:'12月18日(金)12時18分' },
  };
}

// Preserve supplied questions and choices only when the market still matches its symbol and threshold.
// Always derive the rule from the actual 1-minute candle, not from free-form model output.
function withCopy(defaults: Localized<QText>, raw: unknown, coin: Coin, threshold: number) {
  if (!raw || typeof raw !== 'object') return defaults;
  for (const lang of ['ko','en','ja'] as Lang[]) {
    const t=(raw as Partial<Localized<QText>>)[lang];
    if (!t || ![t.title,t.left,t.right].every(s => typeof s==='string' && !!s.trim() && !/[<>\u0000-\u001f]/.test(s))) continue;
    if (t.title.length>95 || t.left.length>16 || t.right.length>16 || !t.title.toUpperCase().includes(coin)) continue;
    if (!(t.title.replaceAll(',','').match(/\d+(?:\.\d+)?/g) || []).some(n=>Number(n)===threshold)) continue;
    defaults[lang]={...defaults[lang],title:t.title,left:t.left,right:t.right};
  }
  return defaults;
}

function parseSnapshot(payload: unknown): Question[] {
  const input=payload as {openedAt:string;closesAt:string;resolvesAt:string;source:string;quote:string;markets:Question[]};
  const bad=()=>new ApiError('BAD_RESPONSE','Wrong QA round');
  if (!input || Date.parse(input.openedAt)!==OPEN || Date.parse(input.closesAt)!==CLOSE || Date.parse(input.resolvesAt)!==RESOLVE ||
    input.source!=='Binance' || input.quote!=='USDT' || !Array.isArray(input.markets) || input.markets.length!==symbols.length) throw bad();
  return symbols.map(symbol=>{
    const raw=input.markets.find(m=>m?.symbol===symbol);
    if (!raw || !isPrice(raw.threshold)) throw bad();
    const votes=raw.votes??[0,0];
    if (!Array.isArray(votes) || votes.length!==2 || !votes.every(n=>Number.isSafeInteger(n) && n>=0) || votes[0]+votes[1]>30) throw bad();
    const price=isPrice(raw.price) && Date.now()>=RESOLVE ? raw.price : null;
    return {symbol,threshold:raw.threshold,price,votes,text:withCopy(questionText(symbol,raw.threshold),raw.text,symbol,raw.threshold)};
  });
}
let last: Question[] | undefined;
let readAt=0;
let inflight: Promise<Question[]> | undefined;
export function canPick(now=Date.now()) { return now>=OPEN && now<CLOSE; }
export function outcome(q: Question): 1|2|null {
  return Date.now()<RESOLVE || q.price==null ? null : q.price>q.threshold ? 2 : 1;
}

async function freshRound() {
  let response: Response;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),8000);
  try {
    response=await fetch('/round.json',{cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal});
  } catch {
    if (last) return last;
    try { return parseSnapshot(JSON.parse(localStorage.getItem(CACHE_ID) || 'null')); }
    catch { throw new ApiError('NETWORK','No QA round snapshot'); }
  } finally { clearTimeout(timer); }
  if (!response.ok) throw new ApiError('NETWORK','QA round unavailable',response.status);
  const questions=parseSnapshot(await response.json());
  const safe={openedAt:new Date(OPEN),closesAt:new Date(CLOSE),resolvesAt:new Date(RESOLVE),source:'Binance',quote:'USDT',markets:questions};
  try { localStorage.setItem(CACHE_ID,JSON.stringify(safe)); } catch { /* private mode */ }
  return questions;
}

export function getRound(): Promise<Question[]> {
  // Share one request among the mounted queries. Always recheck on crossing the price publication time.
  if (last && Date.now()-readAt<5000 && !(readAt<RESOLVE && Date.now()>=RESOLVE)) return Promise.resolve(last);
  if (!inflight) inflight=freshRound().then(q=>{last=q;readAt=Date.now();return q;}).finally(()=>{inflight=undefined;});
  return inflight;
}

export function qaRefresh(): number | false {
  const now=Date.now();
  if (now<CLOSE) return CLOSE-now+50;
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
    return {marketId:id,slot,n:slot+1,category:'crypto',imageUrl:null,closesAt:CLOSE,resolvesAt:RESOLVE,
            text:q.text,choice:{chain:choice},...(choice?{split:split(q)}:{})};
  });
  return {dayId:ROUND_DAY,opensAt:OPEN,nextOpenAt:CLOSE,state:canPick()?'open':'closed',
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
    rows.push({marketId:id,category:'crypto',text:q.text,choice:choice===1?'l':'r',
      outcome:answer===null?'wait':answer===choice?'hit':'miss',expectedAt:RESOLVE,split:split(q),
      ...(answer===null?{}:{answer:answer===1?'l':'r',setAt:RESOLVE,evidenceUrl:evidence(q.symbol)})});
  }
  const hits=qaHits(picks), points=(paid?100:0)+hits*50, answered=rows.length;
  const settled=rows.filter(r=>r.answer).length;
  return {days:answered?[{dayId:ROUND_DAY,date:OPEN,answered,completed:paid,points,pendingPoints:0,rows}]:[],
    summary:{week:{points,hits,answered},all:{points,hitRate:settled?Math.round(hits/settled*100):0},pending:{points:0,landsAt:null}},nextCursor:null};
}

export function qaData(): DataRoom {
  if (Date.now()<CLOSE) return {crowd:{rightPercent:null,questions:0},days:[],nextCursor:null};
  const markets=(last||[]).map((q,slot):DataMarket=>{
    const tx=(lang:Lang)=>({title:q.text[lang].title,a:q.text[lang].left,b:q.text[lang].right});
    const count=split(q), result=outcome(q);
    const crowdRight=!result || count.rightShare===null || count.rightShare===50 ? null : (count.rightShare>50)===(result===2);
    return {marketId:marketId(slot),slot,category:'crypto',text:{ko:tx('ko'),en:tx('en'),ja:tx('ja')},split:count,outcome:result,crowdRight};
  });
  const judged=markets.filter(m=>m.crowdRight!==null);
  return {crowd:{questions:judged.length,rightPercent:judged.length?Math.round(judged.filter(m=>m.crowdRight).length/judged.length*100):null},
    days:[{dayId:ROUND_DAY,closedAt:CLOSE/1000,markets}],nextCursor:null};
}
