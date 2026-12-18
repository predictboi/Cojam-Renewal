import assert from 'node:assert/strict';
import {test} from 'node:test';
import {writeFileSync} from 'node:fs';
import {cycle,view} from './automation.mjs';
import {coins,parseOKX,units} from './quotes.mjs';
import {brief,questions,verifyOracle} from './claude.mjs';
import publish from '../../contracts/scenarios/automated.cjs';
const fixtures=(t)=>coins.map((coin,i)=>{
  const close=['50000.1','1000.23','50.23','0.4321','0.04321'][i];
  return {coin,close,t,url:'https://www.okx.com/'+coin,candle:[String(t),close,close,close,close,'1','1','1','1']};
});
const draft=ms=>Object.fromEntries(ms.map(({symbol:s,options},i)=>{
  const price=options[i%3];
  return [s,{price,ko:s+' 가격이 '+price+' USDT를 넘을까요?',en:'Will '+s+' close above '+price+' USDT?',ja:s+'は'+price+' USDTを超える？'}];
}));
test('exact minute, confirmation and decimals',()=>{
  const t=180000,c=fixtures(t)[0].candle;
  const read=(c,now=t+60000)=>parseOKX({code:'0',data:[c]},t,now);
  assert.deepEqual(read(c),c);assert.throws(()=>read(c,t+59999));
  for(const [i,s] of [[0,'240000'],[8,'0'],[4,'-1'],[4,'1e10'],[2,'0'],[4,'NaN'],[5,'0']])assert.throws(()=>read(c.with(i,s)));
  assert(units('0.1234500')===units('0.12345'));
});
test('wrong option, symbol, reversed wording and incorrect AI verdict fail closed',()=>{
  const input=brief(fixtures(0)),q=draft(input),m=questions(input,q,0);
  for(const ko of ['ETH 가격이 49950.1 USDT를 넘을까요?','BTC 가격이 10 USDT를 넘을까요?','BTC 가격이 49950.1 USDT를 넘을까요 아닐까요?'])assert.throws(()=>questions(input,{...q,BTC:{...q.BTC,ko}},0));
  const result=Object.fromEntries(fixtures(0).map(c=>[c.coin,{answer:'NO',close:c.close}]));
  assert.throws(()=>verifyOracle(m,fixtures(0),result));
});
test('short clock + fixture Claude + real isolated EVM + duplicate guards',async()=>{
  let t=Date.now();
  const events=[];
  const state=await cycle({id:'test',now:()=>t,wait:async until=>{t=until},write:async state=>events.push(structuredClone(state)),
    readPrices:async d=>fixtures(d),publish,ask:async(stage,input)=>({model:'fixture',result:stage==='draft'?draft(input.markets):
      Object.fromEntries(input.map(q=>[q.symbol,{close:q.candle[4],answer:Number(q.candle[4])>Number(q.threshold)?'YES':'NO'}]))})});
  assert.equal(state.status,'settled');
  assert.equal(state.rewards.ct,10000);
  assert.deepEqual(events.map(e=>e.status),['collecting','generating','open','voted','closed','judging','paying','settled']);
  assert(view(events.at(-2)).markets.every(m=>m.price===null));
  if(process.env.QA_WRITE_FIXTURES==='1'){
    writeFileSync('/tmp/cojam-qa-voted.json',JSON.stringify(events[3]));
    writeFileSync('/tmp/cojam-qa-paid.json',JSON.stringify(state));
  }
});

import {bridge} from './relay.mjs';
import {generateKeyPairSync,sign} from 'node:crypto';
test('signed job never accepts an unsigned, tampered, out-of-phase or replayed message',async()=>{
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const relay=bridge(publicKey.export({type:'spki',format:'der'}).toString('base64'),'fixture',1000);
  const msg=relay.ask('draft',{markets:[]});
  const raw=Buffer.from(JSON.stringify({...relay.job(),model:'claude-opus-5-5',deployment:'dep-abcdefghijklmn',result:{}}));
  const signature=sign(null,raw,privateKey).toString('base64');
  assert(!relay.accept(raw,''));
  assert(!relay.accept(Buffer.concat([raw,Buffer.from(' ')]),signature));
  const other=Buffer.from(JSON.stringify({...JSON.parse(raw),stage:'oracle'}));
  assert(!relay.accept(other,sign(null,other,privateKey).toString('base64')));
  assert(relay.accept(raw,signature));
  assert(!relay.accept(raw,signature));
  assert.equal((await msg).stage,'draft');
});
