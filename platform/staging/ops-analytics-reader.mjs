import {DatabaseSync} from 'node:sqlite';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {guard,role} from './controls.mjs';
import {aggregate,analytics} from './ops-analytics.mjs';

const job='cojam-ops-analytics';
if(!isMainThread&&workerData?.job===job){
  const {file,now,scope}=workerData;
  const reader=new DatabaseSync(file,{readOnly:true,allowExtension:false});
  let report;
  try{
    // One WAL snapshot covers all days and both ledgers without holding the writer.
    reader.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA busy_timeout=2000; BEGIN');
    report=aggregate(reader,now,scope);
    reader.exec('COMMIT');
  }finally{reader.close()}
  parentPort.postMessage(report);
}

const pending=new WeakMap();
const unavailable=()=>Object.assign(Error('analytics unavailable'),{code:503});
function snapshot(file,now,scope){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{
      workerData:{job,file,now,scope},env:{},execArgv:[],
    });
    // Leave time to return a generic failure before the client's 12s deadline.
    const timeout=setTimeout(()=>{void worker.terminate();reject(unavailable())},10500);
    let report;
    worker.once('message',data=>{report=data});
    worker.once('error',()=>reject(unavailable()));
    worker.once('exit',code=>{
      clearTimeout(timeout);
      if(code===0&&report)resolve(report);
      else reject(unavailable());
    });
  });
}

export async function readAnalytics(db,user,now=Date.now(),scope='verified',env=process.env){
  // Check every caller before joining another operator's in-flight read.
  guard(role(user,env),403);
  guard(['all','verified','demo'].includes(scope));
  const file=db.location();
  if(!file)return analytics(db,user,now,scope,env);
  if(!pending.has(db))pending.set(db,new Map());
  const jobs=pending.get(db);
  const key=scope+'/'+Math.floor((now+32400000)/86400000);
  if(!jobs.has(key))jobs.set(key,snapshot(file,now,scope).finally(()=>jobs.delete(key)));
  return jobs.get(key);
}
