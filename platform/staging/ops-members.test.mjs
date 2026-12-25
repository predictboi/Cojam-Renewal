import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {database,atomic} from './extra-engine.mjs';
import {interact} from './extra-api.mjs';
import {createFlash} from './flash.mjs';
import {operatorCode} from './controls.mjs';
import {allowedInput} from './request-policy.mjs';
import {memberAction,migrateMembers,ensureParticipation} from './ops-members.mjs';

const player='privy:'+'1'.repeat(64),other='privy:'+'2'.repeat(64);
const owner='privy:'+'3'.repeat(64),viewer='privy:'+'4'.repeat(64);
const env={QA_OPS_OWNER_IDS:operatorCode(owner),QA_OPS_VIEWER_IDS:operatorCode(viewer)};
const now=Date.parse('2026-12-26T10:00:00+09:00'),hour=3600000;
function setup(t){
  const db=database(':memory:');
  t.after(()=>db.close());
  const call=(user,action,params={},at=now)=>atomic(db,()=>memberAction(db,user,{action,...params},at,env));
  const {ref}=call(player,'mySupport');
  const block={ref,revision:0,hours:1,note:'반복 참여 확인'};
  const appeal={revision:1,note:'참여 기록을 다시 확인해 주세요.'};
  const review={ref,revision:2,appealId:2,decision:'accept',note:'정상 참여 확인'};
  return {db,call,ref,block,appeal,review};
}
test('verified support and exact lookup keep accounts, receipts and other participants private',t=>{
  const {db,call,ref}=setup(t);
  assert.match(ref,/^P[A-F0-9]{7}$/);
  assert.equal(call(player,'mySupport').ref,ref);
  assert.throws(()=>call('guest','mySupport'),{code:403});
  assert.throws(()=>call(other,'opsMember',{ref}),{code:403});
  assert.throws(()=>call(viewer,'opsMember',{ref:player}),{code:400});
  assert.equal(allowedInput({action:'submitAppeal',ref,revision:1,note:'This is my appeal'}),false);
  assert.equal(allowedInput({action:'opsMember',ref}),true);
  const add=db.prepare('INSERT INTO credits VALUES(?,?,?,?)');
  for(let i=1;i<=22;i++)add.run(player,'ref/private/'+i,i,now);
  add.run(other,'complete/other',999,now);
  const first=call(viewer,'opsMember',{ref});
  assert.equal(first.points,253);
  assert.equal(first.entries.length,20);
  assert.equal(first.manageable,false);
  add.run(player,'convert/'+randomUUID(),-20,now);
  const second=call(owner,'opsMember',{ref,before:first.next});
  assert.deepEqual(second.entries.map(e=>e.amount),[2,1]);
  assert.equal(second.next,null);
  assert.doesNotMatch(JSON.stringify([first,second]),/privy:|private|convert\//);
  assert.throws(()=>call(owner,'opsMember',{ref,before:['bad',4]}),{code:400});
});
test('owner actions require bounded time, a reason, matching revision and a non-operator target',t=>{
  const {db,call,block,ref}=setup(t);
  assert.throws(()=>call(viewer,'opsRestrict',block),{code:403});
  for(const user of [owner,viewer]){
    const self=call(user,'mySupport');
    assert.throws(()=>call(owner,'opsRestrict',{...block,ref:self.ref}),{code:403});
  }
  for(const hours of [-1,2.5,720,'24'])assert.throws(()=>call(owner,'opsRestrict',{...block,hours}),{code:400});
  for(const note of ['x','<script>','help@example.com',player,'010-1234-5678','a'.repeat(241)])
    assert.throws(()=>call(owner,'opsRestrict',{...block,note}),{code:422});
  const state=call(owner,'opsRestrict',block);
  assert.equal(state.active,true);
  assert.equal(state.ends,now+hour);
  assert.equal(state.history.length,1);
  assert.throws(()=>call(owner,'opsRestrict',block),{code:409});
  assert.throws(()=>call(owner,'opsRestrict',{...block,revision:1}),{code:409});
  migrateMembers(db);
  assert.throws(()=>ensureParticipation(db,player,now+hour-1),{code:403});
  ensureParticipation(db,other,now);
  ensureParticipation(db,player,now+hour);
  assert.equal(call(owner,'opsMember',{ref},now+hour).active,false);
});
test('one appeal per sanction, no cross-account review or replay, acceptance lifts atomically',t=>{
  const {db,call,block,appeal,review,ref}=setup(t);
  call(owner,'opsRestrict',block);
  assert.throws(()=>call(other,'submitAppeal',appeal),{code:409});
  const ticket=call(player,'submitAppeal',appeal);
  assert.equal(ticket.kind,'submit');
  assert.equal(ticket.active,true);
  assert.throws(()=>call(player,'submitAppeal',{...appeal,revision:2}),{code:409});
  assert.throws(()=>call(owner,'opsRestrict',{...block,hours:0,revision:2}),{code:409});
  assert.equal(call(viewer,'opsAppeals').items.length,1);
  assert.equal(call(viewer,'opsMember',{ref}).history[0].note,null);
  assert.equal(call(owner,'opsMember',{ref}).history[0].note,appeal.note);
  assert.throws(()=>call(viewer,'opsReview',review),{code:403});
  assert.throws(()=>call(owner,'opsReview',{...review,appealId:1}),{code:409});
  assert.equal(call(owner,'opsReview',review).active,false);
  assert.throws(()=>call(owner,'opsReview',review),{code:409});
  assert.equal(call(viewer,'opsAppeals').items.length,0);
  const result=call(player,'mySupport');
  assert.equal(result.response,review.note);
  assert.ok(!('history' in result));
  ensureParticipation(db,player,now);
  assert.deepEqual(call(owner,'opsMember',{ref}).history.map(h=>h.kind),['accept','submit','restrict']);
});
test('a denied appeal cannot extend a penalty or reinstate one after expiry',t=>{
  const {call,block,appeal,review}=setup(t);
  call(owner,'opsRestrict',block);
  call(player,'submitAppeal',appeal);
  const denied=call(owner,'opsReview',{...review,decision:'deny'},now+123);
  assert.equal(denied.ends,now+hour);
  assert.throws(()=>call(player,'submitAppeal',{...appeal,revision:3}),{code:409});
  assert.equal(call(owner,'opsRestrict',{...block,revision:3,hours:0}).active,false);
  call(owner,'opsRestrict',{...block,revision:4});
  call(player,'submitAppeal',{...appeal,revision:5});
  const expired=call(owner,'opsReview',{...review,revision:6,appealId:6,decision:'deny'},now+hour+1);
  assert.equal(expired.active,false);
});
test('new picks stop, immutable retries and earned mission rewards remain available',t=>{
  const {db,call,block}=setup(t);
  const round={id:'world-2026-12-26',openedAt:new Date(now-hour).toISOString(),
    closesAt:new Date(now+2*hour).toISOString(),markets:Array.from({length:5},()=>({}))};
  const act=(action,data={})=>interact(db,[round],player,{action,roundId:round.id,...data},now);
  const first={slot:0,side:1};
  act('daily',first);
  act('missionVisit',{kind:'briefing'});
  call(owner,'opsRestrict',block);
  assert.equal(act('daily',first).answers[0],1);
  assert.equal(act('balance').dailyOpen,false);
  assert.throws(()=>act('daily',{slot:1,side:1}),{code:403});
  assert.throws(()=>act('join',{answers:[1,1,1,1,1]}),{code:403});
  assert.equal(db.prepare('SELECT count(*) n FROM picks').get().n,1);
  const task=act('missions').tasks.find(row=>row.progress===row.goal&&!row.claimed);
  assert.ok(act('missionClaim',{key:task.key}).tasks.find(row=>row.key===task.key).claimed);
  call(owner,'opsRestrict',{...block,hours:0,revision:1});
  act('join',{answers:[1,1,1,1,1]});
  db.prepare("INSERT INTO questions(id,published,closes,market) VALUES('x1',?,?,'{}')").run(now-1,now+hour);
  call(owner,'opsRestrict',{...block,revision:2});
  assert.equal(act('join',{answers:[1,1,1,1,1]}).extraPolicy.enabled,false);
  assert.throws(()=>act('pick',{id:'x1',side:1}),{code:403});
  assert.equal(act('feed').items[0].choice,null);
});
test('a hold during the flash quote prevents a new debit and preserves existing orders and payouts',async t=>{
  const {db,call,block}=setup(t);
  db.prepare("INSERT INTO credits VALUES(?,'complete/2026-12-26',100,?)").run(player,now);
  let at=now,price=100,hold=false;
  const feed={
    quote:async()=>{if(hold)call(owner,'opsRestrict',block);return {price,at,source:'test'}},
    sampleAtOrAfter:()=>({price,at}),hold(){},status:()=>({open:true}),latest:()=>null,series:()=>[],demand(){},glance:async()=>{}
  };
  const flash=createFlash(db,feed,()=>at);
  const order=asset=>({requestId:randomUUID(),picks:[{asset,direction:'UP'}],stake:25});
  const first=order('btc');
  await flash.start(player,first);
  hold=true;
  await assert.rejects(flash.start(player,order('eth')),{code:403});
  hold=false;
  await flash.start(player,first);
  await assert.rejects(flash.start(player,order('eth')),{code:403});
  assert.equal(flash.state(player).points,75);
  at+=2000;
  await flash.flip(player,flash.state(player).rounds[0].id);
  at+=58000;price=90;
  flash.tick();flash.tick();
  assert.equal(flash.state(player).points,121);
  assert.equal(db.prepare("SELECT count(*) n FROM credits WHERE id GLOB 'flash/payout/*'").get().n,1);
});
