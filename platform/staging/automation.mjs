// Single-round, single-writer integration test. No HTTP action can initiate a job.
import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {createClient} from 'redis';
import {basket,reason} from './quotes.mjs';
import {brief,questions,complete,verifyOracle,model} from './claude.mjs';
const stamp=()=>new Date().toISOString();
const minute=60000;
const log=(event,meta={})=>console.log('COJAM_AUTO '+JSON.stringify({at:stamp(),event,...meta}));
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const waitUntil=async t=>{while(Date.now()<t)await sleep(Math.min(30000,t-Date.now()))};
async function retry(label,fn,limit,allowed=()=>true){
  for(let n=1;;n++){
    try{return await fn(n)}catch(e){
      log('retry',{label,n,code:reason(e)});
      if(n>=limit||!allowed(e))throw e;
      await sleep(Math.min(20000,3000*n));
    }
  }
}
export async function cycle({id,write,readPrices=basket,ask=complete,publish,now=Date.now,wait=waitUntil}){
  const state={id,stagingOnly:true,source:'OKX',quote:'USDT',events:[]};
  const event=async(status,info={})=>{
    state.status=status;
    state.events.push({status,at:new Date(now()).toISOString(),...info});
    await write(state);
    log(status,info);
  };
  try{
    await event('collecting');
    const baselineAt=Math.floor(now()/minute)*minute-2*minute;
    const quotes=await retry('reference',()=>readPrices(baselineAt),5);
    const input=brief(quotes);
    state.reference=quotes;
    await event('generating');
    const generation=await retry('draft',async n=>{
      const d=await ask('draft',{markets:input,attempt:n});
      questions(input,d.result,baselineAt);
      return d;
    },2,e=>!/^anthropic_http_4(?!29)/.test(e.message));
    if(now()-baselineAt>6*minute)throw Error('stale_reference');
    const close=Math.ceil((now()+4*minute)/minute)*minute;
    const markets=questions(input,generation.result,close);
    state.draft=generation;
    const round={id,stagingOnly:true,source:'OKX',quote:'USDT',markets,closesAt:new Date(close).toISOString(),resolvesAt:new Date(close+minute).toISOString()};
    const chain=await publish(round);
    if(now()>close-2*minute)throw Error('late_publish');
    round.openedAt=new Date(now()).toISOString();
    state.round=round;state.publication=chain.publication;
    await event('open',{model:generation.model,count:5});
    const test=await chain.play();
    if(now()>=close)throw Error('late_ballots');
    round.ballotHash=sha(test.ballots);
    state.ballots=test.ballots;
    for(const [i,m] of markets.entries())m.votes=[1,2].map(c=>test.ballots.filter(v=>v.choices[i]===c).length);
    await event('voted',{wallets:test.ballots.length,votes:150});
    await wait(close);
    await test.close();
    await event('closed');
    await wait(close+minute+5000);
    const final=await retry('final',()=>readPrices(close),10);
    if(round.ballotHash!==sha(test.ballots)||now()<close+minute)throw Error('invalid_commitment');
    state.final=final;
    await event('judging',{confirmed:5});
    const evidence=markets.map((m,i)=>({symbol:m.symbol,title:m.text.en.title,threshold:m.level,candle:final[i].candle,venue:'OKX',minute:close}));
    const oracle=await retry('oracle',()=>ask('oracle',evidence),2,e=>!/^anthropic_http_4(?!29)/.test(e.message));
    state.oracle=oracle;
    const outcomes=verifyOracle(markets,final,oracle.result);
    await event('paying',{model:oracle.model,outcomes});
    state.rewards=await test.pay(outcomes);
    for(const [i,m] of markets.entries()){
      m.outcome=outcomes[i];m.price=Number(final[i].close);m.sourceUrl=final[i].url;
    }
    await event('settled',{points:state.rewards.points,ct:state.rewards.ct});
    return state;
  }catch(e){
    state.failure=reason(e);
    await event('held',{code:state.failure});
    return state;
  }
}
export function view(state){
  if(!state?.round)return null;
  const {round,status,rewards}=state;
  const settled=status==='settled';
  return {...round,status:settled?'settled':Date.now()>=Date.parse(round.closesAt)?'closed':'open',stage:status,
    ...(settled?{payout:{wallets:rewards.accounts.length,hits:rewards.hits,points:rewards.points,ct:rewards.ct}}:{}),
    markets:round.markets.map(m=>settled?m:{...m,price:null,outcome:undefined})};
}
export async function run(update,relay){
  const {QA_RUN_ID:id,QA_KV_HOST:host,QA_START_BEFORE:until,RENDER_SERVICE_ID:sid}=process.env;
  if(sid!=='srv-dci586k0916s73ai7qjg'||!/^okx-[a-z0-9-]{4,40}$/.test(id??'')||!/^red-[a-z0-9]+$/.test(host??''))throw Error('invalid_stage_configuration');
  const redis=createClient({socket:{host,port:6379,connectTimeout:6000,reconnectStrategy:n=>n<6?1500:false},disableOfflineQueue:true});
  redis.on('error',err=>log('store_error',{code:reason(err)}));
  await redis.connect();
  const key='cojam:qa:'+id, lock=key+':owner',owner=randomUUID();
  const ready=!!process.env.ANTHROPIC_API_KEY?.trim()&&process.env.AI_MODEL===model;
  log('ready',{id,store:await redis.ping(),modelReady:ready});
  const existing=await redis.get(key);
  if(existing){
    const restore=async()=>{
      const saved=JSON.parse(await redis.get(key));
      if(!saved)throw Error('state_expired');
      update(saved);
      if(!['held','settled'].includes(saved.status)&&Date.now()<Number(until)+900000)setTimeout(()=>restore().catch(()=>log('read_failed')),6000);
    };
    return restore();
  }
  if((!ready&&!relay)||!(Number(until)>Date.now()&&Number(until)<Date.now()+86400000)){
    update({id,status:ready?'expired':'awaiting_model',events:[]});return;
  }
  if(!await redis.set(lock,owner,{NX:true,EX:604800}))throw Error('already_started');
  const write=async state=>{
    const raw=JSON.stringify(state);
    const result=await redis.eval("if redis.call('get',KEYS[1])==ARGV[1] then redis.call('set',KEYS[2],ARGV[2],'EX',604800); return 1 end return 0",
      {keys:[lock,key],arguments:[owner,raw]});
    if(result!==1)throw Error('lock_lost');
    update(JSON.parse(raw));
  };
  // No remote network or production signer is passed into the EVM.
  const {default:publish}=await import('../../contracts/scenarios/automated.cjs');
  log('starting',{mode:ready?'direct':'signed-render-job'});
  await cycle({id,write,publish,ask:ready?complete:relay.ask});
}
