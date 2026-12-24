import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,randomBytes} from 'node:crypto';
import webpush from 'web-push';
import {database} from './extra-engine.mjs';
import {createFlash} from './flash.mjs';
import {createPush,remaining} from './push.mjs';

const at=time=>Date.parse('2026-12-23T'+time+':00+09:00');
const prefs={daily:true,reminder:true,results:true,extra:true,flash:true,friends:true,quiet:true,start:'22:00',end:'08:00',zone:'Asia/Seoul',lang:'ko'};
const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{
  p256dh:createECDH('prime256v1').generateKeys().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
const id='world-2026-12-23';
const round={id,status:'open',kind:'daily',openedAt:new Date(at('08:30')).toISOString(),closesAt:new Date(at('23:59')).toISOString()};
function fixture(t,send){
  const db=database(':memory:');createFlash(db);
  const messages=[];
  const init=()=>createPush(db,()=>[round],{now:()=>t,send:send??((sub,payload,options)=>{
    // Exercise real VAPID signing and encryption without a network request.
    const details=webpush.generateRequestDetails(sub,payload,options);
    assert.ok(details.body.length>payload.length);
    messages.push({...JSON.parse(payload),ttl:options.TTL});
  })});
  const push=init();
  const save=(p=prefs)=>push.request('a',{action:'pushSave',subscription,prefs:p});
  const pick=(q,choice=1)=>db.prepare('INSERT INTO picks(player,id,choice,at,reward) VALUES(?,?,?,?,?)').run('a',q,choice,t,0);
  const credit=(key,amount,player='a')=>db.prepare('INSERT INTO credits VALUES(?,?,?,?)').run(player,key,amount,t);
  return {db,init,push,messages,save,pick,credit,tick:async time=>{t=time;await push.tick()},set:time=>{t=time}};
}
test('device consent, account isolation, endpoint allowlist and persistent VAPID identity',()=>{
  const {push,save,init}=fixture(at('08:00'));
  const state={action:'pushState',subscription};
  assert.equal(push.request('a',state).prefs,null);
  const first=save();
  assert.deepEqual(Object.keys(first).sort(),['prefs','publicKey']);
  const again=init().request('a',state);
  assert.ok(again.publicKey===first.publicKey);
  assert.deepEqual(again.prefs,first.prefs);
  assert.equal(push.request('b',state).otherOwner,true);
  assert.equal(push.request('b',state).prefs,null);
  assert.throws(()=>push.request('b',{action:'pushRemove',subscription}));
  assert.throws(()=>save({...prefs,end:prefs.start}));
  assert.throws(()=>save({...prefs,zone:'zzzz'}));
  for(const endpoint of ['http://fcm.googleapis.com/fcm/send/x','https://127.0.0.1/api','https://web.push.apple.com.evil.example/test','https://web.push.apple.com@evil.example/test']){
    assert.throws(()=>push.request('b',{action:'pushSave',prefs,subscription:{...subscription,endpoint}}));
  }
  push.request('a',{action:'pushLocale',subscription,lang:'ja',zone:'Asia/Tokyo'});
  assert.equal(push.request('a',state).prefs.lang,'ja');
  push.request('a',{action:'pushRemove',subscription});
  assert.equal(push.request('a',state).prefs,null);
});
test('daily, extra, confirmed results, actual credits, wins and referrals grouped per type, no replay after restart',async()=>{
  const {save,db,messages,credit,pick,set,tick,init}=fixture(at('08:00'));
  save();
  const t=at('09:00');set(t);
  pick(id+'#0');pick('x1');
  db.prepare('INSERT INTO daily_market_settlement VALUES(?,?,?,?)').run(id,0,1,t);
  db.prepare('INSERT INTO questions(id,published,closes,answer,answered) VALUES(?,?,?,?,?)').run('x1',t-1,t,1,t);
  db.prepare('INSERT INTO questions(id,published,closes) VALUES(?,?,?)').run('x2',t,t+60000);
  credit('hit/'+id+'#0',20);credit('x1',10);credit('ref/abc/five',1);credit('ref/abc/five',999,'b');
  for(const [key,status] of [['win','WON'],['refund','VOID']]){
    db.prepare('INSERT INTO flash_rounds VALUES(?,?,?,?,?,?,?,?)').run(key,'a','btc',key,t,t,25,JSON.stringify({status}));
    credit('flash/'+(key==='win'?'payout/':'refund/')+key,50);
  }
  await tick(t);
  assert.deepEqual(messages.map(m=>m.kind),['daily','results','extra','flash','friends']);
  assert.match(messages[1].body,/\+30P/);
  assert.match(messages[3].body,/\+25P/);
  assert.match(messages[4].body,/\+1P/);
  await tick(t+1000);await init().tick();
  assert.equal(messages.length,5);
});
test('quiet hours use local time, expire stale questions and deliver delayed results together',async()=>{
  const {save,db,messages,credit,set,tick}=fixture(at('22:00'));
  assert.equal(remaining(prefs,at('22:00')),0);
  assert.equal(remaining(prefs,at('07:59')),0);
  assert.equal(remaining(prefs,at('08:00')),14*3600000);
  assert.equal(remaining({...prefs,zone:'UTC',start:'12:00',end:'14:00'},at('22:00')),0);
  save();set(at('22:30'));credit('complete/2026-12-23',50);
  db.prepare('INSERT INTO questions(id,published,closes) VALUES(?,?,?)').run('x2',at('22:20'),at('23:00'));
  await tick(at('22:59'));await tick(at('07:59')+86400000);
  assert.equal(messages.length,0);
  await tick(at('08:00')+86400000);
  assert.deepEqual(messages.map(m=>m.kind),['results']);
});
test('reminder moves before quiet time, obeys TTL, skips complete players and never repeats',async()=>{
  for(const n of [0,4,5]){
    const {save,messages,pick,tick}=fixture(at('20:00'));
    save();
    for(let i=0;i<n;i++)pick(id+'#'+i);
    await tick(at('21:54'));assert.equal(messages.length,0);
    await tick(at('21:56'));await tick(at('21:57'));await tick(at('22:59'));
    assert.equal(messages.length,n===5?0:1);
    if(n!==5)assert.equal(messages[0].ttl,240);
  }
});
test('no retroactive opt-in, no notice on disabled category, referral join and regular reminder',async()=>{
  const {save,messages,credit,db,tick,set}=fixture(at('20:00'));
  credit('complete/old',100);
  save({...prefs,friends:false,quiet:false});set(at('21:00'));credit('ref/x',10);
  await tick(at('21:30'));save({...prefs,quiet:false});
  await tick(at('22:58'));assert.equal(messages.length,0);
  db.prepare('INSERT INTO participants(player,code,registered,inviter,linked) VALUES(?,?,?,?,?)').run('b','abc',at('22:58'),'a',at('22:59'));
  await tick(at('22:59'));
  assert.deepEqual(messages.map(m=>m.kind),['reminder','friends']);
});
test('temporary failure backs off, expired subscriptions are removed',async()=>{
  let calls=0;
  const {save,tick,push}=fixture(at('08:00'),()=>{throw {statusCode:++calls===1?503:410}});
  save();
  await tick(at('09:00'));await tick(at('09:00')+20000);
  assert.equal(calls,1);
  await tick(at('09:01'));assert.equal(calls,2);
  assert.equal(push.request('a',{action:'pushState',subscription}).prefs,null);
});

test('delivery checks the saved device identity before dispatch',async()=>{
  const {save,db,messages,tick}=fixture(at('08:00'));
  save();
  const changed={...subscription,endpoint:subscription.endpoint+'2'};
  db.prepare('UPDATE push_devices SET subscription=?').run(JSON.stringify(changed));
  await tick(at('08:31'));
  assert.equal(messages.length,0);
  assert.equal(db.prepare('SELECT failures FROM push_devices').get().failures,1);
  db.close();
});
