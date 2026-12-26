import {workerData} from 'node:worker_threads';
import {connect,schema,ready,leaderKey,writerKey} from './client.mjs';

const {port,signal,url,role}=workerData;
let db,current,tx=false,savepoint=false;
function send(message){
  port.postMessage(message);
  Atomics.store(signal,0,1);
  Atomics.notify(signal,0);
}
async function run({key,query,op}){
  if(op==='close'){await db.end();return true}
  if(op==='init'){
    db=await connect(url,'cojam-'+role);
    db.on('error',()=>process.exit(1));
    db.on('end',()=>{if(!closing)process.exit(1)});
    return true;
  }
  if(op==='ready')return ready(db);
  if(op==='claim'){
    if(role!=='settlement')throw Error();
    return (await db.query('SELECT pg_try_advisory_lock($1) ok',[leaderKey])).rows[0].ok;
  }
  if(key!==current){
    await db.query('SET search_path TO '+schema(key));
    current=key;
  }
  const {text}=query;
  if(savepoint&&text.startsWith('ROLLBACK TO ')&&text.includes('; RELEASE ')){
    await db.query('ROLLBACK');current=null;tx=false;savepoint=false;return {};
  }
  if(text==='BEGIN IMMEDIATE'||(!tx&&text.startsWith('SAVEPOINT '))){
    await db.query('BEGIN');
    tx=true;
    try{await db.query('SELECT pg_advisory_xact_lock($1)',[writerKey])}
    catch(error){await db.query('ROLLBACK');tx=false;throw error}
    if(text==='BEGIN IMMEDIATE')return {};
    savepoint=true;
  }
  const result=await db.query(query);
  if(savepoint&&text.startsWith('RELEASE ')){await db.query('COMMIT');tx=false;savepoint=false}
  if(text==='COMMIT'||text==='ROLLBACK'){tx=false;savepoint=false}
  if(text.startsWith('ROLLBACK'))current=null;
  return {rows:result.rows,changes:result.rowCount};
}
let closing=false;
port.on('message',async message=>{
  try{
    if(message.op==='close')closing=true;
    send({value:await run(message)});
  }catch(error){
    send({error:/^[A-Z0-9]{5}$/.test(error.code)?error.code:'failed',position:error.position});
  }
});
