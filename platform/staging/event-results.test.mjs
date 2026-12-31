import test from 'node:test';
import assert from 'node:assert/strict';
import {elections,scorers,finals,calendar,schedule,fpl,fplTeams} from './event-results.mjs';
import {hockeyGoals} from './hockey-goals.mjs';
import {reader,observe,H,D,iso,draftTopics} from './topics.mjs';
import {database,prepareOptions,publish,refill,settle,status} from './extra-engine.mjs';
const day=Date.UTC(2026,9,25);
const stub=data=>reader(async url=>{
  const v=data[url];assert(v,'missing_fixture');
  return typeof v==='string'?v:JSON.stringify(v);
});
const result=(m,data)=>observe(m,m.at,stub(data));

test('EPL counts official goals, ignores own goals and other games, waits on missing or contradictory data',async()=>{
  const g={id:11,code:123,team_h:1,team_a:2,event:3,kickoff_time:iso(day+H),provisional_start_time:false,started:false,finished:false};
  const p={id:81,team:2,web_name:'Haaland',element_type:4,status:'a',minutes:180};
  const data={[fpl]:[g],[fplTeams]:{teams:[{id:1,name:'A'},{id:2,name:'B'}],elements:[p]}};
  const [m]=await scorers(day,stub(data));
  assert.equal(m.key,'haaland');
  await assert.rejects(result(m,data),/not_final/);
  const goal={element:81,value:1};
  const stats=[{identifier:'minutes',value:90}];
  const breakdown={fixture:11,stats};
  data[m.secondary]={elements:[{id:81,explain:[{fixture:12,stats:[{identifier:'goals_scored',value:3}]},breakdown]}]};
  Object.assign(g,{finished:true,started:true,minutes:90,team_h_score:1,team_a_score:0,
    stats:[{identifier:'goals_scored',h:[],a:[]},{identifier:'own_goals',a:[goal],h:[]}]});
  assert.equal((await result(m,data)).value,0);
  g.team_a_score=1;
  await assert.rejects(result(m,data),/incomplete_scores/);
  g.stats[0].a.push(goal);
  await assert.rejects(result(m,data),/inconsistent_stats/);
  stats.push({identifier:'goals_scored',value:1});
  assert.equal((await result(m,data)).value,1);
  breakdown.fixture=55;
  await assert.rejects(result(m,data),/missing_or_duplicate/);
  assert.deepEqual(await scorers(day,stub(data)),[]);
});
test('NHL excludes shootout goals and requires a matching finalized box score',async()=>{
  const g={id:9,season:20262027,gameType:2,gameState:'FUT',gameScheduleState:'OK',startTimeUTC:iso(day),
    homeTeam:{abbrev:'AAA',id:1,score:1},awayTeam:{abbrev:'BBB',id:2,score:0}};
  const [m]=await hockeyGoals(day,reader(async url=>JSON.stringify(url.includes('/score/')?{games:[g]}:{
    goals:[{id:33,firstName:{default:'First'},lastName:{default:'Last'},teamAbbrev:'AAA',value:22}]})));
  const roster=id=>({forwards:[{playerId:id,goals:0}],defense:[{playerId:id+1,goals:0}],goalies:[]});
  Object.assign(g,{gameState:'OFF',gameOutcome:{lastPeriodType:'SO'},goals:[{periodDescriptor:{periodType:'SO'},teamAbbrev:'AAA',playerId:33}]});
  const box={...g,limitedScoring:false,playerByGameStats:{homeTeam:roster(33),awayTeam:roster(66)}};
  const data={[m.sourceUrl]:{games:[g]},[m.secondary]:box};
  assert.equal((await result(m,data)).value,0);
  g.gameOutcome.lastPeriodType='OT';g.goals[0].periodDescriptor.periodType='OT';
  await assert.rejects(result(m,data),/inconsistent_stats/);
  box.playerByGameStats.homeTeam.forwards[0].goals=1;
  assert.equal((await result(m,data)).value,1);
  box.startTimeUTC=iso(day+H);
  await assert.rejects(result(m,data),/not_final/);
});
test('TSE discovers finalists from round one, rejects partial counts and changed candidates, pays only once',async t=>{
  const race={tp:'8',abr:[{cd:'br',cp:[{cd:'1',ds:'Presidente'}]}]};
  const config={f:'o',pl:[{c:'ele2026',dt:'25/10/2026',e:[{...race,t:'2',cd:'78'}]},
    {c:'ele2026',dt:'04/10/2026',e:[{...race,t:'1',cd:'77',cdt2:'78'}]}]};
  const tally=(ele,t,cand)=>({ele,t,f:'o',tpabr:'br',cdabr:'br',and:'f',tf:'s',dv:'s',s:{ts:'2',st:'2',pstn:'100'},
    carg:[{cd:'1',nmn:'Presidente',nv:'1',agr:[{par:[{cand}]}]}]});
  const a={n:'1',sqcand:'123',nmu:'A',e:'s',st:'2º turno'},b={...a,n:'2',sqcand:'234',nmu:'B'};
  const first=tally('77','1',[a,b]);
  const data={[calendar]:config,'https://resultados.tse.jus.br/oficial/ele2026/77/dados/br/br-c0001-e000077-u.json':first};
  assert.deepEqual(await elections(day-D,stub(data)),[]);
  const [m]=await elections(day,stub(data));
  assert.equal(m.candidate,'A');
  const no={...a,e:'n',st:'Não eleito',vap:'3'},yes={...b,st:'Eleito',vap:'7'};
  const final=data[m.sourceUrl]=tally('78','2',[no,yes]);
  final.and='p';await assert.rejects(result(m,data),/not_final/);
  final.and='f';yes.sqcand='345';await assert.rejects(result(m,data),/ballot_changed/);
  yes.sqcand='234';const proof=await result(m,data);
  assert.equal(proof.value,0);assert.equal(proof.detail.winner,'B');
  const db=database(':memory:');t.after(()=>db.close());
  const now=m.t-3*H,rounds=[{id:'r',markets:[]}];
  await refill(db,rounds,now,async()=>[m],async()=>({model:'test',result:{choices:[
    {id:'x0',side:'yes',ko:'예상',ja:'予想',en:'Maybe',vi:'Có thể'}]}}));
  const id=publish(db,rounds,now);
  assert.ok(id);
  for(const n of [1,2])db.prepare('INSERT INTO picks VALUES(?,?,?,?,?,?)').run('p'+n,id,n,now,'test',15);
  for(let i=0;i<2;i++)await settle(db,m.at,market=>result(market,data));
  const q=status(db).questions[0];
  assert.deepEqual([q.answer,q.recipients,q.paidPoints],[1,1,15]);
});
test('VALORANT requires a named grand final, decisive series and matching tournament champion',async()=>{
  const origin='https://www.vlr.gg',url=origin+'/12/a-vs-b',event=origin+'/event/73/cup';
  const link='<a href="/12/a-vs-b" class="wf-module-item match-item mod"> <div class="ml-status">Upcoming</div>Main Event&ndash;Grand Final</div></a>';
  const side=i=>'<a href="/team/'+i+'/name"><div class="match-header-link-name mod-'+i+'"><div class="wf-title-med ">Name '+i+'</div></div></a>';
  const pre='<span class="match-header-vs-note mod-upcoming">5h</span>';
  const page='<link rel="canonical" href="'+url+'"><div class="match-header-super"><a href="/event/73/cup/main" class="match-header-event"><div style="font-weight: 700;">Cup</div><div class="match-header-event-series">Main Event: Grand Final</div></a><div data-utc-ts="2026-10-25 14:00:00"></div><div class="match-header-vs">'+side(1)+pre+'<div class="match-header-vs-note">Bo5</div>'+side(2);
  const data={[schedule]:link,[url]:page};
  const [m]=await finals(day,stub(data));
  assert.equal(m.home,'Name 1');
  for(const invalid of ['Lower Final','Grand Final Qualifier','Upper Final']){
    data[url]=page.replace('Grand Final',invalid);
    assert.deepEqual(await finals(day,stub(data)),[]);
  }
  data[url]=page.replace('Name 2','TBD');
  assert.deepEqual(await finals(day,stub(data)),[]);
  data[url]=page.replace(pre,'<div class="match-header-vs-note">final</div><span class="match-header-vs-score-loser">1</span><span class="match-header-vs-score-winner">3</span>');
  data[event]='<link rel="canonical" href="'+event+'"><div class="wf-ptable wf-ptable--standings">1<sup>st</sup><a href="/team/1/name">';
  await assert.rejects(result(m,data),/unconfirmed_champion/);
  data[event]=data[event].replace('/team/1/','/team/2/');
  const e=await result(m,data);
  assert.equal(e.value,0);assert.equal(e.detail.winner,'Name 2');
  assert.deepEqual(await finals(day,stub(data)),[]);
});
test('legacy views cannot be selected in either new publication path',async()=>{
  const m={symbol:'views-tech',t:day+3*H,at:day+6*H,threshold:0,sourceUrl:'https://wikimedia.org/',
    text:Object.fromEntries(['ko','ja','en','vi'].map(l=>[l,{title:'Old',rule:'Old'}]))};
  assert.deepEqual(prepareOptions([m],day,new Set()),[]);
  await assert.rejects(draftTopics([[m]],async()=>({result:{q0:{index:0}}})),/invalid_selection/);
});
test('delayed EPL scorer requires provisional full time, player history and independent final scorer agreement',async()=>{
  const g={id:11,code:123,team_h:1,team_a:2,event:3,kickoff_time:iso(day+H),provisional_start_time:false,started:false,finished:false};
  const p={id:81,team:2,web_name:'B.Test',element_type:4,status:'a',minutes:180};
  const data={[fpl]:[g],[fplTeams]:{teams:[{id:1,name:'A'},{id:2,name:'B'}],elements:[p]}};
  const [m]=await scorers(day,stub(data));
  Object.assign(g,{started:true,finished_provisional:true,minutes:90,team_h_score:0,team_a_score:1,
    stats:[{identifier:'goals_scored',h:[],a:[{element:81,value:1}]},{identifier:'own_goals',a:[],h:[]}]});
  data[m.secondary]={elements:[{id:81,explain:[{fixture:11,stats:[{identifier:'minutes',value:90},{identifier:'goals_scored',value:1}]}]}]};
  const record={fixture:11,element:81,round:3,kickoff_time:g.kickoff_time,was_home:false,opponent_team:1,team_h_score:0,team_a_score:1,minutes:90,goals_scored:1};
  data['https://fantasy.premierleague.com/api/element-summary/81/']={history:[record]};
  const status={type:{completed:true,name:'STATUS_FULL_TIME',state:'post'}};
  const athlete={shortName:'B. Test',id:'111',team:{id:'b'}};
  const goal={team:{id:'b'},ownGoal:false,shootout:false,scoreValue:1,scoringPlay:true,athletesInvolved:[athlete]};
  const comp={status,competitors:[{team:{shortDisplayName:'A',id:'a'},homeAway:'home',score:'0'},
    {team:{shortDisplayName:'B',id:'b'},homeAway:'away',score:'1'}],details:[goal]};
  const match={id:'x',date:g.kickoff_time,status,competitions:[comp]};
  data['https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates=20261025']={leagues:[{slug:'eng.1'}],events:[match]};
  const later=()=>observe(m,m.at+H,stub(data));
  await assert.rejects(observe(m,m.at+1799999,stub(data)),/not_final/);
  const verdict=await later();assert.equal(verdict.value,1);assert.equal(verdict.sources.length,4);
  assert.deepEqual(verdict.detail.corroboration,{game:'x',scorer:'111'});
  for(const [obj,key,bad] of [[match,'date',iso(day)],[athlete,'shortName','A. Test'],[status.type,'completed',false],[goal,'ownGoal',true],
    [record,'goals_scored',0],[record,'opponent_team',3],[g,'finished_provisional',false],[comp.competitors[0],'score','2']]){
    const value=obj[key];obj[key]=bad;await assert.rejects(later());obj[key]=value;
  }
  const board=Object.keys(data).find(k=>k.includes('espn.com'));
  const league='https://sdp-prem-prod.premier-league-prod.pulselive.com/api/v2/matches/123';
  const bbc='https://www.bbc.com/sport/football/scores-fixtures/2026-10-25';
  const fixture=data[league]={matchId:'123',competition:'Premier League',competitionId:'8',period:'FullTime',resultType:'NormalResult',
    matchWeek:3,tbc:0,kickoffTimezone:'GMT',kickoff:'2026-10-25 01:00:00',homeTeam:{shortName:'A',score:0},awayTeam:{shortName:'B',score:1}};
  const scorer={actionType:'goal',playerName:'Bob Test',playerUrn:'p111',actions:[{type:'Goal'}]};
  const e={id:'game',status:'PostEvent',periodLabel:{value:'FT'},time:{timeCertainty:true},
    tournament:{urn:'urn:bbc:sportsdata:football:tournament:premier-league'},startDateTime:g.kickoff_time,
    home:{shortName:'A',actions:[],runningScores:{fulltime:'0'},score:'0'},
    away:{shortName:'B',actions:[scorer],runningScores:{fulltime:'1'},score:'1'}};
  const feed={data:{'sport-data-scores-fixtures?day':{data:{eventGroups:[{secondaryGroups:[{events:[e]}]}]}}}};
  const alt=(blocked=[board])=>observe(m,m.at+H,reader(async url=>{
    if(blocked.includes(url))throw Error('http_403');
    if(url===bbc)return '<script>window.__INITIAL_DATA__='+JSON.stringify(JSON.stringify(feed))+';</script>';
    return JSON.stringify(data[url]);
  }));
  const confirmed=await alt();
  assert.deepEqual(confirmed.sources.map(s=>s.url),[fpl,m.secondary,'https://fantasy.premierleague.com/api/element-summary/81/',league,bbc]);
  assert.equal(confirmed.detail.corroboration.provider,'BBC Sport');
  for(const [obj,key,bad] of [[fixture,'period','HalfTime'],[fixture.awayTeam,'score',2],[scorer,'playerName','A Test'],
    [e,'startDateTime',iso(day)],[scorer.actions[0],'type','OwnGoal'],[e.periodLabel,'value','HT'],[e.away,'score','2']]){
    const old=obj[key];obj[key]=bad;await assert.rejects(alt());obj[key]=old;
  }
  const history='https://fantasy.premierleague.com/api/element-summary/81/';
  for(const missing of [m.secondary,history]){
    const proof=await alt([missing]);
    assert.equal(proof.value,1);assert(!proof.sources.some(x=>x.url===missing));
  }
  await assert.rejects(alt([history,m.secondary]),/player_stats_unavailable/);
  await assert.rejects(alt([board,league]),/league_match_unavailable/);
  await assert.rejects(alt([board,bbc]),/broadcaster_unavailable/);
  comp.competitors[0].score='2';
  await assert.rejects(alt([]),/source_conflict/);
});
