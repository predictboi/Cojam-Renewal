// One bounded, read-only check of real feeds after a staging rollout. No
// client-controlled refresh, LLM call, access to players or live payouts.
import {reader,observe,iso,H,D,additional} from './topics.mjs';
import {elections,scorers,championship} from './event-results.mjs';
import {hockeyGoals} from './hockey-goals.mjs';
import {competition} from './competitions.mjs';
import {netflix,calendar,bls,fred,nature} from './metrics.mjs';
import {chainQuestion} from './eth-events.mjs';
import {database,settle,status} from './extra-engine.mjs';
const dates={
  'k-league':'2026-05-02',npb:'2026-06-13',kbo:'2026-06-13','j-league':'2026-12-12',
  'serie-a':'2026-12-12',bundesliga:'2026-12-12','la-liga':'2026-12-12',
  'ligue-1':'2026-12-12',mls:'2026-05-16',saudi:'2026-12-12'
};
export async function review(now=Date.now()){
  const read=reader(),day=Math.floor(now/D)*D,checked=[],missing=[];
  async function examine(label,create){
    const db=database(':memory:');
    try{
      const m=await create();
      if(!m)throw Error('no_candidate');
      const evidence=await observe(m,now,read);
      const id='archive-'+label;
      db.prepare('INSERT INTO questions(id,event,published,closes,due,market) VALUES(?,?,?,?,?,?)')
        .run(id,id,m.t-H,m.t-600000,m.at,JSON.stringify(m));
      for(let i=1;i<=2;i++)db.prepare('INSERT INTO picks VALUES(?,?,?,?,?,?)').run('probe-'+i,id,i,m.t-1200000,'probe',15);
      await settle(db,m.at+1000,async()=>evidence);
      await settle(db,m.at+1000,async()=>evidence);
      const row=status(db).questions.find(q=>q.id===id);
      if(row?.answer!==(evidence.value>m.threshold?2:1)||row.paidPoints!==15||row?.recipients!==1||row?.correct!==1)throw Error('credit_mismatch');
      checked.push({label,question:m.text.ko?.title??m.text.en.title,urls:evidence.sources.map(x=>x.url),source:m.source??new URL(m.sourceUrl).hostname,value:evidence.value,detail:evidence.detail,hashes:evidence.sources.map(x=>x.sha256),answer:row.answer,points:row.paidPoints});
    }catch(e){missing.push({label,error:String(e.message).slice(0,50)})}finally{db.close()}
  }
  // Historic outcomes use a simulated settlement clock immediately after due.
  const jobs=Object.entries(dates).map(([key,d])=>[key,async()=>(await competition(key,Date.parse(d),read,true))[0]]);
  for(const [id,day,month] of [['jobs','2026-12-04','2026-11'],['cpi','2026-12-10','2026-11'],['nasdaq','2026-12-16'],['sp500','2026-12-16'],['netflix-top','2026-12-15']]){
    const t=Date.parse(day);
    const [sourceUrl,secondary]=id==='netflix-top'?[netflix]:month?[bls(id),calendar(id)]:[fred(id)];
    const threshold={jobs:159000,cpi:335,nasdaq:24000,sp500:7000,'netflix-top':20000000}[id];
    jobs.push([id,()=>({route:'metric',symbol:id,sourceUrl,secondary,day:t,t,month,week:'2026-12-13',at:t+2*D,threshold,text:{en:{title:id}}})]);
  }
  jobs.push(
    ['br-president',async()=>(await elections(Date.parse('2026-10-25'),read))[0]],
    ['epl-goals',async()=>(await scorers(Date.parse('2026-12-12'),read,true)).find(m=>m.gameId==='149')],
    ['nhl-goals',async()=>(await hockeyGoals(Date.parse('2026-12-17'),read,true)).find(m=>m.gameId==='2026020550')],
    ['valorant-champion',()=>championship('/799379/fnatic-vs-g2-esports-red-bull-home-ground-2026-gf',read,true)]
  );
  for(const id of ['quake','flare'])jobs.push([id,()=>nature(id,Math.floor(now/H)*H-9*H,read,now)]);
  for(const id of ['whale','liquidation'])jobs.push([id,()=>chainQuestion(id,0x196c000,Date.parse('2026-12-18T09:00Z'))]);
  // Limit concurrent bodies, especially for block logs.
  for(let i=0;i<jobs.length;i+=3)await Promise.all(jobs.slice(i,i+3).map(([label,create])=>examine(label,create)));
  const future=await additional(day+D,read,now,true);
  return {at:iso(now),archive:true,isolated:true,checked,missing,
    candidates:future.filter(m=>m.t>now&&['scorer','hockeyGoal','championship','election'].includes(m.route))
      .map(m=>({question:m.text.ko.title,source:m.source,expected:iso(m.at)})),
    upcoming:[...new Set(future.filter(m=>m.t>now).map(m=>m.symbol))]};
}
