import {test} from 'node:test';
import assert from 'node:assert/strict';
import {migrateActivity} from './activity.mjs';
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
  for(let i=0;i<24;i++)db.prepare("INSERT INTO questions(id,published,closes,market) VALUES(?,?,?,'{}')").run('x'+i,start,start+D);
  return {db,call,pick,code,link,task,claim};
}
test('unlock earlier picks once, keep welcome and stop all percentage awards',()=>{
  const {db,call,pick,code,link,task,claim}=setup();
  const a='privy:a',b='privy:b',c='privy:c';
  assert.equal(call(b,'inviteLookup',{code:code(a)}).valid,true);
  link(c,a);link(a,b);link(a,b);
  assert.equal(task(a,'invite').progress,1);
  assert.equal(claim(a,'invite').balance,20);
  assert.throws(()=>claim(a,'invite'),{code:409});
  for(let i=0;i<5;i++){
    pick(b,i);pick(b,i);
    assert.equal(totals(db,a).points,0);
  }
  call(b,'join',{answers:[1,1,1,1,1]});
  assert.equal(totals(db,b).points,200);
  assert.deepEqual(call(a,'invite').today,{points:0,unlocked:false});
  for(let i=0;i<4;i++)pick(a,i);
  assert.equal(totals(db,a).points,0);
  pick(a,4);pick(a,4);
  assert.deepEqual(call(a,'invite').stats,{joined:1,firstDay:1,bonusTotal:1,bonusWeek:1});
  assert.deepEqual(call(a,'invite').today,{points:1,unlocked:true});
  for(let i=0;i<4;i++)call(b,'pick',{id:'x'+i,side:2});
  call(b,'pick',{id:'x0',side:2});
  assert.equal(totals(db,a).points,201);
  call(b,'pick',{id:'x4',side:2});
  assert.equal(totals(db,a).points,202);
  assert.throws(()=>call(b,'pick',{id:'x0',side:1}),{code:409});
  for(let i=0;i<2;i++)reconcile(db,()=>({...round,status:'settled'}),start+D);
  assert.equal(totals(db,b).points,450);
  assert.equal(totals(db,a).points,452);
  assert.equal(totals(db,c).points,0);
  assert.equal(call(a,'invite',{},7*D).stats.bonusWeek,0);
  assert.equal(call(a,'invite',{},7*D).friends[0].points,2);
  assert.equal(call(a,'balance').referral.week,2);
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
  call('inviter','join',{answers:[1,1,1,1,1]});
  call('friend','daily',{slot:1,side:2});
  assert.throws(()=>call('friend','join',{answers:[1,1,1,1,1]}),{code:409});
  assert.equal(totals(db,'inviter').points,100);
  call('friend','join',{answers:[1,2,1,1,1]});
  const next={...round,id:'world-2026-12-23',openedAt:new Date(start+D).toISOString(),closesAt:new Date(start+2*D-60000).toISOString()};
  interact(db,[next],'friend',{action:'join',roundId:next.id,answers:[1,1,1,1,1]},start+D);
  assert.equal(totals(db,'inviter').points,101);
  interact(db,[next],'inviter',{action:'join',roundId:next.id,answers:[1,1,1,1,1]},start+D+1);
  assert.equal(totals(db,'inviter').points,202);
  assert.equal(totals(db,'friend').points,300);
  assert.equal(call('inviter','invite',{},D).friends[0].points,2);
  assert.ok(!JSON.stringify(call('inviter','balance')).includes(code('friend')));
});

const five={answers:[1,2,1,1,1]};
for(const early of [true,false])test('3P per friend, 10P total, no pooling or replays, inviter finishes '+(early?'first':'last'),()=>{
  const {db,call,link}=setup();
  const host='host';
  if(early)call(host,'join',five);
  for(let i=0;i<5;i++){
    const friend='f'+i;
    link(host,friend);
    for(let j=0;j<4;j++)call(friend,'daily',{slot:j,side:1});
  }
  assert.equal(call(host,'invite').today.points,0);
  for(let i=0;i<5;i++){
    const friend='f'+i;
    call(friend,'daily',{slot:4,side:1});
    for(let j=0;j<24;j++)call(friend,'pick',{id:'x'+j,side:1});
    assert.equal(call(host,'invite').today.points,early?Math.min(10,3*(i+1)):0);
  }
  migrateActivity(db);
  call(host,'join',five);call(host,'join',five);
  const info=call(host,'invite');
  assert.equal(info.referralBps,0);
  assert.equal(info.today.points,10);
  assert.equal(totals(db,host).points,110);
  assert.deepEqual(info.friends.map(f=>f.points).sort(),[0,1,3,3,3]);
  assert.equal(call(host,'balance').entries.filter(e=>e.id.includes('/five/')&&e.amount===1).length,10);
});

test('30 KST calendar days including link day, no carryover, no pre-link votes',()=>{
  const {call,link,db}=setup();
  call('f','daily',{slot:0,side:1});link('a','f',1000);
  call('a','join',five,1500);call('f','join',five,2000);
  assert.equal(call('a','invite',{},3000).today.points,0);
  call('f','pick',{id:'x0',side:2},3500);
  assert.equal(call('a','invite',{},3600).today.points,1);
  for(const n of [1,2,29,30]){
    const day=new Date(start+n*D+9*3600000).toISOString().slice(0,10);
    const r={...round,id:'world-'+day,openedAt:new Date(start+n*D).toISOString(),closesAt:new Date(start+(n+1)*D-60000).toISOString()};
    const join=user=>interact(db,[r],user,{...five,action:'join',roundId:r.id},start+n*D);
    if(n!==2)join('f');
    if(n!==1)join('a');
    const info=call('a','invite',{},n*D);
    assert.equal(info.friends[0].expired,n>=30);
    assert.equal(info.today.points,n===29?1:0);
    assert.equal(info.stats.bonusTotal,n>=29?2:1);
  }
});

test('legacy triggers are removed and prior credits survive and count toward the new limits',()=>{
  const {db,link,call}=setup();
  link('host','old');link('host','new');
  const tag=db.prepare("SELECT tag FROM participants WHERE player='old'").get().tag;
  db.exec(`CREATE TRIGGER reward_friend_pick AFTER INSERT ON picks BEGIN SELECT RAISE(ABORT,'old pick trigger'); END;
    CREATE TRIGGER reward_friend_daily AFTER INSERT ON credits BEGIN SELECT RAISE(ABORT,'old reward trigger'); END;`);
  migrateActivity(db);
  const credit=db.prepare("INSERT INTO credits VALUES('host',?,?,?)");
  credit.run('ref/pick/'+tag+'/x999',1,start);
  credit.run('ref/'+tag+'/complete/2026-12-22',10,start);
  for(const user of ['host','old','new'])call(user,'join',five);
  assert.equal(call('host','invite').stats.bonusTotal,11);
  assert.equal(totals(db,'host').points,111);
  assert.equal(totals(db,'old').points,200);
});
