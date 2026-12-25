export function journals(db,filter=''){
  const journal=db.prepare(`SELECT count(*) events,coalesce(sum(amount),0) ledgerNet,
      coalesce(sum(amount) FILTER(WHERE amount>0),0) incoming,
      coalesce(-sum(amount) FILTER(WHERE amount<0),0) outgoing,
      coalesce(sum(amount) FILTER(WHERE id GLOB 'hit/*'),0) hits,
      coalesce(sum(amount) FILTER(WHERE id GLOB 'complete/*'),0) completions,
      coalesce(sum(amount) FILTER(WHERE id GLOB 'x[0-9]*'),0) extra,
      coalesce(sum(amount) FILTER(WHERE id GLOB 'ref/*' OR id GLOB 'welcome/*'),0) referrals,
      coalesce(-sum(amount) FILTER(WHERE id GLOB 'flash/stake/*'),0) reserved,
      coalesce(sum(amount) FILTER(WHERE id GLOB 'flash/refund/*'),0) refunds,
      coalesce(sum(amount) FILTER(WHERE id GLOB 'flash/payout/*'),0) payouts
    FROM credits WHERE at>=? AND at<? ${filter}`);
  const missions=db.prepare('SELECT coalesce(sum(amount),0) n FROM mission_claims WHERE at>=? AND at<?'+filter);
  const flash=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='flash_rounds'").get()
    ?db.prepare(`WITH settled AS (
      SELECT json_extract(body,'$.status') status,json_extract(body,'$.stake') stake,
        json_extract(body,'$.initialStake') initial,json_extract(body,'$.payout') payout
      FROM flash_rounds WHERE settled>=? AND settled<? ${filter})
    SELECT coalesce(sum(initial),0) released,coalesce(sum(initial-stake),0) fees,
      coalesce(sum(stake) FILTER(WHERE status='LOST'),0) losses,
      coalesce(sum(stake) FILTER(WHERE status='WON'),0) principal,
      coalesce(sum(payout) FILTER(WHERE status='WON'),0) wins,
      coalesce(sum(stake) FILTER(WHERE status='REFUNDED'),0) returned FROM settled`):null;
  return (start,end)=>{
    const r=journal.get(start,end),m=missions.get(start,end);
    const f=flash?.get(start,end)??{released:0,fees:0,losses:0,principal:0,wins:0,returned:0};
    // Stake holds move available points to escrow. Recognize fees, wins and
    // losses at settlement, even when the hold was posted before midnight.
    const flashEarned=r.payouts-f.principal;
    const issued=r.incoming-f.principal-r.refunds;
    const spent=r.outgoing-r.reserved+f.losses+f.fees;
    const net=issued-spent;
    const mismatch=Number(f.wins!==r.payouts||f.returned!==r.refunds||flashEarned<0||
      net!==r.ledgerNet+r.reserved-f.released);
    return {...r,missions:m.n,fees:f.fees,losses:f.losses,principal:f.principal,
      flashEarned,issued,spent,net,mismatch};
  };
}
