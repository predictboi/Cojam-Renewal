import {roundRewards} from '../shared/src/rewardPolicy.ts';

// Compare identities AND amounts inside one read-only snapshot. No player ID,
// answer or signing material leaves this process. This path never posts credits.
export function compareRewards(expected,paid){
  const key=row=>JSON.stringify([row.player,row.id]);
  const pending=new Map(expected.map(e=>[key(e),e.amount])),seen=new Set();
  let duplicates=0,unexpected=0,wrong=0;
  for(const row of paid){
    const k=key(row);
    if(seen.has(k)){duplicates++;continue}
    seen.add(k);
    if(!pending.has(k))unexpected++;
    else if(pending.get(k)!==row.amount)wrong++;
    pending.delete(k);
  }
  return {expected:expected.length,paid:paid.length,missing:pending.size,duplicates,unexpected,wrong};
}
export function verifyRound(db,r){
  const {completionPoints,hitPoints}=roundRewards(r.id);
  const first=r.id+'#0',last=r.id+'#4',complete='complete/'+r.id.slice(6);
  const picks=db.prepare('SELECT player,id,choice,at FROM picks WHERE reward=0 AND id BETWEEN ? AND ?').all(first,last);
  const paid=db.prepare('SELECT player,id,amount FROM credits WHERE id=? OR id BETWEEN ? AND ?').all(complete,'hit/'+first,'hit/'+last);
  const expected=[],valid=new Map();
  for(const p of picks){
    if(!(p.at>=Date.parse(r.openedAt)&&p.at<Date.parse(r.closesAt)&&[1,2].includes(p.choice)))continue;
    const slot=Number(p.id.slice(-1));
    if(p.id!==r.id+'#'+slot)continue;
    valid.set(p.player,(valid.get(p.player)??0)|(1<<slot));
    if(r.markets[slot]?.outcome===p.choice)expected.push({player:p.player,id:'hit/'+p.id,amount:hitPoints});
  }
  for(const [player,mask] of valid)if(mask===31)expected.push({player,id:complete,amount:completionPoints});
  return {round:r.id,confirmed:r.markets.filter(x=>x.outcome===1||x.outcome===2).length,...compareRewards(expected,paid)};
}
export function auditRewards(db,world,lookup){
  const run=()=>{
    const rows=world.history().filter(x=>/^world-\d{4}-\d{2}-\d{2}$/.test(x.id)&&x.openedAt&&
      Date.parse(x.closesAt)<=Date.now()).map(x=>lookup(x.id)).filter(r=>r?.kind==='daily').map(r=>verifyRound(db,r));
    const expected=db.prepare(`SELECT p.player,p.id,p.reward AS amount FROM questions q JOIN picks p ON p.id=q.id
      WHERE q.answer IN (1,2) AND p.choice=q.answer AND p.at>=q.published AND p.at<q.closes`).all();
    const paid=db.prepare('SELECT c.player,c.id,c.amount FROM credits c JOIN questions q ON q.id=c.id').all();
    return [...rows,{round:'extra',...compareRewards(expected,paid)}];
  };
  return db.snapshot?db.snapshot(run):run();
}
