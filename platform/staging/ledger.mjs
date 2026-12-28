import {roundRewards} from '../shared/src/rewardPolicy.ts';
// Daily awards, Extra awards and simulated point conversions share a single
// staging journal. A source event can post only once to each player's account.
export function migrate(db){
  db.function('completion_reward',{deterministic:true},id=>roundRewards(id).completionPoints);
  db.exec(`
    CREATE INDEX IF NOT EXISTS player_history ON credits(player,at DESC);
    CREATE INDEX IF NOT EXISTS history_picks ON picks(player,day);
    CREATE TABLE IF NOT EXISTS settlement_issues(
      source TEXT NOT NULL CHECK(source IN ('daily','extra')), id TEXT NOT NULL,
      reason TEXT NOT NULL, since INTEGER NOT NULL, PRIMARY KEY(source,id));
    CREATE TABLE IF NOT EXISTS daily_settlement(round TEXT PRIMARY KEY, settled INTEGER);
    CREATE TABLE IF NOT EXISTS daily_market_settlement(
      round TEXT NOT NULL, slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 4),
      outcome INTEGER NOT NULL CHECK(outcome IN (1,2)), settled INTEGER NOT NULL,
      PRIMARY KEY(round,slot));
    INSERT OR IGNORE INTO daily_settlement(round)
      SELECT DISTINCT substr(id,1,instr(id,'#')-1) FROM picks WHERE reward=0 AND instr(id,'#')>0;
    INSERT OR IGNORE INTO credits(player,id,amount,at)
      SELECT player,'complete/'||day,completion_reward(substr(id,1,instr(id,'#')-1)),max(at) FROM picks WHERE reward=0 AND instr(id,'#')>0
      AND substr(id,instr(id,'#')) GLOB '#[0-4]' AND choice IN (1,2)
      AND (id NOT GLOB 'world-*' OR (substr(id,1,instr(id,'#')-1)='world-'||day
        AND at<unixepoch(day||'T23:59:00+09:00')*1000))
      GROUP BY player,day,substr(id,1,instr(id,'#')-1) HAVING count(*)=5;
  `);
}
export const answers=(db,user,round)=>Array.from({length:5},(_,i)=>
  db.prepare('SELECT choice FROM picks WHERE player=? AND id=?').get(user,round+'#'+i)?.choice||0);
export function recordDaily(db,round,user,day,now){
  db.prepare('INSERT OR IGNORE INTO daily_settlement(round) VALUES(?)').run(round.id);
  if(answers(db,user,round.id).every(Boolean)){
    db.prepare('INSERT OR IGNORE INTO credits VALUES(?,?,?,?)').run(user,'complete/'+day,roundRewards(round.id).completionPoints,now);
  }
}
// Use only the persisted server verdict, never a client answer or a raw observation.
function payable(r,m,now){
  if(![1,2].includes(m?.outcome))return false;
  if(r.settlement!=='per-market')return r.status==='settled';
  const at=Date.parse(m.confirmedAt);
  return r.kind==='daily'&&/^world-\d{4}-\d{2}-\d{2}$/.test(r.id)&&
    m.decision==='confirmed'&&m.observed===true&&m.at>Date.parse(r.closesAt)&&m.at<=at&&at<=now&&
    Number.isFinite(m.price)&&Number.isFinite(m.threshold)&&m.outcome===(m.price>m.threshold?2:1);
}
// Persist only operator-safe reasons after rollback. Keep the initial detection
// time across retries and clear the alert in the successful award transaction.
const issueReasons=new Set(['outcome_conflict','unexpected_credits','credit_mismatch','missing_receipt',
  'missing_settlement','invalid_question','observation_conflict','invalid_observation','question_changed']);
