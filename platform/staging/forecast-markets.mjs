// Indicative prices only. Never import these quotes into the settlement path.
const H=3600000;
const series={
  saudi:'KXSAUDIPLGAME',epl:'KXEPLGAME','serie-a':'KXSERIEAGAME',
  'la-liga':'KXLALIGAGAME',bundesliga:'KXBUNDESLIGAGAME','ligue-1':'KXLIGUE1GAME',
  mls:'KXMLSGAME','j-league':'KXJLEAGUEGAME','k-league':'KXKLEAGUEGAME',
  nba:'KXNBAGAME',nhl:'KXNHLGAME',mlb:'KXMLBGAME',kbo:'KXKBOGAME',npb:'KXNPBGAME',
};
const validSlug=s=>typeof s==='string'&&/^[a-z0-9-]{1,160}$/i.test(s);
const name=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/\b(saudi club|fc|afc|cf|sc)\b/g,'').replace(/[^a-z0-9]/g,'');
const same=(a,b)=>!!name(a)&&name(a)===name(b);
const text=s=>String(s??'').replace(/\s+/g,' ').trim().toLowerCase();
const soccer=m=>!['mlb','nba','nhl','kbo','npb'].includes(m.symbol);
const winning=m=>m.home&&m.away&&!m.player&&!m.playerId&&/\b(beat|defeat|win)\b/i.test(m.text.en.title)
  && !/\b(goals?|half|period|handicap|spread|total|champion|series)\b/i.test(m.text.en.title);
function midpoint(bid,ask){
  const b=Number(bid),a=Number(ask);
  // Empty books and stale last trades do not imply either 0% or 100%.
  return b>0&&b<=a&&a<1&&a-b<=.20?Math.round((b+a)*500)/10:null;
}
function comparable(m,rules){
  if(soccer(m))return /90 minutes|regular time|regulation time/i.test(rules)
    && /draw|tie/i.test(m.text.en.rule)&&!/including extra time|including penalties/i.test(rules);
  return /overtime|extra innings/i.test(rules)&&/overtime|extra innings/i.test(m.text.en.rule);
}
const price=(venue,url,yes,at)=>yes==null?null:{venue,url,yes,at};
const open=(v,now)=>Number.isFinite(Date.parse(v))&&Date.parse(v)>now;
function array(x){try{return typeof x==='string'?JSON.parse(x):x}catch{return null}}
export function polymarket(m,data,now){
  if(!Array.isArray(data?.events)||!(now<m.t))return null;
  const found=[];
  for(const event of data.events){
    if(event.closed||!validSlug(event.slug)||!Array.isArray(event.markets))continue;
    for(const row of event.markets){
      if(!row.active||row.closed||!row.acceptingOrders||!validSlug(row.slug)||!open(row.endDate,now))continue;
      if(text(array(row.outcomes)?.[0])!=='yes'||text(array(row.outcomes)?.[1])!=='no')continue;
      if(winning(m)){
        const teams=String(event.title).split(/\s+(?:vs\.?|v\.?|at)\s+/i);
        if(teams.length!==2||!teams.some(t=>same(t,m.home))||!teams.some(t=>same(t,m.away)))continue;
        const start=Date.parse(row.gameStartTime?.replace(/\+00$/,'Z')?.replace(' ','T')||event.startTime);
        if(start!==m.t||row.sportsMarketType!=='moneyline'||!same(row.groupItemTitle,m.home)
          ||!comparable(m,row.description)||!/^will .+ win\b/i.test(row.question))continue;
      }else{
        // No fuzzy assignment of "SOL up" to a specific OKX candle or to a different strike.
        if(text(row.question)!==text(m.text.en.title)||!text(m.text.en.rule)
          ||!text(row.description).includes(text(m.text.en.rule))||Date.parse(row.endDate)!==m.t)continue;
      }
      const quote=price('Polymarket','https://polymarket.com/event/'+event.slug+'/'+row.slug,midpoint(row.bestBid,row.bestAsk),now);
      if(quote)found.push(quote);
    }
  }
  return found.length===1?found[0]:null;
}
export function kalshi(m,data,now){
  const ticker=series[m.symbol];
  if(!ticker||!winning(m)||!Array.isArray(data?.markets)||!(now<m.t))return null;
  const day=new Date(m.t).toLocaleDateString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric'});
  const found=[];
  for(const row of data.markets){
    if(!validSlug(row.ticker)||!validSlug(row.event_ticker)||!row.event_ticker.startsWith(ticker+'-')
      ||!row.ticker.startsWith(row.event_ticker+'-')||row.status!=='active'||!open(row.close_time,now)
      ||!same(row.yes_sub_title,m.home)||!same(row.title,m.home+' wins'))continue;
    const rules=String(row.rules_primary);
    const teams=rules.match(/\b(?:wins the|of the|of) (.+?) (?:vs\.?|at) (.+?) professional /i);
    if(!teams||![m.home,m.away].every(t=>teams.slice(1).some(x=>same(x,t)))
      ||!rules.includes('scheduled for '+day)||!comparable(m,rules))continue;
    const expected=Date.parse(row.expected_expiration_time);
    if(!(expected>=m.t&&expected<=m.t+6*H))continue;
    const quote=price('Kalshi','https://kalshi.com/markets/'+ticker.toLowerCase()+'/'+row.event_ticker.toLowerCase(),midpoint(row.yes_bid_dollars,row.yes_ask_dollars),now);
    if(quote)found.push(quote);
  }
  return found.length===1?found[0]:null;
}
export async function readPublic(url,asText=false){
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8500),headers:{accept:asText?'*/*':'application/json'}});
  if(!response.ok)throw Error('upstream_'+response.status);
  const body=await response.text();
  if(body.length>8_000_000)throw Error('oversize');
  return asText?body:JSON.parse(body);
}
export async function compareMarkets(m,now,read=readPublic){
  if(!m.text?.en?.title||!(m.t>now))return {quotes:[],checked:[]};
  const search=winning(m)?m.home+' '+m.away:m.coin||m.focus?.en||m.text.en.title;
  const tasks=[['Polymarket','https://gamma-api.polymarket.com/public-search?q='+encodeURIComponent(search)+'&events_status=active&limit_per_type=15',polymarket]];
  if(series[m.symbol]&&winning(m))tasks.push(['Kalshi','https://external-api.kalshi.com/trade-api/v2/markets?series_ticker='+series[m.symbol]+'&status=open&limit=200',kalshi]);
  const checks=await Promise.all(tasks.map(async ([venue,url,match])=>{
    try{return {venue,quote:match(m,await read(url),now)}}catch{return null}
  }));
  return {quotes:checks.flatMap(r=>r?.quote?[r.quote]:[]),checked:checks.flatMap(r=>r?[r.venue]:[])};
}
