import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {database,dayKey} from './extra-engine.mjs';
import {statement,convert} from './ledger.mjs';
import {createFlash} from './flash.mjs';
import prices from './flash-feed.cjs';

function setup(){
  const db=database(':memory:'),player='privy:test';
  let time=Date.parse('2026-12-22T01:00:00Z'),price=100,delay=0;
  const feed={
    quote:async()=>price?{price,at:time-delay,source:'test'}:null,
    sampleAtOrAfter:(_,end)=>price&&time-end<=60000?{price,at:time}:null,
    hold(){},status:()=>({open:true}),latest:()=>null,series:()=>[],demand(){},glance:async()=>{},
  };
  function fund(){db.prepare("INSERT INTO credits VALUES(?,?,100,?)").run(player,'complete/'+dayKey(time),time)}
  const init=()=>createFlash(db,feed,()=>time);
  const f=init();
  const input=(assets=['btc'],stake=25)=>({requestId:randomUUID(),picks:assets.map(asset=>({asset,direction:'UP'})),stake});
  return {f,player,db,init,fund,input,start:x=>f.start(player,x),wallet:()=>statement(db,player,null,time),
    rounds:()=>f.state(player).rounds,advance:(ms,p=price,d=0)=>{time+=ms;price=p;delay=d}};
}
test('daily gate, ownership, concurrent retries, no partial debit and no CT conversion credit',async()=>{
  const {start,input,fund,wallet,rounds,advance,f,player,db}=setup();
  const bet=input(['btc','eth']);
  await assert.rejects(start(bet),{code:403});
  fund();await Promise.all([start(bet),start(bet)]);
  assert.equal(wallet().points,50);assert.equal(wallet().spentToday,0);assert.equal(wallet().converted,0);
  await assert.rejects(start(input(['sol','eth'])),{code:409});
  await assert.rejects(start(input(['sol'],51)),{code:422});
  await assert.rejects(start(input(['btc','btc'])),{code:400});
  await assert.rejects(start(input(['sol'],10.4)),{code:400});
  assert.equal(rounds().length,2);assert.equal(wallet().points,50);
  await assert.rejects(f.flip('guest',rounds()[0].id),{code:404});
  assert.throws(()=>convert(db,player,1000,randomUUID(),Date.now(),0));
  advance(60000,103);f.tick();f.tick();await start(bet);
  assert.equal(wallet().points,150);assert.equal(wallet().entries.length,5);
  assert.equal(f.ranks(player,'day')[0].net,50);
});
test('one switch burns 10% rounded down and resets price only, settlement survives restart',async()=>{
  const {start,input,fund,wallet,rounds,advance,f,player,init}=setup();
  fund();await start(input());
  const r=rounds()[0];
  advance(2000,120);await f.flip(player,r.id);
  const changed=rounds()[0];
  assert.equal(changed.startPrice,120);assert.equal(changed.stake,23);assert.equal(changed.feePaid,2);
  assert.equal(changed.endAt,r.endAt);assert.equal(changed.direction,'DOWN');
  await assert.rejects(f.flip(player,r.id),{code:409});
  advance(58000,110);init().tick();f.tick();
  assert.equal(rounds()[0].status,'WON');assert.equal(wallet().points,121);
});
test('stale quotes, last 15s lock, loss, tie and missing-price refunds',async()=>{
  const {start,input,fund,wallet,rounds,advance,f,player}=setup();
  fund();advance(0,100,1501);await assert.rejects(start(input()),{code:503});
  advance(0,100);await start(input());advance(45000);
  await assert.rejects(f.flip(player,rounds()[0].id),{code:409});
  advance(15000,80);f.tick();assert.equal(wallet().points,75);
  await start(input());advance(60000);f.tick();assert.equal(wallet().points,75);
  assert.equal(rounds()[0].refundReason,'TIE');
  await start(input());advance(1000,78);await f.flip(player,rounds()[0].id);
  advance(59000,null);f.tick();assert.equal(wallet().points,50);
  advance(60001,null);f.tick();f.tick();assert.equal(wallet().points,73);
  assert.equal(rounds()[0].refundReason,'PRICE_UNAVAILABLE');
});
test('ten markets accept separate simultaneous starts, then settle once each',async()=>{
  const {fund,start,input,advance,f,player,wallet,rounds}=setup();
  fund();
  const {assets,maxConcurrentPerUser}=f.state(player,'btc',true).config;
  assert.equal(assets.length,10);
  assert.equal(maxConcurrentPerUser,assets.length);
  const tickets=assets.map(({id},i)=>{
    const ticket=input([id],10);
    if(i%2)ticket.picks[0].direction='DOWN';
    return ticket;
  });
  await Promise.all(tickets.map(start));
  assert.equal(wallet().points,0);
  assert.equal(new Set(rounds().map(r=>r.asset)).size,10);
  await Promise.all(tickets.map(start));
  assert.equal(wallet().entries.length,11);
  advance(60000,101);f.tick();f.tick();
  assert.equal(rounds().filter(r=>r.status==='WON').length,5);
  assert.equal(rounds().filter(r=>r.status==='LOST').length,5);
  assert.equal(wallet().points,100);
  assert.equal(wallet().entries.length,16);
});

test('stale entry quotes share a fresh book request and never reuse a stale sample',async()=>{
  let now=Date.parse('2026-12-22T01:00:00Z');
  const asset={symbol:'BTC',schedule:'always'};
  const requests=[];
  const feed=new prices.PriceFeed({autoStart:false,now:()=>now,fetchImpl:async(_,options)=>{
    requests.push(JSON.parse(options.body).type);
    if(requests.length>1)return {ok:false};
    return {ok:true,json:async()=>({levels:[[{px:'100',sz:'1'}],[{px:'102',sz:'1'}]]})};
  }});
  feed.push(feed.track(asset),now-1800,'99','test');
  const quotes=await Promise.all([feed.quote(asset),feed.quote(asset)]);
  assert.deepEqual(requests,['l2Book']);
  assert.equal(quotes[0].at,now);
  assert.equal(Number(quotes[0].price),101);
  assert.deepEqual(quotes[0],quotes[1]);
  now+=1800;
  assert.equal(await feed.quote(asset),null);
});
