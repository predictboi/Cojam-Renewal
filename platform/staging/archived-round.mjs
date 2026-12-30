// A held round has already erased its ephemeral sandbox seed. This is the public
// ballot commitment captured before recovery, not a credential or a new draw.
import {createHash} from 'node:crypto';
import {votes,recessProof} from './commons.mjs';

export const archivedId='world-2026-12-23';
export const commonsId='world-2026-12-22';
import sealed from './sealed-december.json' with {type:'json'};
import {actionsFeed} from './presidential.mjs';
const commitments=new Map([
  ...Object.entries(sealed).map(([id,p])=>[id,p.ballots]),
  [archivedId,'098a66d98278718d90dec61005389ee3171b2c9844f7c517b381a0f5f6bb8f83'],
  [commonsId,'c8257eea91088408afaad79741bdbf711ffb220d02274d7192228813eca68db8']
]);
export const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function pinnedRound(s){
  const pinned=commitments.get(s?.id);
  return !!pinned && s.kind==='daily' && s.round?.id===s.id &&
    s.round.stagingOnly===true && s.round.ballotHash===pinned &&
    s.ballots?.length===30 && fingerprint(s.ballots)===pinned;
}

// Reuse only the exact previously verified verdict. Missing observations
// remain pending and must still pass the normal source and oracle checks.
function verifiedBtc(s){
  const c=s.marketChecks[4], m=s.round.markets[4], f=s.final?.[4];
  const v=c.oracle?.result?.q0;
  return m.symbol==='okx' && m.coin==='BTC' && f?.sources?.length>0 &&
    Number.isFinite(f.value) && Date.parse(f.at)>=m.at && Number(m.level)===m.threshold &&
    c.outcome===(f.value>m.threshold?2:1) && v?.observed===String(f.value) &&
    v.answer===(c.outcome===2?'YES':'NO');
}

// Pin the four already published receipts, including transaction hashes, in
// confirmation order. Only the unobserved, never-judged Commons slot can move.
const target=Date.UTC(2026,11,23);
function commonsGap(s){
  const m=s.round.markets?.[2],c=s.marketChecks[2];
  const events=s.events.filter(e=>e.status==='market_confirmed');
  const receipts=s.rewards?.settlements;
  return s.failure==='market_held'&&s.events.at(-1).code==='market_held'&&!s.oracle&&
    m?.symbol==='commons'&&m.sourceUrl===votes(target)&&m.t===target&&m.at===target+29*3600000&&
    m.level==='3'&&m.threshold===3&&c.status==='held'&&c.error==='source_timeout'&&c.calls===0&&
    !c.oracle&&!c.outcome&&s.final?.[2]===null&&s.outcomes?.[2]===null&&
    s.order?.length===4&&events.length===4&&receipts?.length===4&&
    [0,4,3,1].every((i,j)=>s.order[j]===i&&events[j].slot===i&&
      s.marketChecks[i].status==='confirmed'&&s.marketChecks[i].outcome===events[j].outcome&&
      s.outcomes[i]===events[j].outcome&&s.final[i]?.sources?.length)&&
    fingerprint(receipts.map(r=>[r.slots,r.hits,r.points,r.correctionSeconds,r.tx]))===
      'e2e6e85065bca6c1adbd75658bddad07d25a2bbc36274a6c75cca76393ebb14b';
}

export function mayResume(s){
  if(s?.status!=='held'||s.recovery||s.marketChecks?.length!==5||
     s.events?.at(-1)?.status!=='held'||!pinnedRound(s))return false;
  if(reviewedTimeout(s.id))return untouched(s);
  if(s.id===commonsId)return commonsGap(s);
  return s.failure==='sandbox_failed'&&!s.rewards&&!s.order?.length&&!s.outcomes?.some(Boolean)&&
    s.marketChecks.every((c,i)=>c.status===(i===4?'verified':'pending'))&&verifiedBtc(s);
}

