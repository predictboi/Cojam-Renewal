import {DATA_MIN_PLAYERS} from '../shared/src/dataRoom.ts';
import {topicVi} from './topic-vi.mjs';
import {displayMetric} from './metric-copy.mjs';

const DAY=86400000;
const date=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
const cache=new WeakMap();

// The only source of counts is the immutable player ledger. Published market
// votes are sandbox fixtures. Never cache a signed-in user's answers here.
function readPublic(db,rounds,first,today,now){
  const days=new Map();
  let until=now+20000;
  for(const s of rounds('world-'+first,'world-'+today)){
    const r=s.round;
    if(s.kind!=='daily'||!r||r.id!==s.id||!/^world-\d{4}-\d{2}-\d{2}$/.test(r.id)||r.markets.length!==5)continue;
    const day=r.id.slice(6),open=Date.parse(r.openedAt),close=Date.parse(r.closesAt);
    if(!(open<=now&&open<close&&date(close)===day&&day>=first&&day<=today))continue;
    if(now<close)until=Math.min(until,close);
    days.set(day,{day,closed:now>=close,players:0,completed:0,markets:r.markets.map((m,i)=>{
      const text=displayMetric(m,{...m.text,vi:m.text.vi??topicVi(m)??m.text.en});
      const outcome=s.outcomes?.[i];
      const final=s.marketChecks?s.marketChecks[i]?.status==='confirmed':s.status==='settled';
      return {text,players:0,right:null,answer:now>=close&&final&&[1,2].includes(outcome)?outcome:null};
    })});
  }
  // (player,id) is unique. Group each verified account once per KST day.
  const valid=`day BETWEEN ? AND ? AND reward=0 AND choice IN (1,2)
    AND id GLOB 'world-'||day||'#[0-4]' AND player GLOB 'privy:*'`;
  const totals=db.prepare(`SELECT day,count(*) AS players,sum(CASE WHEN n=5 THEN 1 ELSE 0 END) AS completed
    FROM (SELECT day,player,count(*) AS n FROM picks WHERE ${valid} GROUP BY day,player) AS participants GROUP BY day`).all(first,today);
  for(const {day,players,completed} of totals){
    const d=days.get(day);
    if(d)Object.assign(d,{players,completed});
  }
  for(const {day,id,n,b} of db.prepare(`SELECT day,id,count(*) AS n,sum(CASE WHEN choice=2 THEN 1 ELSE 0 END) AS b
      FROM picks WHERE ${valid} GROUP BY day,id`).all(first,today)){
    const d=days.get(day),m=d?.markets[Number(id.at(-1))];
    if(!m)continue;
    m.players=n;
    if(d.closed&&n>=DATA_MIN_PLAYERS)m.right=b;
  }
  return {today,until,asOf:now,days};
}

export function participation(db,rounds,user,lang,now=Date.now()){
  if(!['ko','en','ja','vi'].includes(lang))throw Error('language');
  const first=date(now-29*DAY),today=date(now);
  let data=cache.get(db);
  if(!data||data.today!==today||now>=data.until||now<data.asOf){
    const read=()=>readPublic(db,rounds,first,today,now);
    data=db.postgres?db.snapshot(read):read();
    cache.set(db,data);
  }
  const personal=!!user?.startsWith('privy:');
  const own=new Map();
  if(personal){
    const rows=db.prepare(`SELECT id,choice FROM picks WHERE player=? AND day BETWEEN ? AND ?
      AND reward=0 AND choice IN (1,2) AND id GLOB 'world-'||day||'#[0-4]'`).all(user,first,today);
    for(const r of rows)own.set(r.id,r.choice);
  }
  return {asOf:data.asOf,personal,minimum:DATA_MIN_PLAYERS,days:Array.from({length:30},(_,idx)=>{
    const day=date(now-(29-idx)*DAY),d=data.days.get(day);
    if(!d)return {day,players:null,completed:null,closed:false,markets:[]};
    return {...d,markets:d.markets.map(({text,...m},slot)=>{
      const {title,left,right}=text[lang]??text.en;
      return {...m,title,labels:[left,right],mine:own.get('world-'+day+'#'+slot)??null};
    })};
  })};
}