export function flagSettlement(db,source,id,error,now){
  const reason=issueReasons.has(error?.message)?error.message:'transaction_failed';
  try{
    db.prepare(`INSERT INTO settlement_issues(source,id,reason,since) VALUES(?,?,?,?)
      ON CONFLICT(source,id) DO UPDATE SET reason=excluded.reason WHERE reason<>excluded.reason`)
      .run(source,id,reason,now);
  }catch{console.error('COJAM_SETTLEMENT_ALERT_FAILED',source)}
}

// Caller owns the transaction. A receipt and its complete set of credits must
// commit together. Never top up, overwrite or silently accept an earlier award.
export function postHits(db,{id,side,opens,closes,at,points=null,limit=points,verifyOnly=false}){
  const event=points===null?id:'hit/'+id;
  const eligible='p.id=:id AND p.choice=:side AND p.at>=:opens AND p.at<:closes AND (:points IS NULL OR p.reward=0)';
  const args={id,side,opens,closes,at,points,event};
  if(!verifyOnly){
    if(db.prepare('SELECT 1 FROM credits WHERE id=? LIMIT 1').get(event))throw Error('unexpected_credits');
    db.prepare(`INSERT INTO credits(player,id,amount,at)
      SELECT p.player,:event,coalesce(:points,p.reward),:at FROM picks p WHERE ${eligible}`).run(args);
  }
  // Equal totals alone cannot detect switched recipients or changed per-pick amounts.
  const result=db.prepare(`SELECT count(*) expected,count(c.player) matched,
      (SELECT count(*) FROM credits WHERE id=:event) paid
    FROM picks p LEFT JOIN credits c ON c.player=p.player AND c.id=:event
      AND c.amount=coalesce(:points,p.reward) AND typeof(c.amount)='integer' AND c.amount BETWEEN 1 AND :limit AND c.at=:at
    WHERE ${eligible}`).get({...args,limit});
  if(result.expected!==result.matched||result.matched!==result.paid)throw Error('credit_mismatch');
}

