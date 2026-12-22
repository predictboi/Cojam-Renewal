import {randomBytes} from 'node:crypto';
import {missionState} from '../shared/src/missions.ts';
import {weekOf} from '../shared/src/time.ts';

const DAY=86400000, KST=9*3600000;
const dayNumber=now=>Math.floor((now+KST)/DAY);
const weekStart=now=>(weekOf(dayNumber(now))*7-3)*DAY-KST;
const check=(ok,code=400)=>{if(!ok)throw Object.assign(Error('activity_rejected'),{code})};
const namespace=user=>user.startsWith('privy:')?'P':'D';
const alias=code=>'COJAM '+code.slice(-5);

export function migrateActivity(db){
  db.exec(`
    CREATE TABLE IF NOT EXISTS participants(
      player TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, registered INTEGER NOT NULL,
      tag TEXT UNIQUE NOT NULL DEFAULT (lower(hex(randomblob(8)))),
      inviter TEXT, linked INTEGER, CHECK(player<>inviter));
    CREATE INDEX IF NOT EXISTS referral_members ON participants(inviter,linked);
    CREATE TABLE IF NOT EXISTS mission_visits(player TEXT,day INTEGER,kind TEXT,PRIMARY KEY(player,day,kind));
    CREATE TABLE IF NOT EXISTS mission_claims(player TEXT,id TEXT,amount INTEGER,at INTEGER,PRIMARY KEY(player,id));
    CREATE INDEX IF NOT EXISTS authored ON comments(player,at);

    -- Triggers run inside the source transaction. An ignored retry never fires an AFTER INSERT.
    CREATE TRIGGER IF NOT EXISTS reward_friend_pick AFTER INSERT ON picks
    WHEN NEW.id GLOB 'world-'||NEW.day||'#[0-4]' OR (NEW.reward>0 AND NEW.id GLOB 'x[0-9]*')
    BEGIN
      INSERT INTO credits(player,id,amount,at)
        SELECT inviter,'ref/pick/'||tag||'/'||NEW.id,1,NEW.at FROM participants
        WHERE player=NEW.player AND inviter IS NOT NULL AND linked<=NEW.at;
    END;
    CREATE TRIGGER IF NOT EXISTS reward_friend_daily AFTER INSERT ON credits
    WHEN NEW.id GLOB 'complete/*' OR NEW.id GLOB 'hit/world-*'
    BEGIN
      INSERT OR IGNORE INTO credits(player,id,amount,at)
        SELECT inviter,'ref/'||tag||'/'||NEW.id,NEW.amount/10,NEW.at FROM participants
        WHERE player=NEW.player AND inviter IS NOT NULL AND linked<=NEW.at AND (
          (NEW.id GLOB 'hit/world-*' AND EXISTS(SELECT 1 FROM picks WHERE player=NEW.player AND id=substr(NEW.id,5) AND at>=linked))
          OR (NEW.id GLOB 'complete/*' AND EXISTS(SELECT 1 FROM picks WHERE player=NEW.player AND id='world-'||substr(NEW.id,10)||'#0')));
      INSERT OR IGNORE INTO credits(player,id,amount,at)
        SELECT player,'welcome/first',100,NEW.at FROM participants
        WHERE player=NEW.player AND inviter IS NOT NULL AND linked<=NEW.at AND NEW.id GLOB 'complete/*'
          AND EXISTS(SELECT 1 FROM picks WHERE player=NEW.player AND id='world-'||substr(NEW.id,10)||'#0')
          AND NOT EXISTS(SELECT 1 FROM credits WHERE player=NEW.player AND id='welcome/first');
    END;
  `);
}

export function participant(db,user,now){
  const read=db.prepare('SELECT * FROM participants WHERE player=?');
  const prior=read.get(user);
  if(prior)return prior;
  const first=db.prepare('SELECT min(at) at FROM picks WHERE player=?').get(user).at;
  const insert=db.prepare('INSERT OR IGNORE INTO participants(player,code,registered) VALUES(?,?,?)');
  for(let i=0;i<5;i++){
    const code=namespace(user)+randomBytes(4).toString('hex').slice(0,7).toUpperCase();
    if(insert.run(user,code,first??now).changes)return read.get(user);
  }
  check(false,503);
}

