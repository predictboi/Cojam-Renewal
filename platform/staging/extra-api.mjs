import {ensureParticipation,participationAllowed,memberAction} from './ops-members.mjs';
import {participation} from './participation.mjs';
import {readAnalytics} from './ops-analytics-reader.mjs';
import {recordActive} from './ops-analytics.mjs';
import {readAlerts,acknowledge} from './ops-alerts.mjs';
import {current,permitted,defaults,update,dashboard,role,operatorCode} from './controls.mjs';
import {playRoom,coach} from './player-report.mjs';
import {allowedInput,allowedRequest} from './request-policy.mjs';
import {whiteHouseWindow} from './topics.mjs';
import {completeQuestion} from './editorial.mjs';
import {earnMetrics} from './earn-metrics.mjs';
import {earn,earnQuote} from './earn.mjs';
import {invitation,missions,referralSummary,recordParticipation} from './activity.mjs';
// A guest can never access a Privy ledger, even if a request supplies an address.
import {identify,authentication} from './privy.mjs';
import {statement,pointHistory,recordDaily,convert,totals} from './ledger.mjs';
import {createHash} from 'node:crypto';
import {atomic,dayKey,dailyKey,status} from './extra-engine.mjs';
import {D,H} from './topics.mjs';
const digest=x=>createHash('sha256').update(x).digest('hex');
const requireThat=(condition,code=400)=>{if(!condition)throw Object.assign(Error('extra_request'),{code})};
const vote=n=>n===1||n===2;
const pickReward=(n,v)=>n<=5?v.extraFirst:n<=10?v.extraNext:v.extraTail;
export const reward=n=>pickReward(n,defaults);
const userTag=(id,player)=>'COJAM '+digest(id+player).slice(0,5).toUpperCase();
const myVote=(db,user,id)=>db.prepare('SELECT choice FROM picks WHERE player=? AND id=?').get(user,id)?.choice;
function register(db,round,user,pairs,now){
  requireThat(round?.markets.length===5&&Date.parse(round.openedAt)<=now&&now<Date.parse(round.closesAt),409);
  const insert=db.prepare('INSERT OR IGNORE INTO picks VALUES(?,?,?,?,?,0)');
  atomic(db,()=>{
    const day=dayKey(now);
    let added=0;
    for(const [i,v] of pairs){
      requireThat(Number.isInteger(i)&&i>=0&&i<5&&vote(v));
      const id=dailyKey(round,i);
      if(round.id.startsWith('world-'))db.prepare('INSERT OR IGNORE INTO pick_topics VALUES(?,?)').run(id,round.markets[i]?.category??'other');
      added+=insert.run(user,id,v,now,day).changes;
      requireThat(myVote(db,user,id)===v,409);
    }
    if(added)ensureParticipation(db,user,now);
    recordDaily(db,round,user,day,now);
    if(round.id==='world-'+day)recordParticipation(db,user,day,now,added,true);
  });
}
function trend(db,id){
  const series=db.prepare(`SELECT CAST(at/300000 AS BIGINT)*300000 AS at,count(*) AS n,sum(choice=2) AS yes
    FROM picks WHERE id=? GROUP BY 1 ORDER BY 1`).all(id);
  let count=0,yes=0;
  for(const r of series){count+=r.n;yes+=r.yes;r.share=Math.round(100*yes/count)}
  return {count,yes,series:series.map(r=>[r.at,r.share])};
}
function thread(db,id,user){
  const comments=db.prepare(`SELECT c.*,p.choice,
    (SELECT count(*) FROM reactions WHERE n=c.n AND kind='like') AS likes,
    EXISTS(SELECT 1 FROM reactions WHERE n=c.n AND player=? AND kind='like') AS liked
    FROM comments c JOIN picks p ON p.id=c.id AND p.player=c.player
    WHERE c.id=? AND hidden=0 AND NOT EXISTS(SELECT 1 FROM reactions WHERE n=c.n AND player=? AND kind='report')
    ORDER BY c.n DESC LIMIT 40`).all(user,id,user);
  return comments.map(({player,...r})=>({...r,author:userTag(id,player),mine:user===player}));
}
function discuss(db,user,id,{action,text,n},now){
  requireThat(myVote(db,user,id),403);
  if(action==='comment'){
    requireThat(typeof text==='string');
    const body=text.normalize('NFKC').trim();
    requireThat(body.length>0&&body.length<=200&&!/[<>\p{Cc}\p{Cf}]|https?:|www\.|\w+\.\w{2,}\/|\S+@\S+/iu.test(body),422);
    const recent=db.prepare('SELECT at,body FROM comments WHERE player=? AND at>? ORDER BY at DESC LIMIT 50').all(user,now-H);
    requireThat(recent.length<current(db).values.commentLimit&&!recent.some(c=>c.at>now-5000||c.body===body),429);
    db.prepare('INSERT INTO comments(id,player,body,at) VALUES(?,?,?,?)').run(id,user,body,now);
    return;
  }
  requireThat(Number.isSafeInteger(n));
  const row=db.prepare('SELECT * FROM comments WHERE id=? AND n=? AND hidden=0').get(id,n);
  requireThat(row,404);
  if(action==='delete'){
    requireThat(row.player===user,403);
    db.prepare("UPDATE comments SET hidden=1,body='' WHERE n=?").run(n);return;
  }
  requireThat(row.player!==user,403);
  if(action==='unlike')db.prepare("DELETE FROM reactions WHERE n=? AND player=? AND kind='like'").run(n,user);
  else{
    requireThat(action==='like'||action==='report');
    db.prepare('INSERT OR IGNORE INTO reactions VALUES(?,?,?)').run(n,user,action);
    if(action==='report')db.prepare("UPDATE comments SET hidden=1 WHERE n=? AND (SELECT count(*) FROM reactions WHERE n=? AND kind='report')>=?").run(n,n,current(db).values.hideReports);
  }
}
function answer(db,user,id,side,now,expectedReward,v){
  requireThat(vote(side));
  atomic(db,()=>{
    const row=db.prepare('SELECT published,closes,answer FROM questions WHERE id=?').get(id);
    requireThat(row,404);
    const prior=myVote(db,user,id);
    if(prior){requireThat(prior===side,409);return}
    ensureParticipation(db,user,now);
    requireThat(row.published<=now&&now<row.closes&&row.answer===null,409);
    const n=db.prepare('SELECT count(*) AS n FROM picks WHERE player=? AND day=? AND reward>0').get(user,dayKey(now)).n;
    requireThat(n<v.extraLimit,409);
    requireThat((expectedReward??reward(n+1))===pickReward(n+1,v),409);
    db.prepare('INSERT INTO picks VALUES(?,?,?,?,?,?)').run(user,id,side,now,dayKey(now),pickReward(n+1,v));
    if(/^x\d+$/.test(id))recordParticipation(db,user,dayKey(now),now,1,false);
  });
}
function resultFields(raw){
  if(!raw)return {};
  const {value,detail}=JSON.parse(raw);
  return {value,winner:detail?.winner,goals:detail?.goals,homeScore:detail?.homeScore,awayScore:detail?.awayScore};
}
import {forecasts,readForecast} from './forecast.mjs';
export function interact(db,rounds,user,input,now=Date.now()){
  const {action,roundId,id}=input;
  const v=current(db).values;
  if(!permitted(action,v)){
    const saved=rounds.find(r=>r.id===roundId);
    if(action==='daily'&&saved&&Number.isInteger(input.slot)&&vote(input.side)
      &&myVote(db,user,dailyKey(saved,input.slot))===input.side)return statement(db,user,saved,now);
    // A completed demo account still uses join as a read to reopen its feed.
    requireThat(action==='join'&&saved?.markets.length===5&&saved.markets.every((_,i)=>myVote(db,user,dailyKey(saved,i))),403);
  }
  if(['friendRoom','friendCreate','friendJoin','friendLeave'].includes(action)){
    return action==='friendRoom'?playRoom(db,user,input,now):atomic(db,()=>playRoom(db,user,input,now));
  }
  const round=rounds.find(r=>r.id===roundId);
  if(action==='forecast'){
    requireThat(round?.markets?.length===5,409);
    return readForecast(db,round,user,now);
  }
  const day=dayKey(now);
  if(['missions','missionVisit','missionClaim'].includes(action))
    return action==='missions'?missions(db,user,input,now):atomic(db,()=>missions(db,user,input,now));
  if(['invite','inviteLookup','inviteRedeem'].includes(action))
    return atomic(db,()=>invitation(db,user,input,now));
  if(action==='daily'){
    requireThat(round,409);
    register(db,round,user,[[input.slot,input.side]],now);
    return statement(db,user,round,now);
  }
  if(action==='convert'){
    atomic(db,()=>convert(db,user,input.points,input.requestId,now,Date.parse(day+'T00:00:00+09:00')));
    return statement(db,user,round,now);
  }
  if(action==='balance')return {...statement(db,user,round,now),operator:!!role(user),dailyOpen:v.play&&v.daily&&participationAllowed(db,user,now),referral:referralSummary(db,user,now),
    enabled:!!db.prepare('SELECT enabled FROM notices WHERE player=?').get(user)?.enabled,
    newest:db.prepare('SELECT max(published) AS at FROM questions WHERE closes>?').get(now).at};
  if(action==='pointHistory')return pointHistory(db,user,input.before,input.page,input.start);
  if(action==='history'){
    return db.prepare(`SELECT q.id,q.market,q.answer,q.due,q.evidence,p.choice,p.reward,c.amount
      FROM picks p JOIN questions q ON q.id=p.id LEFT JOIN credits c ON c.id=p.id AND c.player=p.player
      WHERE p.player=? ORDER BY p.at DESC LIMIT 50`).all(user).map(({market,evidence,...row})=>{
        const {text,source}=JSON.parse(market);
        return {...row,text,source,...resultFields(evidence)};
      });
  }
  requireThat(round,409);
  if(action==='join'){
    requireThat(Array.isArray(input.answers)&&input.answers.length===5&&input.answers.every(vote));
    register(db,round,user,input.answers.map((v,i)=>[i,v]),now);
  }
  const daily=round.markets.map((_,i)=>dailyKey(round,i));
  requireThat(daily.every(key=>myVote(db,user,key)),403);
  if(action==='pick'){
    requireThat(now<Date.parse(round.closesAt)&&typeof id==='string',409);
    answer(db,user,id,input.side,now,input.expectedReward,v);
  }else if(action==='notice'){
    requireThat(typeof input.enabled==='boolean');
    db.prepare('INSERT OR REPLACE INTO notices VALUES(?,?)').run(user,+input.enabled);
  }else if(!['join','feed'].includes(action)){
    requireThat(typeof id==='string'&&(daily.includes(id)||/^x\d+$/.test(id)));
    atomic(db,()=>discuss(db,user,id,input,now));
  }
  const rows=db.prepare(`SELECT q.*,p.choice,p.reward,p.day,p.at AS picked,c.amount FROM questions q
    LEFT JOIN picks p ON p.id=q.id AND p.player=? LEFT JOIN credits c ON c.id=q.id AND c.player=?
    WHERE q.published<=? AND (q.closes>? OR (p.choice IS NOT NULL AND p.at>?))
    ORDER BY q.closes ASC`).all(user,user,now,now,now-7*D);
  const today=rows.filter(x=>x.day===day);
  const history=rows.filter(x=>x.choice);
  const decided=history.filter(x=>x.answer);
  const estimates=forecasts(db,round);
  const info=(id,ai)=>({id,...trend(db,id),opinion:ai?JSON.parse(ai):null,
    comments:id===input.thread?thread(db,id,user):undefined});
  return {...totals(db,user),now,next:(Math.floor(now/H)+1)*H,enabled:!!db.prepare('SELECT enabled FROM notices WHERE player=?').get(user)?.enabled,
    extraPolicy:{limit:v.extraLimit,tiers:[v.extraFirst,v.extraNext,v.extraTail],enabled:v.play&&v.extra&&participationAllowed(db,user,now)},
    stats:{today:today.length,total:history.length,decided:decided.length,hits:decided.filter(x=>x.amount).length,
      earned:today.reduce((sum,q)=>sum+(q.amount||0),0),nextReward:v.play&&v.extra&&today.length<v.extraLimit?pickReward(today.length+1,v):0},
    daily:daily.map((key,i)=>{
      const ai=estimates[i]?.ai;
      if(!ai)return info(key,db.prepare('SELECT body FROM opinions WHERE id=?').get(key)?.body);
      return {...info(key,null),opinion:{...ai,side:ai.yes>50?'yes':ai.yes<50?'no':'even'}};
    }),
    items:rows.map(q=>{
      const m=JSON.parse(q.market);
      const {category,text,source,symbol,key,coin,c,variant}=m;
      // Repair missing display fields in earlier eight-hour cards, without changing stored markets.
      if(symbol==='whitehouse' && m.until===m.t+8*H && m.at===m.until+H && !completeQuestion(m)){
        const defaults=whiteHouseWindow(m.t).text;
        for(const [lang,fields] of Object.entries(defaults)){
          text[lang]={...fields,...text[lang],settle:fields.settle};
        }
      }
      return {...info(q.id,q.choice?q.opinion:null),category,text,source,symbol,key,coin,c,variant,closes:q.closes,due:q.due,opened:q.published,
        choice:q.choice,picked:q.picked,reward:q.reward,answer:q.answer,amount:q.amount??0,day:q.day,
        ...resultFields(q.evidence)};
    })};
}
const limits=new Map();
export async function extraRequest(db,rounds,req,reply,flash,push,archive=()=>[],range){
  const json=(code,body)=>reply(code,JSON.stringify(body),'application/json');
  if(!db)return json(503,{error:'unavailable'});
  if(req.url==='/qa/extra/status'&&req.method==='GET')return json(200,{...(db.postgres?db.snapshot(()=>status(db)):status(db)),auth:authentication()});
  try{
    requireThat(req.method==='POST',405);
    requireThat(req.url==='/qa/extra',405);
    requireThat(allowedRequest(req.headers),403);
    const length=req.headers['content-length'];
    if(length!==undefined)requireThat(Number(length)<=4096,413);
    const parts=[];let len=0;
    for await(const chunk of req){len+=chunk.length;requireThat(len<=4096,413);parts.push(chunk)}
    const input=JSON.parse(Buffer.concat(parts).toString());
    // Older clients may still have the conversion form open.
    if(input?.action==='convert')return json(403,{error:'coming_soon'});
    requireThat(allowedInput(input));
    const minute=Math.floor(Date.now()/60000);
    if(limits.get('minute')!==minute){limits.clear();limits.set('minute',minute)}
    const addr=String(req.headers['x-forwarded-for']??req.socket.remoteAddress).split(',').at(-1);
    const hits=(limits.get(addr)??0)+1;
    limits.set(addr,hits);requireThat(hits<=300,429);
    if(input.action==='participation'){
      if(!range)return json(503,{error:'unavailable'});
      const user=req.headers.authorization===undefined&&input.token===undefined
        ?null:await identify(req.headers.authorization,input.token);
      return json(200,participation(db,range,user,input.lang));
    }
    const user=await identify(req.headers.authorization,input.token);
    if(input.action==='balance'){
      // An unavailable analytics table must not make a player's balance unavailable.
      try{recordActive(db,user)}catch{console.error('COJAM_ACTIVITY unavailable')}
    }
    if(input.action==='opsAnalytics')return json(200,await readAnalytics(db,user,Date.now(),input.scope));
    if(['opsMember','opsAppeals','opsRestrict','opsReview','mySupport','submitAppeal'].includes(input.action))
      return json(200,atomic(db,()=>memberAction(db,user,input)));
    if(input.action==='opsAck')return json(200,atomic(db,()=>acknowledge(db,user,input.id)));
    if(input.action==='opsAlerts')return json(200,readAlerts(db,user));
    if(input.action==='opsIdentity')return json(200,{code:operatorCode(user)});
    if(input.action==='operations'||input.action==='opsSave'){
      requireThat(role(user),403);
      if(input.action==='opsSave')atomic(db,()=>update(db,user,input,Date.now()));
      return json(200,dashboard(db,user,Date.now(),process.env,archive()));
    }
    if(['performance','weeklyCoach'].includes(input.action))
      return json(200,await coach(db,user,input.lang,Date.now(),input.action==='weeklyCoach'));
    if(input.action==='earnDeposit'){
      requireThat(current(db).values.earn,403);
    }
    if(['pushState','pushSave','pushRemove','pushLocale'].includes(input.action))
      return push?json(200,atomic(db,()=>push.request(user,input))):json(503,{error:'unavailable'});
    if(input.action==='earnRate')return json(200,{quote:await earnQuote()});
    if(input.action==='earnMetrics')return json(200,await earnMetrics());
    if(['assets','earnDeposit','earnRedeem','earnClaim','assetSend'].includes(input.action)){
      const apy=input.action==='earnDeposit'?await earnQuote():null;
      return json(200,atomic(db,()=>{
        if(input.action==='earnDeposit')requireThat(current(db).values.earn,403);
        return earn(db,user,input,Date.now(),apy);
      }));
    }
    if(flash&&['flash','flashStart','flashFlip','flashRanks'].includes(input.action)){
      if(input.action==='flashRanks')return json(200,flash.ranks(user,input.period));
      if(input.action==='flashStart')await flash.start(user,input);
      if(input.action==='flashFlip')await flash.flip(user,input.id);
      return json(200,flash.state(user,input.action==='flash'?input.selected:undefined,input.action==='flash'&&input.multi===true));
    }
    return json(200,interact(db,rounds(),user,input));
  }catch(e){return json(Number.isInteger(e.code)&&e.code>=400&&e.code<=599?e.code:400,{error:'rejected'})}
}
