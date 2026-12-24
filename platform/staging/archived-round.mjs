// A held round has already erased its ephemeral sandbox seed. This is the public
// ballot commitment captured before recovery, not a credential or a new draw.
import {createHash} from 'node:crypto';

export const archivedId='world-2026-12-23';
const pinned='098a66d98278718d90dec61005389ee3171b2c9844f7c517b381a0f5f6bb8f83';
export const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function pinnedRound(s){
  return s?.id===archivedId && s.kind==='daily' && s.round?.id===s.id &&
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

export function mayResume(s){
  return s?.status==='held' && s.failure==='sandbox_failed' && !s.recovery &&
    !s.rewards && !s.order?.length && !s.outcomes?.some(Boolean) &&
    s.marketChecks?.length===5 && s.marketChecks.every((c,i)=>c.status===(i===4?'verified':'pending')) &&
    s.events?.at(-1)?.status==='held' && pinnedRound(s) && verifiedBtc(s);
}

export function replaying(s){
  return s?.recovery?.method==='archived-ballots' && pinnedRound(s);
}
