import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {model} from './claude.mjs';
import {journal} from './daily.mjs';
import {database} from './extra-engine.mjs';
import {interact} from './extra-api.mjs';
import {advance,dayInfo,snapshot} from './world.mjs';
import {judgeTopics,iso,H} from './topics.mjs';
import {dailyReport,reconcile,migrate} from './ledger.mjs';
import {verifyDaily} from './daily-check.mjs';

const info=dayInfo(Date.UTC(2026,11,21));
const t=info.cutoff+H;
const evidence=(m,at)=>({value:m.index%2,at:iso(at),sources:[{url:'https://example.com',sha256:'a'.repeat(64)}]});
async function setup(){
  const store=journal(':memory:'),db=database(':memory:');
  const ballots=Array.from({length:30},(_,i)=>({choices:Array(5).fill(i%2+1)}));
  const markets=['sports','markets','politics','world','crypto'].map((category,index)=>({
    index,category,threshold:0,level:'0',t,at:t+index*1000,source:'Test',symbol:'kp',
    text:Object.fromEntries(['ko','en','ja','vi'].map(k=>[k,{title:'Test'}]))}));
  const answer={model,id:'msg_test'};
  let time=info.cutoff-H;
  const run=(at,options={})=>{
    time=at;
    return advance(store.claim(info),{now:()=>time,pool:async()=>[],
      draft:async()=>({draft:answer,markets}),read:async m=>evidence(m,time),
      judge:(m,f)=>judgeTopics(m,f,async(stage,rows,_,schema)=>{
        assert.deepEqual(schema.required,['q0']);
        assert.equal(rows.length,1);
        return {...answer,result:{q0:{observed:rows[0].observed,answer:Number(rows[0].observed)>0?'YES':'NO'}}};
      }),
      chain:async({order})=>!order?{ballots,ballotHash:createHash('sha256').update(JSON.stringify(ballots)).digest('hex')}:
        {rewards:{accounts:[],ct:0,points:0,settlements:order.map(i=>({slots:[i],hits:15,points:750}))}},
      onResolved:s=>reconcile(db,()=>snapshot(s,time),time),...options});
  };
  const initial=await run(time);
  for(const side of [1,2])interact(db,[initial.round],'u'+side,{action:'join',roundId:info.id,answers:Array(5).fill(side)},time);
  const report=()=>dailyReport(db)[0];
  const restore=()=>reconcile(db,id=>snapshot(store.find(id),time),time);
  return {db,store,run,report,restore};
}
test('staggered verdicts pay before later sources, survive restart and never double pay',async()=>{
  const {run,report,restore,db}=await setup();
  await run(t-1);
  assert.equal(report().hitPoints,0);
  const first=await run(t);
  assert.deepEqual(first.outcomes,[1,null,null,null,null]);
  assert.equal(report().hitPoints,50);
  assert.equal(report().settled,null);
  const partial=await run(t+3000);
  assert.equal(partial.status,'closed');
  assert.deepEqual(snapshot(partial,t+3000).markets.map(m=>m.price),[0,1,0,1,null]);
  assert.equal(report().hitPoints,200);
  migrate(db);restore();
  const final=await run(t+4000);
  assert.equal(final.calls.oracle,5);
  assert.equal(final.status,'settled');
  assert.equal(report().settled,t+4000);
  assert.equal(report().hitPoints,250);
  assert.equal(verifyDaily(final,t+5000).status,'verified');
  await run(t+5000);restore();
  assert.deepEqual(db.prepare("SELECT sum(amount) n FROM credits GROUP BY player ORDER BY player").all().map(x=>x.n),[250,200]);
});
test('recover after durable receipt but before journal posting, including a failed credit transaction',async()=>{
  const {run,report,db,restore}=await setup();
  await run(t,{onResolved:()=>{throw Error('offline')}});
  assert.equal(report().rewardedHits,0);
  db.exec("CREATE TRIGGER reject_test BEFORE INSERT ON credits BEGIN SELECT RAISE(ABORT,'fail'); END");
  assert.throws(restore,/fail/);
  assert.deepEqual(report().markets,[]);
  db.exec('DROP TRIGGER reject_test');
  restore();restore();assert.equal(report().hitPoints,50);
});
test('one source conflict and one mismatched oracle do not withhold the other three',async()=>{
  const {run,report}=await setup();
  const r=await run(t+5000,{
    read:async m=>{if(m.index===3)throw Error('source_conflict');return evidence(m,t+5000)},
    judge:async ([m])=>({outcomes:[m.index===1?1:m.index%2+1],oracle:{model,id:'msg_test'}})
  });
  assert.equal(r.status,'held');assert.equal(report().settled,null);
  assert.deepEqual(r.outcomes,[1,null,1,null,1]);
  assert.equal(report().hitPoints,150);
  assert.equal(r.marketChecks[1].error,'oracle_disagrees');
  assert.equal(r.marketChecks[3].error,'source_conflict');
});
test('model retry and EVM retry reuse evidence and approval, without publishing prematurely',async()=>{
  const {run,report}=await setup();
  let calls=0;
  await run(t+5000,{read:async m=>{calls++;return evidence(m,t+5000)},judge:async()=>{throw Error('timeout')}});
  assert.equal(report().hitPoints,0);
  const r=await run(t+35000,{chain:async()=>{throw Error('sandbox_failed')}});
  assert.equal(r.calls.oracle,10);assert.equal(report().hitPoints,0);
  assert.ok(snapshot(r,t+35000).markets.every(m=>!m.outcome));
  const done=await run(t+65000,{judge:async()=>assert.fail(),read:async()=>assert.fail()});
  assert.equal(calls,5);assert.equal(done.calls.oracle,10);assert.equal(done.status,'settled');
  assert.equal(report().hitPoints,250);
});
test('old pending round immediately consumes stored evidence, no early or late votes paid',async()=>{
  const {run,store,db,report}=await setup();
  const old=store.claim(info);
  Object.assign(old.state,{status:'closed',retryAt:t+H,final:[evidence({index:0},t),null,null,null,null]});
  old.write(old.state);
  db.prepare('INSERT INTO picks VALUES(?,?,?,?,?,0)').run('late',info.id+'#0',1,info.cutoff,'2026-12-21');
  const s=await run(t,{read:async()=>assert.fail()});
  assert.equal(s.calls.oracle,1);assert.equal(report().hitPoints,50);
  const changed=snapshot(s,t);changed.markets[0].outcome=2;changed.markets[0].price=1;
  reconcile(db,()=>changed,t+1);assert.equal(report().hitPoints,50);
});
test('unconfirmed sources retry independently and time out without fabricating a loss',async()=>{
  const {run,report}=await setup();
  const read=async m=>{if(!m.index)throw Error('not_final');return evidence(m,t+5000)};
  const s=await run(t+5000,{read});
  assert.equal(s.retryAt,t+65000);assert.equal(report().hitPoints,200);
  const held=await run(t+48*H,{read});
  assert.equal(held.status,'held');assert.equal(held.marketChecks[0].error,'source_timeout');
  assert.equal(report().hitPoints,200);assert.equal(report().settled,null);
});

