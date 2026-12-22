import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {model} from './claude.mjs';
import {journal} from './daily.mjs';
import {advance,dayInfo,historical,snapshot} from './world.mjs';
import {D,reader,observe,judgeTopics,fedDirection,fetchSource} from './topics.mjs';
const t=historical.target;
const stub=m=>reader(async url=>typeof m[url]==='string'?m[url]:JSON.stringify(m[url]));
const base={t,at:t+1000,sourceUrl:'a'};
const fed='The Committee decided to maintain the target range for the federal funds rate at 3 to 3-1/4 percent.';
test('KST midnight allocates a new independent set while prior results are still pending',()=>{
  const a=dayInfo(t-9*3600000-1),b=dayInfo(t-9*3600000);
  assert.equal(a.id,'world-2026-12-15');assert.equal(b.id,'world-2026-12-16');
  assert.equal(b.cutoff-a.cutoff,D);assert.equal(a.cutoff,historical.cutoff);
});
test('pre-release, non-approved URL and ambiguous Fed speech are rejected',async()=>{
  await assert.rejects(observe(base,t),/not_due/);
  await assert.rejects(fetchSource('https://example.org'),/bad_origin/);
  assert.equal(fedDirection(fed),0);
  assert.equal(fedDirection(fed.replace('maintain','raise')),1);
  assert.throws(()=>fedDirection('Analysts expect a rate change.'),/unparsed_statement/);
});
test('ECB dates, missing fixing and secondary mismatch',async()=>{
  const m={...base,symbol:'ecb',secondary:'b',c:'USD'};
  const r={date:'2026-12-16',base:'EUR',quote:'USD',rate:1.1};
  const a='<Cube time="2026-12-16"><Cube currency="USD" rate="1.1000"/></Cube>';
  assert.equal((await observe(m,t+D,stub({a,b:[r]}))).value,1.1);
  await assert.rejects(observe(m,t+D,stub({a,b:[{...r,rate:1.2}]})),/source_conflict/);
  await assert.rejects(observe(m,t+D,stub({a,b:[{...r,date:'2026-12-15'}]})),/missing_fixing/);
});
test('postponed matches are not losses, conflicting scores stop settlement',async()=>{
  const m={...base,symbol:'NHL',gameId:'10',referenceId:'8',secondary:'b',home:'A',away:'B',homeId:1,awayId:2};
  const game={id:'8',date:new Date(t).toISOString(),status:{type:{name:'STATUS_POSTPONED',state:'post',completed:false}},competitions:[{competitors:[
    {homeAway:'home',score:'2',team:{shortDisplayName:'A'}},{homeAway:'away',score:'3',team:{shortDisplayName:'B'}}]}]};
  const b={events:[game]},a={games:[{id:10,startTimeUTC:game.date,gameScheduleState:'OK',gameState:'OFF',homeTeam:{id:1,score:4},awayTeam:{id:2,score:3}}]};
  await assert.rejects(observe(m,t+D,stub({a,b})),/not_final/);
  Object.assign(game.status.type,{completed:true,name:'STATUS_FINAL'});
  await assert.rejects(observe(m,t+D,stub({a,b})),/source_conflict/);
  a.games[0].homeTeam.score=2;
  assert.equal((await observe(m,t+D,stub({a,b}))).value,-1);
});
test('missing political data and forecast-only observations cannot become negative or final',async()=>{
  await assert.rejects(observe({...base,symbol:'whitehouse'},t+D,stub({a:'<rss/>'})),/malformed_feed/);
  await assert.rejects(observe({...base,symbol:'kp'},t+D,stub({a:[{time_tag:'2026-12-16T00:00:00',kp:5,observed:'predicted'}]})),/missing_observation/);
});
test('equal results count as no, model disagreement is rejected',async()=>{
  const markets=Array(5).fill({symbol:'kp',threshold:2,level:'2',text:{en:{title:'above 2?'}}});
  const data=Array(5).fill({value:2});
  const result=Object.fromEntries(data.map((_,i)=>['q'+i,{observed:'2',answer:'NO'}]));
  const call=async()=>({result});
  assert.deepEqual((await judgeTopics(markets,data,call)).outcomes,[1,1,1,1,1]);
  result.q4.answer='YES';
  await assert.rejects(judgeTopics(markets,data,call),/oracle_disagrees/);
});
test('legacy replay observations survive restart and settle once with original votes',async()=>{
  const store=journal(':memory:');
  let now=t-2*D,calls=0,payments=0;
  const markets=['sports','markets','politics','world','tech'].map((category,i)=>({t,category,threshold:1,at:t+i*1000}));
  const response={model,id:'msg_test'};
  const ballots=Array.from({length:30},()=>({choices:[1,2,1,2,1]}));
  const deps={now:()=>now,pool:async()=>[],draft:async()=>({draft:response,markets}),judge:async()=>({oracle:response,outcomes:Array(5).fill(1)}),
    read:async()=>{calls++;return {value:1}},chain:async({outcomes})=>{
      if(outcomes){payments++;return {rewards:{accounts:[],points:0,ct:0}}}
      return {ballots,ballotHash:createHash('sha256').update(JSON.stringify(ballots)).digest('hex')};
    }};
  const run=()=>advance(store.claim({...historical,id:'test'}),deps);
  const open=await run();assert.equal(open.status,'voted');
  assert.equal(calls,0);now=t+2500;
  const first=await run();assert.equal(calls,3);assert.equal(first.status,'closed');
  assert(snapshot(first,now).markets.every(m=>m.price===null));
  now=t+6000;
  assert.equal((await run()).status,'settled');
  await run();assert.equal(calls,5);assert.equal(payments,1);store.close();
});
test('Premier League draw is No only after full time with matching kickoff and teams',async()=>{
  const m={...base,symbol:'EPL',route:'pl',gameId:'8',code:99,homeId:1,awayId:2};
  const a=[{id:8,code:99,team_h:1,team_a:2,kickoff_time:new Date(t).toISOString(),finished:false,minutes:90,team_h_score:1,team_a_score:1}];
  const run=()=>observe(m,t+D,stub({a}));
  await assert.rejects(run(),/not_final/);
  a[0].finished=true;
  assert.equal((await run()).value,0);
  a[0].kickoff_time=new Date(t+60000).toISOString();
  await assert.rejects(run(),/not_final/);
});
test('official NHL boxscore must agree with the score feed and be final',async()=>{
  const m={...base,symbol:'NHL',route:'nhl',secondary:'b',gameId:'10',homeId:1,awayId:2};
  const g={id:10,startTimeUTC:new Date(t).toISOString(),gameState:'OFF',gameScheduleState:'OK',homeTeam:{id:1,score:4},awayTeam:{id:2,score:3}};
  const run=b=>observe(m,t+D,stub({a:{games:[g]},b}));
  await assert.rejects(run({...g,gameState:'LIVE'}),/not_final/);
  await assert.rejects(run({...g,homeTeam:{id:1,score:2}}),/source_conflict/);
  assert.equal((await run(g)).value,1);
});
test('MLB paused games and missing runs cannot pay',async()=>{
  const m={...base,symbol:'MLB',route:'mlb',gameId:'24',homeId:1,awayId:2};
  const g={gamePk:24,gameDate:new Date(t).toISOString(),status:{abstractGameState:'Final',detailedState:'Suspended'},teams:{home:{team:{id:1},score:3},away:{team:{id:2},score:5}}};
  const run=()=>observe(m,t+D,stub({a:{dates:[{games:[g]}]}}));
  await assert.rejects(run(),/not_final/);
  g.status.detailedState='Final';
  assert.equal((await run()).value,-2);
  g.teams.home.score=null;
  await assert.rejects(run(),/missing_score/);
});
