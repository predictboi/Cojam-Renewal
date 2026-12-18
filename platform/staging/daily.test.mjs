import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {journal,processRound,schedule,slot} from './daily.mjs';
import {coins} from './quotes.mjs';
import {model} from './claude.mjs';
import publish from '../../contracts/scenarios/automated.cjs';

const start=Date.parse('2026-12-18T14:00:00+09:00');
function harness(){
  let t=start;
  const calls=[];
  const readPrices=async t=>coins.map((coin,i)=>{
    const close=['50000.1','1000.23','50.23','0.4321','0.04321'][i];
    return {coin,close,t,url:'https://www.okx.com/'+coin,candle:[String(t),close,close,close,close,'1','1','1','1']};
  });
  const ask=async(stage,input)=>{
    calls.push(stage);
    const result=stage==='draft'?Object.fromEntries(input.markets.map(({symbol:s,options})=>{
      const price=options[1];
      return [s,{price,ko:s+' 가격이 '+price+' USDT를 넘을까요?',en:'Will '+s+' close above '+price+' USDT?',ja:s+'は'+price+' USDTを超える？'}];
    })):Object.fromEntries(input.map(q=>[q.symbol,{close:q.candle[4],answer:'NO'}]));
    return {model,id:'msg_'+calls.length,result};
  };
  return {publish,now:()=>t,wait:async at=>{t=Math.max(at,t)},ask,readPrices,calls};
}
test('KST day slots, no repeated IDs, and optimistic writer fencing',()=>{
  const prev={id:'okx-daily-2026-12-18',kind:'daily',status:'settled'};
  assert.equal(slot(start,prev),undefined);
  assert.equal(slot(Date.parse('2026-12-18T15:00:00Z'),prev).id,'okx-daily-2026-12-19');
  const store=journal(':memory:'),info=slot(start),a=store.claim(info),b=store.claim(info);
  a.write(a.state);
  assert.throws(()=>b.write(b.state),/stale_writer/);
  store.close();
});
test('one scheduler, pilot followed by two daily rounds on fresh EVMs, no extra calls',async()=>{
  const store=journal(':memory:'),env=harness();
  const done=[];
  const wait=async t=>{if(done.length===3)throw Error('stop');await env.wait(t)};
  await assert.rejects(schedule({...env,wait,store,notify:s=>{
    if(s.status==='held')throw Error(s.failure);
    if(s.status==='settled')done.push(s);
  }}),/stop/);
  assert.deepEqual(done.map(s=>s.id),['okx-pilot-v1','okx-daily-2026-12-18','okx-daily-2026-12-19']);
  assert.equal(done[1].round.closesAt,'2026-12-18T14:59:00.000Z');
  assert.equal(done[2].round.closesAt,'2026-12-19T14:59:00.000Z');
  assert.equal(new Set(done.map(s=>s.round.ballotHash)).size,3);
  assert(done.every(s=>s.rewards.ct===10000));
  assert.deepEqual(env.calls,['draft','oracle','draft','oracle','draft','oracle']);
  assert.equal(store.history().length,3);
  assert.equal(store.audit().id,done[2].id);
  store.close();
});
test('reopen volume after signed votes and after verification, no repeat Claude or payout',async()=>{
  const path=mkdtempSync(tmpdir()+'/qa-daily-')+'/history.sqlite';
  const env=harness(),info=slot(start);
  for(const stop of ['voted','paying']){
    const store=journal(path),record=store.claim(info);
    await assert.rejects(processRound(record,{...env,notify:s=>{if(s.status===stop)throw Error('stale_writer')}}),/stale_writer/);
    assert.equal(store.last().status,stop);
    store.close();
  }
  const store=journal(path);
  const paid=await processRound(store.claim(info),env);
  assert.equal(paid.status,'settled');
  assert.deepEqual(await processRound(store.claim(info),env),paid);
  assert.equal(store.claim(info).seed,null);
  assert.deepEqual(env.calls,['draft','oracle']);
  store.close();
});
test('oracle disagreement holds payment without redrawing',async()=>{
  const store=journal(':memory:'),env=harness();
  const s=await processRound(store.claim(slot(start)),{...env,ask:async(...args)=>{
    const result=await env.ask(...args);
    if(args[0]==='oracle')result.result.BTC.answer='YES';
    return result;
  }});
  assert.equal(s.status,'held');
  assert.equal(s.failure,'oracle_disagrees');
  assert(!store.audit());
  assert.deepEqual(env.calls,['draft','oracle']);
  store.close();
});