function postRound(db,r,now){
  const round=r.id,closes=Date.parse(r.closesAt),opens=r.openedAt==null?0:Date.parse(r.openedAt);
  if(!['closed','settled'].includes(r.status)||!(opens<closes&&closes<=now)||r.markets?.length!==5)return;
  const ready=r.markets.flatMap((m,i)=>payable(r,m,now)?[i]:[]);
  const prior=db.prepare('SELECT slot,outcome,settled FROM daily_market_settlement WHERE round=?').all(round);
  if(prior.some(p=>!ready.includes(p.slot)||p.outcome!==r.markets[p.slot].outcome))
    throw Error('outcome_conflict');
  if(!ready.length||(r.settlement!=='per-market'&&ready.length!==5))return;
  const flagged=db.prepare("SELECT 1 FROM settlement_issues WHERE source='daily' AND id=?").get(round);
  if(prior.length===ready.length&&ready.length<5&&!flagged)return;
  const points=roundRewards(round).hitPoints;
  db.exec('BEGIN IMMEDIATE');
  try{
    for(const i of ready){
      const existing=prior.find(p=>p.slot===i);
      // Recheck older awards once before finalization, not on every polling tick.
      if(existing&&ready.length<5&&!flagged)continue;
      const side=r.markets[i].outcome;
      if(!existing&&!db.prepare('INSERT INTO daily_market_settlement VALUES(?,?,?,?)')
          .run(round,i,side,now).changes)throw Error('missing_receipt');
      postHits(db,{id:round+'#'+i,side,opens,closes,at:existing?.settled??now,points,verifyOnly:!!existing});
    }
    if(ready.length===5&&!db.prepare(`UPDATE daily_settlement SET settled=? WHERE round=? AND settled IS NULL AND
      (SELECT count(*) FROM daily_market_settlement WHERE round=?)=5`).run(now,round,round).changes)
      throw Error('missing_settlement');
    if(flagged)db.prepare("DELETE FROM settlement_issues WHERE source='daily' AND id=?").run(round);
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e}
}
export function reconcile(db,read,now,only){
  const pending=db.prepare('SELECT round FROM daily_settlement WHERE settled IS NULL AND (? IS NULL OR round=?)')
    .all(only??null,only??null);
  let failure;
  for(const {round} of pending){
    try{
      const r=read(round);
      if(r?.id===round)postRound(db,r,now);
    }catch(e){
      // A damaged round must not starve later rounds of their scheduled retry.
      flagSettlement(db,'daily',round,e,now);
      if(e.message==='outcome_conflict'){console.error('COJAM_DAILY_CONFLICT',round);continue}
      console.error('COJAM_DAILY_LEDGER retry',round);
      failure??=e;
    }
  }
  if(failure)throw failure;
}
export function totals(db,user){
  return db.prepare(`SELECT coalesce(sum(amount),0) points,
    coalesce(sum(CASE WHEN amount<0 AND id LIKE 'convert/%' THEN -amount ELSE 0 END),0) converted,
    count(*) revision FROM credits WHERE player=?`).get(user);
}
// Page by the last visible credit, including ties when a batch settles together.
// Both the anchor and the following rows are scoped to the authenticated player.
export function pointHistory(db,user,before,page,start){
  const size=10;
  const invalid=()=>{throw Object.assign(Error('invalid_cursor'),{code:400})};
  // Numbered pages keep the first credit as an inclusive boundary. A new
  // award at the head won't shift older rows while jumping between pages.
  if(page!==undefined){
    if(before!==undefined||!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(page*size))invalid();
    if(start===undefined&&page!==1)invalid();
    if(start!==undefined&&(typeof start!=='string'||!start||start.length>512))invalid();
    const top=start===undefined
      ?db.prepare('SELECT id,at FROM credits WHERE player=? ORDER BY at DESC,id LIMIT 1').get(user)
      :db.prepare('SELECT id,at FROM credits WHERE player=? AND id=?').get(user,start);
    if(!top){
      if(start!==undefined)invalid();
      return {entries:[],start:null,pages:0};
    }
    const from='FROM credits WHERE player=? AND at<=? AND (at<? OR id>=?)';
    const args=[user,top.at,top.at,top.id];
    const count=db.prepare('SELECT count(*) n '+from).get(...args).n;
    const pages=Math.ceil(count/size);
    if(page>pages)invalid();
    const entries=db.prepare('SELECT id,at,amount '+from+' ORDER BY at DESC,id LIMIT ? OFFSET ?')
      .all(...args,size,(page-1)*size);
    return {entries,start:top.id,pages};
  }
  if(start!==undefined)invalid();
  // Older installed clients still use the exclusive "before" cursor.
  let rows;
  if(before===undefined){
    rows=db.prepare('SELECT id,at,amount FROM credits WHERE player=? ORDER BY at DESC,id LIMIT ?').all(user,size+1);
  }else{
    if(typeof before!=='string'||!before||before.length>512)throw Object.assign(Error('invalid_cursor'),{code:400});
    const anchor=db.prepare('SELECT at FROM credits WHERE player=? AND id=?').get(user,before);
    if(!anchor)throw Object.assign(Error('unknown_cursor'),{code:400});
    rows=db.prepare(`SELECT id,at,amount FROM credits
      WHERE player=? AND at<=? AND (at<? OR id>?)
      ORDER BY at DESC,id LIMIT ?`).all(user,anchor.at,anchor.at,before,size+1);
  }
  return {entries:rows.slice(0,size),next:rows.length>size?rows[size-1].id:null};
}

