import {randomBytes} from 'node:crypto';
import {guard,current} from './controls.mjs';
import {messages} from './claude.mjs';
import {weekOf} from '../shared/src/time.ts';
const D=86400000,K=32400000;
const today=now=>Math.floor((now+K)/D);
const date=d=>new Date(d*D).toISOString().slice(0,10);
const range=now=>{
  const week=weekOf(today(now));
  return {week,first:date(week*7-3),last:date(week*7+3)};
};
const scoreSQL=`SELECT count(CASE WHEN id GLOB 'complete/*' THEN 1 END) days,
 count(CASE WHEN id GLOB 'hit/world-*' THEN 1 END) hits,coalesce(sum(amount),0) points
 FROM credits WHERE player=? AND ((id BETWEEN 'complete/'||? AND 'complete/'||?)
 OR (id BETWEEN 'hit/world-'||?||'#0' AND 'hit/world-'||?||'#4'))`;
export function playRoom(db,player,{action,code},now){
  const {week,first,last}=range(now);
  const find=db.prepare('SELECT room FROM weekly_rooms WHERE player=? AND week=?');
  const kind=player.startsWith('privy:')?'P':'D';
  let room=find.get(player,week)?.room;
  if(action==='friendLeave'){
    db.prepare('DELETE FROM weekly_rooms WHERE player=? AND week=?').run(player,week);
    room=null;
  }
  if(action==='friendJoin'||action==='friendCreate'){
    if(action==='friendJoin')guard(typeof code==='string'&&/^[A-F0-9]{10}$/.test(code));
    if(room)guard(action==='friendJoin'&&room===kind+code,409);
    else{
      const slots=db.prepare('SELECT slot FROM weekly_rooms WHERE week=? AND room=?');
      if(action==='friendCreate'){
        do{room=kind+randomBytes(5).toString('hex').toUpperCase()}while(slots.get(week,room));
      }else room=kind+code;
      const taken=slots.all(week,room).map(r=>r.slot);
      guard(taken.length||action==='friendCreate',404);
      guard(taken.length<12,422);
      let slot=1;
      while(taken.includes(slot))slot++;
      db.prepare('INSERT INTO weekly_rooms VALUES(?,?,?,?)').run(week,player,room,slot);
    }
  }
  if(!room)return {weekId:week,code:null,members:[]};
  const scores=db.prepare(scoreSQL);
  const members=db.prepare('SELECT player,slot FROM weekly_rooms WHERE room=? AND week=?').all(room,week)
    .map(r=>({slot:r.slot,me:r.player===player,...scores.get(r.player,first,last,first,last)}))
    .sort((a,b)=>b.points-a.points||a.slot-b.slot);
  return {weekId:week,code:room.slice(1),members};
}
// Keep every calculation tied to a private ledger and a fixed KST date window.
// Only confirmed markets count. The public shape never contains choices, wallet IDs or question text.
export function performanceRows(db,user,now){
  const day=today(now);
  const rows=db.prepare(`SELECT p.day,p.at,p.id,p.choice,
    CASE WHEN p.reward>0 THEN q.answer ELSE s.outcome END answer,
    coalesce(t.category,json_extract(q.market,'$.category'),'other') category
    FROM picks p LEFT JOIN daily_market_settlement s ON s.round='world-'||p.day AND s.slot=cast(substr(p.id,-1) as integer)
    LEFT JOIN pick_topics t ON t.id=p.id LEFT JOIN questions q ON q.id=p.id
    WHERE p.player=? AND p.day BETWEEN ? AND ? AND
      (p.id GLOB 'world-'||p.day||'#[0-4]' OR (p.reward>0 AND p.id GLOB 'x[0-9]*'))
    ORDER BY p.at,p.id`).all(user,date(day-29),date(day));
  const days=new Map();
  for(const r of rows){
    if(!r.id.startsWith('world-'))continue;
    const d=days.get(r.day)??{date:r.day,marks:['none','none','none','none','none']};
    d.marks[+r.id.at(-1)]=r.answer==null?'wait':r.choice===r.answer?'hit':'miss';
    days.set(r.day,d);
  }
  const picks=rows.filter(r=>[1,2].includes(r.answer)).map(r=>({
    day:r.day,group:r.category,hit:r.choice===r.answer,side:r.choice===2,kind:r.id.startsWith('world-')?'daily':'extra'}));
  const hasFlash=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='flash_rounds'").get();
  const flash=hasFlash?db.prepare(`SELECT asset,ends,net,json_extract(body,'$.status') status FROM flash_rounds
    WHERE player=? AND ends>=? AND settled IS NOT NULL ORDER BY ends,id`).all(user,(day-29)*D-K):[];
  const instruments=new Map();
  for(const r of flash){
    const x=instruments.get(r.asset)??{symbol:r.asset,decided:0,hits:0,refunds:0,net:0};
    if(r.status==='REFUNDED')x.refunds++;
    else{x.decided++;if(r.status==='WON')x.hits++}
    x.net+=r.net;
    instruments.set(r.asset,x);
  }
  return {today:date(day),week:range(now).first,picks,days:[...days.values()].reverse(),
    instruments:[...instruments.values()],pending:rows.filter(r=>r.answer==null).length};
}
function group(rows){
  const hits=rows.filter(r=>r.hit).length;
  return {picks:rows.length,hits,yes:rows.filter(r=>r.side).length};
}
export function weeklyStats(data){
  const end=Date.parse(data.week);
  const span=k=>data.picks.filter(p=>Date.parse(p.day)>=end-k*7*D&&Date.parse(p.day)<end-(k-1)*7*D);
  const last=span(1);
  return {week:date(end/D-7),last:group(last),previous:group(span(2)),daily:group(last.filter(p=>p.kind==='daily')),
    extra:group(last.filter(p=>p.kind==='extra'))};
}
const aiSchema={type:'object',additionalProperties:false,required:['pattern','practice'],
  properties:{pattern:{type:'string'},practice:{type:'string'}}};
