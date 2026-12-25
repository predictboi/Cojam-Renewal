// Local deterministic burst only. Two identical 20k-player sweeps verify payout idempotence.
import assert from 'node:assert/strict';
import {database,atomic} from './extra-engine.mjs';
import {createFlash} from './flash.mjs';
import {createHash} from 'node:crypto';

const db=database(':memory:');
const users=20000;
const now=Date.parse('2026-12-26T10:01:02+09:00'),ends=now-2000;
const feed={sampleAtOrAfter:()=>({price:101,at:ends,source:'fixture'})};
const flash=createFlash(db,feed,()=>now);
const put=db.prepare('INSERT INTO flash_rounds(id,player,asset,batch,ends,body) VALUES(?,?,?,?,?,?)');
const credit=db.prepare('INSERT INTO credits VALUES(?,?,?,?)');
atomic(db,()=>{
  for(let i=0;i<users;i++){
    const player=createHash('sha256').update('fixture'+i).digest('hex');
    const id=player.slice(0,36);
    const r={id,asset:'btc',direction:i%2?'UP':'DOWN',initialStake:25,stake:25,startPrice:100,
      payoutMultiplierBps:20000,status:'OPEN',endAt:new Date(ends).toISOString()};
    credit.run(player,'complete/2026-12-26',75,ends-60001);
    credit.run(player,'flash/stake/'+id,-25,ends-60000);
    put.run(id,player,'btc',id,ends,JSON.stringify(r));
  }
});
const round=n=>Math.round(n*100)/100;
let largest=0,frames=0,active=true;
const start=performance.now();
let last=start;
function probe(){
  const t=performance.now();
  largest=Math.max(largest,t-last);last=t;
  if(active){frames++;setImmediate(probe)}
}
setImmediate(probe);
await flash.sweep();
const total=performance.now()-start;
active=false;
await new Promise(resolve=>setImmediate(resolve));
await flash.sweep();
const info=db.prepare("SELECT count(*) paid, sum(amount) amount FROM credits WHERE id GLOB 'flash/payout/*'").get();
assert.equal(info.paid,users/2);
assert.equal(info.amount,users/2*50);
assert.equal(db.prepare('SELECT count(*) n FROM flash_rounds WHERE settled IS NOT NULL').get().n,users);
assert.equal(db.prepare('SELECT sum(net) n FROM flash_rounds').get().n,0);
console.log(JSON.stringify({users,storage:'SQLite :memory:',...info,sweeps:2,ms:round(total),maxProbeGapMs:round(largest),eventLoopYields:frames},null,2));
db.close();
