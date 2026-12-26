import {journals} from './ops-flow.mjs';
import {guard,role} from './controls.mjs';

const DAY=86400000, KST=9*3600000;
const midnight=t=>Math.floor((t+KST)/DAY)*DAY-KST;
const date=t=>new Date(t+KST).toISOString().slice(0,10);

export function migrateAnalytics(db){
  db.exec(`CREATE TABLE IF NOT EXISTS ops_visits(
      day TEXT NOT NULL,player TEXT NOT NULL,PRIMARY KEY(day,player)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS ops_first(
      player TEXT PRIMARY KEY,day TEXT NOT NULL) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS ops_first_day ON ops_first(day);
    -- Record the day and first activity atomically, with bounded housekeeping.
    CREATE TRIGGER IF NOT EXISTS ops_on_visit AFTER INSERT ON ops_visits BEGIN
      INSERT OR IGNORE INTO ops_first VALUES(NEW.player,NEW.day);
      DELETE FROM ops_visits WHERE (day,player) IN
        (SELECT day,player FROM ops_visits WHERE day<date(NEW.day,'-30 days') LIMIT 64);
    END;
    CREATE INDEX IF NOT EXISTS ops_claims_time ON mission_claims(at);`);
}

// The caller authenticates the account. No device ID, email, address or client
// clock is collected. Retain a first day and at most one visit per account/day.
export function recordActive(db,user,now=Date.now()){
  const today=date(now);
  if(!db.prepare('SELECT 1 FROM ops_visits WHERE day=? AND player=?').get(today,user)){
    db.prepare('INSERT OR IGNORE INTO ops_visits VALUES(?,?)').run(today,user);
  }
  return {ok:true};
}

function engagement(db,today,now,filter){
  const active=db.prepare('SELECT count(*) n FROM ops_visits WHERE day=?'+filter);
  const first=db.prepare('SELECT count(*) n FROM ops_first WHERE day=?'+filter);
  const started=db.prepare('SELECT min(day) AS day FROM ops_first').get().day;
  // List view permits out-of-order answers. Measure depth by count; measure
  // question reach by slot, independently. Never mix Extra or replay answers.
  const progress=db.prepare(`WITH plays AS (
      SELECT player,count(*) n,
        ${[0,1,2,3,4].map(i=>"sum(substr(id,-1)='"+i+"') AS q"+i).join(',')}
      FROM picks WHERE day=? AND reward=0 AND id GLOB 'world-'||day||'#[0-4]'
        AND at>=? AND at<? ${filter} GROUP BY player)
    SELECT count(f.player) started,count(f.player) FILTER(WHERE n=5) finished,
      ${[0,1,2,3,4].map(i=>'count(*) FILTER(WHERE n>'+i+') d'+i+',count(*) FILTER(WHERE q'+i+'>0) s'+i).join(',')}
    FROM plays LEFT JOIN ops_first f ON f.player=plays.player AND f.day=?`);
  const days=Array.from({length:7},(_,i)=>{
    const t=today-i*DAY,day=date(t);
    const r=progress.get(day,t,Math.min(t+DAY-60000,now+1),day);
    const measured=started!==null&&day>=started;
    return {day,active:measured?active.get(day).n:null,first:measured?first.get(day).n:null,
      started:r.started,finished:r.finished,depth:[0,1,2,3,4].map(j=>r['d'+j]),slots:[0,1,2,3,4].map(j=>r['s'+j])};
  });
  const cohort=db.prepare(`SELECT count(*) size,count(v.player) returned
    FROM ops_first f LEFT JOIN ops_visits v ON v.player=f.player AND v.day=?
    WHERE f.day=? ${filter.replace('player','f.player')}`);
  // Return visits on the last *complete* day keep partial today out of D1/D7.
  const target=date(today-DAY);
  const retention=[1,7].map(offset=>{
    const day=date(today-(offset+1)*DAY);
    return {offset,day,target,...cohort.get(target,day)};
  });
  return {started,days,retention};
}

export function analytics(db,user,now=Date.now(),scope='verified',env=process.env){
  guard(role(user,env),403);
  return aggregate(db,now,scope);
}
export function aggregate(db,now,scope){
  guard(['all','verified','demo'].includes(scope));
  const filter=scope==='all'?'':scope==='verified'?" AND player GLOB 'privy:*'":" AND player NOT GLOB 'privy:*'";
  const today=midnight(now),start=Date.parse(date(now).slice(0,7)+'-01T00:00:00+09:00');
  const next=new Date(start+KST);
  next.setUTCMonth(next.getUTCMonth()+1);
  const read=journals(db,filter),flow=[];
  // Indexed, bounded KST windows. Never scan historical balances to estimate supply.
  for(let t=today;t>=Math.min(start,today-6*DAY);t-=DAY){
    flow.push({day:date(t),...read(t,Math.min(t+DAY,now+1))});
  }
  const month=flow.filter(r=>r.day>=date(start));
  const totals={};
  for(const key of Object.keys(month[0])){
    if(key!=='day')totals[key]=month.reduce((n,row)=>n+row[key],0);
  }
  // Count quiet days too. Require evidence the ledger predates each full day.
  const earliest=db.prepare('SELECT min(at) at FROM credits WHERE at>=? AND at<=?'+filter).get(start-7*DAY,now).at;
  const sample=month.slice(1,8).filter(r=>earliest!==null&&r.day>date(earliest));
  const remaining=(next.getTime()-KST-now)/DAY;
  const projected=sample.length>=3&&!totals.mismatch
    ?Math.round(totals.net+remaining*sample.reduce((n,r)=>n+r.net,0)/sample.length):null;
  return {now,scope,...engagement(db,today,now,filter),flow:flow.slice(0,7),
    month:{from:date(start),totals,projected,sampleDays:sample.length}};
}
