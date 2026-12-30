import {replaying} from './archived-round.mjs';
import {roundRewards} from '../shared/src/rewardPolicy.ts';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {model} from './claude.mjs';
import {iso,H} from './topics.mjs';

const retrySource=60000;
const code=e=>String(e.message??'unknown').split('\n')[0].replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,52);
export const needsCatchup=s=>s.kind==='daily'&&s.status==='closed'&&!s.marketChecks&&s.final?.some(Boolean);

function validEvidence(m,f,now){
  const observed=Date.parse(f?.at);
  return Number.isFinite(f?.value)&&Number.isFinite(m.threshold)&&Number(m.level)===m.threshold&&
    observed>=m.at&&observed<=now&&Array.isArray(f.sources)&&f.sources.length>0&&
    f.sources.every(p=>p?.url&&/^[a-f0-9]{64}$/.test(p.sha256));
}

// Save the evidence, then the verdict, then the verified receipt. After a restart
// only the unfinished step runs again. Unconfirmed verdicts never reach the ledger.
export async function settleMarkets(s,{seed,save,event,now,read,judge,chain,onResolved}){
  const markets=s.round.markets;
  s.marketChecks??=markets.map(()=>({status:'pending',calls:0}));
  s.outcomes??=markets.map(()=>null);
  s.order??=[];
  const checks=s.marketChecks;
  const hold=(check,reason)=>{
    check.status='held';check.error=reason;delete check.retryAt;
    check.heldAt=iso(now());save();
  };
  // A persisted verification bypasses checkMarket on restart. Recheck the
  // evidence and receipt order before reusing it without another model call.
  assert(new Set(s.order).size===s.order.length&&s.order.every(i=>checks[i]?.status==='confirmed')&&
    checks.every((c,i)=>c.status!=='confirmed'||(s.order.includes(i)&&s.outcomes[i]===c.outcome)),
    'invalid_receipt_order');
  checks.forEach((c,i)=>{
    if(c.status==='verified'&&!validEvidence(markets[i],s.final[i],now()))hold(c,'invalid_evidence');
  });
  // Parallel sources and independent model budgets. Serialize EVM reconstruction
  // within this round and coalesce any other verdicts ready during a run.
  async function pay(){
    const ready=checks.flatMap((c,i)=>c.status==='verified'?[i]:[]);
    if(!ready.length)return;
    const order=[...s.order,...ready];
    const outcomes=checks.map((c,i)=>order.includes(i)?c.outcome:null);
    for(const i of order){
      const answer=s.final[i].value>markets[i].threshold?2:1;
      assert(outcomes[i]===answer,'oracle_disagrees');
    }
    if(order.length===5&&s.status!=='paying')event('paying',{model,outcomes});
    const {rewards}=await chain({round:s.round,seed,outcomes,order,
      archivedBallots:replaying(s)?s.ballots:undefined,
      commitment:{publication:s.publication,ballotHash:s.round.ballotHash}});
    assert(isDeepStrictEqual(rewards.settlements.slice(0,s.order.length),s.rewards?.settlements??[]),'receipt_changed');
    assert(rewards.settlements.length===order.length&&order.every((i,n)=>{
      const tx=rewards.settlements[n];
      return tx.slots.length===1&&tx.slots[0]===i&&tx.hits===markets[i].votes[outcomes[i]-1]&&tx.points===tx.hits*roundRewards(s.id).hitPoints;
    }),'invalid_receipt');
    s.order=order;s.rewards=rewards;s.outcomes=outcomes;
    const at=iso(now());
    for(const i of ready){
      Object.assign(checks[i],{status:'confirmed',confirmedAt:at});
      s.events.push({status:'market_confirmed',slot:i,at,outcome:outcomes[i]});
    }
    delete s.failure;s.attempts=0;
    save();
    // SQLite commits separately. Its periodic reconciliation recovers a crash here.
    try{onResolved(s)}catch{console.error('COJAM_DAILY_LEDGER retry',s.id)}
  }
  let payment=Promise.resolve(),paymentError;
  const enqueue=()=>{payment=payment.then(()=>paymentError?undefined:pay()).catch(e=>{paymentError=e})};
  if(checks.some(c=>c.status==='verified'))enqueue();
  async function checkMarket(m,i){
    const c=checks[i];
    if(['confirmed','held','verified'].includes(c.status)||c.retryAt>now()||now()<m.at)return;
    delete c.retryAt;
    if(!s.final[i]){
      try{s.final[i]=await read(m,now())}
      catch(e){
        c.error=code(e);
        if(!c.alertedAt&&now()-m.at>=1800000){
          c.alertedAt=iso(now());
          console.warn('COJAM_EVIDENCE delayed',s.id,i+1,c.error);
        }
        if(c.error==='source_conflict')return hold(c,c.error);
        if(now()>=m.at+48*H)return hold(c,'source_timeout');
        c.retryAt=now()+(now()-m.at<H?retrySource:300000);
        save();return;
      }
    }
    const f=s.final[i];
    if(!validEvidence(m,f,now()))return hold(c,'invalid_evidence');
    if(c.calls>=3)return hold(c,'model_limit');
    c.status='judging';c.calls++;s.calls.oracle++;delete c.error;
    s.events.push({status:'market_judging',slot:i,at:iso(now()),attempt:c.calls});
    save();
    let verdict;
    try{
      verdict=await judge([m],[f]);
      assert(verdict.oracle.model.startsWith(model)&&verdict.oracle.id.startsWith('msg_'),'bad_model');
      const expected=f.value>m.threshold?2:1;
      assert(verdict.outcomes.length===1&&verdict.outcomes[0]===expected,'oracle_disagrees');
    }catch(e){
      c.error=code(e);
      if(c.error==='oracle_disagrees'||c.calls>=3)return hold(c,c.error);
      c.status='retry';c.retryAt=now()+30000*c.calls;
      save();return;
    }
    Object.assign(c,{status:'verified',oracle:verdict.oracle,outcome:verdict.outcomes[0],judgedAt:iso(now())});
    save();enqueue();
  }
  const results=await Promise.allSettled(markets.map(checkMarket));
  await payment;
  const failed=results.find(r=>r.status==='rejected');
  if(failed)throw failed.reason;
  if(paymentError)throw paymentError;
  s.missing=Object.fromEntries(checks.flatMap((c,i)=>c.error?[[i,c.error]]:[]));
  const waiting=checks.flatMap((c,i)=>['confirmed','held'].includes(c.status)?[]:[c.retryAt??markets[i].at]);
  if(waiting.length){
    s.retryAt=Math.min(...waiting);save();return;
  }
  if(checks.some(c=>c.status==='held')){
    s.failure='market_held';event('held',{code:s.failure});return;
  }
  delete s.missing;
  event('settled',{points:s.rewards.points,ct:s.rewards.ct});
}
