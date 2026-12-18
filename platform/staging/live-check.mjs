// One isolated live spot check for staging. No client trigger, no live user
// records and no credentials. Only the submission window is shortened.
import {setTimeout as delay} from 'node:timers/promises';
import {okx,okxURL} from './quotes.mjs';
import {database,status,settle} from './extra-engine.mjs';
import {interact} from './extra-api.mjs';
import {iso} from './topics.mjs';

const minute=60000;
export async function beginCheck(db,read=okx,clock=Date.now){
  if(status(db).questions.length)return;
  const base=await read('BTC',Math.floor(clock()/minute)*minute-2*minute);
  const now=clock(),t=(Math.floor(now/minute)+2)*minute;
  const id='x'+now,closes=t-10000,at=t+minute;
  const title='BTC spot close above '+base.close+' USDT?';
  const market={t,at,category:'crypto',coin:'BTC',source:'OKX',symbol:'okx',referenceAt:base.t,
    threshold:Number(base.close),sourceUrl:okxURL('BTC',t),text:{en:{title}}};
  const round={id:'isolated',openedAt:iso(now),closesAt:iso(closes),markets:Array(5).fill(market)};
  db.exec('SAVEPOINT check_open');
  // Persist the exact source, window and threshold before accepting any test picks.
  db.prepare('INSERT INTO questions(id,event,published,closes,due,market) VALUES(?,?,?,?,?,?)')
    .run(id,'live-btc',now,closes,at,JSON.stringify(market));
  db.exec('RELEASE check_open');
  seedCheck(db,round,id,clock);
}
function seedCheck(db,round,id,clock){
  for(let i=0;i<30;i++){
    const side=i%2+1,user='probe-'+i;
    interact(db,[round],user,{action:'join',roundId:round.id,answers:Array(5).fill(side)},clock());
    interact(db,[round],user,{action:'pick',roundId:round.id,id,side},clock());
  }
}
export function checkReport(db){
  const q=status(db).questions[0];
  if(!q)return {status:'waiting'};
  const {market}=db.prepare('SELECT market FROM questions WHERE id=?').get(q.id);
  const {threshold,t,referenceAt}=JSON.parse(market);
  const bad=db.prepare(`SELECT count(*) n FROM picks p LEFT JOIN credits c ON p.id=c.id AND p.player=c.player
    WHERE p.id=? AND (p.at>=? OR coalesce(c.amount,0)<>CASE WHEN p.choice=? THEN 15 ELSE 0 END)`).get(q.id,q.closes,q.answer).n;
  const verified=q.entries===30&&!!q.answer&&q.recipients===15&&q.paidPoints===225&&!bad;
  return {isolated:true,shortWindow:true,status:q.answer===null?'pending':verified?'verified':'failed',
    threshold,candleStart:t,referenceAt,...q};
}
export function launchCheck(file){
  const db=database(file);
  const run=async()=>{
    for(let i=0;i<60;i++){
      try{
        if(!status(db).questions.length){
          if(i>=5||Date.now()>=Date.UTC(2026,11,19))return;
          await beginCheck(db);
        }
        await settle(db,Date.now());
        const report=checkReport(db);
        if(report.status!=='pending'){
          console.log('COJAM_LIVE_CHECK',report.status,report.recipients,report.paidPoints);
          return;
        }
      }catch{console.error('COJAM_LIVE_CHECK retry')}
      await delay(15000);
    }
  };
  void run();
  return ()=>checkReport(db);
}
