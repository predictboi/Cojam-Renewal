import {fork} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';

export const unavailable=75;
export const backoff=attempt=>Math.round(500*2**Math.min(4,attempt)*(0.75+Math.random()*0.5));

// The supervisor owns no session. Wait for the old process to exit before
// starting a clean instance. Never replay a statement or reuse a leader flag.
export async function supervise(role){
  if(process.send&&process.env.COJAM_DB_CHILD===role){
    process.once('disconnect',()=>process.exit(1));
    return;
  }
  let child,attempt=0,since=0;
  const stop=new AbortController();
  const shutdown=()=>{
    if(stop.signal.aborted)return;
    stop.abort();
    child?.kill('SIGTERM');
  };
  process.on('SIGTERM',shutdown);
  process.on('SIGINT',shutdown);
  while(!stop.signal.aborted){
    child=fork(process.argv[1],process.argv.slice(2),{
      env:{...process.env,COJAM_DB_CHILD:role,COJAM_DB_OUTAGE_SINCE:String(since)}
    });
    child.once('message',message=>{
      if(message!=='ready')return;
      if(since)console.log('COJAM_DB recovered',role,Date.now()-since,'ms');
      since=0;attempt=0;
    });
    const [code]=await once(child,'exit');
    child=null;
    if(stop.signal.aborted)break;
    if(code!==unavailable)process.exit(code??1);
    if(!since){
      since=Date.now();
      console.error('COJAM_DB unavailable',role);
    }else if(attempt%8===0)console.error('COJAM_DB retry',role,attempt);
    await sleep(backoff(attempt++),null,{signal:stop.signal}).catch(e=>{
      if(!stop.signal.aborted)throw e;
    });
  }
  process.exit(0);
}

// The database cannot record the initial failure. Capture the gap when a
// writable session is ready, after a settlement worker has reacquired its lock.
export function markReady(role,db){
  if(process.env.COJAM_DB_CHILD!==role||!process.send)return;
  const opened=Number(process.env.COJAM_DB_OUTAGE_SINCE),now=Date.now();
  if(Number.isSafeInteger(opened)&&opened>0){
    const name=role==='api'?'API':'정산 서버',key='database/'+role;
    const title=name+' DB 연결 복구 · '+Math.max(1,Math.ceil((now-opened)/1000))+'초 소요';
    try{
      db.prepare(`INSERT INTO ops_incidents(fingerprint,level,title,opened,seen,closed)
        SELECT ?,'critical',?,?,?,?
        WHERE NOT EXISTS (SELECT 1 FROM ops_incidents WHERE fingerprint=? AND opened=?)`)
        .run(key,title,opened,now,now,key,opened);
    }catch{console.error('COJAM_DB incident_record_failed',role)}
  }
  process.send('ready');
}
