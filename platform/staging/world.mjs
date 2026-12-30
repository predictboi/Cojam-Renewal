import {roundRewards} from '../shared/src/rewardPolicy.ts';
import {needsCatchup,settleMarkets} from './market-settlement.mjs';
import {chooseArt} from './art-choice.mjs';
import {childEnv} from './child-env.mjs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {recessProof} from './commons.mjs';
import {archivedId,commonsId,fingerprint,mayResume,reviewedTimeout,recoverEvidence} from './archived-round.mjs';
import assert from 'node:assert/strict';
import {journal} from './daily.mjs';
import {model} from './claude.mjs';
import {resultBriefing} from './briefing.mjs';
import {topicVi} from './topic-vi.mjs';
import {candidates,draftTopics,observe,judgeTopics,D,H,date,iso} from './topics.mjs';

export const replayId='replay-2026-12-16';
const msg=e=>String(e.code==='ERR_ASSERTION'?e.message:e.code??e.message).split('\n')[0].replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,52);
export function dayInfo(now){
  const day=Math.floor((now+9*H)/D)*D;
  return {id:'world-'+date(day),target:day+D,cutoff:day+D-9*H-60000,kind:day===Date.UTC(2026,11,18)?'preview':'daily'};
}
export const historical={id:replayId,kind:'replay',target:Date.UTC(2026,11,16),cutoff:Date.UTC(2026,11,15,14,59)};
// Only one Hardhat process fits on the staging worker. Share this queue
// across days and release it on child close, including failures/timeouts.
// Observations and model requests can still run concurrently.
export function serialSandbox(run){
  let idle=Promise.resolve();
  return data=>{
    const job=idle.then(()=>run(data));
    idle=job.then(()=>{},()=>{});
    return job;
  };
}
export const sandbox=serialSandbox(runSandbox);
function runSandbox(data){
  return new Promise((resolve,reject)=>{
    const env=childEnv();
    const child=spawn(process.execPath,[fileURLToPath(new URL('./topic-chain.mjs',import.meta.url))],{env,timeout:90000});
    let body='';
    child.stdout.on('data',d=>{body+=d});
    child.stderr.resume();child.stdin.on('error',()=>{});
    child.on('error',reject);
    child.on('close',code=>{
      if(code!==0)return reject(Error('sandbox_failed'));
      try{resolve(JSON.parse(body))}catch{reject(Error('invalid_receipt'))}
    });
    child.stdin.end(JSON.stringify(data));
  });
}
export function summary(s){
  if(!s)return {status:'starting'};
  return {id:s.id,kind:s.kind,mode:'world-v1',source:'MULTI',delivery:'direct',zone:'Asia/Seoul',cutoff:'23:59',status:s.status,
    events:s.events,calls:s.calls,failure:s.failure,attempts:s.attempts,missing:s.missing,nextCheck:s.retryAt&&iso(s.retryAt),
    confirmed:s.outcomes?.filter(Boolean).length??0,recovery:s.recovery,
    topics:s.round?.markets.map((m,i)=>{
      const c=s.marketChecks?.[i];
      return {category:m.category,source:m.source,expected:iso(m.at),observed:!!s.final?.[i],
        status:c?.status??(s.status==='settled'?'confirmed':'pending'),outcome:s.outcomes?.[i]??undefined,
        confirmedAt:c?.confirmedAt,oracleCalls:c?.calls,error:c?.error,nextCheck:c?.retryAt&&iso(c.retryAt),
        evidence:c?.status==='confirmed'?s.final[i]:undefined,
        simulation:c?.status==='confirmed'?s.rewards.settlements[s.order.indexOf(i)]:undefined};
    })};
}
export function snapshot(s,now=Date.now()){
  if(!s?.round)return null;
  const paid=s.status==='settled';
  const confirmed=i=>paid||s.marketChecks?.[i]?.status==='confirmed';
  return {...s.round,policy:roundRewards(s.id),kind:s.kind,settlement:s.marketChecks?'per-market':undefined,status:paid?'settled':now>=s.cutoff?'closed':'open',stage:s.status,
    ...(paid?{payout:{wallets:s.rewards.accounts.length,hits:s.rewards.hits,points:s.rewards.points,ct:s.rewards.ct}}:{}),
    markets:s.round.markets.map((m,i)=>({...m,
      // Add a translation on read, leaving the original publication and its hash intact.
      text:m.text && {...m.text,vi:m.text.vi ?? topicVi(m)},
      decision:s.marketChecks?.[i]?.status,confirmedAt:s.marketChecks?.[i]?.confirmedAt,
      price:confirmed(i)?s.final[i].value:null,outcome:confirmed(i)?s.outcomes[i]:undefined,
      briefing:confirmed(i)?resultBriefing(m,s.final[i],s.outcomes[i]):undefined,
      detail:confirmed(i)?s.final[i].detail:undefined,observed:!!s.final?.[i]}))};
}
export async function advance(record,{now=Date.now,pool=candidates,draft=draftTopics,judge=judgeTopics,read=observe,chain=sandbox,recent=[],onResolved=()=>{}}={}){
  const {state:s,seed,write}=record;
  const replay=s.kind==='replay';
  const recovering=mayResume(s);
  if(!recovering&&(['held','settled'].includes(s.status)||(s.retryAt>now()&&!needsCatchup(s))))return s;
  const save=()=>write(s);
  const event=(status,extra={})=>{
    s.status=status;
    const entry={status,at:iso(now()),...extra};
    s.events.push(entry);save();
    console.log('COJAM_WORLD',s.id,JSON.stringify(entry));
  };
  if(recovering){
    const recovery={method:'archived-ballots',at:iso(now()),previousFailure:s.failure,attempts:s.attempts};
    if(reviewedTimeout(s.id)){
      // Read and validate every missing observation before changing a sealed row.
      try{
        const pairs=await recoverEvidence(s,async(m,recess)=>{
          try{return await read(m,now(),undefined,{requireRecess:recess,reviewedFinal:s.id==='world-2026-12-26'})}
          catch(e){
            if(!recess||read!==observe||['source_conflict','incomplete_divisions'].includes(e.message))throw e;
            const {corroborateCommons}=await import('./commons-archive.mjs');
            return corroborateCommons(m,now());
          }
        },now);
        recovery.slots=pairs.map(([i])=>i);
        for(const [i,f] of pairs){
          s.final[i]=f;
          s.marketChecks[i]={status:'pending',calls:0};
        }
        delete s.missing;
      }catch(e){console.warn('COJAM_EVIDENCE pending',s.id,msg(e));return s}
    }else if(s.id===commonsId){
      // Leave the sealed row untouched until both official records confirm
      // the empty vote feed. Persist the evidence before any oracle call.
      const m=s.round.markets[2];
      let f;
      try{f=await read(m,now(),undefined,{requireRecess:true})}
      catch(e){
        const reason=err=>/^(http_\d{3}|[a-z_]{3,42})$/.test(err?.message)?err.message:'source_unavailable';
        console.warn('COJAM_COMMONS lookup',reason(e));
        if(read!==observe||['source_conflict','incomplete_divisions'].includes(e.message))return s;
        try{
          const {corroborateCommons}=await import('./commons-archive.mjs');
          f=await corroborateCommons(m,now());
          console.log('COJAM_COMMONS archived corroboration verified');
        }catch(err){console.warn('COJAM_COMMONS evidence pending',reason(err));return s}
      }
      if(!recessProof(m.t,f)||!(Date.parse(f.at)>=m.at&&Date.parse(f.at)<=now()))return s;
      Object.assign(recovery,{slot:2,previousError:s.marketChecks[2].error});
      s.final[2]=f;
      s.marketChecks[2]={status:'pending',calls:0};
      delete s.missing;
    }
    s.recovery=recovery;
    s.attempts=0;delete s.failure;
    s.status='closed';
    s.events.push({status:'sandbox_recovery',at:s.recovery.at,method:s.recovery.method});
    save();
  }
  const ask=async(stage,fn)=>{
    assert(s.calls[stage]<3,'model_limit');
    s.calls[stage]++;save();
    const value=await fn();
    const response=value[stage];
    assert(response.model.startsWith(model)&&response.id.startsWith('msg_'),'bad_model');
    return value;
  };
  s.source='MULTI';delete s.quote;delete s.retryAt;
  try{
    if(!s.round){
      if(!replay&&now()>=s.cutoff-120000)throw Error('late_open');
      if(s.status==='created')event('collecting');
      if(!s.plan){
        const decks=await pool(s.target,{replay});
        if(s.status!=='generating')event('generating');
        const {draft:response,markets}=await ask('draft',()=>draft(decks));
        assert(markets.length===5&&new Set(markets.map(m=>m.category)).size===5,'bad_mix');
        assert(markets.every(m=>m.at>s.cutoff&&m.t>=s.cutoff+600000),'event_too_early');
        for(const m of markets)m.variant=chooseArt(m,recent);
        s.draft=response;
        s.plan={id:s.id,source:'MULTI',stagingOnly:true,markets,closesAt:iso(s.cutoff),resolvesAt:iso(Math.max(...markets.map(m=>m.at)))};
        save();
      }
      const r=s.plan;
      const result=await chain({round:r,seed});
      if(!replay&&now()>=s.cutoff)throw Error('late_open');
      assert(result.ballots.length===30&&fingerprint(result.ballots)===result.ballotHash,'ballot_commitment');
      r.openedAt=iso(replay?s.cutoff-D+60000:now());
      r.ballotHash=result.ballotHash;
      for(const [i,m] of r.markets.entries())m.votes=[1,2].map(k=>result.ballots.filter(v=>v.choices[i]===k).length);
      s.round=r;delete s.plan;s.publication=result.publication;s.ballots=result.ballots;
      delete s.failure;s.attempts=0;
      event('open',{model:s.draft.model,count:5,replay});
    }
    if(s.status==='open')event('voted',{wallets:30,votes:150});
    if(now()<s.cutoff)return s;
    if(s.status==='voted')event('closed');
    const markets=s.round.markets;
    s.final??=Array(5).fill(null);
    if(s.kind==='daily'&&!s.oracle){
      assert(fingerprint(s.ballots)===s.round.ballotHash,'ballot_commitment');
      await settleMarkets(s,{seed,save,event,now,read,judge,chain,onResolved});
      return s;
    }
    s.missing={};
    await Promise.all(markets.map(async(m,i)=>{
      if(s.final[i]||now()<m.at)return;
      try{s.final[i]=await read(m,now())}catch(e){s.missing[i]=msg(e)}
    }));
    save();
    if(Object.values(s.missing).includes('source_conflict'))throw Error('source_conflict');
    if(s.final.some(v=>!v)){
      if(markets.some((m,i)=>!s.final[i]&&now()>m.at+48*H))throw Error('source_timeout');
      const next=markets.filter((m,i)=>!s.final[i]).map(m=>m.at>now()?m.at:now()+(replay?30000:900000));
      s.retryAt=Math.min(...next);save();return s;
    }
    assert(fingerprint(s.ballots)===s.round.ballotHash,'ballot_commitment');
    if(!s.oracle){
      if(s.status!=='judging')event('judging',{confirmed:5});
      const verdict=await ask('oracle',()=>judge(markets,s.final));
      s.oracle=verdict.oracle;s.outcomes=verdict.outcomes;
      event('paying',{model:s.oracle.model,outcomes:s.outcomes});
    }
    assert(s.outcomes.every((v,i)=>v===(s.final[i].value>markets[i].threshold?2:1)),'oracle_disagrees');
    const result=await chain({round:s.round,seed,outcomes:s.outcomes,commitment:{publication:s.publication,ballotHash:s.round.ballotHash}});
    s.rewards=result.rewards;
    delete s.failure;delete s.missing;
    event('settled',{points:s.rewards.points,ct:s.rewards.ct});
  }catch(e){
    if(e.message==='stale_writer')throw e;
    s.failure=msg(e);s.attempts=(s.attempts??0)+1;
    if(/source_conflict|oracle_disagrees|bad_mix|event_too_early|ballot_commitment|model_limit|late_open|source_timeout/.test(s.failure)||s.attempts>=10){
      event('held',{code:s.failure});
    }else{
      s.retryAt=now()+(s.attempts<3?30000:300000);
      console.log('COJAM_WORLD_RETRY',s.id,s.failure);save();
    }
  }
  return s;
}
export function launchWorld(onResolved,store=journal('/var/data/world-v1.sqlite'),jobs){
  const nextCheck=new Map();
  const tick=async()=>{
    try{
      // Different games can finish days apart. A waiting event must not block today's publication.
      const today=dayInfo(Date.now());
      const work=[today];
      if(Date.now()<Date.UTC(2026,11,20))work.push(historical,
        {...historical,id:'replay-2026-12-15',target:historical.target-D,cutoff:historical.cutoff-D});
      for(const item of store.history()){
        if(item.status==='held'&&(!(reviewedTimeout(item.id)||[archivedId,commonsId].includes(item.id))||
          Date.now()<nextCheck.get(item.id)))continue;
        if(item.status==='settled'||work.some(w=>w.id===item.id))continue;
        work.push({id:item.id});
      }
      // Bound parallel rounds. The two runners never claim the same ID.
      // A delayed provider on one day must not stall later days.
      const run=async()=>{
       while(work.length){
        const info=work.shift();
        if(jobs?.stopping)return;
        const old=store.find(info.id);
        if(old&&!mayResume(old)&&(['held','settled'].includes(old.status)||(old.retryAt>Date.now()&&!needsCatchup(old))||old.status==='voted'&&old.cutoff>Date.now()))continue;
        const recent=old?.round||old?.plan?[]:store.history().filter(x=>x.id!==info.id&&x.id.startsWith('world-'))
          .slice(0,7).flatMap(x=>store.find(x.id)?.round?.markets??[]);
        if(old?.status==='held')nextCheck.set(info.id,Date.now()+300000);
        const pending=advance(store.claim(info),{recent,onResolved});
        await (jobs?jobs.track(pending):pending);
       }
      };
      const results=await Promise.allSettled([run(),run()]);
      for(const r of results)if(r.status==='rejected')throw r.reason;
    }catch(e){console.error('COJAM_WORLD_SCHEDULER',msg(e))}
    finally{if(!jobs?.stopping)setTimeout(tick,10000)}
  };
  void tick();
  return store;
}
