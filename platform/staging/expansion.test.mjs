import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {database,atomic,dayKey} from './extra-engine.mjs';
import {interact} from './extra-api.mjs';
import {appId} from './privy.mjs';
import {update,current,role,dashboard,settings,operatorCode} from './controls.mjs';
import {reconcile} from './ledger.mjs';
import {createFlash} from './flash.mjs';
import {coach,performanceRows,playRoom} from './player-report.mjs';
import {allowedInput} from './request-policy.mjs';

const t=Date.parse('2026-12-26T10:00:00+09:00'),D=86400000,day=dayKey(t);
const env={QA_OPS_OWNER_IDS:'did:privy:owner',QA_OPS_VIEWER_IDS:'did:privy:viewer'};
const id=x=>'privy:'+createHash('sha256').update(appId+'|did:privy:'+x).digest('hex');
const owner=id('owner'),viewer=id('viewer'),user=id('player');
const save=(db,changes,revision=current(db).revision,actor=owner)=>atomic(db,()=>update(db,actor,{revision,changes,note:'관리 설정 테스트'},t,env));
const market=()=>({kind:'daily',id:'world-'+day,openedAt:new Date(t-1).toISOString(),closesAt:day+'T23:59:00+09:00',settlement:'per-market',
  markets:Array.from({length:5},()=>({category:'sports'}))});
function play(db,round,player=user){
  for(let slot=0;slot<5;slot++)interact(db,[round],player,{action:'daily',roundId:round.id,slot,side:slot===0?1:2},t);
}
function confirm(db,round){
  const at=t+D;
  round.status='closed';
  for(const m of round.markets)Object.assign(m,{observed:true,decision:'confirmed',confirmedAt:new Date(at).toISOString(),
    at:at-3600000,outcome:2,price:2,threshold:1});
  reconcile(db,()=>round,at);
}
function dbFor(ctx){const db=database(':memory:');ctx.after(()=>db.close());return db}