export function statement(db,user,round,now){
  const entries=db.prepare('SELECT id,at,amount FROM credits WHERE player=? ORDER BY at DESC,id LIMIT 50').all(user);
  const start=Math.floor((now+32400000)/86400000)*86400000-32400000;
  const spentToday=db.prepare("SELECT coalesce(-sum(amount),0) n FROM credits WHERE player=? AND id LIKE 'convert/%' AND amount<0 AND at>=?").get(user,start).n;
  return {...totals(db,user),spentToday,entries,answers:round?answers(db,user,round.id):[],verified:user.startsWith('privy:')};
}
// The debit and the sandbox CT amount are derived from the same immutable event.
export function convert(db,user,points,requestId,now,dayStart){
  const invalid=()=>{throw Object.assign(Error('conversion_rejected'),{code:409})};
  if(!user.startsWith('privy:')||!Number.isSafeInteger(points)||points<1000||points>50000||
    points%1000||typeof requestId!=='string'||!/^[-a-f0-9]{36}$/.test(requestId))invalid();
  const id='convert/'+requestId;
  const prior=db.prepare('SELECT amount FROM credits WHERE player=? AND id=?').get(user,id);
  if(prior){if(prior.amount!==-points)invalid();return}
  const spent=db.prepare("SELECT coalesce(-sum(amount),0) n FROM credits WHERE player=? AND id LIKE 'convert/%' AND amount<0 AND at>=?").get(user,dayStart).n;
  if(totals(db,user).points<points||spent+points>50000)invalid();
  db.prepare('INSERT INTO credits VALUES(?,?,?,?)').run(user,id,-points,now);
}
export function dailyReport(db,archive=[]){
  // Compare recipients with eligible votes, without publishing player identifiers.
  const eligible=db.prepare(`SELECT count(*) eligibleHits,
    count(CASE WHEN c.amount=? THEN 1 END) matchedHits
    FROM picks p LEFT JOIN credits c ON c.player=p.player AND c.id='hit/'||p.id
    WHERE p.id=? AND p.choice=? AND p.at<? AND p.reward=0`);
  const legacyTotals=db.prepare('SELECT count(*) rewardedHits,coalesce(sum(amount),0) hitPoints FROM credits WHERE id=?');
  const completions=db.prepare(`SELECT count(*) completionCount,coalesce(sum(amount),0) completionPoints
    FROM credits WHERE id=?`);
  const slots=db.prepare(`SELECT slot,outcome,settled,
    (SELECT count(*) FROM credits WHERE id='hit/'||s.round||'#'||s.slot) rewardedHits,
    (SELECT coalesce(sum(amount),0) FROM credits WHERE id='hit/'||s.round||'#'||s.slot) hitPoints
    FROM daily_market_settlement s WHERE round=? ORDER BY slot`);
  return db.prepare(`SELECT round,settled,
    (SELECT count(*) FROM picks p WHERE p.id BETWEEN round||'#0' AND round||'#4') AS submissions,
    (SELECT count(*) FROM credits c WHERE c.id BETWEEN 'hit/'||round||'#0' AND 'hit/'||round||'#4') AS rewardedHits,
    (SELECT coalesce(sum(amount),0) FROM credits c WHERE c.id BETWEEN 'hit/'||round||'#0' AND 'hit/'||round||'#4') AS hitPoints
    FROM daily_settlement ORDER BY rowid DESC LIMIT 7`).all().map(r=>{
      const policy=roundRewards(r.round),markets=slots.all(r.round);
      if(!/^world-\d{4}-\d{2}-\d{2}$/.test(r.round))return {...r,policy,markets};
      const day=r.round.slice(6),cutoff=Date.parse(day+'T23:59:00+09:00');
      const legacy=archive.find(row=>row.id===r.round&&row.status==='settled')?.legacyOutcomes;
      if(r.settled!=null&&!markets.length&&Array.isArray(legacy)&&legacy.length===5&&legacy.every(v=>v===1||v===2)){
        r.legacy=true;
        legacy.forEach((outcome,slot)=>markets.push({slot,outcome,...legacyTotals.get('hit/'+r.round+'#'+slot)}));
      }
      for(const m of markets)Object.assign(m,eligible.get(policy.hitPoints,r.round+'#'+m.slot,m.outcome,cutoff));
      return {...r,policy,markets,...completions.get('complete/'+day)};
    });
}
