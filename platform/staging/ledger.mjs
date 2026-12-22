// Daily awards, Extra awards and simulated point conversions share a single
// staging journal. A source event can post only once to each player's account.
export function migrate(db){
  db.exec(`
    CREATE INDEX IF NOT EXISTS player_history ON credits(player,at DESC);
    CREATE INDEX IF NOT EXISTS history_picks ON picks(player,day);
    CREATE TABLE IF NOT EXISTS daily_settlement(round TEXT PRIMARY KEY, settled INTEGER);
    INSERT OR IGNORE INTO daily_settlement(round)
      SELECT DISTINCT substr(id,1,instr(id,'#')-1) FROM picks WHERE reward=0 AND instr(id,'#')>0;
    INSERT OR IGNORE INTO credits(player,id,amount,at)
      SELECT player,'complete/'||day,100,max(at) FROM picks WHERE reward=0 AND instr(id,'#')>0
      GROUP BY player,day,substr(id,1,instr(id,'#')-1) HAVING count(*)=5;
  `);
}
export const answers=(db,user,round)=>Array.from({length:5},(_,i)=>
  db.prepare('SELECT choice FROM picks WHERE player=? AND id=?').get(user,round+'#'+i)?.choice||0);
export function recordDaily(db,round,user,day,now){
  db.prepare('INSERT OR IGNORE INTO daily_settlement(round) VALUES(?)').run(round.id);
  if(answers(db,user,round.id).every(Boolean)){
    db.prepare('INSERT OR IGNORE INTO credits VALUES(?,?,100,?)').run(user,'complete/'+day,now);
  }
}
export function reconcile(db,read,now){
  for(const {round} of db.prepare('SELECT round FROM daily_settlement WHERE settled IS NULL').all()){
    const r=read(round);
    if(!r||r.id!==round||r.status!=='settled'||!(Date.parse(r.closesAt)<=now)||
       r.markets.length!==5||!r.markets.every(m=>m.outcome===1||m.outcome===2))continue;
    db.exec('BEGIN IMMEDIATE');
    try{
      const award=db.prepare(`INSERT OR IGNORE INTO credits(player,id,amount,at)
        SELECT player,'hit/'||id,50,? FROM picks WHERE id=? AND choice=? AND at<?`);
      let hits=0;
      r.markets.forEach((m,i)=>{hits+=award.run(now,round+'#'+i,m.outcome,Date.parse(r.closesAt)).changes});
      db.prepare('UPDATE daily_settlement SET settled=? WHERE round=?').run(now,round);
      db.exec('COMMIT');
      console.log('COJAM_DAILY_LEDGER',round,hits,hits*50);
    }catch(e){db.exec('ROLLBACK');throw e}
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
  return db.prepare(`SELECT round,settled,
    (SELECT count(*) FROM picks p WHERE p.id BETWEEN round||'#0' AND round||'#4') AS submissions,
    (SELECT count(*) FROM credits c WHERE c.id BETWEEN 'hit/'||round||'#0' AND 'hit/'||round||'#4') AS rewardedHits,
    (SELECT coalesce(sum(amount),0) FROM credits c WHERE c.id BETWEEN 'hit/'||round||'#0' AND 'hit/'||round||'#4') AS hitPoints
    FROM daily_settlement ORDER BY rowid DESC LIMIT 7`).all();
}