test('permissions, strict setting ranges, stale edit and audit history',ctx=>{
  const db=dbFor(ctx);
  assert.equal(role(owner,{}),null);
  assert.equal(role('demo',env),null);
  assert.throws(()=>dashboard(db,user,t,env),{code:403});
  assert.throws(()=>save(db,{play:false},0,viewer),{code:403});
  assert(!allowedInput({action:'operations',access:'owner'}));
  assert(!allowedInput({action:'opsSave',changes:{},actor:owner}));
  for(const bad of [{foo:true},{play:1},{maxStake:97},{minStake:100,maxStake:5},{extraTail:11},{aiDailyCap:0},{push:true},{warnLate:NaN}])
    assert.throws(()=>save(db,bad),{code:400});
  save(db,{play:false,extraFirst:20});
  assert.throws(()=>save(db,{play:true},0),{code:409});
  const r=dashboard(db,viewer,t,env,[{id:'world-'+day,status:'held'}]);
  assert.equal(r.access,'viewer');
  assert.equal(r.audit[0].diff.length,2);
  assert.deepEqual(r.blocked,['world-'+day]);
  assert(!JSON.stringify(r).includes(owner));
  save(db,{play:true,extraFirst:15});
  assert.equal(current(db).revision,2);
  assert.equal(Object.keys(r.settings).length,Object.keys(settings).length);
});
test('pause stops new entries but settlement, retry, private analytics and cross-account scoring continue',ctx=>{
  const db=dbFor(ctx),round=market(),peer=id('peer');
  play(db,round);
  const a=interact(db,[],user,{action:'friendCreate'},t);
  assert.match(a.code,/^[A-F0-9]{10}$/);
  assert.throws(()=>interact(db,[],'guest',{action:'friendJoin',code:a.code},t),{code:404});
  const room=interact(db,[],peer,{action:'friendJoin',code:a.code},t);
  assert.equal(room.members.length,2);
  assert.equal(room.members[0].points,75);
  assert.equal(room.members[0].me,false);
  assert(!JSON.stringify(room).includes(user));
  assert.equal(performanceRows(db,user,t).pending,5);
  save(db,{play:false,friends:false});
  assert.throws(()=>play(db,round,peer),{code:403});
  assert.throws(()=>interact(db,[],owner,{action:'friendCreate'},t),{code:403});
  confirm(db,round);confirm(db,round);
  const report=performanceRows(db,user,t+D);
  assert.deepEqual(report.days[0].marks,['miss','hit','hit','hit','hit']);
  assert.equal(report.picks[0].group,'sports');
  assert.equal(performanceRows(db,peer,t+D).picks.length,0);
  const d=dashboard(db,owner,t+D,env);
  assert.equal(d.daily[1].completed,1);
  assert.equal(d.ledgers[0].hitPoints,160);
  assert.deepEqual(d.marketIssues,[]);
  assert.equal(playRoom(db,user,{},t+D).members[0].points,235);
  assert.equal(playRoom(db,user,{},t+2*D).code,null);
  assert.equal(interact(db,[],user,{action:'friendLeave'},t).code,null);
  db.prepare("UPDATE credits SET amount=1 WHERE id GLOB 'hit/*#1'").run();
  assert.equal(dashboard(db,owner,t+D,env).marketIssues.length,1);
});
test('weekly room cap, slot reuse and same code retry',ctx=>{
  const db=dbFor(ctx);
  const {code}=playRoom(db,user,{action:'friendCreate'},t);
  const join=i=>interact(db,[],id(i),{action:'friendJoin',code},t);
  for(let i=1;i<12;i++)assert.equal(join(i).members.length,i+1);
  assert.equal(join(1).members.length,12);
  assert.throws(()=>join(12),{code:422});
  playRoom(db,id(1),{action:'friendLeave'},t);
  assert.equal(join(12).members.find(m=>m.me).slot,2);
});
test('captured Flash terms survive editing and pausing, daily cap applies before next debit',async ctx=>{
  const db=dbFor(ctx);let now=t;
  const f=createFlash(db,{quote:async()=>({price:1,at:now,source:'test'}),hold(){},status:()=>({open:true}),
    sampleAtOrAfter:()=>({price:2,at:now})},()=>now);
  play(db,market());
  const first={requestId:randomUUID(),stake:25,picks:[{asset:'btc',direction:'UP'}]};
  const next={requestId:randomUUID(),stake:25,picks:[{asset:'eth',direction:'UP'}]};
  save(db,{dailyStakeCapPerUser:25,maxStake:25});
  await f.start(user,first);
  await assert.rejects(f.start(user,next),{code:422});
  save(db,{flash:false,changeFeeBps:500});
  await f.start(user,first);
  await assert.rejects(f.start(user,next),{code:403});
  assert.equal(JSON.parse(db.prepare('SELECT body FROM flash_rounds').get().body).changeFeeBps,1000);
  now+=61000;f.tick();f.tick();
  assert.deepEqual(performanceRows(db,user,now).instruments,[{symbol:'btc',decided:1,hits:1,net:25,refunds:0}]);
});
test('weekly coach uses aggregates only, reserves budget, caches by language and never calls a provider in tests',async ctx=>{
  const db=dbFor(ctx),round=market();
  play(db,round);confirm(db,round);
  const now=t+2*D;
  let calls=0;
  const fake=async (stage,data)=>{
    calls++;
    assert.equal(stage,'coach');
    assert.deepEqual(data.last,{picks:5,hits:4,yes:4});
    assert(!JSON.stringify(data).includes(user));
    return {result:{pattern:'답이 한쪽에 몰렸어요.',practice:'반대 근거도 찾아보세요.'}};
  };
  await assert.rejects(coach(db,user,'ko',now,true,fake),{code:403});
  save(db,{coach:true,aiDailyCap:2});
  await assert.rejects(coach(db,'guest','ko',now,true,fake),{code:403});
  const data=await coach(db,user,'ko',now,true,fake);
  assert.deepEqual((await coach(db,user,'ko',now,true,fake)).analysis,data.analysis);
  assert.equal(calls,1);
  await assert.rejects(coach(db,user,'ja',now,true,async()=>({result:{pattern:'https://example.invalid'}})),{code:502});
  await assert.rejects(coach(db,user,'ja',now+190000,true,fake),{code:429});
  assert.equal(dashboard(db,owner,now,env).ai.used,2);
});

