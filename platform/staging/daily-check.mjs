import {roundRewards} from '../shared/src/rewardPolicy.ts';
// Staging-only shadow ledger. No external call, production account or HTTP trigger.
// Reuse verified results and simulate opposite picks during the original window.
import {database} from './extra-engine.mjs';
import {interact} from './extra-api.mjs';
import {reconcile,dailyReport} from './ledger.mjs';
import {snapshot} from './world.mjs';

export function verifyDaily(state,now=Date.now()){
  const round=snapshot(state,now);
  const db=database(':memory:');
  try{
    const id=round.id;
    const {completionPoints,hitPoints}=roundRewards(id);
    for(const side of [1,2]){
      interact(db,[round],'probe-'+side,{action:'join',roundId:id,answers:Array(5).fill(side)},Date.parse(round.openedAt));
    }
    const order=state.order??[0,1,2,3,4];
    const steps=[];
    // Reveal one confirmed slot at a time, including the case of a restarted
    // server catching up on multiple results. Historical batches are labelled.
    for(const i of order){
      const visible=order.slice(0,steps.length+1);
      const markets=round.markets.map((m,j)=>visible.includes(j)?
        {...m,decision:'confirmed',confirmedAt:m.confirmedAt??state.oracle?.at}:
        {...m,outcome:undefined,decision:'pending',price:null});
      const read=()=>({...round,status:'closed',settlement:'per-market',markets});
      reconcile(db,read,now);
      const before=dailyReport(db)[0];
      reconcile(db,read,now+1);
      const again=dailyReport(db)[0];
      const correct=visible.every(j=>{
        const rows=db.prepare('SELECT player,amount FROM credits WHERE id=?').all('hit/'+id+'#'+j);
        return rows.length===1&&rows[0].player==='probe-'+markets[j].outcome&&rows[0].amount===hitPoints;
      });
      const ok=correct&&again.rewardedHits===visible.length&&again.hitPoints===hitPoints*visible.length&&
        Boolean(again.settled)===(visible.length===5)&&JSON.stringify(before)===JSON.stringify(again);
      steps.push({slot:i,hits:again.rewardedHits,points:again.hitPoints,complete:!!again.settled,ok});
    }
    const completion=db.prepare("SELECT sum(amount) n FROM credits WHERE id LIKE 'complete/%'").get().n;
    return {id,policy:roundRewards(id),source:state.order?'per-market':'archived-batch',completion,steps,
      status:!steps.length?'waiting':steps.every(s=>s.ok)&&completion===2*completionPoints?'verified':'failed'};
  }finally{db.close()}
}
export function launchDailyCheck(store){
  let report={isolated:true,simulatedVotes:true,rounds:[]},previous;
  const check=()=>{
    try{
      const rows=store.history().filter(r=>r.id.startsWith('world-')&&['closed','paying','settled','held'].includes(r.status))
        .slice(0,3).map(r=>store.find(r.id)).filter(s=>s.kind==='daily'&&s.outcomes?.some(Boolean));
      const version=JSON.stringify(rows.map(s=>[s.id,s.outcomes]));
      if(version===previous)return;
      report={isolated:true,simulatedVotes:true,checkedAt:Date.now(),rounds:rows.map(s=>verifyDaily(s))};
      previous=version;
    }catch{report={isolated:true,simulatedVotes:true,status:'failed'};previous=undefined}
  };
  check();setInterval(check,15000).unref();
  return ()=>report;
}