export function invitation(db,user,{action,code},now){
  const self=participant(db,user,now);
  if(action==='invite'){
    // Group the inviter's own entries once. Do not expose a friend's code or account in a receipt.
    const rows=db.prepare(`WITH rewards AS (
        SELECT CASE WHEN id GLOB 'ref/pick/*' THEN substr(id,10,16) ELSE substr(id,5,16) END tag,
          sum(amount) points,sum(amount) FILTER(WHERE at>=?) weekly
        FROM credits WHERE player=? AND id GLOB 'ref/*' GROUP BY 1
      )
      SELECT f.code, f.linked,
        EXISTS(SELECT 1 FROM credits WHERE player=f.player AND id='welcome/first') completed,
        coalesce(r.points,0) points,coalesce(r.weekly,0) weekly
      FROM participants f LEFT JOIN rewards r ON r.tag=f.tag
      WHERE f.inviter=? ORDER BY f.linked DESC`).all(weekStart(now),user,user);
    const sum=key=>rows.reduce((n,r)=>n+r[key],0);
    return {code:self.code,referralBps:1000,welcomePoints:100,
      stats:{joined:rows.length,firstDay:sum('completed'),bonusWeek:sum('weekly'),bonusTotal:sum('points')},
      friends:rows.slice(0,30).map(r=>({name:alias(r.code),state:r.completed?'first':'joined',points:r.points,joinedAt:r.linked}))};
  }
  check(typeof code==='string'&&/^[PD][A-F0-9]{7}$/.test(code));
  const owner=db.prepare('SELECT player FROM participants WHERE code=?').get(code)?.player;
  const valid=owner&&owner!==user&&namespace(user)===namespace(owner);
  if(action==='inviteLookup')return valid?{valid:true,inviterName:alias(code)}:{valid:false};
  check(valid,404);
  if(self.inviter!==owner){
    check(!self.inviter&&now<self.registered+DAY,409);
    // Reject indirect cycles as well as self-invites.
    check(!db.prepare(`WITH RECURSIVE ancestors(p) AS (
      VALUES(?) UNION SELECT inviter FROM participants JOIN ancestors ON player=p WHERE inviter IS NOT NULL
    ) SELECT 1 FROM ancestors WHERE p=?`).get(owner,user),409);
    db.prepare('UPDATE participants SET inviter=?,linked=? WHERE player=? AND inviter IS NULL').run(owner,now,user);
  }
  return {status:'linked',inviterName:alias(code)};
}

export function referralSummary(db,user,now){
  const self=participant(db,user,now);
  const inviter=self.inviter&&db.prepare('SELECT code FROM participants WHERE player=?').get(self.inviter);
  const week=db.prepare("SELECT coalesce(sum(amount),0) n FROM credits WHERE player=? AND at>=? AND id GLOB 'ref/*'").get(user,weekStart(now)).n;
  return {registered:self.registered,inviter:inviter?alias(inviter.code):null,week};
}

export function missions(db,user,{action,key,kind},now){
  const day=dayNumber(now),start=day*DAY-KST;
  if(action==='missionVisit'){
    check(kind==='results'||kind==='briefing');
    db.prepare('INSERT OR IGNORE INTO mission_visits VALUES(?,?,?)').run(user,day,kind);
    return {ok:true};
  }
  const days=db.prepare(`SELECT p.day,count(*) n,count(c.id) hits FROM picks p
    LEFT JOIN credits c ON c.player=p.player AND c.id='hit/'||p.id
    WHERE p.player=? AND p.id GLOB 'world-'||p.day||'#[0-4]' GROUP BY p.day`).all(user);
  const history=days.map(r=>({dayId:Date.parse(r.day)/DAY,completed:r.n===5,hits:r.hits}));
  const date=new Date(day*DAY).toISOString().slice(0,10);
  const activity={
    daily:days.find(d=>d.day===date)?.n??0,
    extra:db.prepare('SELECT count(*) n FROM picks WHERE player=? AND day=? AND reward>0').get(user,date).n,
    flash:!!db.prepare("SELECT 1 FROM credits WHERE player=? AND at>=? AND at<? AND id GLOB 'flash/stake/*' AND amount<0").get(user,start,start+DAY),
    insight:!!db.prepare('SELECT 1 FROM comments WHERE player=? AND at>=? AND at<? AND hidden=0').get(user,start,start+DAY),
    referred:!!db.prepare('SELECT 1 FROM participants WHERE inviter=?').get(user)
  };
  const visits=db.prepare('SELECT kind FROM mission_visits WHERE player=? AND day=?').all(user,day).map(r=>r.kind);
  const claims=Object.fromEntries(db.prepare('SELECT id,amount FROM mission_claims WHERE player=?').all(user).map(r=>[r.id,r.amount]));
  const state=()=>missionState(day,history,visits,claims,activity);
  if(action==='missionClaim'){
    const task=state().tasks.find(t=>t.key===key);
    check(task&&!task.claimed&&task.progress===task.goal,409);
    db.prepare('INSERT INTO mission_claims VALUES(?,?,?,?)').run(user,key,task.reward,now);
    claims[key]=task.reward;
  }
  return state();
}
