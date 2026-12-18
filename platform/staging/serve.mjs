// One-way staging web view. Credentials and signing keys never reach the client.
import {createServer} from 'node:http';
import {readFileSync,createReadStream,statSync,realpathSync} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
import {startDaily} from './daily.mjs';
import {bridge} from './relay.mjs';
import {run,view} from './automation.mjs';
import {reason} from './quotes.mjs';
const pub=realpathSync(process.argv[2]||'dist');
const daily=process.env.QA_SCHEDULE==='daily-v1';
let store,visible;
const relay=!daily&&process.env.QA_RELAY_PUBLIC_KEY?bridge(process.env.QA_RELAY_PUBLIC_KEY,process.env.QA_RUN_ID):null;
let state={status:'starting',events:[]};
const fixture=!process.env.RENDER && process.env.QA_LOCAL_FIXTURE;
if(fixture)state=JSON.parse(readFileSync(fixture));
const mime={'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.json':'application/json','.ico':'image/x-icon','.webp':'image/webp'};
createServer(async(req,res)=>{
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  const reply=(status,body='',type='text/plain')=>{res.writeHead(status,{'Content-Type':type});res.end(body);};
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
  if(!['GET','HEAD'].includes(req.method))return reply(405);
  try{
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path==='/healthz')return reply(daily&&!store?503:200,'COJAM OKX staging');
    if(daily&&store&&path==='/history.json')return reply(200,JSON.stringify(store.history()),mime['.json']);
    if(daily&&store&&path==='/audit.json'){
      const audit=store.audit();
      return reply(audit?200:202,JSON.stringify(audit??{status:state.status}),mime['.json']);
    }
    if(path==='/robots.txt')return reply(200,'User-agent: *\nDisallow: /\n');
    if(path==='/status.json')return reply(200,JSON.stringify({id:state.id,status:state.status,events:state.events,
      ...(daily?{mode:'daily-v1',zone:'Asia/Seoul',cutoff:'23:59',delivery:'direct',calls:state.calls,visibleId:visible?.id}:{} )}),mime['.json']);
    if(path==='/audit.json'&&state.status==='settled')return reply(200,JSON.stringify(state),mime['.json']);
    if(path==='/round.json'){
      const round=view(visible??state);
      return reply(round?200:202,JSON.stringify(round??{status:state.status}),mime['.json']);
    }
    if(path.includes('..')||path.includes('\\')||path.includes('/.')||path.includes('\0'))return reply(404);
    const staticPath=extname(path)?path:'/index.html';
    if(!mime[extname(staticPath)]||staticPath.startsWith('/.'))return reply(404);
    const file=realpathSync(resolve(pub,'.'+staticPath));
    if(!file.startsWith(pub+sep)||!statSync(file).isFile())return reply(404);
    res.setHeader('Content-Type',mime[extname(file)]);
    if(staticPath.startsWith('/assets/'))res.setHeader('Cache-Control','public, max-age=86400');
    createReadStream(file).on('error',()=>res.destroy()).pipe(res);
  }catch{return reply(404);}
}).listen(Number(process.env.PORT||3000),'0.0.0.0',()=>{
  console.log('COJAM read-only QA ready');
  if(daily){
    store=startDaily(s=>{state=s;if(s.round)visible=s});
    visible??=store.current();
  }else if(!fixture)run(s=>{state=s},relay).catch(e=>{
    console.log('COJAM_AUTO setup '+reason(e));
    state={...state,status:'held'};
  });
});
