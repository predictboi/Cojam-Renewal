import {createServer} from 'node:http';
import {once} from 'node:events';
import {timingSafeEqual} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {session} from './session.mjs';
import {database} from '../extra-engine.mjs';
import {journal} from '../daily.mjs';
import {dayInfo,snapshot} from '../world.mjs';
import {view} from '../automation.mjs';

export const local=process.env.RENDER===undefined&&process.env.COJAM_LOCAL==='1';
export function guard(role){
  const e=process.env;
  if(e.COJAM_ROLE!==role||e.QA_SCHEDULE!=='daily-v1')throw Error('role_required');
  if(local)return;
  if(e.RENDER!=='true'||e.RENDER_GIT_BRANCH!=='staging')throw Error('staging_only');
  if(role==='gateway'&&e.RENDER_SERVICE_ID!=='srv-dci586k0916s73ai7qjg')throw Error('wrong_gateway');
  if(role!=='settlement'&&!/^[a-zA-Z0-9_+\/=\-]{32,128}$/.test(e.QA_PROXY_KEY??''))throw Error('missing_gateway_key');
  if(role!=='gateway'&&(!e.ANTHROPIC_API_KEY?.trim()||e.AI_MODEL!=='claude-opus-5-6'))throw Error('missing_model');
}
export function authorized(req){
  if(req.socket.remoteAddress==='127.0.0.1'&&!req.headers['x-forwarded-for'])return true;
  const secret=Buffer.from(process.env.QA_PROXY_KEY||''),given=Buffer.from(req.headers['x-cojam-gateway']||'');
  return secret.length>=32&&secret.length===given.length&&timingSafeEqual(secret,given);
}
export function webMark(db){
  return {
    read:()=>db.prepare('SELECT built,digest FROM cojam_meta.web WHERE id=1').get(),
    update:(built,digest)=>db.prepare(`INSERT INTO cojam_meta.web VALUES(1,?,?)
      ON CONFLICT(id) DO UPDATE SET built=excluded.built,digest=excluded.digest
      WHERE web.built<excluded.built OR web.digest=excluded.digest`).run(built,digest).changes===1
  };
}
export async function open(role){
  guard(role);
  const pg=session(process.env.DATABASE_URL,role);
  const end=()=>{pg.close();process.exit(0)};
  process.once('SIGTERM',end);
  // Only the first, still empty database can enter provisioning mode.
  // The old gateway continues serving SQLite until an explicit cutover.
  if(!pg.ready()){
    let waiting;
    if(role==='api'&&!local&&process.env.QA_BOOTSTRAP==='waiting'){
      waiting=createServer((req,res)=>{res.writeHead(503,{'Connection':'close'});res.end()});
      waiting.listen(Number(process.env.PORT||10000),'0.0.0.0');
      await once(waiting,'listening');
      console.log('COJAM_API awaiting verified import');
    }
    while(!pg.ready())await sleep(500);
    if(waiting){waiting.close();await once(waiting,'close')}
  }
  if(role==='settlement'){
    while(!pg.claim())await sleep(250);
    while(!pg.ledger.prepare('SELECT active FROM cojam_meta.cutover WHERE id=1').get().active)await sleep(250);
  }
  const db=database(pg.ledger),world=journal(pg.world),legacy=journal(pg.legacy);
  db.prepare('SELECT count(*) FROM credits').get();
  const prior=legacy.last();
  if(prior&&!['held','settled'].includes(prior.status))throw Error('unfinished_legacy');
  const active=()=>{
    const today=dayInfo(Date.now());
    return [snapshot(world.find(today.id)),today.kind==='preview'?view(legacy.current()):null].filter(Boolean);
  };
  process.off('SIGTERM',end);
  return {pg,db,world,legacy,active,end};
}
export function drain(server,done){
  process.once('SIGTERM',()=>{
    const kill=setTimeout(()=>process.exit(1),28000);
    kill.unref();
    server.close(()=>{clearTimeout(kill);done()});
  });
}

export function workerHealth(db){
  const row=db.prepare(`SELECT build,at>now()-interval '30 seconds' AS healthy
    FROM cojam_meta.worker WHERE id=1`).get();
  return row??{healthy:false};
}
