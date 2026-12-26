import {createServer,request} from 'node:http';
import {existsSync,statSync,writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {guard,drain,local} from './runtime.mjs';
import {connect,ready} from './client.mjs';
import {readDisk,restore} from './import.mjs';

export function safeReason(e){
  const code=String(e?.code??e?.message??'');
  return /^[A-Z0-9_]{4,28}$|^[a-z]+(_[a-z]+){1,4}$/.test(code)?code:'unavailable';
}

// Only a *failed rehearsal* on an unactivated database may retain the original
// writer. Never fall back after a marker was created or the database was activated.
export async function retainSource(dir,url){
  if(existsSync(join(dir,'pg-cutover-v1')))return false;
  const db=await connect(url,'cojam-migration-guard');
  try{return !await ready(db)&&!existsSync(join(dir,'pg-cutover-v1'))}
  finally{await db.end()}
}

const allowed=['accept','accept-language','authorization','content-length','content-type','host','origin',
  'sec-fetch-site','user-agent','x-cojam-extra','x-forwarded-for','if-none-match','if-modified-since'];
const hop=new Set(['connection','keep-alive','transfer-encoding','upgrade','proxy-authorization','trailer','te']);

// Fix the destination at boot. No redirects, user-supplied upstreams or replay of writes.
export function proxy(target,secret){
  if(!/^[a-z0-9-]+:\d{2,5}$/.test(target)&&!(local&&/^127\.0\.0\.1:\d+$/.test(target)))throw Error('invalid_target');
  const [hostname,port]=target.split(':');
  if(!secret||secret.length<32)throw Error('missing_gateway_key');
  return createServer({headersTimeout:15000,requestTimeout:30000},(req,res)=>{
    if(!req.url.startsWith('/')||req.url.startsWith('//')||req.url.startsWith('/_cojam/')){
      res.writeHead(404);return res.end();
    }
    const headers={'x-cojam-gateway':secret};
    for(const key of allowed)if(req.headers[key]!==undefined)headers[key]=req.headers[key];
    const fail=()=>{if(!res.headersSent)res.writeHead(503);res.end()};
    const upstream=request({hostname,port,method:req.method,path:req.url,headers,agent:false},response=>{
      for(const [key,value] of Object.entries(response.headers))if(!hop.has(key))res.setHeader(key,value);
      res.writeHead(response.statusCode);
      response.on('error',()=>res.destroy()).pipe(res);
    });
    upstream.on('error',fail).setTimeout(28000,()=>upstream.destroy());
    res.once('close',()=>{if(!res.writableFinished)upstream.destroy()});
    req.once('error',()=>upstream.destroy()).pipe(upstream);
  });
}

async function waitFor(test){
  for(let i=0;i<180;i++){
    if(await test())return;
    await sleep(500);
  }
  throw Error('readiness_timeout');
}

export async function cutover(dir,url,probe){
  const marker=join(dir,'pg-cutover-v1');
  if(!local&&statSync(dir).dev===statSync('/var').dev)throw Error('missing_mount');
  const db=await connect(url,'cojam-cutover');
  try{
    if(!await ready(db)){
      if(existsSync(marker))throw Error('source_already_fenced');
      const image=readDisk(dir);
      const prior=image.legacy.rounds;
      const last=prior.rows.at(-1);
      if(last&&!['settled','held'].includes(JSON.parse(last[prior.columns.indexOf('body')]).status))throw Error('unfinished_legacy');
      const id=randomUUID();
      try{await restore(db,image,{dryRun:true,id})}
      catch(error){error.rehearsalFailed=true;throw error}
      console.log('COJAM_IMPORT verified');
      // Fence BEFORE the activation commit. A crash here requires manual inspection.
      writeFileSync(marker,id,{flag:'wx',mode:0o600,flush:true});
      await restore(db,image,{id});
      console.log('COJAM_IMPORT committed');
    }
    const {rows}=await db.query('SELECT source,active FROM cojam_meta.cutover WHERE id=1');
    if(readFileSync(marker,'utf8')!==rows[0].source)throw Error('source_mismatch');
    await waitFor(probe);
    if(!rows[0].active)await db.query('UPDATE cojam_meta.cutover SET active=true WHERE id=1');
    await waitFor(async()=>!!(await db.query("SELECT 1 FROM cojam_meta.worker WHERE at>now()-interval '15 seconds'")).rowCount);
  }finally{await db.end()}
}

export async function gateway(){
  guard('gateway');
  const {QA_API_TARGET:target,QA_PROXY_KEY:secret,DATABASE_URL:url,QA_MIGRATE:mode,PORT}=process.env;
  const server=proxy(target,secret);
  const dir=local?process.env.QA_LOCAL_DIR:'/var/data';
  const probe=async()=>{
    try{
      const reply=await fetch('http://'+target+'/healthz',{redirect:'error',signal:AbortSignal.timeout(3000),headers:{'x-cojam-gateway':secret}});
      return reply.ok&&await reply.text()==='COJAM daily staging';
    }catch{return false}
  };
  if(mode==='once')await cutover(dir,url,probe);
  else{
    if(!existsSync(join(dir,'pg-cutover-v1')))throw Error('not_migrated');
    await waitFor(probe);
  }
  server.listen(Number(PORT||3000),local?'127.0.0.1':'0.0.0.0',()=>console.log('COJAM_GATEWAY ready'));
  drain(server,()=>process.exit(0));
}