export function replaying(s){
  return s?.recovery?.method==='archived-ballots' && pinnedRound(s) &&
    (s.id!==commonsId||recessProof(target,s.final?.[2]))&&
    (!reviewedTimeout(s.id)||(validPrefix(s)&&sealed[s.id].targets.every(i=>matchesRecovery(s,i,s.final?.[i]))));
}

// Pre-release public ballot and receipt fingerprints. Reopening is restricted
// to these exact missed observations, never conflicts, model holds or paid slots.
export const reviewedTimeout=id=>Object.hasOwn(sealed,id);
export function validPrefix(s){
  const pin=sealed[s.id],events=s.events.filter(e=>e.status==='market_confirmed');
  const receipts=s.rewards?.settlements;
  if(!pin||s.order?.length<pin.order.length||!Array.isArray(receipts)||!pinnedRound(s))return false;
  const prior=pin.order.map((i,n)=>{
    const r=receipts[n],outcome=s.outcomes?.[i],c=s.marketChecks?.[i];
    if(!r||c?.status!=='confirmed'||c.outcome!==outcome||s.order[n]!==i||
      events[n]?.slot!==i||events[n]?.outcome!==outcome||!s.final[i]?.sources?.length)return null;
    return [i,outcome,r.slots,r.hits,r.points,r.correctionSeconds,r.tx];
  });
  return fingerprint(prior)===pin.receipts;
}
function untouched(s){
  const {targets,order}=sealed[s.id];
  return s.failure==='market_held'&&s.events.at(-1).code==='market_held'&&!s.oracle&&
    s.order?.length===order.length&&s.rewards?.settlements?.length===order.length&&validPrefix(s)&&
    targets.every(i=>{
      const c=s.marketChecks[i];
      return c.status==='held'&&c.error==='source_timeout'&&c.calls===0&&!c.oracle&&
        !c.outcome&&s.final[i]===null&&s.outcomes[i]===null;
    });
}
export function matchesRecovery(s,i,f){
  const m=s.round.markets[i],target=Date.parse(s.id.slice(6))+86400000;
  if(!sealed[s.id]?.targets.includes(i)||!(Date.parse(f?.at)>=m.at)||m.level!==String(m.threshold)||
    !f?.sources?.length||f.sources[0].url!==m.sourceUrl||!f.sources.every(x=>/^[a-f0-9]{64}$/.test(x.sha256)))return false;
  if(s.id==='world-2026-12-20')return m.symbol==='commons'&&m.threshold===1&&m.t===target&&
    m.at===target+29*3600000&&recessProof(target,f);
  if(i===4)return m.route==='championship'&&m.gameId==='802310'&&m.t===target+11*3600000&&
    m.homeId==='1184'&&m.awayId==='6392'&&m.threshold===0&&m.bestOf===5&&
    f.sources[1]?.url===m.secondary&&f.detail?.winner===(f.value===1?m.home:m.away)&&
    (f.value===1?f.detail.homeScore:f.detail.awayScore)===3&&[0,1].includes(f.value)&&
    Date.parse(s.round.closesAt)<(f.detail.actualStart??m.t);
  return m.symbol==='whitehouse'&&m.t===target&&m.at===target+26*3600000&&m.threshold===0&&!m.until&&
    m.sourceUrl===actionsFeed&&Array.isArray(f.detail?.links)&&f.value===f.detail.links.length&&
    (f.value>0||Date.parse(f.detail.through)>=target+86400000&&f.sources.length===4||
      Date.parse(f.detail.bracketedBy)>=target+86400000);
}
export async function recoverEvidence(s,read,now){
  const results=await Promise.all(sealed[s.id].targets.map(async i=>{
    const m=s.round.markets[i],recess=m.symbol==='commons';
    const f=await read(m,recess);
    if(!matchesRecovery(s,i,f)||Date.parse(f.at)>now())throw Error('unverified_archive');
    return [i,f];
  }));
  return results;
}
