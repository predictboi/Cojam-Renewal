// Single instance on a Render disk. No cross-network signer, webhook or request-triggered jobs.
import {mayResume,replaying} from './archived-round.mjs';
import {privateStore} from './private-store.mjs';
import {randomBytes,createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {statSync} from 'node:fs';
import assert from 'node:assert/strict';
import {basket,reason} from './quotes.mjs';
import {brief,questions,complete,verifyOracle,model} from './claude.mjs';

const M=60000, DAY=1440*M, KST=540*M;
const iso=t=>new Date(t).toISOString();
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const terminal=s=>['settled','held'].includes(s.status);
export function slot(now,previous){
  // Only the very first launch gets one short live canary. Subsequent days follow Seoul time.
  if(!previous)return {id:'okx-pilot-v1',kind:'pilot'};
  if(!terminal(previous))return;
  const midnight=Math.floor((now+KST)/DAY)*DAY-KST;
  const id='okx-daily-'+iso(midnight+KST).slice(0,10);
  const cutoff=midnight+DAY-M;
  if(previous.id>=id&&previous.kind==='daily'||now>cutoff-6*M)return;
  return {id,kind:'daily',cutoff};
}
export function journal(path){
  const db=path?.postgres?path:privateStore(path);
  if(!db.postgres)db.exec(`PRAGMA busy_timeout=4000; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS rounds(id TEXT PRIMARY KEY, seed TEXT, rev INTEGER NOT NULL, body TEXT NOT NULL);`);
  const decode=row=>row&&JSON.parse(row.body);
  const recent=(where='')=>decode(db.prepare('SELECT body FROM rounds '+where+' ORDER BY rowid DESC LIMIT 1').get());
  return {
    range:(first,last)=>db.prepare('SELECT body FROM rounds WHERE id BETWEEN ? AND ? ORDER BY id DESC LIMIT 30').all(first,last).map(decode),
    find:id=>decode(db.prepare('SELECT body FROM rounds WHERE id=?').get(id)),
    last:()=>recent(),
    audit:()=>recent("WHERE json_extract(body,'$.status')='settled'"),
    current:()=>recent("WHERE json_extract(body,'$.round') IS NOT NULL"),
    history:()=>db.prepare("SELECT id, json_extract(body,'$.status') status, json_extract(body,'$.round.openedAt') openedAt, json_extract(body,'$.round.closesAt') closesAt, json_extract(body,'$.rewards.points') points FROM rounds ORDER BY rowid DESC LIMIT 31").all(),
    claim(info){
      const initial={...info,stagingOnly:true,source:'OKX',quote:'USDT',status:'created',events:[],calls:{draft:0,oracle:0}};
      db.prepare('INSERT OR IGNORE INTO rounds VALUES(?,?,0,?)').run(info.id,randomBytes(32).toString('hex'),JSON.stringify(initial));
      const row=db.prepare('SELECT * FROM rounds WHERE id=?').get(info.id);
      let rev=row.rev;
      const state=decode(row);
      // A seedless row is immutable except for the pinned recovery. Keep the
      // revision fence and never give a terminal record a replacement seed.
      let writable=row.seed!==null || mayResume(state) || (!terminal(state)&&replaying(state));
      return {state,seed:row.seed,write(s){
        assert.equal(s.id,info.id);
        if(!writable || (row.seed===null && !replaying(s)))throw Error('stale_writer');
        const r=db.prepare('UPDATE rounds SET body=?,rev=rev+1,seed=? WHERE id=? AND rev=?')
          .run(JSON.stringify(s),terminal(s)?null:row.seed,s.id,rev);
        writable=!terminal(s);
        if(!r.changes)throw Error('stale_writer');
        rev++;
      }};
    },
    close:()=>db.close()
  };
}
const waitUntil=async t=>{while(Date.now()<t)await sleep(Math.min(30000,t-Date.now()))};
export async function processRound({state:s,seed,write},{publish,now=Date.now,wait=waitUntil,readPrices=basket,ask=complete,notify=()=>{}}){
  if(terminal(s))return s;
  const save=()=>{write(s);notify(structuredClone(s))};
  const event=(status,info={})=>{
    s.status=status;
    const entry={status,at:iso(now()),...info};
    s.events.push(entry);
    save();
    console.log('COJAM_DAILY',s.id,JSON.stringify(entry));
  };
  const prices=async t=>{
    for(let n=1;;n++){
      try{return await readPrices(t)}
      catch(e){if(n>=10)throw e;await wait(now()+Math.min(n*3000,30000))}
    }
  };
  // Record budget before dispatch, including timeouts and crashes. Never retry a divergent verdict.
  async function request(stage,input,validate){
    while(s.calls[stage]<3){
      s.calls[stage]++;save();
      try{
        const response=await ask(stage,input);
        assert(response.model.startsWith(model)&&response.id.startsWith('msg_'),'unexpected_model');
        validate(response.result);
        return response;
      }catch(e){
        if(s.calls[stage]>=3||/^anthropic_http_4(?!29)|^oracle_disagrees/.test(e.message))throw e;
        await wait(now()+s.calls[stage]*10000);
      }
    }
    throw Error('call_limit');
  }
  try{
    if(!s.round){
      if(s.status==='created')event('collecting');
      const ref=Math.floor(now()/M)*M-2*M;
      s.reference=await prices(ref);
      const input=brief(s.reference);
      if(s.status!=='generating')event('generating');
      s.draft=await request('draft',{markets:input},output=>questions(input,output,ref));
      if(now()-ref>6*M)throw Error('stale_reference');
      const close=s.cutoff??Math.ceil((now()+M)/M)*M;
      if(close-now()<45000)throw Error('late_draft');
      s.round={id:s.id,stagingOnly:true,source:'OKX',quote:'USDT',markets:questions(input,s.draft.result,close),
        closesAt:iso(close),resolvesAt:iso(close+M)};
    }
    const r=s.round,close=Date.parse(r.closesAt);
    // Rebuild the isolated in-memory chain on recovery. It must match all persisted commitments.
    const chain=await publish(r,seed);
    if(s.publication)assert.deepEqual(chain.publication,s.publication,'publication_mismatch');
    else{
      if(now()>=close)throw Error('late_publish');
      r.openedAt=iso(now());
      s.publication=chain.publication;
      event('open',{model:s.draft.model,count:5});
    }
    const play=await chain.play();
    if(s.ballots){
      assert(digest(play.ballots)===r.ballotHash&&digest(s.ballots)===r.ballotHash,'replay_mismatch');
    }else{
      if(now()>=close)throw Error('late_votes');
      s.ballots=play.ballots;
      r.ballotHash=digest(s.ballots);
      for(const [i,m] of r.markets.entries())m.votes=[1,2].map(c=>s.ballots.filter(v=>v.choices[i]===c).length);
      event('voted',{wallets:s.ballots.length,votes:150});
    }
    await wait(close);
    assert(now()>=close,'too_early');
    await play.close();
    if(s.status==='voted')event('closed');
    await wait(close+M+5000);
    assert(now()>=close+M&&digest(play.ballots)===r.ballotHash,'invalid_commitment');
    if(!s.final){
      s.final=await prices(close);
      event('judging',{confirmed:5});
    }
    const evidence=r.markets.map((m,i)=>({symbol:m.symbol,title:m.text.en.title,threshold:m.level,
      candle:s.final[i].candle,venue:'OKX',minute:close}));
    const verify=output=>verifyOracle(r.markets,s.final,output);
    if(!s.oracle)s.oracle=await request('oracle',evidence,verify);
    const outcomes=verify(s.oracle.result);
    if(s.status!=='paying')event('paying',{model:s.oracle.model,outcomes});
    // No external transfer: the single durable commit is the settlement of this Hardhat simulation.
    s.rewards=await play.pay(outcomes);
    for(const [i,m] of r.markets.entries()){
      m.outcome=outcomes[i];m.price=Number(s.final[i].close);m.sourceUrl=s.final[i].url;
    }
    event('settled',{points:s.rewards.points,ct:s.rewards.ct});
  }catch(e){
    if(e.message==='stale_writer')throw e;
    s.failure=reason(e);
    event('held',{code:s.failure});
  }
  return s;
}
export async function schedule({store,notify,publish,now=Date.now,wait=waitUntil,...deps}){
  for(;;){
    const last=store.last();
    const info=last&&!terminal(last)?last:slot(now(),last);
    if(!info){await wait(now()+15000);continue}
    const record=store.claim(info);
    await processRound(record,{publish,notify,now,wait,...deps});
    await wait(now()+20000);
  }
}
export function startDaily(notify){
  const env=process.env;
  if(env.RENDER_SERVICE_ID!=='srv-dci586k0916s73ai7qjg'||env.RENDER_GIT_BRANCH!=='staging'||
     env.AI_MODEL!==model||!env.ANTHROPIC_API_KEY?.trim()||env.QA_SCHEDULE!=='daily-v1')throw Error('daily_config');
  if(statSync('/var/data').dev===statSync('/var').dev)throw Error('missing_mount');
  process.umask(0o077);
  const store=journal('/var/data/cojam-qa.sqlite');
  const prior=store.last();
  if(prior)notify(prior);
  console.log('COJAM_DAILY direct',model,'KST 23:59');
  const run=async()=>{
    // Only finish the already published legacy set. The separate world scheduler owns new dates.
    if(prior&&!terminal(prior)){
      const {default:publish}=await import('../../contracts/scenarios/automated.cjs');
      await processRound(store.claim(prior),{publish,notify});
    }
  };
  run().catch(e=>{console.error('COJAM_DAILY stopped',reason(e));process.exit(1)});
  return store;
}
