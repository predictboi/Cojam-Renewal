import {ensureParticipation,participationAllowed} from './ops-members.mjs';
// Forecast fc-api 90b01f6d, adapted for COJAM's single-writer SQLite staging ledger.
import {createHash, randomUUID} from 'node:crypto';
import prices from './flash-feed.cjs';
import {current} from './controls.mjs';
import {totals} from './ledger.mjs';
import {atomic,dayKey} from './extra-engine.mjs';

const assets=[
  ['btc','BTC','Bitcoin'],['eth','ETH','Ethereum'],['bnb','BNB','BNB'],['sol','SOL','Solana'],
  ['nvda','xyz:NVDA','NVIDIA','stock'],['skhynix','xyz:SKHX','SK hynix','stock'],
  ['tsla','xyz:TSLA','Tesla','stock'],['nasdaq100','xyz:XYZ100','Nasdaq-100','index'],
  ['gold','xyz:GOLD','Gold','commodity'],['wti','xyz:CL','WTI Crude Oil','commodity'],
].map(([id,symbol,name,category='crypto'])=>({id,symbol,name,category,
  dex:category==='crypto'?'':'xyz',schedule:category==='crypto'?'always':'weekdays'}));
const terms={durationSec:60,lockBeforeEndSec:15,minStake:10,maxStake:100,changeFeeBps:1000,
  maxChanges:1,payoutMultiplierBps:20000,maxConcurrentPerUser:assets.length,dailyStakeCapPerUser:0,switchResetsPrice:true};
