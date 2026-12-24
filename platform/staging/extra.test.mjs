import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {database,dayKey,cutoff,prepareOptions,publish,refill,settle,status,eventKey} from './extra-engine.mjs';
import {interact} from './extra-api.mjs';
import {iso,H,D} from './topics.mjs';

const t=Date.UTC(2026,11,18,1);
const langs=['ko','en','ja','vi'];
const market=(n=0)=>({t:t+5*H+n*60000,at:t+6*H+n*60000,category:'sports',symbol:'NHL',
  gameId:String(n),home:'A',away:'B',source:'NHL',sourceUrl:'https://api-web.nhle.com/v1/score/2026-12-18',
  threshold:0,text:Object.fromEntries(langs.map(l=>[l,{title:'Home win?',rule:'OT included',settle:iso(t+6*H+n*60000),left:'No',right:'Yes'}]))});
const round={id:'world-2026-12-18',openedAt:iso(t-H),closesAt:iso(t+13*H),markets:[1,2,3,4,5].map(market)};
const daily={action:'join',answers:[1,2,1,2,1]};
const call=(db,user,input,now=t)=>interact(db,[round],String(user),{roundId:round.id,...input},now);
const pool=async()=>[market(),market(6),market(7),market(8)];
async function ask(stage,input){
  assert.equal(stage,'extra');
  const choices=[...input.daily,...input.candidates,{id:'invented'}].map(x=>({id:x.id,side:'yes',ko:'의견',ja:'予想',en:'Maybe',vi:'Có thể'}));
  return {model:'fixture',result:{choices}};
}
async function start(){
  const db=database(':memory:');
  await refill(db,[round],t,pool,ask);
  return {db,id:publish(db,[round],t)};
}
test('publication checks time, source and duplicate predicates',()=>{
  const m=market();
  const valid={...market(10),t:t+H+600000,at:t+D};
  const xs=prepareOptions([m,m,market(1),valid,{...market(11),t:valid.t-1},{...market(12),at:t+D+1},
    {...market(13),sourceUrl:'http://example.org'}],t,new Set([eventKey(market(1))]));
  assert.deepEqual(xs,[valid,m]);
});
test('hourly publication and paid batches survive restart and KST midnight',async ctx=>{
  const dir=mkdtempSync(join(tmpdir(),'extra-'));
  ctx.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'test.db');
  let db=database(path),calls=0;
  const run=now=>refill(db,[round],now,pool,(...args)=>{calls++;return ask(...args)});
  await Promise.all([run(t),run(t)]);
  const id=publish(db,[round],t);
  db.close();db=database(path);
  await run(t+H);
  assert.equal(calls,1);
  assert.equal(publish(db,[round],t+60000),undefined);
  assert.notEqual(publish(db,[round],t+H),id);
  assert.equal(call(db,'me',daily,t+H).items.length,2);
  assert.equal(status(db).questions.length,2);
  await run(t+2*H);
  assert.equal(calls,2);
  assert.notEqual(dayKey(t+14*H),dayKey(t+14*H-1));
  db.close();
});
test('five immutable daily picks unlock Extra, only a confirmed pick reveals the AI view',async()=>{
  const {db,id}=await start(),pick={action:'pick',id,side:1};
  assert.throws(()=>call(db,1,pick),{code:403});
  assert.throws(()=>call(db,1,{...daily,answers:[1,1,2,1]}),{code:400});
  const feed=call(db,1,daily);
  assert.equal(feed.daily[0].opinion.ko,'의견');
  assert.equal(feed.items[0].opinion,null);
  assert.throws(()=>call(db,1,{...daily,answers:[1,2,1,2,2]}),{code:409});
  assert.ok(call(db,1,pick).items[0].opinion);
  assert.equal(call(db,1,pick).stats.today,1);
  assert.throws(()=>call(db,1,{...pick,side:2}),{code:409});
  call(db,2,daily);
  assert.throws(()=>call(db,2,pick,cutoff(market())),{code:409});
  assert.throws(()=>call(db,2,pick,t+13*H),{code:409});
  assert.equal(call(db,1,{action:'notice',enabled:true}).enabled,true);
  assert.equal(call(db,1,{action:'balance'}).enabled,true);
  db.close();
});
test('30 sandbox players, two trend buckets, retry and concurrent settlement credit only once',async()=>{
  const {db,id}=await start();
  let item;
  for(let i=0;i<30;i++){
    call(db,i,daily);
    item=call(db,i,{action:'pick',id,side:i%2+1},t+i*14000).items[0];
  }
  assert.equal(item.count,30);assert.equal(item.yes,15);assert.equal(item.series.length,2);
  const at=market().at;
  const read=async()=>({value:1,sources:[{url:market().sourceUrl}]});
  await settle(db,at,async()=>{throw Error('not_final')});
  await settle(db,at+1,read);
  assert.equal(status(db).questions[0].answer,null);
  await Promise.all([settle(db,at+300000,read),settle(db,at+300000,read)]);
  assert.equal(call(db,1,{action:'balance'}).points,115);
  assert.equal(call(db,0,{action:'balance'}).points,100);
  assert.equal(db.prepare("SELECT sum(amount) AS p FROM credits WHERE id LIKE 'x%'").get().p,225);
  db.close();
});
test('equality is No, conflicting or expired missing data voids the question',async()=>{
  const {db,id}=await start();
  const next=publish(db,[round],t+H),last=publish(db,[round],t+2*H);
  call(db,1,daily);
  for(const key of [id,next,last])call(db,1,{action:'pick',id:key,side:1},t+2*H);
  const read=async m=>{
    if(m.gameId==='6')throw Error('source_conflict');
    return {value:0,sources:m.gameId==='0'?[{url:m.sourceUrl}]:[]};
  };
  await settle(db,t+7*H,read);
  assert.deepEqual(status(db).questions.map(q=>q.answer),[null,0,1]);
  await settle(db,t+7*H+D,read);
  assert.deepEqual(status(db).questions.map(q=>q.answer),[0,0,1]);
  assert.equal(call(db,1,{action:'balance'}).points,115);
  db.close();
});
test('comments require a pick, do not reveal credentials, block links and enforce ownership',async()=>{
  const {db,id}=await start();
  const msg=(u,action,text)=>call(db,u,{action,id,n:1,text,thread:id}).items[0].comments;
  for(let i=1;i<=4;i++){
    call(db,i,daily);
    assert.throws(()=>msg(i,'comment','Hi'),{code:403});
    call(db,i,{action:'pick',id,side:1});
  }
  assert.throws(()=>msg(1,'comment','https://example.com'),{code:422});
  assert.equal(msg(1,'comment','Good game')[0].mine,true);
  assert.throws(()=>msg(1,'comment','Good game'),{code:429});
  assert.throws(()=>msg(1,'like'),{code:403});
  assert.throws(()=>msg(2,'delete'),{code:403});
  const c=msg(2,'like')[0];
  assert.equal(c.likes,1);assert.equal(c.player,undefined);
  assert.equal(msg(2,'like')[0].likes,1);
  assert.equal(msg(2,'unlike')[0].likes,0);
  for(const i of [2,3,4])assert.equal(msg(i,'report').length,0);
  assert.equal(msg(1,'feed').length,0);
  const post={id:round.id+'#0',thread:round.id+'#0'};
  call(db,2,{...post,action:'comment',text:'Daily'});
  assert.equal(call(db,2,{...post,action:'delete',n:2}).daily[0].comments.length,0);
  db.close();
});
test('per-day tiered rewards stop at 24 submissions and 195 points',async()=>{
  const {db,id}=await start();
  call(db,1,daily);
  for(let n=1;n<=24;n++){
    const key='x'+n;
    db.prepare('INSERT INTO questions(id,event,published,closes,due,market,opinion) SELECT ?,?,published,closes,due,market,opinion FROM questions WHERE id=?').run(key,key,id);
    const feed=call(db,1,{action:'pick',id:key,side:2});
    assert.equal(feed.items.find(q=>q.id===key).reward,n<=5?15:n<=10?10:5);
  }
  assert.throws(()=>call(db,1,{action:'pick',id,side:2}),{code:409});
  await settle(db,t+7*H,async()=>({value:1,sources:[{url:market().sourceUrl}]}));
  assert.equal(call(db,1,{action:'balance'}).points,295);
  db.close();
});
