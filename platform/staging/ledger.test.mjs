import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,SignJWT} from 'jose';
import {identify,appId} from './privy.mjs';
import {database,status} from './extra-engine.mjs';
import {extraRequest,interact} from './extra-api.mjs';
import {migrate,reconcile} from './ledger.mjs';
import {iso,H} from './topics.mjs';
import {randomUUID} from 'node:crypto';

const t=Date.UTC(2026,11,18,1);
const r={id:'world-2026-12-18',status:'open',openedAt:iso(t-H),closesAt:iso(t+H),markets:[2,1,2,2,1].map(outcome=>({outcome}))};
const now=Math.floor(Date.now()/1000);
const pair=await generateKeyPair('ES256');
const sign=(overrides={},privateKey=pair.privateKey)=>new SignJWT({iss:'privy.io',aud:appId,sub:'did:privy:test1',sid:'test',iat:now-1,exp:now+300,...overrides})
  .setProtectedHeader({alg:'ES256',typ:'JWT'}).sign(privateKey);
const subject=async overrides=>identify('Bearer '+await sign(overrides),undefined,pair.publicKey);

test('only signed Privy access tokens for this application can select its ledger',async()=>{
  const a=await subject({});
  assert.ok(a.startsWith('privy:'));
  assert.equal(a,await subject({sid:'another-device'}));
  assert.notEqual(a,await subject({sub:'did:privy:someoneelse'}));
  const guest='0'.repeat(64);
  assert.notEqual(a,await identify(undefined,guest));
  for(const invalid of [{iss:'other'},{aud:'other'},{exp:now-1},{iat:now+900},{sid:''},{sub:'0xwallet'},{linked_accounts:'[]'}])
    await assert.rejects(subject(invalid),{code:401});
  const wrong=await generateKeyPair('ES256');
  await assert.rejects(identify('Bearer '+await sign({},wrong.privateKey),undefined,pair.publicKey),{code:401});
  await assert.rejects(identify('Bearer '+await sign(),guest,pair.publicKey),{code:401});
  await assert.rejects(identify('Bearer invalid',guest),{code:401});
  await assert.rejects(identify(undefined,undefined),{code:401});
});
test('daily picks sync across sessions, survive restart, and wait for an actual final round',async()=>{
  const db=database(':memory:'),a=await subject({}),b=await subject({sid:'new-session'});
  const call=(id,action,opts={},when=t)=>interact(db,[r],id,{action,roundId:r.id,...opts},when);
  for(let i=0;i<5;i++){
    const input={slot:i,side:1};
    const saved=call(a,'daily',input);
    assert.equal(saved.points,i===4?100:0);
    assert.deepEqual(call(b,'daily',input),saved);
    assert.throws(()=>call(a,'daily',{slot:i,side:2}),{code:409});
  }
  assert.throws(()=>call(b,'daily',{slot:0,side:1},t+H),{code:409});
  assert.equal(call('demo','balance').points,0);
  assert.deepEqual(call(b,'balance').answers,[1,1,1,1,1]);
  assert.equal(call(a,'balance').verified,true);
  migrate(db);
  const paid={...r,status:'settled'};
  reconcile(db,()=>r,t+2*H);
  reconcile(db,()=>paid,t);
  assert.equal(call(a,'balance').points,100);
  reconcile(db,()=>paid,t+2*H);
  migrate(db);
  reconcile(db,()=>paid,t+3*H);
  assert.equal(call(b,'balance').points,200);
  assert.equal(call(b,'balance').entries.length,3);
  assert.equal(status(db).daily[0].rewardedHits,2);
  assert.equal(status(db).daily[0].hitPoints,100);
  db.close();
});
test('staging rejects conversion requests from older clients before any ledger operation',async()=>{
  const db=database(':memory:');
  const req={
    method:'POST',url:'/qa/extra',socket:{remoteAddress:'127.0.0.1'},
    headers:{'content-type':'application/json','x-cojam-extra':'1'},
    async *[Symbol.asyncIterator](){
      yield Buffer.from(JSON.stringify({action:'convert',points:1000,requestId:randomUUID()}));
    },
  };
  const response=await extraRequest(db,()=>[],req,(status,body)=>[status,JSON.parse(body)]);
  assert.deepEqual(response,[403,{error:'coming_soon'}]);
  assert.equal(db.prepare('SELECT count(*) n FROM credits').get().n,0);
  db.close();
});
test('sandbox conversion is an atomic, idempotent debit restricted to a verified account',async()=>{
  const db=database(':memory:'),a=await subject({});
  const call=(user,input)=>interact(db,[r],user,{action:'convert',...input},t);
  const input={points:1000,requestId:randomUUID()};
  assert.throws(()=>call(a,input),{code:409});
  for(const id of [a,'demo'])db.prepare('INSERT INTO credits VALUES(?,?,?,?)').run(id,'test',55000,t);
  assert.throws(()=>call('demo',input),{code:409});
  assert.equal(call(a,input).points,54000);
  assert.equal(call(a,input).converted,1000);
  assert.throws(()=>call(a,{...input,points:2000}),{code:409});
  assert.throws(()=>call(a,{...input,requestId:randomUUID(),points:50000}),{code:409});
  assert.equal(call(a,{...input,requestId:randomUUID(),points:49000}).points,5000);
  db.close();
});

import {beginCheck,checkReport} from './live-check.mjs';
import {settle} from './extra-engine.mjs';
test('isolated short round uses a future candle and verifies each individual journal',async()=>{
  const db=database(':memory:');
  const init=()=>beginCheck(db,async(coin,at)=>({coin,t:at,close:'50000.2'}),()=>t);
  await init();await init();
  const q=checkReport(db);
  assert.equal(q.entries,30);assert.equal(q.status,'pending');assert.ok(q.candleStart>q.closes);
  const read=async()=>({value:50000.2,sources:[{url:'https://www.okx.com'}]});
  await settle(db,q.due-1,read);
  assert.equal(checkReport(db).recipients,0);
  await settle(db,q.due,read);await settle(db,q.due+30000,read);
  assert.equal(checkReport(db).status,'verified');
  assert.equal(checkReport(db).answer,1);
  db.close();
});