test('a model upgrade preserves the previous draft and receipts and judges only remaining markets',async()=>{
  const {run,store,report}=await setup();
  await run(t);
  const prior=store.claim(info);
  prior.state.draft.model='claude-opus-5-5';
  prior.state.marketChecks[0].oracle.model='claude-opus-5-5';
  const receipt=structuredClone(prior.state.rewards.settlements[0]);
  prior.write(prior.state);
  const result=await run(t+5000);
  assert.equal(result.status,'settled');
  assert.equal(result.draft.model,'claude-opus-5-5');
  assert.equal(result.calls.oracle,5);
  assert.deepEqual(result.marketChecks.map(c=>c.oracle.model),['claude-opus-5-5',model,model,model,model]);
  assert.deepEqual(result.rewards.settlements[0],receipt);
  assert.equal(report().hitPoints,250);
});

test('ledger audit distinguishes correct recipients from equal totals credited to a different account',async()=>{
  const {run,report,db,restore}=await setup();
  await run(t);
  assert.equal(report().completionCount,2);
  assert.equal(report().completionPoints,200);
  const slot=()=>report().markets[0];
  assert.equal(slot().eligibleHits,1);
  assert.equal(slot().matchedHits,1);
  restore();
  assert.equal(slot().rewardedHits,1);
  db.prepare("UPDATE credits SET player='other' WHERE id=?").run('hit/'+info.id+'#0');
  assert.equal(slot().rewardedHits,1);
  assert.equal(slot().matchedHits,0);
});
