// Local integration drill. Requires a disposable local PostgreSQL cluster.
// No service credentials, no network providers, no external client requests.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer,connect as socket} from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {connect,ready} from './client.mjs';
import {readDisk,restore} from './import.mjs';
import {fixture} from './fixture.mjs';
import {session} from './session.mjs';

const url=new URL(process.env.COJAM_TEST_DATABASE_URL);
assert(!process.env.RENDER&&!url.password&&url.hostname==='localhost'&&url.searchParams.get('host')?.startsWith('/'));
const admin=await connect(url.href,'cojam-local-drill');
const name='cojam_drill_'+randomUUID().replaceAll('-','');
await admin.query('CREATE DATABASE '+name);
await admin.end();
url.pathname='/'+name;
const db=await connect(url.href,'cojam-drill');
const dir=fixture(),image=readDisk(dir);
const env={PATH:process.env.PATH,QA_LOCAL_DIR:dir,DATABASE_URL:url.href,COJAM_LOCAL:'1',
  QA_PROXY_KEY:randomUUID(),QA_SCHEDULE:'daily-v1'};
const running=new Set();
const loop='127.0.0.1';
async function port(){
  const s=createServer();s.listen(0,loop);await once(s,'listening');
  const n=s.address().port;s.close();await once(s,'close');return n;
}
async function until(fn){
  for(let i=0;i<250;i++){if(await fn())return;await sleep(60)}
  throw Error('drill_timeout');
}
const call=async(port,path)=>fetch('http://'+loop+':'+port+path,{signal:AbortSignal.timeout(3000)});
const up=port=>until(()=>call(port,'/healthz').then(r=>r.ok).catch(()=>false));
function start(role,port,build,extra={}){
  const child=spawn(process.execPath,role==='settlement'?['pg/worker.mjs']:['serve.mjs','../app/dist'],{
    cwd:fileURLToPath(new URL('../',import.meta.url)),stdio:'inherit',
    env:{...env,...extra,COJAM_ROLE:role,PORT:String(port),RENDER_GIT_COMMIT:build}});
  running.add(child);
  child.once('exit',()=>running.delete(child));
  return child;
}
async function terminate(child){
  if(!running.has(child))return;
  const exit=once(child,'exit');child.kill('SIGTERM');
  const [code]=await exit;assert.equal(code,0);
}
const scalar=async sql=>(await db.query({text:sql,rowMode:'array'})).rows[0]?.[0];
const leader=()=>scalar('SELECT build FROM cojam_meta.worker');
const journal=()=>db.query('SELECT player,id,amount,at,rowid FROM cojam_ledger.credits ORDER BY rowid').then(r=>r.rows);
let router;
try{
  const damaged=structuredClone(image);
  damaged.world.rounds.rows[0][1]='inconsistent';
  await assert.rejects(restore(db,damaged,{id:randomUUID()}),/input_mismatch/);
  assert.equal(await ready(db),false);
  assert.equal(await scalar("SELECT to_regclass('cojam_ledger.credits')"),null);
  const api1=await port(),api2=await port(),front=await port();
  let route=api1;
  // Emulate Render's private endpoint and route only NEW connections to the new instance.
  router=createServer(c=>{
    const target=socket(route,loop);
    c.on('error',()=>target.destroy());target.on('error',()=>c.destroy());
    c.pipe(target).pipe(c);
  });
  router.listen(0,loop);await once(router,'listening');
  const a=start('api',api1,'api-a');
  const bridge=start('gateway',front,'gateway',{QA_MIGRATE:'once',QA_API_TARGET:loop+':'+router.address().port});
  await up(api1);
  assert.equal(await scalar('SELECT count(*) FROM cojam_ledger.credits'),2);
  assert.equal(await scalar('SELECT count(*) FROM cojam_ledger.daily_market_settlement'),0);
  const first=start('settlement',0,'worker-a');
  await up(front);
  await until(async()=>await leader()==='worker-a');
  await until(async()=>await scalar('SELECT count(*) FROM cojam_ledger.daily_market_settlement')===5);
  const saved=await journal();
  assert.equal(saved.length,7);
  assert.equal(saved.filter(r=>r.id.startsWith('complete/')&&r.amount===75).length,2);
  assert.equal(saved.filter(r=>r.id.startsWith('hit/')&&r.amount===40).length,5);
  await assert.rejects(restore(db,image,{id:randomUUID()}),/already_imported/);
  const standby=session(url.href,'settlement');
  try{
    assert.equal(standby.claim(),false);
    assert.throws(()=>standby.ledger.prepare('SELECT 1').get(),/standby/);
  }finally{standby.close()}
  let edge=front;
  const newer=await port();
  const gateways=new Set();
  assert.equal((await call(front,'/_cojam/ready')).status,404);
  assert.equal((await call(front,'/healthz/settlement')).status,200);
  const paths=['/healthz','/qa/extra/status','/topics/history.json','/qa/release.json','/'];
  let hits=0,failed=0,done=false,seen=new Set();
  const continuous=(async()=>{
    do{
      try{
        const path=paths[hits%paths.length],res=await call(edge,path);
        gateways.add(res.headers.get('x-cojam-gateway-build'));
        assert.equal(res.status,200);
        const text=await res.text();
        if(path==='/qa/extra/status'){
          const row=JSON.parse(text).daily[0];
          assert.equal(row.submissions,10);assert.equal(row.rewardedHits,5);assert.equal(row.hitPoints,200);
          assert.equal(row.markets.length,5);assert(row.settled);
        }
        if(path==='/qa/release.json'){
          const info=JSON.parse(text);
          assert.equal(info.storage,'postgresql');assert(info.settlement.healthy);
          seen.add(info.engine);
        }
        if(path==='/')assert(text.includes('<html'));
      }catch{failed++}
      hits++;await sleep(12);
    }while(!done&&hits<1500);
  })();
  // Shift new connections after the replacement has passed its readiness check.
  start('gateway',newer,'gateway-b',{QA_API_TARGET:loop+':'+router.address().port,QA_LOCAL_DIR:'',DATABASE_URL:''});
  await up(newer);
  await until(()=>hits>=20);
  edge=newer;
  await until(()=>gateways.has('gateway-b'));
  await terminate(bridge);
  start('api',api2,'api-b');
  start('settlement',0,'worker-b');
  await up(api2);
  await until(()=>hits>=75);
  assert.equal(await leader(),'worker-a');
  route=api2;
  const flip=hits;
  await sleep(120);
  await terminate(a);
  const t=Date.now();
  await terminate(first);
  await until(async()=>await leader()==='worker-b');
  const handoff=Date.now()-t;
  await until(()=>hits>=flip+100);
  done=true;await continuous;
  assert.equal(failed,0);
  assert.deepEqual([...gateways],['gateway','gateway-b']);
  assert.deepEqual([...seen],['api-a','api-b']);
  assert.deepEqual(await journal(),saved);
  assert.equal(await scalar('SELECT count(*) FROM cojam_ledger.daily_market_settlement'),5);
  console.log(JSON.stringify({requests:hits,failed,gateways:gateways.size,engines:seen.size,handoffMs:handoff,
    submissions:10,completionPoints:150,rewardedHits:5,hitPoints:200,unchanged:true}));
}finally{
  await Promise.all([...running].map(terminate));
  router?.close();
  await db.end();
}
