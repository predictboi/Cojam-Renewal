import {roundRewards} from '../shared/src/rewardPolicy.ts';
// Daily awards, Extra awards and simulated point conversions share a single
// staging journal. A source event can post only once to each player's account.
export function migrate(db){
  db.function('completion_reward',{deterministic:true},id=>roundRewards(id).completionPoints);
  db.exec(`
    CREATE INDEX IF NOT EXISTS player_history ON credits(player,at DESC);
    CREATE INDEX IF NOT EXISTS history_picks ON picks(player,day);
    CREATE TABLE IF NOT EXISTS daily_settlement(round TEXT PRIMARY KEY, settled INTEGER);
    CREATE TABLE IF NOT EXISTS daily_market_settlement(
      round TEXT NOT NULL, slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 4),
      outcome INTEGER NOT NULL CHECK(outcome IN (1,2)), settled INTEGER NOT NULL,
      PRIMARY KEY(round,slot));
    INSERT OR IGNORE INTO daily_settlement(round)
      SELECT DISTINCT substr(id,1,instr(id,'#')-1) FROM picks WHERE reward=0 AND instr(id,'#')>0;
    INSERT OR IGNORE INTO credits(player,id,amount,at)
      SELECT player,'complete/'||day,completion_reward(substr(id,1,instr(id,'#')-1)),max(at) FROM picks WHERE reward=0 AND instr(id,'#')>0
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
  if(![1,2].includes(m.outcome))return false;
  if(r.settlement!=='per-market')return r.status==='settled';
  const at=Date.parse(m.confirmedAt);
  return r.kind==='daily'&&/^world-\d{4}-\d{2}-\d{2}$/.test(r.id)&&
    m.decision==='confirmed'&&m.observed===true&&m.at>Date.parse(r.closesAt)&&m.at<=at&&at<=now&&
    Number.isFinite(m.price)&&Number.isFinite(m.threshold)&&m.outcome===(m.price>m.threshold?2:1);
}
export function reconcile(db,read,now,only){
  const pending=db.prepare('SELECT round FROM daily_settlement WHERE settled IS NULL AND (? IS NULL OR round=?)')
    .all(only??null,only??null);
  for(const {round} of pending){
    const r=read(round);
    if(!r||r.id!==round||!['closed','settled'].includes(r.status)||!(Date.parse(r.closesAt)<=now)||r.markets?.length!==5)continue;
    const ready=r.markets.flatMap((m,i)=>payable(r,m,now)?[i]:[]);
    if(!ready.length||(r.settlement!=='per-market'&&ready.length!==5))continue;
    const prior=db.prepare('SELECT slot,outcome FROM daily_market_settlement WHERE round=?').all(round);
    for(const i of ready){
      const outcome=r.markets[i].outcome;
      const existing=prior.find(item=>item.slot===i);
      if(existing){
        if(existing.outcome!==outcome)console.error('COJAM_DAILY_CONFLICT',round,i);
        continue;
      }
      db.exec('BEGIN IMMEDIATE');
      try{
        const claimed=db.prepare('INSERT OR IGNORE INTO daily_market_settlement VALUES(?,?,?,?)')
          .run(round,i,outcome,now).changes;
        if(claimed){
          db.prepare(`INSERT OR IGNORE INTO credits(player,id,amount,at)
            SELECT player,'hit/'||id,?,? FROM picks WHERE id=? AND choice=? AND at<? AND reward=0`)
            .run(roundRewards(round).hitPoints,now,round+'#'+i,outcome,Date.parse(r.closesAt));
          db.prepare(`UPDATE daily_settlement SET settled=? WHERE round=? AND settled IS NULL AND
            (SELECT count(*) FROM daily_market_settlement WHERE round=?)=5`).run(now,round,round);
        }
        db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e}
    }
  }
}
export function totals(db,user){
  return db.prepare(`SELECT coalesce(sum(amount),0) points,
    coalesce(sum(CASE WHEN amount<0 AND id LIKE 'convert/%' THEN -amount ELSE 0 END),0) converted,
    count(*) revision FROM credits WHERE player=?`).get(user);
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
export function dailyReport(db){
  // Compare recipients with eligible votes, without publishing player identifiers.
  const eligible=db.prepare(`SELECT count(*) eligibleHits,
    count(CASE WHEN c.amount=? THEN 1 END) matchedHits
    FROM picks p LEFT JOIN credits c ON c.player=p.player AND c.id='hit/'||p.id
    WHERE p.id=? AND p.choice=? AND p.at<? AND p.reward=0`);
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
      for(const m of markets)Object.assign(m,eligible.get(policy.hitPoints,r.round+'#'+m.slot,m.outcome,cutoff));
      return {...r,policy,markets,...completions.get('complete/'+day)};
    });
}