const iso=t=>new Date(t).toISOString();
const windowMs=60000;
function check(condition,code=400){
  if(!condition)throw Object.assign(Error('flash_rejected'),{code});
}
function market(id){
  const a=assets.find(a=>a.id===id);
  check(a);return a;
}
function outcome(r,sample){
  const end=sample?Number(sample.price):null;
  if(end===null||end===r.startPrice)return {status:'REFUNDED',payout:r.stake,refundReason:sample?'TIE':'PRICE_UNAVAILABLE'};
  const won=(end>r.startPrice)===(r.direction==='UP');
  return {status:won?'WON':'LOST',payout:won?Math.floor(r.stake*r.payoutMultiplierBps/10000):0};
}
export function createFlash(db,feed=prices.feed,clock=Date.now){
  if(!db.postgres)db.exec(`
    CREATE TABLE IF NOT EXISTS flash_rounds(
      id TEXT PRIMARY KEY, player TEXT NOT NULL, asset TEXT NOT NULL, batch TEXT NOT NULL,
      ends INTEGER NOT NULL, settled INTEGER, net INTEGER, body TEXT NOT NULL,
      UNIQUE(player,batch,asset));
    CREATE UNIQUE INDEX IF NOT EXISTS flash_one ON flash_rounds(player,asset) WHERE settled IS NULL;
    CREATE INDEX IF NOT EXISTS flash_open ON flash_rounds(ends) WHERE settled IS NULL;
    CREATE INDEX IF NOT EXISTS ops_flash_settled ON flash_rounds(settled) WHERE settled IS NOT NULL;
    CREATE INDEX IF NOT EXISTS flash_recent ON flash_rounds(player,ends DESC);
  `);
  const earned=(player,t)=>!!db.prepare('SELECT 1 FROM credits WHERE player=? AND id=?').get(player,'complete/'+dayKey(t));
  const post=db.prepare('INSERT INTO credits(player,id,amount,at) VALUES(?,?,?,?)');
  const active=db.prepare('SELECT id,asset,ends FROM flash_rounds WHERE settled IS NULL ORDER BY ends');
  const byId=db.prepare('SELECT * FROM flash_rounds WHERE id=? AND settled IS NULL');
  const duplicate=db.prepare('SELECT body FROM flash_rounds WHERE player=? AND batch=? ORDER BY asset');
  const available=db.prepare('SELECT 1 FROM flash_rounds WHERE player=? AND asset=? AND settled IS NULL');
  const save=db.prepare('INSERT INTO flash_rounds(id,player,asset,batch,ends,body) VALUES(?,?,?,?,?,?)');
  function fresh(a,q,t){
    check(q&&Number.isFinite(Number(q.price))&&Number(q.price)>0&&q.at<=t&&t-q.at<=1500&&feed.status(a).open,503);
  }
  function termsNow(){
    const {minStake,maxStake,changeFeeBps,maxConcurrentPerUser,dailyStakeCapPerUser}=current(db).values;
    return {...terms,minStake,maxStake,changeFeeBps,maxConcurrentPerUser,dailyStakeCapPerUser};
  }
  function cap(player,t){
    return db.prepare("SELECT coalesce(-sum(amount),0) n FROM credits WHERE player=? AND id GLOB 'flash/stake/*' AND at>=?")
      .get(player,Date.parse(dayKey(t)+'T00:00:00+09:00')).n;
  }
  async function start(player,{picks,stake,requestId}){
    const terms=termsNow();
    check(typeof requestId==='string'&&/^[a-f0-9-]{36}$/.test(requestId));
    check(Number.isSafeInteger(stake)&&stake>0);
    check(Array.isArray(picks)&&picks.length&&picks.length<=assets.length);
    const chosen=picks.map(p=>{check(p?.direction==='UP'||p?.direction==='DOWN');return market(p.asset)});
    check(new Set(chosen).size===chosen.length);
    function replay(){
      const prior=duplicate.all(player,requestId);
      if(!prior.length)return false;
      check(prior.length===chosen.length&&prior.every(({body})=>{
        const r=JSON.parse(body);
        return stake===r.initialStake&&picks.some(p=>p.asset===r.asset&&p.direction===r.initialDirection);
      }),409);
      return true;
    }
    if(replay())return;
    check(stake>=terms.minStake&&stake<=terms.maxStake);
    check(current(db).values.play&&current(db).values.flash&&earned(player,clock()),403);
    const total=stake*chosen.length;
    check(totals(db,player).points>=total,422);
    ensureParticipation(db,player,clock());
    const quotes=await Promise.all(chosen.map(a=>feed.quote(a)));
    const ends=atomic(db,()=>{
      if(replay())return null;
      const t=clock(),end=t+terms.durationSec*1000;
      const v=current(db).values;
      ensureParticipation(db,player,t);
      check(v.play&&v.flash&&earned(player,t),403);
      check(JSON.stringify(terms)===JSON.stringify(termsNow()),409);
      const open=db.prepare('SELECT count(*) n FROM flash_rounds WHERE player=? AND settled IS NULL').get(player).n;
      check(open+chosen.length<=terms.maxConcurrentPerUser,409);
      check(!terms.dailyStakeCapPerUser||cap(player,t)+total<=terms.dailyStakeCapPerUser,422);
      check(totals(db,player).points>=total,422);
      chosen.forEach((a,i)=>{
        check(!available.get(player,a.id),409);
        const q=quotes[i],direction=picks[i].direction,id=randomUUID();
        fresh(a,q,t);
        const r={...terms,id,asset:a.id,assetName:a.name,initialDirection:direction,direction,
          initialStake:stake,stake,feePaid:0,changes:0,startPrice:Number(q.price),referenceAt:iso(q.at),
          source:q.source,startAt:iso(t),endAt:iso(end),lockAt:iso(end-terms.lockBeforeEndSec*1000),
          status:'OPEN',settlePrice:null,settledAt:null,payout:0,refundReason:null};
        save.run(id,player,a.id,requestId,end,JSON.stringify(r));
        post.run(player,'flash/stake/'+id,-stake,t);
      });
      return end;
    });
    if(ends)for(const a of chosen)feed.hold(a,ends);
  }
  async function flip(player,id){
    check(typeof id==='string');
    const row=byId.get(id);
    check(row?.player===player,404);
    const a=market(row.asset),q=await feed.quote(a);
    atomic(db,()=>{
      const t=clock(),current=byId.get(id);
      check(current?.player===player,409);
      const r=JSON.parse(current.body);
      check(t<Date.parse(r.lockAt)&&r.changes<r.maxChanges,409);
      fresh(a,q,t);check(q.at>=Date.parse(r.referenceAt),503);
      const fee=Math.max(1,Math.floor(r.stake*r.changeFeeBps/10000));
      check(fee<r.stake,409);
      // This cost reduces the amount already reserved, never the available balance again.
      r.previous={price:r.startPrice,at:r.referenceAt,source:r.source};
      Object.assign(r,{direction:r.direction==='UP'?'DOWN':'UP',changes:r.changes+1,stake:r.stake-fee,
        feePaid:r.feePaid+fee,startPrice:Number(q.price),referenceAt:iso(q.at),source:q.source});
      db.prepare('UPDATE flash_rounds SET body=? WHERE id=?').run(JSON.stringify(r),id);
    });
  }
  const finish=db.prepare('UPDATE flash_rounds SET settled=?,net=?,body=? WHERE id=? AND settled IS NULL');
  // Re-read open rounds under the ledger lock. Only rows transitioned by this
  // transaction can create a credit. A credit collision rolls back the entire batch.
  const openBatch=db.postgres&&db.prepare(`SELECT id,body FROM flash_rounds
    WHERE settled IS NULL AND id IN (SELECT json_array_elements_text(?::json)) FOR UPDATE`);
  const settleBatch=db.postgres&&db.prepare(`WITH changes AS (
    SELECT * FROM json_to_recordset(?::json) AS x(id text,net bigint,body text,payout bigint,event text)
  ), finished AS (
    UPDATE flash_rounds f SET settled=?,net=x.net,body=x.body FROM changes x
    WHERE f.id=x.id AND f.settled IS NULL RETURNING f.player,x.event,x.payout
  ) INSERT INTO credits(player,id,amount,at)
    SELECT player,event,payout,? FROM finished WHERE payout>0`);
  // Freeze the observation before yielding. A price arriving later cannot replace it.
  function due(t){
    const ready=[],keep=new Map();
    for(const {id,asset,ends} of active.all()){
      const a=market(asset);
      const quote=t>=ends?feed.sampleAtOrAfter(a.symbol,ends,windowMs):null;
      const price=typeof quote?.price==='string'?Number(quote.price):quote?.price;
      const sample=Number.isFinite(price)&&price>0&&Number.isSafeInteger(quote.at)
        &&quote.at>=ends&&quote.at<=t&&quote.at<=ends+windowMs?{...quote,price}:null;
      if(!sample&&t<=ends+windowMs){keep.set(a,ends);continue}
      ready.push({id,sample});
    }
    for(const [a,end] of keep)feed.hold(a,end);
    return ready;
  }
  function finishBatch(rows,t){
    if(!rows.length)return;
    atomic(db,()=>{
      const open=openBatch&&new Map(openBatch.all(JSON.stringify(rows.map(r=>r.id))).map(r=>[r.id,r]));
      const changes=[];
      for(const {id,sample} of rows){
        const row=open?open.get(id):byId.get(id);
        if(!row)continue;
        const r=JSON.parse(row.body);
        Object.assign(r,outcome(r,sample),{settledAt:iso(t),settlePrice:sample?Number(sample.price):null,
          settleSource:sample?.source,settleAt:sample?iso(sample.at):null});
        const net=r.payout-r.initialStake,body=JSON.stringify(r);
        const event='flash/'+(r.status==='WON'?'payout/':'refund/')+id;
        if(settleBatch)changes.push({id,net,body,payout:r.payout,event});
        else if(finish.run(t,net,body,id).changes&&r.payout)post.run(row.player,event,r.payout,t);
      }
      if(changes.length)settleBatch.run(JSON.stringify(changes),t,t);
    });
  }
  function tick(){
    const t=clock();
    finishBatch(due(t),t);
  }
  let sweeping=false;
  async function sweep(){
    if(sweeping)return;
    sweeping=true;
    try{
      const t=clock(),rows=due(t);
      for(let i=0;i<rows.length;i+=100){
        if(i)await new Promise(resolve=>setImmediate(resolve));
        finishBatch(rows.slice(i,i+100),t);
      }
    }finally{sweeping=false}
  }
  let sequence=0;
  function state(player,selected='btc',multi=false){
    const focus=market(selected);
    // Multi watches every in-session market. The shared feed rotates under one global book budget.
    if(multi){
      for(const a of assets)if(prices.scheduleOpen(a.schedule,clock()))feed.demand(a);
    }else feed.demand(focus);
    void feed.glance(assets,2000).catch(()=>{});
    const t=clock(),serverNow=iso(t);
    // Include a sample just before the left edge. Every asset can be opened
    // immediately from the picker before the next poll returns.
    const list=assets.map(a=>{
      const last=feed.latest(a.symbol),{open,reason}=feed.status(a);
      return {...a,open,closedReason:reason,price:last?Number(last.p):null,priceAt:last?iso(last.t):null,
        series:feed.series(a.symbol,63).map(x=>({t:Date.parse(x.t),p:x.p}))};
    });
    const rows=db.prepare(`SELECT body FROM flash_rounds WHERE player=? AND settled IS NULL
      UNION ALL SELECT body FROM (SELECT body FROM flash_rounds WHERE player=? AND settled IS NOT NULL ORDER BY ends DESC LIMIT 30)`).all(player,player);
    return {sequence:++sequence,config:{...termsNow(),assets:list,serverNow,spentStake:cap(player,t),
      paused:!participationAllowed(db,player,t)||!current(db).values.play||!current(db).values.flash,enabled:earned(player,t)},...totals(db,player),
      rounds:rows.map(({body})=>({...JSON.parse(body),serverNow}))};
  }
  function ranks(player,period){
    const since=period==='day'?clock()-86400000:0;
    return db.prepare(`WITH scores AS (SELECT player,sum(net) net,count(*) n,
        sum(net>0) wins, min(ends) first, sum(json_extract(body,'$.status')!='REFUNDED') decided
        FROM flash_rounds WHERE settled>=? GROUP BY player),
      ranked AS (SELECT *,row_number() OVER(ORDER BY net DESC, coalesce(1.0*wins/nullif(decided,0),0) DESC,first,player) rank FROM scores)
      SELECT * FROM ranked WHERE rank<=20 OR player=? ORDER BY rank`).all(since,player).map(x=>({
        rank:x.rank,net:x.net,n:x.n,wins:x.wins,mine:x.player===player,
        name:'COJAM '+createHash('sha256').update('flash/'+x.player).digest('hex').slice(0,6).toUpperCase()}));
  }
  return {start,flip,state,tick,sweep,ranks,watchCharts:()=>feed.watchCharts(assets)};
}
