// Run once on staging boot. Neither an HTTP request nor a real user can
// trigger a game or influence these synthetic observations and quotes.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {firstReducedDay} from '../shared/src/rewardPolicy.ts';
import {database,dayKey} from './extra-engine.mjs';
import {interact,reward} from './extra-api.mjs';
import {createFlash} from './flash.mjs';
import {migrate,reconcile,totals} from './ledger.mjs';

const day=86400000;
export async function checkPolicy(){
  const db=database(':memory:');
  const player='probe';
  const effective=Date.parse(firstReducedDay+'T00:00:00+09:00');
  const rounds=[];
  const results=[];
  let clock=effective-day;
  const flash=createFlash(db,{
    quote:async()=>({price:100,at:clock}),hold(){},status:()=>({open:true}),
    sampleAtOrAfter:(_,end)=>({price:101,at:end})
  },()=>clock);
  const rows=()=>db.prepare('SELECT id,amount FROM credits WHERE player=? ORDER BY id').all(player);
  try{
    for(const [start,complete,hit,mission] of [[effective-day,100,50,10],[effective,75,40,5]]){
      clock=start;
      const date=dayKey(clock),id='world-'+date;
      const round={id,kind:'daily',openedAt:new Date(start).toISOString(),closesAt:new Date(start+day-60000).toISOString(),
        markets:Array.from({length:5},(_,i)=>({at:start+day+1000*(i+1),threshold:0}))};
      rounds.push(round);
      const call=(action,body={})=>interact(db,[round],player,{action,roundId:id,...body},clock);
      const balance=()=>totals(db,player).points;
      const before=balance();
      for(let slot=0;slot<4;slot++)call('daily',{slot,side:1});
      assert.equal(balance(),before);
      for(let repeat=0;repeat<2;repeat++)call('daily',{slot:4,side:1});
      const completion=balance()-before;
      assert.equal(completion,complete);
      const play={picks:[{asset:'btc',direction:'UP'}],stake:25,requestId:randomUUID()};
      const task=()=>call('missions').tasks.find(t=>t.kind==='flash');
      assert.equal(task().progress,0);
      await flash.start(player,play);await flash.start(player,play);
      clock+=60000;flash.tick();flash.tick();
      const afterGame=balance();
      assert.equal(afterGame,before+complete+25);
      const key=task().key;
      const prior=call('missions').balance;
      const credited=call('missionClaim',{key,reward:999}).balance-prior;
      assert.throws(()=>call('missionClaim',{key}),{code:409});
      assert.equal(balance(),afterGame);
      assert.equal(credited,mission);
      results.push({id,completion,flashMission:credited,stake:25,payout:afterGame-before-complete+25,hit});
    }
    // Both rounds resolve after the new policy takes effect.
    clock=effective+day+60000;
    for(const [index,r] of rounds.entries()){
      const item=results[index],start=totals(db,player).points;
      item.hitCredits=[];
      for(const m of r.markets){
        Object.assign(m,{decision:'confirmed',confirmedAt:new Date(clock).toISOString(),observed:true,price:0,outcome:1});
        const read=id=>id===r.id?{...r,status:'closed',settlement:'per-market'}:null;
        reconcile(db,read,clock,r.id);
        const first=rows();
        reconcile(db,read,clock+1,r.id);
        assert.deepEqual(rows(),first);
        const credit=totals(db,player).points-start;
        assert.equal(credit,(item.hitCredits.length+1)*item.hit);
        item.hitCredits.push(credit);
      }
      item.dailyTotal=item.completion+item.hitCredits.at(-1);
    }
    const initial=rows();
    migrate(db);
    assert.deepEqual(rows(),initial);
    const extra=[1,5,6,10,11,24].map(reward);
    assert.deepEqual(extra,[15,15,10,10,5,5]);
    return {status:'verified',isolated:true,simulatedClock:true,simulatedPrices:true,
      effectiveAt:new Date(effective).toISOString(),rounds:results,duplicateCredits:0,checkedAt:new Date().toISOString()};
  }finally{db.close()}
}
