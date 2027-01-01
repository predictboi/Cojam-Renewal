import {webChannel} from './web-channel.mjs';
import {sample,smoke} from './ops-alerts.mjs';
import {current} from './controls.mjs';
import {createPush} from './push.mjs';
import {checkPolicy} from './policy-check.mjs';
import {review} from './source-review.mjs';
// Isolated staging service. Credentials and signing keys never reach the client.
import {database,schedule} from './extra-engine.mjs';
import {reconcile} from './ledger.mjs';
import {launchDailyCheck} from './daily-check.mjs';
import {launchCheck,checkReport} from './live-check.mjs';
import {checkKeys} from './privy.mjs';
import {extraRequest} from './extra-api.mjs';
import {createFlash} from './flash.mjs';
import {protect} from './security.mjs';
import {mobileAssociations} from './mobile-associations.mjs';
import {landing} from './landing.mjs';
import {createServer} from 'node:http';
import {readFileSync,createReadStream,statSync,realpathSync} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
import {launchWorld,summary,snapshot,dayInfo,replayId} from './world.mjs';
import {startDaily} from './daily.mjs';
import {bridge} from './relay.mjs';
import {run,view} from './automation.mjs';
import {reason} from './quotes.mjs';
import {existsSync} from 'node:fs';
import {open,authorized,webMark,drain,local,workerHealth} from './pg/runtime.mjs';
import {supervise,markReady} from './pg/supervise.mjs';
const role=process.env.COJAM_ROLE;
if(process.env.RENDER_SERVICE_ID==='srv-dci586k0916s73ai7qjg'&&role!=='gateway')throw Error('gateway_required');
if(role==='gateway'){
  const {gateway,safeReason}=await import('./pg/gateway.mjs');
  try{
    await gateway();
    await new Promise(()=>{});
  }catch(error){
    console.error('COJAM_GATEWAY startup failed',safeReason(error));
    process.exit(1);
  }
}
if(role&&role!=='api')throw Error('invalid_server_role');
if(!role&&process.env.RENDER&&existsSync('/var/data/pg-cutover-v1'))throw Error('sqlite_fenced');
if(role==='api')await supervise(role);
const api=role==='api'?await open(role):null;
const pub=realpathSync(process.argv[2]||'dist');
const daily=process.env.QA_SCHEDULE==='daily-v1';
const associations=mobileAssociations(process.env);
const web=webChannel({
  root:pub,version:process.env.RENDER_GIT_COMMIT??'local',
  origin:daily?process.env.QA_WEB_ORIGIN:undefined,key:process.env.QA_WEB_VERIFY,
  floor:daily&&process.env.QA_WEB_ORIGIN?Number(readFileSync(new URL('./.engine-build',import.meta.url),'utf8')):0,
  watermark:api?webMark(api.db):'/var/data/web-release-v1.json'
});
import {checkLeagues} from './topics.mjs';
let store,visible,world,sportsQA,reviewQA;
const relay=!daily&&process.env.QA_RELAY_PUBLIC_KEY?bridge(process.env.QA_RELAY_PUBLIC_KEY,process.env.QA_RUN_ID):null;
let state={status:'starting',events:[]};
const fixture=!process.env.RENDER && process.env.QA_LOCAL_FIXTURE;
if(fixture)state=JSON.parse(readFileSync(fixture));
let push,extra,liveCheck,dailyCheck,flash,policyCheck;
// Only the archived verdicts of pre-market settlements can replace missing slot
// receipts in a report. This never writes inferred receipts into the journal.
function monitoredRounds(){
  return (world?.history()??[]).filter(r=>r.id.startsWith('world-')).map(r=>{
    const state=world.find(r.id);
    if(!state)return r;
    if(state.status!=='settled')return summary(state);
    return state.marketChecks?r:{...r,legacyOutcomes:state.outcomes};
  });
}
function activeRounds(){
  if(api)return api.active();
  if(fixture)return [snapshot(state)].filter(Boolean);
  const current=dayInfo(Date.now());
  const main=snapshot(world?.find(current.id));
  return [main,current.kind==='preview'?view(visible??state):null].filter(Boolean);
}
const mime={'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.json':'application/json','.ico':'image/x-icon','.webp':'image/webp'};
if(api){
  store=api.legacy;world=api.world;extra=api.db;visible=store.current();
  state=store.last()??state;
  flash=createFlash(extra);
  push=createPush(extra,activeRounds);
  liveCheck=()=>checkReport(api.pg.checks);
  dailyCheck=launchDailyCheck(world);
  if(!local&&!process.env.FLASH_HL_INFO_URL)flash.watchCharts();
}
let serverErrors=0;
const server=createServer({headersTimeout:15000,requestTimeout:30000,connectionsCheckingInterval:5000},async(req,res)=>{
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  protect(res);
  if(daily)res.once('finish',()=>{if(res.statusCode>=500)serverErrors++});
  const reply=(status,body='',type='text/plain')=>{res.writeHead(status,{'Content-Type':type});res.end(body);};
  if(api&&!authorized(req))return reply(403);
  if(api&&['/healthz','/healthz/settlement','/_cojam/ready'].includes(req.url)){
    res.setHeader('Cache-Control','no-store');
    if(!['GET','HEAD'].includes(req.method))return reply(405);
    try{
      if(req.url==='/healthz/settlement'){
        const ok=workerHealth(extra).healthy;
        return reply(ok?200:503,ok?'ready':'unavailable');
      }
      if(req.url==='/_cojam/ready'){
        const row=api.db.prepare('SELECT version,active FROM cojam_meta.cutover WHERE id=1').get();
        return row?.version===1&&row.active?reply(200,'COJAM active v1'):reply(503);
      }
      return reply(api.pg.ready()?200:503,'COJAM daily staging');
    }catch{return reply(503)}
  }
  if(relay && req.url==='/qa/model-result' && req.method==='POST'){
    if(!relay.job() || !req.headers['x-qa-signature'])return reply(403);
    const parts=[];let n=0;
    try{
      for await(const chunk of req){
        if((n+=chunk.length)>16384)return reply(413);
        parts.push(chunk);
      }
      return reply(relay.accept(Buffer.concat(parts),req.headers['x-qa-signature'])?204:403);
    }catch{return reply(400)}
  }
  if(relay && req.method==='GET' && req.url==='/qa/model-input')return reply(200,JSON.stringify(relay.job()),'application/json');
  if(policyCheck&&req.method==='GET'&&req.url==='/qa/daily/policy')return reply(200,JSON.stringify(policyCheck),'application/json');
  if(dailyCheck&&req.method==='GET'&&req.url==='/qa/daily/verification')return reply(200,JSON.stringify(dailyCheck()),'application/json');
  if(liveCheck&&req.method==='GET'&&req.url==='/qa/extra/verification')return reply(200,JSON.stringify(liveCheck()),'application/json');
  if(req.url==='/qa/extra'||req.url==='/qa/extra/status')return extraRequest(extra,activeRounds,req,reply,flash,push,monitoredRounds,world?.range)
    .catch(()=>res.headersSent?res.destroy():reply(503));
  if(!['GET','HEAD'].includes(req.method))return reply(405);
  if(req.url.startsWith('/.well-known/'))return associations.serve(req,reply);
  try{
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path==='/qa/release.json')return reply(200,JSON.stringify(api
      ?{...web.info(),storage:'postgresql',settlement:workerHealth(extra)}
      :web.info()),mime['.json']);
    if(path==='/healthz')return reply(daily&&(!store||!world)?503:200,'COJAM daily staging');
    if(fixture&&state.source==='MULTI'&&path.startsWith('/topics/round'))return reply(200,JSON.stringify(snapshot(state)),mime['.json']);
    if(world&&path.endsWith('.json')){
      const today=dayInfo(Date.now());
      const latest=world.find(today.id);
      const active=today.kind==='daily';
      const rows=()=>world.history().filter(row=>row.id.startsWith('world-'));
      const json=(x,status=200)=>reply(status,JSON.stringify(x),mime['.json']);
      const show=s=>snapshot(s)?json(snapshot(s)):json(summary(s),202);
      const audit=s=>s?.status==='settled'?json(s):json(summary(s),202);
      if(path==='/topics/round.json'||(active&&path==='/round.json'))return show(latest);
      if(path==='/topics/status.json'||(active&&path==='/status.json'))return json(summary(latest));
      if(path==='/topics/history.json')return json(rows());
      if(path==='/topics/sources.json')return json(reviewQA??{status:'checking'},reviewQA?200:202);
      if(path==='/topics/sports.json')return json(sportsQA??{status:Date.now()<Date.UTC(2026,11,20)?'checking':'expired'},sportsQA?200:202);
      if(path==='/topics/replay.json')return audit(world.find(replayId));
      const archive=path.match(/^\/topics\/(round|audit|status)\/((?:world|replay)-\d{4}-\d{2}-\d{2})\.json$/);
      if(archive){
        const record=world.find(archive[2]);
        if(!record)return json({status:'unknown'},404);
        return archive[1]==='audit'?audit(record):archive[1]==='status'?json(summary(record)):show(record);
      }
      if(active&&path==='/history.json')return json([...rows().filter(r=>r.id!=='world-2026-12-18'),...store.history()].slice(0,31));
      if(active&&path==='/audit.json'){
        const last=rows().find(row=>row.status==='settled'&&row.id!=='world-2026-12-18');
        if(last)return audit(world.find(last.id));
      }
    }
    if(daily&&store&&path==='/history.json')return reply(200,JSON.stringify(store.history()),mime['.json']);
    if(daily&&store&&path==='/audit.json'){
      const audit=store.audit();
      return reply(audit?200:202,JSON.stringify(audit??{status:state.status}),mime['.json']);
    }
    if(path==='/robots.txt')return reply(200,associations.robots(req));
    if(path==='/status.json')return reply(200,JSON.stringify({id:state.id,status:state.status,events:state.events,
      ...(daily?{mode:'daily-v1',zone:'Asia/Seoul',cutoff:'23:59',delivery:'direct',calls:state.calls,visibleId:visible?.id}:{} )}),mime['.json']);
    if(path==='/audit.json'&&state.status==='settled')return reply(200,JSON.stringify(state),mime['.json']);
    if(path==='/round.json'){
      const round=fixture&&state.source==='MULTI'?snapshot(state):view(visible??state);
      return reply(round?200:202,JSON.stringify(round??{status:state.status}),mime['.json']);
    }
    if(path.includes('..')||path.includes('\\')||path.includes('/.')||path.includes('\0'))return reply(404);
    if(path==='/launch'||path.startsWith('/launch/'))return landing(path,res,reply,mime);
    const staticPath=extname(path)?path:'/index.html';
    if(!mime[extname(staticPath)]||staticPath.startsWith('/.'))return reply(404);
    const released=web.file(staticPath.slice(1));
    const file=released??realpathSync(resolve(pub,'.'+staticPath));
    if((!released&&!file.startsWith(pub+sep))||!statSync(file).isFile())return reply(404);
    res.setHeader('X-Cojam-Web',web.info().web);
    res.setHeader('Content-Type',mime[extname(staticPath)]);
    if(staticPath.startsWith('/assets/')&&!staticPath.endsWith('.html'))res.setHeader('Cache-Control','public, max-age=86400');
    createReadStream(file).on('error',()=>res.destroy()).pipe(res);
  }catch{return reply(404);}
}).listen(Number(process.env.PORT||3000),local?'127.0.0.1':'0.0.0.0',()=>{
  console.log('COJAM QA ready');
  if(api)markReady('api',api.db);
  if(fixture)extra=database(process.env.QA_EXTRA_LOCAL||':memory:');
  if(daily){
    web.start();
    if((process.env.QA_OPS_OWNER_IDS??'').split(',').some(code=>/^COJ-[A-F0-9]{24}$/.test(code.trim())))
      console.log('COJAM_OPS owner configured');
    if(!api){
      store=startDaily(s=>{state=s;if(s.round)visible=s});
      visible??=store.current();
      extra=database('/var/data/extra-v1.sqlite');
      world=launchWorld(s=>reconcile(extra,()=>snapshot(s),Date.now(),s.id));
      const put=extra.prepare('INSERT OR IGNORE INTO pick_topics VALUES(?,?)');
      for(const row of world.history().filter(x=>/^world-/.test(x.id)).slice(0,31)){
        world.find(row.id)?.round?.markets?.forEach((m,i)=>put.run(row.id+'#'+i,m.category??'other'));
      }
      dailyCheck=launchDailyCheck(world);
    }
    policyCheck={status:'checking'};
    void checkPolicy().then(r=>{policyCheck=r}).catch(()=>{policyCheck={status:'failed'}});
    if(!api)schedule(extra,activeRounds,id=>id.startsWith('world-')?snapshot(world.find(id)):view(store.find(id)));
    if(!api)try{liveCheck=launchCheck('/var/data/qa-live-check-v1.sqlite')}catch{console.error('COJAM_LIVE_CHECK unavailable')}
    if(!local)void review().then(report=>{reviewQA=report}).catch(()=>{reviewQA={status:'unavailable'}});
    if(!local)void checkKeys().then(ok=>console.log('COJAM_PRIVY_KEYS',ok)).catch(()=>console.error('COJAM_PRIVY_KEYS unavailable'));
    if(Date.now()<Date.UTC(2026,11,20))void checkLeagues().then(report=>{
      sportsQA=report;
      console.log('COJAM_LEAGUE_CHECK',report.matches.map(x=>x.league).join(','));
    }).catch(()=>{sportsQA={status:'unavailable'}});
  }else if(!fixture)run(s=>{state=s},relay).catch(e=>{
    console.log('COJAM_AUTO setup '+reason(e));
    state={...state,status:'held'};
  });
  if(extra){
    flash??=createFlash(extra);
    if(daily&&!fixture&&!local){
      const scan=async()=>{
        try{
          const probe=await smoke(server.address().port).catch(()=>false);
          const worker=!api||workerHealth(extra).healthy;
          sample(extra,monitoredRounds(),Date.now(),{errors:serverErrors,probe,policy:policyCheck?.status!=='failed',worker});
          if(worker!==workerWasHealthy){
            if(worker)console.log('COJAM_WORKER recovered');
            else console.error('COJAM_WORKER heartbeat missing');
            workerWasHealthy=worker;
          }
          serverErrors=0;
          if(!probe)console.error('COJAM_SMOKE unavailable');
          else if(first)console.log('COJAM_SMOKE verified');
          first=false;
        }catch{console.error('COJAM_MONITOR retry')}
        finally{setTimeout(scan,30000).unref()}
      };
      let first=true,workerWasHealthy=true;
      void scan();
    }
    if(api)return;
    try{
      push=createPush(extra,activeRounds);
      if(daily&&!fixture)setInterval(()=>current(extra).values.push&&push.tick().catch(()=>console.error('COJAM_PUSH retry')),20000).unref();
    }catch{console.error('COJAM_PUSH unavailable')}
    if(daily&&!fixture&&!process.env.FLASH_HL_INFO_URL)flash.watchCharts();
    const sweep=()=>flash.sweep().catch(()=>console.error('COJAM_FLASH settlement retry'));
    sweep();
    setInterval(sweep,500).unref();
  }
});
if(api)drain(server,api.end);