export async function coach(db,user,lang,now,request=false,ask=messages){
  guard(['ko','en','ja','vi'].includes(lang));
  const v=current(db).values;
  const report=performanceRows(db,user,now),stats=weeklyStats(report);
  const week=weekOf(today(now))-1;
  const old=db.prepare('SELECT body,at FROM weekly_coach WHERE player=? AND week=? AND lang=?').get(user,week,lang);
  const enabled=v.coach&&user.startsWith('privy:')&&Boolean(process.env.ANTHROPIC_API_KEY||ask!==messages);
  const base={report,stats,minimum:v.aiMin,enabled};
  if(old?.body)return {...base,analysis:JSON.parse(old.body)};
  if(!request)return base;
  guard(enabled,403);guard(stats.last.picks>=v.aiMin,409);
  // One reservation per player/week/locale, global daily budget. SQLite writes finish before network I/O.
  db.exec('BEGIN IMMEDIATE');
  try{
    const ok=db.prepare(`INSERT INTO weekly_coach(player,week,lang,at)
    SELECT ?,?,?,? WHERE (SELECT count(*) FROM coach_calls WHERE at>=?)<?
    ON CONFLICT(player,week,lang) DO UPDATE SET at=excluded.at
    WHERE weekly_coach.body IS NULL AND weekly_coach.at<?`).run(user,week,lang,now,today(now)*D-K,v.aiDailyCap,now-180000);
    guard(ok.changes,429);
    db.prepare('INSERT INTO coach_calls VALUES(?)').run(now);
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error}
  const prompt='Write a short weekly reflection on a prediction game in '+lang+
    '. Return two plain sentences, each under 130 characters. Describe one pattern supported by the aggregate counts and one concrete review habit. Never infer causes, personal traits or future success. No advice about money, trading, stakes or rewards. Do not use numbers, links or formatting. Use natural conversational language.';
  const {result}=await ask('coach',stats,prompt,aiSchema);
  const safe={};
  for(const k of ['pattern','practice']){
    const t=result?.[k];
    guard(typeof t==='string'&&t.trim()&&t.length<=160&&!/[<>\p{Cc}\d]|https?:|www\./iu.test(t),502);
    safe[k]=t.trim();
  }
  if(!current(db).values.coach)throw Object.assign(Error('disabled'),{code:403});
  guard(db.prepare('UPDATE weekly_coach SET body=? WHERE player=? AND week=? AND lang=? AND at=? AND body IS NULL')
    .run(JSON.stringify(safe),user,week,lang,now).changes,409);
  return {...base,analysis:safe};
}