test('extra reward snapshots survive price changes and the per-day limit does not erase history',ctx=>{
  const db=dbFor(ctx),round=market();
  play(db,round);
  const add=db.prepare('INSERT INTO questions(id,event,published,closes,due,market) VALUES(?,?,?,?,?,?)');
  for(let i=1;i<=3;i++)add.run('x'+i,'extra'+i,t-1,t+2000,t+3000,JSON.stringify({category:'sports',symbol:'test',text:{}}));
  const send=(i,expectedReward)=>interact(db,[round],user,{action:'pick',roundId:round.id,id:'x'+i,side:1,expectedReward},t);
  assert.equal(send(1,15).stats.nextReward,15);
  save(db,{extraFirst:12,extraLimit:2});
  assert.throws(()=>send(2,15),{code:409});
  assert.equal(send(2,12).stats.nextReward,0);
  assert.throws(()=>send(3,12),{code:409});
  save(db,{extra:false});
  assert.throws(()=>send(3,12),{code:403});
  assert.deepEqual(db.prepare('SELECT reward FROM picks WHERE reward>0 ORDER BY id').all().map(r=>r.reward),[15,12]);
  db.exec("UPDATE questions SET answer=CASE WHEN id='x1' THEN 1 ELSE 0 END");
  const data=performanceRows(db,user,t);
  assert.deepEqual(data.picks,[{day,group:'sports',hit:true,side:false,kind:'extra'}]);
  assert.equal(data.pending,5);
  assert.equal(data.days[0].marks.length,5);
});

test('guest API can read its own results but cannot enter the operator panel or request a paid model',async ctx=>{
  const db=dbFor(ctx);
  const {extraRequest}=await import('./extra-api.mjs');
  const {Readable}=await import('node:stream');
  const send=async(action,fields={})=>{
    const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({action,token:'b'.repeat(64),...fields}))]),
      {headers:{'content-type':'application/json','x-cojam-extra':'1'},socket:{remoteAddress:'fixture'},url:'/qa/extra',method:'POST'});
    return extraRequest(db,()=>[],req,(status,body)=>({status,data:JSON.parse(body)}));
  };
  assert.equal((await send('opsIdentity')).status,403);
  assert.equal((await send('operations')).status,403);
  assert.equal((await send('opsSave',{revision:0,changes:{play:false},note:'운영자 아님'})).status,403);
  assert.equal((await send('weeklyCoach',{lang:'vi'})).status,403);
  assert.equal((await send('performance',{lang:'en'})).status,200);
  assert.equal((await send('balance')).data.operator,false);
  assert.equal(current(db).revision,0);
});

test('paused daily safely acknowledges an already accepted pick, rejects a new one and still shows the journal',ctx=>{
  const db=dbFor(ctx),round=market();
  const send=(action,slot=0)=>interact(db,[round],user,{action,slot,side:1,roundId:round.id},t);
  send('daily');
  save(db,{daily:false});
  assert.equal(send('daily').answers[0],1);
  assert.throws(()=>send('daily',1),{code:403});
  assert.equal(send('balance').dailyOpen,false);
  assert.equal(send('balance').answers[1],0);
});

test('operator reference only selects a verified identity on an explicit server allowlist',()=>{
  const code=operatorCode(owner);
  assert.match(code,/^COJ-[A-F0-9]{24}$/);
  assert.throws(()=>operatorCode('guest'),{code:403});
  assert(!allowedInput({action:'opsIdentity',user:owner}));
  assert(!allowedInput({action:'operations',code}));
  const config={QA_OPS_OWNER_IDS:code,QA_OPS_VIEWER_IDS:operatorCode(viewer)};
  assert.equal(role(owner,config),'owner');
  assert.equal(role(viewer,config),'viewer');
  assert.equal(role(user,config),null);
  assert.equal(role(code,config),null);
  assert.equal(role(owner,{}),null);
});
