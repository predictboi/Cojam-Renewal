// Incident history lives on the same disk as the journal. No account, URL or raw exception is stored.
import {createHash} from 'node:crypto';
import {guard,role,operationalReport} from './controls.mjs';

export function migrateAlerts(db){
  db.exec(`CREATE TABLE IF NOT EXISTS ops_heartbeat(id INTEGER PRIMARY KEY CHECK(id=1),at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ops_incidents(
      id INTEGER PRIMARY KEY AUTOINCREMENT, fingerprint TEXT NOT NULL, level TEXT NOT NULL,
      title TEXT NOT NULL, opened INTEGER NOT NULL, seen INTEGER NOT NULL, closed INTEGER, ack INTEGER, actor TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS ops_one_incident ON ops_incidents(fingerprint) WHERE closed IS NULL;
    CREATE INDEX IF NOT EXISTS ops_incidents_closed ON ops_incidents(closed DESC);`);
}
export function readAlerts(db,user,now=Date.now(),env=process.env){
  guard(role(user,env),403);
  const fields='id,level,title,opened,seen,closed,ack,actor';
  const open=db.prepare('SELECT '+fields+' FROM ops_incidents WHERE closed IS NULL ORDER BY ack IS NOT NULL,level,opened DESC').all();
  const recent=db.prepare('SELECT '+fields+' FROM ops_incidents WHERE closed IS NOT NULL ORDER BY closed DESC,id DESC LIMIT 30').all();
  return {now,checked:db.prepare('SELECT at FROM ops_heartbeat WHERE id=1').get()?.at??null,open,recent};
}
export function acknowledge(db,user,id,now=Date.now(),env=process.env){
  guard(role(user,env)==='owner',403);
  guard(Number.isSafeInteger(id)&&id>0);
  const actor=createHash('sha256').update('audit/'+user).digest('hex').slice(0,10);
  const result=db.prepare('UPDATE ops_incidents SET ack=?,actor=? WHERE id=? AND closed IS NULL AND ack IS NULL').run(now,actor,id);
  guard(result.changes===1,409);
  return readAlerts(db,user,now,env);
}

export function sample(db,rounds,now,{errors=0,probe=true,policy=true,worker=true}={}){
  const r=operationalReport(db,now,process.env,rounds);
  const items=new Map();
  const add=(key,title,level='critical')=>items.set(key,{title,level});
  for(const row of db.prepare('SELECT source,count(*) n FROM settlement_issues GROUP BY source').all()){
    add('settlement/'+row.source,(row.source==='daily'?'데일리':'추가 예측')+' 정산 재검증 필요 '+row.n+'건');
  }
  for(const s of r.ledgerIssues)add('ledger/'+s,s);
  for(const s of r.marketIssues)add('market/'+s,s+' 적중 지급 불일치');
  for(const id of r.blocked)add('held/'+id,id.slice(6)+' 데일리 정산 보류');
  for(const row of rounds){
    if(!/^world-\d{4}-\d\d-\d\d$/.test(row.id))continue;
    row.topics?.forEach((m,i)=>{
      const label=row.id.slice(6)+' 문제 '+(i+1);
      if(m.status==='held')add('held/'+label,label+' 판정 보류');
      else if(!m.observed&&m.status!=='confirmed'&&Date.parse(m.expected)<now-r.values.warnLate*60000)
        add('delay/'+label,label+' 관측 지연','warning');
    });
  }
  if(r.unsettled.late)add('late','추가 예측 관측 지연 '+r.unsettled.late+'건','warning');
  const today=r.daily[0];
  if(today.supply>=r.values.warnPoints)add('supply/'+today.date,'오늘 순발행 '+today.supply.toLocaleString('ko-KR')+'P · 주의 기준 도달','warning');
  if(r.ai.used>=r.values.aiDailyCap)add('budget/'+today.date,'AI 리포트 일일 요청 한도 도달','warning');
  if(errors)add('http','최근 점검 구간 서버 오류(5xx) '+errors+'건');
  if(!worker)add('worker','정산 서버가 30초 이상 응답하지 않았어요');
  if(!probe)add('probe','내부 접속 점검 실패 · 서비스 상태와 앱 파일 확인 필요');
  if(!policy)add('policy','지급 정책 자동 검증 실패');
  const previous=db.prepare('SELECT at FROM ops_heartbeat WHERE id=1').get()?.at;
  db.exec('SAVEPOINT incident_scan');
  try{
    const put=db.prepare(`INSERT INTO ops_incidents(fingerprint,level,title,opened,seen) VALUES(?,?,?,?,?)
      ON CONFLICT(fingerprint) WHERE closed IS NULL DO UPDATE SET title=excluded.title,seen=excluded.seen`);
    for(const [key,{level,title}] of items)put.run(key,level,title,now,now);
    const close=db.prepare('UPDATE ops_incidents SET closed=? WHERE id=?');
    for(const row of db.prepare('SELECT id,fingerprint FROM ops_incidents WHERE closed IS NULL').all()){
      if(!items.has(row.fingerprint))close.run(now,row.id);
    }
    // A local heartbeat gap is evidence of interrupted monitoring, not proof of an external outage.
    if(previous!=null&&now-previous>75000){
      db.prepare(`INSERT INTO ops_incidents(fingerprint,level,title,opened,seen,closed)
        VALUES('gap','warning',?,?,?,?)`).run('서버 점검 공백 '+Math.round((now-previous)/1000)+'초 후 재개',previous,now,now);
    }
    db.prepare('INSERT OR REPLACE INTO ops_heartbeat VALUES(1,?)').run(now);
    db.prepare('DELETE FROM ops_incidents WHERE closed<?').run(now-90*86400000);
    db.exec('RELEASE incident_scan');
  }catch(e){db.exec('ROLLBACK TO incident_scan; RELEASE incident_scan');throw e}
}

export async function smoke(port){
  const read=async path=>{
    const res=await fetch('http://127.0.0.1:'+port+path,{signal:AbortSignal.timeout(4000),redirect:'error'});
    if(!res.ok)throw Error('unavailable');
    return res.text();
  };
  const [health,index,status]=await Promise.all(['/healthz','/operations','/topics/status.json'].map(read));
  const js=index.match(/src="(\/assets\/[\w.-]+\.js)"/)?.[1];
  if(health!=='COJAM daily staging'||!js||!JSON.parse(status).status)throw Error('service not ready');
  const asset=await fetch('http://127.0.0.1:'+port+js,{method:'HEAD',signal:AbortSignal.timeout(4000),redirect:'error'});
  return asset.ok&&asset.headers.get('content-type')?.includes('javascript')===true;
}
