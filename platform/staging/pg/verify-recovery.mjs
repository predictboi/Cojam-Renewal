// Local-only recovery drill. COJAM_TEST_PG_BIN must point at PostgreSQL 17
// binaries. A throwaway cluster uses a private Unix socket and synthetic picks.
import assert from 'node:assert/strict';
import {execFileSync,spawn,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {connect} from './client.mjs';
import {fixture} from './fixture.mjs';
import {unavailable} from './supervise.mjs';
import {restore,readDisk} from './import.mjs';

assert(!process.env.RENDER&&process.env.COJAM_TEST_PG_BIN);
const bin=resolve(process.env.COJAM_TEST_PG_BIN);
const temp=mkdtempSync(join(tmpdir(),'cojam-pg-test-')),data=join(temp,'db'),dir=fixture();
const env={PATH:process.env.PATH,HOME:temp,TMPDIR:temp,LANG:'C'};
const run=(name,...args)=>execFileSync(join(bin,name),args,{env,stdio:'pipe',timeout:20000});
const url='postgresql://drill@localhost:55493/postgres?host='+encodeURIComponent(temp);
let active=false,db;
function start(){
  run('pg_ctl','-D',data,'-w','-l',join(temp,'server.log'),'-o',"-h '' -k "+temp+" -p 55493",'start');
  active=true;
}
function stop(){
  if(active)run('pg_ctl','-D',data,'-w','stop','-m','fast');
  active=false;
}
const running=new Set();
function service(role,port=0){
  const args=role==='api'?['serve.mjs','../app/dist']:['pg/worker.mjs'];
  const c=spawn(process.execPath,args,{cwd:new URL('../',import.meta.url),stdio:['ignore','pipe','pipe'],
    env:{...env,COJAM_ROLE:role,COJAM_LOCAL:'1',PORT:String(port),DATABASE_URL:url,
      QA_PROXY_KEY:randomUUID(),QA_SCHEDULE:'daily-v1',RENDER_GIT_COMMIT:randomUUID()}});
  c.down=0;c.up=0;
  c.stderr.on('data',s=>{if(String(s).includes('COJAM_DB unavailable'))c.down++});
  c.stdout.on('data',s=>{if(String(s).includes('COJAM_DB recovered'))c.up++});
  running.add(c);
  c.once('exit',code=>{
    running.delete(c);
    if(code!==0)console.error('Unexpected local service exit',role,code);
  });
  return c;
}
async function close(c){
  if(!running.has(c))return;
  const exit=once(c,'exit');
  c.kill('SIGTERM');
  assert.equal((await exit)[0],0);
}
async function wait(check,label){
  for(let i=0;i<250;i++){if(await check())return;await sleep(80)}
  throw Error('timeout_'+label);
}
const rows=async query=>(await db.query(query)).rows;
const journal=async()=>({
  picks:await rows('SELECT * FROM cojam_ledger.picks ORDER BY player,id'),
  payments:await rows('SELECT * FROM cojam_ledger.credits ORDER BY rowid'),
  slots:await rows('SELECT * FROM cojam_ledger.daily_market_settlement ORDER BY round,slot')
});
try{
  run('initdb','-D',data,'-U','drill','--no-locale','-E','UTF8','-A','trust');
  start();
  db=await connect(url,'prepare');
  await restore(db,readDisk(dir),{id:randomUUID()});
  await db.query('UPDATE cojam_meta.cutover SET active=true');
  // A temporarily read-only primary must not pass even API readiness.
  await db.query('ALTER DATABASE postgres SET default_transaction_read_only=on');
  const readonly=spawnSync(process.execPath,['--input-type=module','--eval',
    "import {session} from './pg/session.mjs';session(process.env.DATABASE_URL,'api').close()"],
    {cwd:new URL('../',import.meta.url),env:{...env,DATABASE_URL:url},timeout:10000});
  assert.equal(readonly.status,unavailable);
  await db.query('ALTER DATABASE postgres RESET default_transaction_read_only');
  await db.end();db=null;
  stop();
  const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;
  server.close();await once(server,'close');
  const health=()=>fetch('http://127.0.0.1:'+port+'/healthz',{signal:AbortSignal.timeout(1000)})
    .then(async r=>r.ok&&await r.text()==='COJAM daily staging').catch(()=>false);
  const api=service('api',port),worker=service('settlement'),cancel=service('settlement');
  await wait(()=>api.down&&worker.down&&cancel.down,'initial_failure');
  await close(cancel);
  assert(!await health());
  start();
  await wait(()=>api.up&&worker.up,'initial_recovery');
  await wait(health,'api_ready');
  db=await connect(url,'check');
  await wait(async()=>(await journal()).slots.length===5,'settlement');
  const before=await journal();
  assert.equal(before.picks.length,10);
  assert.equal(before.payments.length,7);
  assert.equal(before.payments.reduce((n,r)=>n+r.amount,0),350);
  const leader=async()=>(await rows('SELECT instance FROM cojam_meta.worker'))[0].instance;
  const holder=await leader();
  const standby=service('settlement');
  await wait(async()=>(await rows("SELECT pid FROM pg_stat_activity WHERE application_name='cojam-settlement'")).length===2,'standby');
  assert.equal(await leader(),holder);
  db.on('error',()=>{});
  await db.query("BEGIN; INSERT INTO cojam_ledger.credits(player,id,amount,at) VALUES('player1','hit/unfinished#0',40,123)");
  assert.equal((await journal()).payments.length,8);
  stop();
  await db.end();db=null;
  await wait(()=>api.down===2&&worker.down===2&&standby.down===1,'db_down');
  assert(!await health());
  const now=Date.now();
  start();
  await wait(()=>api.up===2&&worker.up+standby.up===2,'automatic_recovery');
  await wait(health,'api_back');
  const elapsed=Date.now()-now;
  db=await connect(url,'post-recovery');
  assert.notEqual(await leader(),holder);
  await wait(async()=>(await rows("SELECT pid FROM pg_stat_activity WHERE application_name='cojam-settlement'")).length===2,'standby_back');
  const locks=await rows("SELECT pid FROM pg_locks WHERE locktype='advisory' AND granted AND objid=673920471");
  assert.equal(locks.length,1);
  assert.deepEqual(await journal(),before);
  const history=await rows("SELECT fingerprint FROM cojam_ledger.ops_incidents WHERE fingerprint LIKE 'database/%' AND closed IS NOT NULL");
  for(const role of ['api','settlement'])assert.equal(history.filter(r=>r.fingerprint==='database/'+role).length,2);
  assert.equal(running.size,3);
  console.log(JSON.stringify({readonlyRejected:true,startupRecovered:true,shutdownDuringRetry:true,recoveryMs:elapsed,
    leaders:locks.length,recoveredIncidents:history.length,receipts:5,credits:7,points:350,unchanged:true}));
}finally{
  await Promise.all([...running].map(close));
  await db?.end();
  stop();
  rmSync(temp,{recursive:true});rmSync(dir,{recursive:true});
}
