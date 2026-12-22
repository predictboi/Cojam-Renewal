import {test} from 'node:test';
import assert from 'node:assert/strict';
import {database} from './extra-engine.mjs';
import {interact} from './extra-api.mjs';
import {reconcile,totals} from './ledger.mjs';
import {createFlash} from './flash.mjs';
import {randomUUID} from 'node:crypto';
const start=Date.parse('2026-12-22T00:00:00+09:00'),D=86400000;
const round={id:'world-2026-12-22',openedAt:new Date(start).toISOString(),closesAt:new Date(start+D-60000).toISOString(),
  markets:Array.from({length:5},()=>({outcome:1}))};
function setup(){
  const db=database(':memory:');
  const call=(user,action,body={},ms=0)=>interact(db,[round],user,{action,roundId:round.id,...body},start+ms);
  const pick=(user,slot)=>call(user,'daily',{slot,side:1});
  const code=user=>call(user,'invite').code;
  const link=(from,to,ms=0)=>call(to,'inviteRedeem',{code:code(from)},ms);
  const task=(u,k,ms=0)=>call(u,'missions',{},ms).tasks.find(t=>t.kind===k);
  const claim=(u,k,ms=0)=>call(u,'missionClaim',{key:task(u,k,ms).key,reward:99999},ms);
  for(let i=0;i<6;i++)db.prepare("INSERT INTO questions(id,published,closes,market) VALUES(?,?,?,'{}')").run('x'+i,start,start+D);
  return {db,call,pick,code,link,task,claim};
}
test('only direct friends earn once per answer, welcome and 10% of daily rewards, no double posting',()=>{
  const {db,call,pick,code,link,task,claim}=setup();
  const a='privy:a',b='privy:b',c='privy:c';
  assert.equal(call(b,'inviteLookup',{code:code(a)}).valid,true);
  link(c,a);link(a,b);link(a,b);
  assert.equal(task(a,'invite').progress,1);
  assert.equal(claim(a,'invite').balance,20);
  assert.throws(()=>claim(a,'invite'),{code:409});
  for(let i=0;i<5;i++){
    pick(b,i);pick(b,i);
    assert.equal(totals(db,a).points,i===4?15:i+1);
  }
  call(b,'join',{answers:[1,1,1,1,1]});
  assert.equal(totals(db,b).points,200);
  assert.deepEqual(call(a,'invite').stats,{joined:1,firstDay:1,bonusTotal:15,bonusWeek:15});
  for(let i=0;i<2;i++)call(b,'pick',{id:'x0',side:2});
  assert.equal(totals(db,a).points,16);
  assert.throws(()=>call(b,'pick',{id:'x0',side:1}),{code:409});
  for(let i=0;i<2;i++)reconcile(db,()=>({...round,status:'settled'}),start+D);
  assert.equal(totals(db,b).points,450);
  assert.equal(totals(db,a).points,41);
  assert.equal(totals(db,c).points,0);
  assert.equal(call(a,'invite',{},7*D).stats.bonusWeek,0);
  assert.equal(call(a,'invite',{},7*D).friends[0].points,41);
  assert.equal(call(a,'balance').referral.week,41);
  assert.equal(task(b,'perfect',D).progress,1);
  assert.ok(!JSON.stringify(call(a,'invite')).includes(b));
});
test('24 hour limit, no self-links, cycles, reparenting, retroactive picks or demo-to-Privy links',()=>{
  const {db,call,pick,code,link}=setup();
  assert.throws(()=>link('a','a'),{code:404});
  assert.throws(()=>link('a','privy:b'),{code:404});
  assert.throws(()=>link('privy:b','a'),{code:404});
  code('b');
  assert.throws(()=>link('a','b',D),{code:409});
  pick('b',0);link('a','b',1);
  assert.equal(totals(db,'a').points,0);
  assert.throws(()=>link('c','b'),{code:409});
  link('b','c');
  assert.throws(()=>link('c','a'),{code:409});
  assert.equal(call('b','balance').referral.inviter,'COJAM '+code('a').slice(-5));
});
test('missions use actual ten picks, flash stake, visible insight and visits, resetting at midnight KST',async()=>{
  const {db,call,task,claim}=setup(),u='player';
  for(const k of ['ten','flash','insight','invite','results'])assert.throws(()=>claim(u,k),{code:409});
  assert.throws(()=>call(u,'missionVisit',{kind:'flash'}),{code:400});
  call(u,'join',{answers:[1,1,1,1,1]});
  assert.equal(task(u,'ten').progress,5);
  for(let i=0;i<4;i++)call(u,'pick',{id:'x'+i,side:1});
  assert.throws(()=>claim(u,'ten'),{code:409});
  for(let i=4;i<6;i++)call(u,'pick',{id:'x'+i,side:1});
  assert.equal(task(u,'ten').progress,10);
  assert.equal(claim(u,'ten').balance,20);
  assert.throws(()=>claim(u,'ten'),{code:409});
  call(u,'comment',{id:'x1',text:'My opinion'});
  assert.equal(task(u,'insight').progress,1);
  call(u,'delete',{id:'x1',n:1});
  assert.throws(()=>claim(u,'insight'),{code:409});
  call(u,'comment',{id:round.id+'#0',text:'New opinion'},6000);
  assert.equal(claim(u,'insight',6000).balance,30);
  const flash=createFlash(db,{quote:async()=>({price:100,at:start}),status:()=>({open:true}),hold(){}},()=>start);
  await flash.start(u,{picks:[{asset:'btc',direction:'UP'}],requestId:randomUUID(),stake:10});
  assert.equal(claim(u,'flash').balance,40);
  call(u,'missionVisit',{kind:'briefing'});
  assert.equal(claim(u,'briefing').balance,50);
  assert.equal(totals(db,u).points,90);
  for(const k of ['ten','flash','insight','briefing']){
    assert.equal(task(u,k,D).progress,0);
    assert.equal(task(u,k,D).claimed,false);
  }
  assert.equal(call(u,'missions',{},D).balance,50);
  assert.equal(task('other','ten').progress,0);
});

test('second day uses new keys, does not repeat welcome, and failed batches roll back all referral credits',()=>{
  const {db,call,link,code}=setup();
  link('inviter','friend');
  call('friend','daily',{slot:1,side:2});
  assert.throws(()=>call('friend','join',{answers:[1,1,1,1,1]}),{code:409});
  assert.equal(totals(db,'inviter').points,1);
  call('friend','join',{answers:[1,2,1,1,1]});
  const next={...round,id:'world-2026-12-23',openedAt:new Date(start+D).toISOString(),closesAt:new Date(start+2*D-60000).toISOString()};
  interact(db,[next],'friend',{action:'join',roundId:next.id,answers:[1,1,1,1,1]},start+D);
  assert.equal(totals(db,'inviter').points,30);
  assert.equal(totals(db,'friend').points,300);
  assert.equal(call('inviter','invite',{},D).friends[0].points,30);
  assert.ok(!JSON.stringify(call('inviter','balance')).includes(code('friend')));
});
