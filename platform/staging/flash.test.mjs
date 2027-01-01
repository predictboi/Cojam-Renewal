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
  return {f,feed,player,db,init,fund,input,start:x=>f.start(player,x),wallet:()=>statement(db,player,null,time),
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

test('first chart response has the prior minute across assets, isolated from quotes and settlement',async()=>{
  let now=Date.parse('2026-12-22T01:01:10Z');
  const feed=new prices.PriceFeed({autoStart:false,now:()=>now,fetchImpl:async()=>{throw Error('offline')}});
  const game=createFlash(database(':memory:'),feed,()=>now);
  const book=(coin,time,px=100)=>({coin,time,levels:[[{px:String(px)}],[{px:String(px+2)}]]});
  for(let i=70;i>=0;i--)for(const coin of ['BTC','ETH']) {
    assert.ok(feed.recordChartBook(book(coin,now,i+100)));
    now+=coin==='ETH'?1000:0;
  }
  assert.equal(feed.recordChartBook(book('BTC',now+1000)),false);
  assert.equal(feed.recordChartBook(book('BTC',now-2000)),false);
  assert.equal(feed.recordChartBook(book('BTC',now-50000)),false);
  const {assets}=game.state('viewer','btc').config;
  for(const asset of assets.slice(0,2)){
    assert.equal(asset.price,null);
    assert.equal(asset.open,false);
    assert.equal(asset.series.length,63);
    assert.equal(asset.series[0].t,now-63000);
    assert.equal(asset.series.at(-1).t,now-1000);
    assert.equal(feed.sampleAtOrAfter(asset.symbol,now-5000,60000),null);
    assert.equal(await feed.quote(asset),null);
  }
  assert.ok(feed.recordChartBook(book('BTC',now)));
  const entry=feed.track(assets[0]);
  feed.push(entry,now,'120','test');
  assert.equal(feed.series('BTC',63).at(-1).p,120);
  assert.equal(feed.series('BTC',63).length,64);
  now+=11000;
  feed.revive(entry,now);
  assert.equal(feed.latest('BTC'),null);
  assert.equal(feed.series('BTC',63).at(-1).p,120);
  now+=65000;
  assert.deepEqual(feed.series('BTC',63),[]);
});

test('a quiet stream falls back to a shared chart-only snapshot and cleans up',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval','Date'],now:Date.parse('2026-12-22T01:00:00Z')});
  let reads=0,closed=0;
  const feed=new prices.PriceFeed({autoStart:false,fetchImpl:async()=>{
    reads++;
    return {ok:true,json:async()=>({BTC:'100',ETH:'101'})};
  }});
  const sent=[];
  const socket={send:msg=>sent.push(JSON.parse(msg).subscription.coin),close:()=>closed++};
  const stop=feed.watchCharts([{symbol:'BTC'},{symbol:'ETH'}],()=>socket);
  socket.onopen();
  assert.deepEqual(sent,['BTC','ETH']);
  socket.onmessage({data:'bad json'});
  socket.onmessage({data:JSON.stringify({channel:'l2Book',data:{coin:'BTC',time:Date.now(),levels:[[{px:'99'}],[{px:'101'}]]}})});
  t.mock.timers.tick(1000);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(reads,1);
  assert.equal(feed.latest('ETH'),null);
  assert.equal(feed.series('ETH')[0].p,101);
  assert.equal(feed.series('BTC').length,1);
  stop();
  t.mock.timers.tick(20000);
  assert.equal(reads,1);
  assert.equal(closed,1);
});
test('invalid prices and observation times cannot decide a round or prevent the timeout refund',async()=>{
  const {start,input,fund,wallet,rounds,advance,f,feed}=setup();
  fund();await start(input());advance(60000);
  for(const [price,offset] of [[-1,0],[Infinity,0],[NaN,0],[90,-1],[90,1],[90,NaN]]){
    feed.sampleAtOrAfter=(_,end)=>({price,at:end+offset});
    f.tick();assert.equal(rounds()[0].status,'OPEN');
  }
  feed.sampleAtOrAfter=(_,end)=>({price:120,at:end+60001});
  advance(60002);f.tick();f.tick();
  assert.equal(rounds()[0].status,'REFUNDED');
  assert.equal(wallet().points,100);
});
