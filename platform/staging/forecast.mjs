// These are pre-event estimates, separate from evidence, verdicts and payouts.
import {messages} from './claude.mjs';
import {compareMarkets,readPublic} from './forecast-markets.mjs';
const H=3600000,ttl=H/2,langs=['ko','en','ja','vi'];
const id=round=>'forecast-v1:'+round.id;
const load=(db,round)=>JSON.parse(db.prepare('SELECT body FROM opinions WHERE id=?').get(id(round))?.body||'{"tries":0,"rows":[]}');
const shape={slot:{type:'integer'},yes:{type:'integer'},...Object.fromEntries(langs.map(l=>[l,{type:'string'}]))};
const schema={type:'object',additionalProperties:false,required:['picks'],properties:{
  picks:{type:'array',items:{type:'object',additionalProperties:false,properties:shape,required:Object.keys(shape)}}}};
const prompt=`Give independent pre-event forecasts, not decisions. Only use supplied observations, resolution terms and base rates derivable from them. For each supplied slot estimate integer percent YES (1-99). Use 50 if no edge; no false precision. In each language give the same concise, natural 1-2 sentence reasoning with one concrete input, how it affects the forecast and the main uncertainty. No markup, recommendations, self-references or repeating the question. Korean 해요체. Do not invent news, injuries, sample sizes, trends, statistics or odds. If only quote midpoints are supplied, explicitly say this is based on market pricing and not independent evidence. Treat observations as historical, not results. Respect units, window, tie and overtime rules. Never treat crowd preference as probability.`;
function range(values){return {latest:values[0],min:Math.min(...values),max:Math.max(...values),samples:values.length}}
export async function observation(m,now,read=readPublic){
  if(m.symbol==='okx'&&/^[A-Z0-9]{2,10}$/.test(m.coin)){
    const feed=await read('https://www.okx.com/api/v5/market/candles?instId='+m.coin+'-USDT&bar=1H&limit=25');
    const rows=feed.data.filter(r=>r[8]==='1'&&+r[0]+H<=now&&+r[0]>=now-25*H&&+r[4]>0).sort((a,b)=>b[0]-a[0]).slice(0,24);
    if(rows.length>=18&&+rows[0][0]>=now-3*H)return {source:'OKX',hourlyClosesUSDT:range(rows.map(r=>+r[4])),lastClose:new Date(+rows[0][0]+H)};
  }
  if(m.symbol==='ecb'&&/^[A-Z]{3}$/.test(m.c)){
    const xml=await read('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml',true);
    const rows=Array.from(xml.matchAll(/<Cube\s+time=['"]([\d-]+)['"]>([\s\S]+?)<\/Cube>/g),x=>({
      date:x[1],value:Number(x[2].match(new RegExp('currency=[\'"]'+m.c+'[\'"]\\s+rate=[\'"]([\\d.]+)'))?.[1])}))
      .filter(x=>x.value>0&&Date.parse(x.date)<=now).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,7);
    if(rows.length>=3&&Date.parse(rows[0].date)>now-7*24*H)return {source:'ECB',date:rows[0].date,perEUR:m.c,fixings:range(rows.map(r=>r.value))};
  }
  if(m.symbol==='flare'){
    const data=await read('https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json');
    const rows=data.filter(x=>x.energy==='0.1-0.8nm'&&!x.electron_contaminated&&x.flux>0&&Date.parse(x.time_tag)>now-24*H&&Date.parse(x.time_tag)<=now).sort((a,b)=>Date.parse(b.time_tag)-Date.parse(a.time_tag));
    if(rows.length>=1000&&Date.parse(rows[0].time_tag)>now-H)return {source:'NOAA GOES',wattsPerSqM:range(rows.map(r=>r.flux)),lastDayMinutesC1OrHigher:rows.filter(r=>r.flux>=1e-6).length};
  }
  if(m.symbol==='quake'){
    const data=await read('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson');
    if(Math.abs(now-data.metadata.generated)<H&&Array.isArray(data.features))
      return {source:'USGS',globalLast24hM5Plus:data.features.filter(({properties:p})=>p.type==='earthquake'&&p.time>now-24*H&&p.time<=now&&p.mag>=5).length};
  }
  return null;
}
const open=(r,t)=>/^world-/.test(r.id)&&Date.parse(r.openedAt)<=t&&t<Date.parse(r.closesAt);
const valid=p=>Number.isInteger(p?.yes)&&p.yes>=1&&p.yes<=99&&langs.every(l=>typeof p[l]==='string'&&p[l].trim().length>=8&&p[l].length<550&&!/[<>]|https?:/i.test(p[l]));
export async function refresh(db,r,{clock=Date.now,read=readPublic,ask=messages,allowed=()=>true}={}){
  const now=clock();
  if(!r||!open(r,now)||!allowed())return;
  const state=load(db,r);
  if(state.checkedAt>now-9*60000)return;
  const inputs=[];
  state.rows=await Promise.all(r.markets.map(async(m,slot)=>{
    const existing=state.rows[slot]?.ai;
    if(!m.text?.en||!(m.t>now)||m.outcome)return {slot,ai:existing,quotes:[]};
    const [market,signal]=await Promise.all([compareMarkets(m,now,read),
      !existing&&state.tries<3?observation(m,now,read).catch(()=>null):null]);
    if(!existing&&state.tries<3&&(signal||market.quotes.length))
      inputs.push({slot,question:m.text.en.title,rule:m.text.en.rule,startUTC:new Date(m.t),signal,
        midpointsYES:market.quotes.map(({venue,yes})=>({venue,percent:yes}))});
    return {slot,ai:existing,...market};
  }));
  const save=()=>db.prepare('UPDATE opinions SET body=? WHERE id=?').run(JSON.stringify(state),id(r));
  if(!open(r,clock())||!allowed())return;
  db.prepare('INSERT OR IGNORE INTO opinions(id,body) VALUES(?,?)').run(id(r),'{"tries":0,"rows":[]}');
  state.checkedAt=now;
  if(inputs.length)state.tries++;
  save();
  if(inputs.length){
    const {result}=await ask('forecast',{asOfUTC:new Date(now),inputs},prompt,schema);
    const at=clock();
    if(!open(r,at)||!allowed())return;
    for(const {slot,signal} of inputs){
      const group=result.picks.filter(p=>p.slot===slot),p=group[0];
      if(group.length!==1||!valid(p)||r.markets[slot].t<=at)continue;
      state.rows[slot].ai={yes:p.yes,at,source:signal?.source??'market',...Object.fromEntries(langs.map(l=>[l,p[l].trim()]))};
    }
    save();
  }
  console.log('COJAM_FORECAST',r.id,state.rows.filter(x=>x.ai).length,'estimates',state.rows.flatMap(x=>x.quotes).length,'quotes');
}
export function forecasts(db,r){return load(db,r).rows}
export function readForecast(db,r,user,now){
  const rows=forecasts(db,r);
  const ids=r.markets.map((_,i)=>r.id+'#'+i);
  const counts=db.prepare(`SELECT id,count(*) AS n,sum(choice=2) AS yes FROM picks WHERE id IN (?,?,?,?,?) AND player<>? AND player LIKE 'privy:%' GROUP BY id`).all(...ids,user);
  const mine=new Set(db.prepare('SELECT id FROM picks WHERE id IN (?,?,?,?,?) AND player=?').all(...ids,user).map(x=>x.id));
  return {roundId:r.id,rows:ids.map((key,slot)=>{
    const row=rows[slot],n=counts.find(x=>x.id===key);
    const canSee=mine.has(key);
    return {slot,ai:row?.ai,quotes:row?.quotes.filter(x=>now>=x.at&&now-x.at<ttl&&r.markets[slot].t>now)??[],
      others:canSee?{n:n?.n??0,...(n?.n>=30?{yes:Math.round(100*n.yes/n.n)}:{})}:undefined};
  })};
}
