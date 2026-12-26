import {journals} from './ops-flow.mjs';
// The service holds a single SQLite writer. A settings revision and its audit entry are the same insert.
import {createHash} from 'node:crypto';
import {appId} from './privy.mjs';
import {dailyReport} from './ledger.mjs';
import {roundRewards} from '../shared/src/rewardPolicy.ts';

const flag=(group,label,value=true)=>({group,label,value});
const num=(group,label,value,min,max,step=1)=>({group,label,value,min,max,step});
export const settings={
  play:flag('참여','새 예측 및 참여 허용'),
  daily:flag('참여','데일리 예측 접수'),
  extra:flag('참여','추가 예측 접수'),
  extraPublish:flag('참여','새 추가 문제 공개'),
  drafts:flag('참여','추가 문제 AI 생성'),
  extraLimit:num('참여','하루 추가 예측 상한',24,1,24),
  extraFirst:num('참여','추가 예측 1~5번 적중 P',15,1,50),
  extraNext:num('참여','추가 예측 6~10번 적중 P',10,1,50),
  extraTail:num('참여','추가 예측 11번 이후 적중 P',5,1,50),
  flash:flag('플래시','새 라운드 허용'),
  minStake:num('플래시','최소 참여 P',10,5,100,5),
  maxStake:num('플래시','최대 참여 P',100,5,500,5),
  maxConcurrentPerUser:num('플래시','동시에 참여할 종목 수',10,1,10),
  dailyStakeCapPerUser:num('플래시','일일 참여 한도 P (0은 제한 없음)',0,0,50000,5),
  changeFeeBps:num('플래시','방향 변경 수수료 (100bp = 1%)',1000,100,5000,100),
  friends:flag('커뮤니티','친구 챌린지 생성 및 참가'),
  invites:flag('커뮤니티','신규 추천 코드 등록'),
  comments:flag('커뮤니티','댓글 및 좋아요 등록'),
  commentLimit:num('커뮤니티','시간당 댓글 상한',20,1,50),
  hideReports:num('커뮤니티','자동 숨김 신고 수',3,1,20),
  claim:flag('보상과 알림','미션 보너스 수령'),
  earn:flag('보상과 알림','Superearn 신규 모의 예치'),
  push:flag('보상과 알림','푸시 알림 발송'),
  coach:flag('개인 리포트','AI 주간 분석 사용',false),
  aiDailyCap:num('개인 리포트','하루 전체 AI 요청 상한',50,1,2000),
  aiMin:num('개인 리포트','최소 확정 표본',5,3,30),
  warnPoints:num('운영 경보','순발행 주의 기준 P/일',1000000,100,1000000000,100),
  warnLate:num('운영 경보','관측 지연 주의 기준 (분)',120,5,2880,5)
};
export const defaults=Object.fromEntries(Object.entries(settings).map(([k,s])=>[k,s.value]));
const cache=new WeakMap();
export function migrateControls(db){
  if(!db.postgres)db.exec(`CREATE TABLE IF NOT EXISTS ops_versions(
    rev INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL, note TEXT NOT NULL, config TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS point_events ON credits(id,at);
    CREATE INDEX IF NOT EXISTS point_time ON credits(at);
    CREATE INDEX IF NOT EXISTS participation_time ON picks(at);
    CREATE INDEX IF NOT EXISTS daily_picks ON picks(day,player);
    CREATE TABLE IF NOT EXISTS pick_topics(id TEXT PRIMARY KEY,category TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS weekly_rooms(week INTEGER, player TEXT, room TEXT NOT NULL, slot INTEGER,
      PRIMARY KEY(week,player),UNIQUE(week,room,slot));
    CREATE TABLE IF NOT EXISTS weekly_coach(player TEXT,week INTEGER,lang TEXT,at INTEGER NOT NULL,body TEXT,PRIMARY KEY(player,week,lang));
    CREATE INDEX IF NOT EXISTS coach_requests ON weekly_coach(at);
    CREATE TABLE IF NOT EXISTS coach_calls(at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS coach_budget ON coach_calls(at);`);
  cache.set(db,db.prepare('SELECT rev,config FROM ops_versions ORDER BY rev DESC LIMIT 1'));
}
export function current(db){
  const row=cache.get(db)?.get();
  return {revision:row?.rev??0,values:row?{...defaults,...JSON.parse(row.config)}:{...defaults}};
}
export function guard(ok,code=400){
  if(!ok)throw Object.assign(Error('request declined'),{code});
}
const hash=v=>createHash('sha256').update(v).digest('hex');
// This is an account reference, never a credential. Only a verified Privy session
// can produce it. A client-supplied code is never accepted as authentication.
export function operatorCode(user){
  guard(/^privy:[0-9a-f]{64}$/.test(user),403);
  return 'COJ-'+hash('cojam-qa/ops/v1/'+user).slice(0,24).toUpperCase();
}
export function role(user,env=process.env){
  if(!/^privy:[0-9a-f]{64}$/.test(user))return null;
  for(const key of ['OWNER','VIEWER']){
    const ids=(env['QA_OPS_'+key+'_IDS']||'').split(',').map(v=>v.trim());
    if(ids.some(id=>id.toUpperCase()===operatorCode(user)||/^did:privy:[\w-]+$/.test(id)&&'privy:'+hash(appId+'|'+id)===user))return key.toLowerCase();
  }
  return null;
}
export function update(db,user,input,now,env=process.env){
  guard(role(user,env)==='owner',403);
  const {values,revision}=current(db);
  guard(revision===input.revision,409);
  const {changes,note}=input;
  guard(typeof note==='string'&&note.trim().length>=4&&note.length<=140&&!/[<>\p{Cc}]/u.test(note));
  guard(changes&&typeof changes==='object'&&!Array.isArray(changes));
  for(const [key,value] of Object.entries(changes)){
    guard(Object.hasOwn(settings,key));
    const spec=settings[key];
    guard(typeof spec.value==='boolean'?typeof value==='boolean':
      Number.isSafeInteger(value)&&value>=spec.min&&value<=spec.max&&(value-spec.min)%spec.step===0);
  }
  const v={...values,...changes};
  guard(v.minStake<=v.maxStake&&(!v.dailyStakeCapPerUser||v.dailyStakeCapPerUser>=v.maxStake));
  guard(v.extraFirst>=v.extraNext&&v.extraNext>=v.extraTail);
  guard(Object.keys(changes).some(k=>values[k]!==v[k]));
  db.prepare('INSERT INTO ops_versions VALUES(?,?,?,?,?)').run(revision+1,now,hash('audit/'+user).slice(0,10),note.trim(),JSON.stringify(v));
}
export function dashboard(db,user,now,env=process.env,rounds=[]){
  const access=role(user,env);
  guard(access,403);
  return {access,...operationalReport(db,now,env,rounds)};
}
export function operationalReport(db,now,env,rounds){
  const {revision,values}=current(db);
  const history=db.prepare('SELECT * FROM ops_versions ORDER BY rev DESC LIMIT 21').all();
  const audit=history.slice(0,20).map(({config,...row},i)=>{
    const old={...defaults,...JSON.parse(history[i+1]?.config||'{}')},v=JSON.parse(config);
    return {...row,diff:Object.entries(v).filter(([key,val])=>old[key]!==val).map(([key,val])=>({key,before:old[key],after:val}))};
  });
  const D=86400000,today=Math.floor((now+32400000)/D)*D-32400000;
  const journal=journals(db);
  const play=db.prepare('SELECT count(distinct player) users,count(*) picks FROM picks WHERE at>=? AND at<?');
  // Reuse the participation scan. Equal totals can hide a bonus paid to the wrong account.
  const activity=db.prepare(`SELECT count(*) participants,count(case when n=5 then 1 end) completed,
      count(case when n=5 and c.amount=? then 1 end) matchedCompletions
    FROM (SELECT player,count(*) n FROM picks WHERE day=? AND reward=0 AND id GLOB 'world-'||day||'#[0-4]'
      AND at<? GROUP BY player) p LEFT JOIN credits c ON c.player=p.player AND c.id=?`);
  const participation=date=>activity.get(roundRewards('world-'+date).completionPoints,date,
    Date.parse(date+'T23:59:00+09:00'),'complete/'+date);
  const daily=Array.from({length:7},(_,i)=>{
    const t=today-i*D;
    const date=new Date(t+32400000).toISOString().slice(0,10);
    const flow=journal(t,Math.min(t+D,now+1));
    return {date,...participation(date),...play.get(t,t+D),missions:flow.missions,
      issued:flow.incoming,spent:flow.outgoing,net:flow.ledgerNet,supply:flow.net,
      flashNet:flow.payouts+flow.refunds-flow.reserved,mismatch:flow.mismatch};
  });
  const unsettled=db.prepare(`SELECT count(*) waiting,count(case when due<? then 1 end) late FROM questions WHERE answer IS NULL`).get(now-values.warnLate*60000);
  const isDaily=id=>/^world-\d{4}-\d{2}-\d{2}$/.test(id);
  const archive=new Map(rounds.filter(r=>isDaily(r.id)).map(r=>[r.id,r.stage??r.status]));
  const ledgers=dailyReport(db,rounds).filter(r=>isDaily(r.round));
  const marketIssues=[],ledgerIssues=[];
  for(const r of ledgers){
    const date=r.round.slice(6);
    const {completed,matchedCompletions}=daily.find(day=>day.date===date)??participation(date);
    r.expectedCompletions=completed;
    r.matchedCompletions=matchedCompletions;
    if(completed!==matchedCompletions||completed!==r.completionCount||completed*r.policy.completionPoints!==r.completionPoints)
      ledgerIssues.push(date+' 완료 보너스 불일치');
    const finalized=r.settled!=null;
    if(finalized!==(r.markets.length===5))ledgerIssues.push(date+' 정산 상태와 확정 문제 수 불일치');
    else if(!finalized&&archive.get(r.round)==='settled')ledgerIssues.push(date+' 판정 완료 후 원장 반영 대기');
    let hits=0,points=0;
    for(const m of r.markets){
      hits+=m.rewardedHits;
      points+=m.hitPoints;
      if(m.eligibleHits!==m.matchedHits||m.matchedHits!==m.rewardedHits||m.rewardedHits*r.policy.hitPoints!==m.hitPoints)
        marketIssues.push(date+' 문제 '+(m.slot+1));
    }
    if(hits!==r.rewardedHits||points!==r.hitPoints)ledgerIssues.push(date+' 확정 전 적중 지급 내역 확인 필요');
  }
  const registered=db.prepare('SELECT 1 FROM daily_settlement WHERE round=?');
  for(const day of daily){
    if(day.mismatch)ledgerIssues.push(day.date+' 플래시 지급 원장 불일치');
    if(day.participants&&!registered.get('world-'+day.date))ledgerIssues.push(day.date+' 데일리 원장 등록 누락');
  }
  const blocked=[...archive].filter(([,status])=>status==='held').map(([id])=>id);
  const ai=db.prepare('SELECT (SELECT count(*) FROM coach_calls WHERE at>=?) used,count(body) generated FROM weekly_coach WHERE at>=?').get(today,today);
  return {settings,revision,values,audit,coachReady:Boolean(env.ANTHROPIC_API_KEY?.trim()),daily,unsettled,marketIssues,ledgerIssues,blocked,ledgers,ai,
    policy:roundRewards('world-'+daily[0].date),now};
}
export function permitted(action,v){
  const flag={daily:'daily',join:'daily',pick:'extra',comment:'comments',like:'comments',
    friendCreate:'friends',friendJoin:'friends',inviteRedeem:'invites',missionClaim:'claim',earnDeposit:'earn'}[action];
  return (!flag||v[flag])&&(v.play||!['daily','join','pick','flashStart'].includes(action));
}
