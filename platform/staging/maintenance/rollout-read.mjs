// One isolated, diskless, read-only Render rollout trial. No database or signing credentials.
import {randomUUID,createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {proxy} from '../pg/gateway.mjs';
import {drain,local} from '../pg/runtime.mjs';
const e=process.env;
const {QA_PROXY_KEY:key,QA_API_TARGET:target,QA_CHECK_DIGEST:digest}=e;
delete e.QA_PROXY_KEY;
const until=Date.parse(e.QA_CHECK_EXPIRES);
if(!local&&(e.RENDER!=='true'||e.RENDER_GIT_BRANCH!=='staging'||!e.RENDER_SERVICE_NAME?.startsWith('cojam-rollout-check')
  ||existsSync('/var/data/pg-cutover-v1')||e.DATABASE_URL||e.ANTHROPIC_API_KEY||e.COJAM_ROLE))throw Error('invalid_check_environment');
if(!/^[a-f0-9]{64}$/.test(digest)||!(Date.now()<until))throw Error('expired_check');
const server=proxy(target,key);
const [forward]=server.listeners('request');
server.off('request',forward);
const generation=randomUUID();
const allowed=new Set(['/','/healthz/settlement','/qa/release.json','/qa/extra/status','/topics/status.json']);
server.on('request',(req,res)=>{
  const live=req.url==='/healthz'&&(req.method==='GET'||req.method==='HEAD');
  const permitted=req.method==='GET'&&allowed.has(req.url)&&
    createHash('sha256').update(req.headers['x-cojam-check']||'').digest('hex')===digest;
  if(Date.now()>=until||(!live&&!permitted)||req.headers['transfer-encoding']||Number(req.headers['content-length']||0)!==0){
    res.writeHead(404,{'Cache-Control':'no-store'});return res.end();
  }
  // Never pass through a browser session, an authorization header, or the check key.
  req.headers={};
  res.setHeader('X-Cojam-Check-Instance',generation);
  forward(req,res);
});
for(let i=0;;i++){
  if(i===50)throw Error('api_not_ready');
  try{
    const r=await fetch('http://'+target+'/_cojam/ready',{headers:{'x-cojam-gateway':key},redirect:'error',signal:AbortSignal.timeout(3000)});
    if(r.ok&&await r.text()==='COJAM active v1')break;
  }catch{}
  await sleep(600);
}
server.listen(Number(e.PORT||10000),local?'127.0.0.1':'0.0.0.0',()=>console.log('ROLLOUT_READ_ONLY ready'));
drain(server,()=>process.exit(0));
