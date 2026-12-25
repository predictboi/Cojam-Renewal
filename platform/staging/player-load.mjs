// Isolated workload. No remote URL, credentials, model, real price feed or persistent database.
import {strict as assert} from 'node:assert';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {database,dayKey} from './extra-engine.mjs';
import {interact,extraRequest} from './extra-api.mjs';
import {createFlash} from './flash.mjs';
import {reconcile,dailyReport} from './ledger.mjs';
import {performanceRows} from './player-report.mjs';
import {createHash} from 'node:crypto';
const count=Number(process.argv[2]||100000);
assert([1000,10000,100000].includes(count));
const db=database(':memory:');
let t=Date.parse(dayKey(Date.now())+'T10:00:00+09:00');
const day=dayKey(t),round={id:'world-'+day,kind:'daily',status:'open',
 openedAt:new Date(t-60000).toISOString(),closesAt:day+'T23:59:00+09:00',settlement:'per-market',
 markets:['sports','crypto','economy','weather','sports'].map((category,i)=>({category,outcome:1+i%2}))};
const feed={quote:async()=>({price:100,at:t,source:'fixture'}),sampleAtOrAfter:(_,ends)=>({price:101,at:ends}),
 hold(){},status:()=>({open:true}),latest:()=>null,series:()=>[],demand(){},glance:async()=>{}};
const flash=createFlash(db,feed,()=>t);
const token=i=>i.toString(16).padStart(64,'0');
const name=i=>createHash('sha256').update(token(i)).digest('hex');
const ms=x=>Math.round(x*100)/100;
const pct=a=>{a.sort((a,b)=>a-b);return Object.fromEntries([50,95,99].map(n=>['p'+n,ms(a[Math.floor(a.length*n/100)])]))};
const result={users:count,node:process.version,storage:'SQLite :memory:',day,rounds:1};
const start=performance.now();
let expected=0,flashes=0,wins=0;
const timings=[];
for(let i=0;i<count;i++){
 const user=name(i),before=performance.now();
 for(let slot=0;slot<5;slot++){
  const side=1+((i*31+slot*17+Math.floor(i/7))%2);
  expected+=Number(round.markets[slot].outcome===side);
  const req={action:'daily',slot,side,roundId:round.id};
  interact(db,[round],user,req,t);
  if(slot===4&&i%100===0)interact(db,[round],user,req,t);
 }
 timings.push(performance.now()-before);
 if(i%5===0){
  const direction=i%2?'UP':'DOWN';
  const input={requestId:randomUUID(),stake:25,picks:[{asset:'btc',direction}]};
  await flash.start(user,input);
  if(i%100===0)await flash.start(user,input);
  flashes++;wins+=Number(direction==='UP');
 }
 if((i+1)%10000===0)console.error('completed',i+1);
}
result.writeSeconds=ms((performance.now()-start)/1000);
result.fivePickMs=pct(timings);
result.flash={flashes,wins};
const before=performance.now();
t+=62000;await flash.sweep();await flash.sweep();
result.flashSettlementMs=ms(performance.now()-before);
assert.equal(db.prepare('SELECT count(*) n FROM flash_rounds WHERE settled IS NOT NULL').get().n,flashes);
assert.equal(db.prepare("SELECT count(*) n FROM credits WHERE id GLOB 'hit/*'").get().n,0);
t=Date.parse(round.closesAt)+7200000;
round.status='closed';
const settleStart=performance.now();
for(const m of round.markets){
 Object.assign(m,{decision:'confirmed',observed:true,confirmedAt:new Date(t).toISOString(),at:t-3600000,
   threshold:1,price:m.outcome===1?1:2});
 reconcile(db,()=>round,t,round.id);
 reconcile(db,()=>round,t,round.id);
}
result.settlementMs=ms(performance.now()-settleStart);
const report=dailyReport(db)[0];
assert.equal(report.markets.length,5);
assert.equal(report.submissions,count*5);
assert.equal(report.completionCount,count);
assert.equal(report.rewardedHits,expected);
for(const r of report.markets)assert(r.eligibleHits===r.matchedHits&&r.matchedHits===r.rewardedHits);
assert.equal(report.hitPoints,40*expected);
const points=db.prepare('SELECT sum(amount) n FROM credits').get().n;
assert.equal(points,count*75+expected*40-flashes*25+wins*50);
Object.assign(result,{submissions:report.submissions,completionPoints:report.completionPoints,hits:expected,hitPoints:report.hitPoints,net:points,retries:count/100*2});
const server=createServer((req,res)=>extraRequest(db,()=>[round],req,(code,body)=>{
 res.writeHead(code,{'Content-Type':'application/json'});res.end(body)
},flash));
server.listen(0,'127.0.0.1');await once(server,'listening');
try{
 const latency=[],concurrency=12,requests=240,readStart=performance.now();
 await Promise.all(Array.from({length:concurrency},async(_,k)=>{
  for(let n=k;n<requests;n+=concurrency){
   const i=(n*7919)%count,stamp=performance.now();
   const res=await fetch('http://127.0.0.1:'+server.address().port+'/qa/extra',{method:'POST',
     headers:{'x-cojam-extra':'1','content-type':'application/json'},
     body:JSON.stringify({action:'performance',lang:'ko',token:token(i)})});
   assert.equal(res.status,200);
   const report=(await res.json()).report;
   assert.equal(report.picks.length,5);
   assert.deepEqual(report,performanceRows(db,name(i),Date.now()));
   latency.push(performance.now()-stamp);
  }
 }));
 result.localHTTP={requests,concurrency,ms:pct(latency),seconds:ms((performance.now()-readStart)/1000)};
}finally{server.close();db.close()}
result.rssMiB=ms(process.resourceUsage().maxRSS/1024);
console.log(JSON.stringify(result,null,2));
