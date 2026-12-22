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

    -- Replace both legacy triggers before startup reconciles older rounds.
    DROP TRIGGER IF EXISTS reward_friend_pick;
    DROP TRIGGER IF EXISTS reward_friend_daily;
    CREATE TABLE IF NOT EXISTS referral_steps(
      seq INTEGER PRIMARY KEY, inviter TEXT NOT NULL, day TEXT NOT NULL, tag TEXT NOT NULL,
      n INTEGER NOT NULL CHECK(n BETWEEN 1 AND 15), UNIQUE(tag,day,n));
    CREATE INDEX IF NOT EXISTS referral_queue ON referral_steps(inviter,day,seq) WHERE n IN (5,10,15);
    CREATE TRIGGER IF NOT EXISTS welcome_on_completion AFTER INSERT ON credits
    WHEN NEW.id GLOB 'complete/*'
    BEGIN
      INSERT OR IGNORE INTO credits(player,id,amount,at)
        SELECT player,'welcome/first',100,NEW.at FROM participants
        WHERE player=NEW.player AND inviter IS NOT NULL AND linked<=NEW.at
          AND EXISTS(SELECT 1 FROM picks WHERE player=NEW.player AND id='world-'||substr(NEW.id,10)||'#0')
          AND NOT EXISTS(SELECT 1 FROM credits WHERE player=NEW.player AND id='welcome/first');
    END;
  `);
}

// All calls run in the same write transaction as the accepted pick. Only new submissions
// advance the counter. A sequence preserves earning order if the inviter finishes later.
function completed(db,user,day){
  return db.prepare("SELECT count(*) n FROM picks WHERE player=? AND day=? AND id GLOB 'world-'||day||'#[0-4]'").get(user,day).n===5;
}

const creditTag="CASE WHEN id GLOB 'ref/pick/*' THEN substr(id,10,16) ELSE substr(id,5,16) END";
function payEligible(db,inviter,day,now){
  const start=dayNumber(now)*DAY-KST;
  // Include legacy awards in today's limits without reducing anyone's balance.
  const paid=db.prepare(`SELECT id,amount,${creditTag} tag FROM credits
    WHERE player=? AND at>=? AND at<? AND id GLOB 'ref/*'`).all(inviter,start,start+DAY);
  let remaining=10;
  const perFriend=new Map(),ids=new Set();
  for(const {tag,id,amount} of paid){
    remaining-=amount;
    perFriend.set(tag,(perFriend.get(tag)??0)+amount);
    ids.add(id);
  }
  if(remaining<=0)return;
  const due=db.prepare(`SELECT tag,n FROM referral_steps WHERE inviter=? AND day=?
    AND n IN (5,10,15) ORDER BY seq`).iterate(inviter,day);
  const credit=db.prepare('INSERT INTO credits VALUES(?,?,1,?)');
  for(const {tag,n} of due){
    const id='ref/'+tag+'/five/'+day+'/'+n;
    const already=perFriend.get(tag)??0;
    if(ids.has(id)||already>=3)continue;
    credit.run(inviter,id,now);
    perFriend.set(tag,already+1);
    if(--remaining===0)break;
  }
}

export function recordParticipation(db,user,day,now,count,daily){
  if(!count)return;
  // Opening the gate also pays any earlier milestones from this KST day.
  if(daily&&completed(db,user,day))payEligible(db,user,day,now);
  const friend=db.prepare('SELECT tag,inviter,linked FROM participants WHERE player=? AND inviter IS NOT NULL').get(user);
  if(!friend||friend.linked>now||dayNumber(now)-dayNumber(friend.linked)>=30)return;
  const {inviter,tag}=friend;
  const last=db.prepare('SELECT coalesce(max(n),0) n FROM referral_steps WHERE tag=? AND day=?').get(tag,day).n;
  const end=Math.min(15,last+count);
  if(end===last)return;
  const add=db.prepare('INSERT INTO referral_steps(inviter,day,tag,n) VALUES(?,?,?,?)');
  for(let n=last+1;n<=end;n++)add.run(inviter,day,tag,n);
  if(Math.floor(end/5)>Math.floor(last/5)&&completed(db,inviter,day))payEligible(db,inviter,day,now);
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
        SELECT ${creditTag} tag,
          sum(amount) points,sum(amount) FILTER(WHERE at>=?) weekly
        FROM credits WHERE player=? AND id GLOB 'ref/*' GROUP BY 1
      )
      SELECT f.code, f.linked,
        EXISTS(SELECT 1 FROM credits WHERE player=f.player AND id='welcome/first') completed,
        coalesce(r.points,0) points,coalesce(r.weekly,0) weekly
      FROM participants f LEFT JOIN rewards r ON r.tag=f.tag
      WHERE f.inviter=? ORDER BY f.linked DESC`).all(weekStart(now),user,user);
    const sum=key=>rows.reduce((n,r)=>n+r[key],0);
    const start=dayNumber(now)*DAY-KST;
    const today=db.prepare("SELECT coalesce(sum(amount),0) n FROM credits WHERE player=? AND at>=? AND at<? AND id GLOB 'ref/*'").get(user,start,start+DAY).n;
    return {code:self.code,referralBps:0,welcomePoints:100,
      today:{points:today,unlocked:completed(db,user,new Date(start+KST).toISOString().slice(0,10))},
      stats:{joined:rows.length,firstDay:sum('completed'),bonusWeek:sum('weekly'),bonusTotal:sum('points')},
      friends:rows.slice(0,30).map(r=>({name:alias(r.code),state:r.completed?'first':'joined',points:r.points,joinedAt:r.linked,expired:dayNumber(now)-dayNumber(r.linked)>=30}))};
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
