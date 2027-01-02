import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {open,local} from './runtime.mjs';
import {supervise,markReady} from './supervise.mjs';
import {launchWorld,snapshot} from '../world.mjs';
import {view} from '../automation.mjs';
import {refresh} from '../forecast.mjs';
import {schedule} from '../extra-engine.mjs';
import {auditRewards} from '../reward-audit.mjs';
import {reconcile} from '../ledger.mjs';
import {createFlash} from '../flash.mjs';
import {createPush} from '../push.mjs';
import {current} from '../controls.mjs';
import {launchCheck} from '../live-check.mjs';

async function run(){
  const {pg,world,legacy,db,active,end}=await open('settlement');
  const instance=randomUUID(),build=process.env.RENDER_GIT_COMMIT??'local';
  const beat=db.prepare(`INSERT INTO cojam_meta.worker VALUES(1,?,?,clock_timestamp())
    ON CONFLICT(id) DO UPDATE SET instance=excluded.instance,build=excluded.build,at=excluded.at`);
  const pulse=()=>beat.run(instance,build);
  const lookup=id=>id.startsWith('world-')?snapshot(world.find(id)):view(legacy.find(id));
  const put=db.prepare('INSERT OR IGNORE INTO pick_topics VALUES(?,?)');
  for(const row of world.history().filter(x=>/^world-/.test(x.id))){
    world.find(row.id)?.round?.markets?.forEach((m,i)=>put.run(row.id+'#'+i,m.category??'other'));
  }
  // A lost session kills this process. Never reconnect behind a stale leadership decision.
  const inflight=new Set();
  const jobs={stopping:false,track(promise){
    inflight.add(promise);
    const clear=()=>inflight.delete(promise);
    promise.then(clear,clear);
    return promise;
  }};
  process.once('SIGTERM',()=>{
    jobs.stopping=true;
    setTimeout(end,35000).unref();
    void Promise.allSettled([...inflight]).then(end);
  });
  pulse();
  markReady('settlement',db);
  setInterval(pulse,3000);
  console.log('COJAM_SETTLEMENT leader');
  if(local){
    const tick=()=>reconcile(db,lookup,Date.now());
    tick();setInterval(tick,300);
    return;
  }
  const audit=()=>{
    if(jobs.stopping)return;
    try{
      const rows=auditRewards(db,world,lookup);
      const flagged=rows.some(r=>r.missing||r.wrong||r.duplicates||r.unexpected);
      console[flagged?'error':'log']('COJAM_REWARD_CHECK',flagged?'review':'ok',JSON.stringify(rows));
    }catch{console.error('COJAM_REWARD_CHECK unavailable')}
  };
  audit();
  // One isolated fixture after leadership transfer, with no signing credentials.
  const {PATH,RENDER,RENDER_GIT_BRANCH,COJAM_ROLE,DATABASE_URL}=process.env;
  execFile(process.execPath,['--import','tsx','scripts/staging-activity.mjs'],{
    cwd:fileURLToPath(new URL('../../api/',import.meta.url)),timeout:30000,
    env:{PATH,RENDER,RENDER_GIT_BRANCH,COJAM_ROLE,DATABASE_URL}
  },(err,out)=>{
    if(err)console.error('COJAM_ACTIVITY check failed',err.code);
    else console.log(out.trim());
  });
  setInterval(audit,15*60000);
  const flash=createFlash(db);
  const push=createPush(db,active);
  if(!process.env.FLASH_HL_INFO_URL)flash.watchCharts();
  const sweep=()=>!jobs.stopping&&jobs.track(flash.sweep().catch(()=>console.error('COJAM_FLASH settlement retry')));
  sweep();setInterval(sweep,500);
  setInterval(()=>!jobs.stopping&&current(db).values.push&&jobs.track(push.tick().catch(()=>console.error('COJAM_PUSH retry'))),20000);
  launchWorld(s=>{
    reconcile(db,()=>snapshot(s),Date.now(),s.id);
    if(s.order?.length===5)audit();
  },world,jobs);
  schedule(db,active,lookup,jobs);
  let refreshing=false;
  const allowed=()=>!jobs.stopping&&current(db).values.drafts;
  const update=async()=>{
    if(refreshing||jobs.stopping)return;
    refreshing=true;
    try{await refresh(db,active().find(r=>r.id.startsWith('world-')),{allowed})}
    catch{console.warn('COJAM_FORECAST unavailable')}
    finally{refreshing=false}
  };
  const tick=()=>{if(!jobs.stopping)jobs.track(update())};
  tick();setInterval(tick,60000);
  launchCheck(pg.checks);
}
await supervise('settlement');
run().catch(()=>{console.error('COJAM_SETTLEMENT startup failed');process.exit(1)});
