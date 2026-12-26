// A held round has already erased its ephemeral sandbox seed. This is the public
// ballot commitment captured before recovery, not a credential or a new draw.
import {createHash} from 'node:crypto';
import {votes,recessProof} from './commons.mjs';

export const archivedId='world-2026-12-23';
export const commonsId='world-2026-12-22';
const commitments=new Map([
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
  if(s.id===commonsId)return commonsGap(s);
  return s.failure==='sandbox_failed'&&!s.rewards&&!s.order?.length&&!s.outcomes?.some(Boolean)&&
    s.marketChecks.every((c,i)=>c.status===(i===4?'verified':'pending'))&&verifiedBtc(s);
}

export function replaying(s){
  return s?.recovery?.method==='archived-ballots' && pinnedRound(s) &&
    (s.id!==commonsId||recessProof(target,s.final?.[2]));
}
