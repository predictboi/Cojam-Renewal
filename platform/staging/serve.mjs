import {diagnose} from './quotes.mjs';
if(process.env.RENDER==='true') void diagnose();
// Read-only test server. Neither app secrets nor an RPC proxy are used.
import {createServer} from 'node:http';
import {readFileSync,createReadStream,statSync,realpathSync} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
const pub=realpathSync(process.argv[2]||'dist');
const data=process.env.QA_SNAPSHOT;
const round=()=>JSON.parse(data||readFileSync(new URL('./round.json',import.meta.url),'utf8'));
const q=round(), end=Date.parse(q.resolvesAt);
if(!q.stagingOnly||q.markets.map(m=>m.symbol).join()!=='BTC,ETH,SOL,XRP,DOGE'||end!==Date.parse('2026-12-18T03:18:00Z'))throw Error('Wrong round');
let settled=null, next=0;
async function refresh(){
  if((!data&&process.env.QA_PRICE_FEED!=="1")||settled||Date.now()<end+5000||Date.now()<next)return;
  next=Date.now()+60000;
  try{
    const json=async url=>{
      const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(5000),headers:{'User-Agent':'COJAM-staging/1.0 (public price verification)'}});
      if (!r.ok) throw Error('no price');
      return r.json();
    };
    const t=end-60000;
    const prices=await Promise.all(q.markets.map(async m=>{
      if(m.price>0&&Number.isFinite(m.price))return m.price;
      const [p,s]=await Promise.all([
        json('https://data-api.binance.vision/api/v3/klines?symbol='+m.symbol+'USDT&interval=1m&startTime='+t+'&endTime='+(end-1)+'&limit=1'),
        json('https://www.okx.com/api/v5/market/history-candles?instId='+m.symbol+'-USDT&bar=1m&after='+end+'&limit=1')]);
      const a=Number(p[0][4]), b=Number(s.data[0][4]);
      if(!(p[0][0]===t&&p[0][6]===end-1&&p[0][8]>0&&Number(s.data[0][0])===t&&s.data[0][8]==='1'&&Number.isFinite(a)&&a>0&&b>0&&Math.abs(a-b)/a<=.005))throw Error('Pending');
      return a;
    }));
    settled=prices;
  }catch{console.info('QA price check pending');}
}
function snapshot(){
  const r=round(), now=Date.now();
  r.status=now<Date.parse(r.closesAt)?'open':'closed';
  for(const [i,m] of r.markets.entries()){
    m.price=now>=end?(settled?.[i]??m.price):null;
    if(m.price==null)delete m.outcome;
    else m.outcome=m.price>m.threshold?2:1;
  }
  if(r.markets.every(m=>m.price>0))r.status='settled';
  return r;
}
const mime={'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.json':'application/json','.ico':'image/x-icon','.webp':'image/webp'};
createServer((req,res)=>{
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  const reply=(status,body='',type='text/plain')=>{res.writeHead(status,{'Content-Type':type});res.end(body);};
  if(!['GET','HEAD'].includes(req.method))return reply(405);
  try{
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path==='/healthz')return reply(200,'COJAM QA 6h');
    if(path==='/robots.txt')return reply(200,'User-agent: *\nDisallow: /\n');
    if(path==='/round.json'){void refresh();return reply(200,JSON.stringify(snapshot()),mime['.json']);}
    if(path.includes('..')||path.includes('\\')||path.includes('/.')||path.includes('\0'))return reply(404);
    const staticPath=extname(path)?path:'/index.html';
    if(!mime[extname(staticPath)]||staticPath.startsWith('/.'))return reply(404);
    const file=realpathSync(resolve(pub,'.'+staticPath));
    if(!file.startsWith(pub+sep)||!statSync(file).isFile())return reply(404);
    res.setHeader('Content-Type',mime[extname(file)]);
    if(staticPath.startsWith('/assets/'))res.setHeader('Cache-Control','public, max-age=86400');
    createReadStream(file).on('error',()=>res.destroy()).pipe(res);
  }catch{return reply(404);}
}).listen(Number(process.env.PORT||3000),'0.0.0.0',()=>{console.log('COJAM read-only QA ready');void refresh();});
