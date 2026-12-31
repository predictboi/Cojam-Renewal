import {test} from 'node:test';
import assert from 'node:assert/strict';
import {database} from './extra-engine.mjs';
import {interact} from './extra-api.mjs';
import {refresh,readForecast} from './forecast.mjs';
import {allowedInput} from './request-policy.mjs';
import {polymarket,kalshi} from './forecast-markets.mjs';
import {observe,reader} from './topics.mjs';
import {scoreSource} from './score-feeds.mjs';
const now=Date.UTC(2026,11,31,1),H=3600000;
const m={symbol:'saudi',route:'competition',feed:'primary',t:now+24*H,at:now+27*H,
  home:'Home',away:'Away',text:{en:{title:'Will Home beat Away?',rule:'Draw counts as No'}}};
const iso=t=>new Date(t).toISOString();
const round={id:'world-2026-12-31',openedAt:iso(now-H),closesAt:iso(now+4*H),markets:Array.from({length:5},()=>({...m,symbol:'quake',home:null}))};
const words='Observations indicate elevated uncertainty.';
const ask=async()=>({result:{picks:[{slot:0,yes:27,ko:words,en:words,ja:words,vi:words},{slot:1,yes:120,ko:words,en:words,ja:words,vi:words}]}});
const read=async()=>({metadata:{generated:now},features:[]});
test('read-only forecasts, bounded attempts, personal exclusions and sample gate',async()=>{
  const db=database(':memory:');
  const input={action:'forecast',roundId:round.id};
  assert(allowedInput(input));
  const get=user=>interact(db,[round],user,input,now).rows[0];
  assert.equal(get('me').ai,undefined);
  let attempts=0;
  for(let n=0;n<5;n++)await refresh(db,round,{ask:()=>{attempts++;return ask()},read,clock:()=>now+n*600000});
  assert.equal(attempts,3);
  assert.equal(get('me').ai.yes,27);
  assert(!get('me').others);
  assert(!readForecast(db,round,'me',now).rows[1].ai);
  const add=(player,n)=>db.prepare('INSERT INTO picks (player,id,choice,at) VALUES(?,?,?,?)').run(player,round.id+'#0',n,now);
  add('privy:me',2);add('guest',1);
  for(let i=1;i<=29;i++)add('privy:'+i,i>15?1:2);
  assert.deepEqual(get('privy:me').others,{n:29});
  add('privy:30',1);
  assert.deepEqual(get('privy:me').others,{n:30,yes:50});
  db.close();
});
test('no estimates generated after close and discard completions crossing cutoff',async()=>{
  const db=database(':memory:');let t=now;
  await refresh(db,round,{read,clock:()=>t,ask:()=>{t+=5*H;return ask()}});
  await refresh(db,round,{read,clock:()=>t,ask:()=>assert.fail()});
  assert(!readForecast(db,round,'me',t).rows[0].ai);db.close();
});
test('reject different kickoff, away, untradeable prices and ambiguous rows',()=>{
  const row={active:true,acceptingOrders:true,slug:'home-win',outcomes:'["Yes","No"]',endDate:iso(m.at),gameStartTime:iso(m.t),
    groupItemTitle:'Home',sportsMarketType:'moneyline',description:'90 minutes',question:'Will Home win today?',bestBid:.25,bestAsk:.26};
  const event={title:'Home vs Away',slug:'home-away',markets:[row]};
  const poly=()=>polymarket(m,{events:[event]},now);
  assert.equal(poly().yes,25.5);row.gameStartTime=iso(m.t+H);assert(!poly());row.gameStartTime=iso(m.t);
  row.bestAsk=.94;assert(!poly());row.bestAsk=.26;event.markets.push(row);assert(!poly());
  const k={ticker:'KXSAUDIPLGAME-26DEC31HA-H',event_ticker:'KXSAUDIPLGAME-26DEC31HA',status:'active',close_time:iso(m.at),
    expected_expiration_time:iso(m.at),yes_sub_title:'Home',title:'Home wins',yes_bid_dollars:'.26',yes_ask_dollars:'.27',
    rules_primary:'If Home wins the Home vs Away professional soccer match scheduled for Dec 31, 2026 in regulation time'};
  assert.equal(kalshi(m,{markets:[k]},now).yes,26.5);
  k.yes_sub_title='Away';assert(!kalshi(m,{markets:[k]},now));
});
test('delayed fixtures look up second source, preserve exact window, hold conflict',async()=>{
  const q={...m,day:m.t,sourceUrl:scoreSource('saudi',m.t)[1],gameId:'7',homeId:'H',awayId:'A'};
  let score=1,calls=0;
  const evidence=async t=>observe(q,t,reader(async url=>{
    if(url===q.sourceUrl)return JSON.stringify({Stages:[{Cnm:'Saudi Arabia',Snm:'Saudi Professional League',
      Events:[{Eps:'FT',Esd:'20270101010000',Eid:'7',T1:[{Nm:'Home',ID:'H'}],T2:[{Nm:'Away',ID:'A'}],Tr1:1,Tr2:0}]}]});
    calls++;
    return JSON.stringify({leagues:[{slug:'ksa.1'}],events:[{date:iso(m.t),status:{type:{completed:true,state:'post',name:'STATUS_FULL_TIME'}},
      competitions:[{competitors:['home','away'].map((homeAway,i)=>({homeAway,team:{shortDisplayName:i?'Away':'Home'},score:i?0:score}))}]}]});
  }));
  assert.equal((await evidence(m.at)).sources.length,1);assert.equal(calls,0);
  assert.equal((await evidence(m.at+H)).sources.length,2);score=2;
  await assert.rejects(evidence(m.at+H),/source_conflict/);
});
