import {bbcScores,plMatches,optional} from './epl-scores.mjs';
import {scoreHockeyGoal} from './hockey-goals.mjs';
import assert from 'node:assert/strict';
import {metric} from './metrics.mjs';

const H=3600000;
const clean=s=>typeof s==='string'&&/^[\p{L}\p{M}0-9 .’'&()_-]{1,45}$/u.test(s)&&s.trim()===s;
const stamp=t=>new Date(t+9*H).toISOString().slice(5,16).replace('T',' ').replace('-','/')+' KST';
const positive=n=>Number.isSafeInteger(n)&&n>0;
function one(rows,match){
  const found=rows.filter(match);
  assert(found.length===1,'missing_or_duplicate');
  return found[0];
}

export const fpl='https://fantasy.premierleague.com/api/fixtures/';
export const fplTeams='https://fantasy.premierleague.com/api/bootstrap-static/';
const live=week=>'https://fantasy.premierleague.com/api/event/'+week+'/live/';

export async function scorers(day,read,archive=false){
  const games=(await read.json(fpl)).filter(g=>positive(g.id)&&positive(g.code)&&positive(g.event)&&
    Date.parse(g.kickoff_time)>=day-8*H&&Date.parse(g.kickoff_time)<day+22*H&&
    g.provisional_start_time===false&&g.started===archive&&g.finished===archive);
  if(!games.length)return [];
  const {teams,elements}=await read.json(fplTeams);
  return games.flatMap(g=>{
    const t=Date.parse(g.kickoff_time);
    const team=id=>teams.find(x=>x.id===id)?.name;
    const home=team(g.team_h),away=team(g.team_a);
    if(!clean(home)||!clean(away)||home===away)return [];
    // One available forward or midfielder per fixture. Never look at fixture stats when selecting.
    const p=elements.filter(x=>[g.team_h,g.team_a].includes(x.team)&&positive(x.id)&&clean(x.web_name)&&
      [3,4].includes(x.element_type)&&x.status==='a'&&x.minutes>0)
      .sort((a,b)=>b.goals_scored-a.goals_scored||Number(b.expected_goals)-Number(a.expected_goals)||a.id-b.id)[0];
    if(!p)return [];
    const opponent=team(p.team===g.team_h?g.team_a:g.team_h);
    const who=p.web_name,when='EPL · '+stamp(t)+' · ';
    const ko=who==='Haaland'?'홀란드':who,ja=who==='Haaland'?'ハーランド':who;
    return [metric('epl-goals','sports','Premier League',fpl,t,t+4*H,0,
      [when+ko+', '+opponent+'전에서 골을 넣을까요?',when+'Will '+who+' score against '+opponent+'?',
       when+ja+'は'+opponent+'戦でゴールを決める？',when+who+' có ghi bàn vào lưới '+opponent+' không?'],
      ['1골 이상 · 자책골 제외, 결장 시 아니요','At least one goal · Own goals excluded, no appearance counts as No',
       '1得点以上 · オウンゴールを除く。欠場は「いいえ」','Ít nhất 1 bàn · Không tính phản lưới nhà, không ra sân tính là Không'],
      {route:'scorer',key:who==='Haaland'?'haaland':'epl',gameId:String(g.id),home,away,homeId:g.team_h,awayId:g.team_a,
       code:g.code,playerId:p.id,player:who,teamId:p.team,week:g.event,secondary:live(g.event)})];
  });
}

import {corroborateGoal} from './delayed-epl.mjs';
async function goals(m,read,{now,urls}={}){
  const g=one(await read.json(m.sourceUrl),x=>String(x.id)===m.gameId);
  const late=now>=m.at+1800000&&g.finished===false&&g.finished_provisional===true;
  assert((g.finished===true||late)&&g.minutes>=90&&g.started===true&&g.code===m.code&&g.event===m.week&&
    g.team_h===m.homeId&&g.team_a===m.awayId&&Date.parse(g.kickoff_time)===m.t,'not_final');
  const stat=id=>one(g.stats,x=>x.identifier===id);
  const goals=stat('goals_scored'),own=stat('own_goals');
  const sum=rows=>{
    assert(rows.every(x=>positive(x.element)&&positive(x.value))&&new Set(rows.map(x=>x.element)).size===rows.length,'invalid_scorers');
    return rows.reduce((n,x)=>n+x.value,0);
  };
  assert(sum(goals.h)+sum(own.a)===g.team_h_score&&sum(goals.a)+sum(own.h)===g.team_a_score,'incomplete_scores');
  const home=m.teamId===g.team_h;
  assert((home||m.teamId===g.team_a)&&!goals[home?'a':'h'].some(r=>r.element===m.playerId),'wrong_side');
  const value=goals[home?'h':'a'].find(x=>x.element===m.playerId)?.value??0;
  // A gameweek can contain two fixtures. Use only this match's breakdown.
  const feed=late?await optional(read.json(m.secondary)):await read.json(m.secondary);
  if(late&&!feed){
    const i=urls.indexOf(m.secondary);
    assert(i>=0,'missing_source');
    urls.splice(i,1);
    const corroboration=await corroborateGoal(m,g,home,null,value,read,urls);
    return {value,detail:{player:m.player,playerId:m.playerId,goals:value,gameId:m.gameId,corroboration}};
  }
  const player=one(feed.elements,x=>x.id===m.playerId);
  const {stats}=one(player.explain,x=>String(x.fixture)===m.gameId);
  const minutes=one(stats,s=>s.identifier==='minutes').value;
  const scored=stats.filter(s=>s.identifier==='goals_scored');
  assert(Number.isSafeInteger(minutes)&&minutes>=0&&scored.length<=1&&
    (scored.length?scored[0].value:0)===value,'inconsistent_stats');
  const corroboration=late?await corroborateGoal(m,g,home,minutes,value,read,urls):null;
  return {value,detail:{player:m.player,playerId:m.playerId,goals:value,minutes,gameId:m.gameId,
    ...(corroboration?{corroboration}:{})}};
}

const tse='https://resultados.tse.jus.br/oficial/';
export const calendar=tse+'comum/config/ele-c.json';
const tally=(cycle,id)=>tse+cycle+'/'+id+'/dados/br/br-c0001-e'+id.padStart(6,'0')+'-u.json';
function ballot(doc,id,turn){
  assert(doc.f==='o'&&doc.ele===id&&doc.t===turn&&doc.tpabr==='br'&&doc.cdabr==='br'&&
    doc.and==='f'&&doc.tf==='s'&&doc.dv==='s'&&doc.s.pstn==='100'&&positive(Number(doc.s.ts))&&doc.s.ts===doc.s.st,'not_final');
  const office=one(doc.carg,r=>r.cd==='1'&&r.nmn==='Presidente'&&r.nv==='1');
  const rows=office.agr.flatMap(a=>a.par.flatMap(p=>p.cand));
  assert(rows.length>=2&&rows.every(x=>/^\d+$/.test(x.sqcand)&&clean(x.nmu))&&
    new Set(rows.map(x=>x.sqcand)).size===rows.length,'invalid_ballot');
  return rows;
}
// Use the official first round to name the finalists BEFORE the runoff. Never nominate a current leader.
export async function elections(day,read){
  const config=await read.json(calendar);
  assert(config.f==='o','not_official');
  const races=config.pl.flatMap(p=>p.e.map(e=>({...e,cycle:p.c,date:p.dt})));
  const date=new Date(day).toISOString().slice(0,10).split('-').reverse().join('/');
  const president=e=>e.tp==='8'&&/^\d{1,6}$/.test(e.cd)&&e.abr.some(a=>a.cd==='br'&&a.cp.some(c=>c.cd==='1'&&c.ds==='Presidente'));
  const runoff=races.find(e=>e.date===date&&e.cycle==='ele'+date.slice(-4)&&e.t==='2'&&president(e));
  if(!runoff)return [];
  const first=one(races,e=>e.cycle===runoff.cycle&&e.t==='1'&&e.cdt2===runoff.cd&&president(e));
  const secondary=tally(first.cycle,first.cd);
  const finalists=ballot(await read.json(secondary),first.cd,'1').filter(c=>c.e==='s'&&c.st==='2º turno').sort((a,b)=>Number(a.n)-Number(b.n));
  if(finalists.length!==2)return [];
  const [a,b]=finalists,who=a.nmu,t=day+11*H; // 08:00 Brasília, prior to any released result
  const label=date.slice(3,5)+'/'+date.slice(0,2);
  return [metric('br-president','politics','TSE Brasil',tally(runoff.cycle,runoff.cd),t,t+18*H,0,
    [label+' 브라질 대선 결선에서 '+who+' 후보가 당선될까요?',label+' · Will '+who+' win Brazil’s presidential runoff?',
     label+'のブラジル大統領選決選投票で'+who+'が当選する？',date.slice(0,5)+' · '+who+' có đắc cử tổng thống Brazil ở vòng hai không?'],
    ['전국 개표 완료 후 공식 당선인 기준','Official winner after the complete national count',
     '全国開票完了後の公式当選者','Người đắc cử chính thức sau khi kiểm phiếu xong toàn quốc'],
    {route:'election',key:'election',secondary,electionId:runoff.cd,firstId:first.cd,
     candidate:who,candidateId:a.sqcand,opponentId:b.sqcand,opponent:b.nmu})];
}
async function elected(m,read){
  const rows=ballot(await read.json(m.sourceUrl),m.electionId,'2');
  const previous=ballot(await read.json(m.secondary),m.firstId,'1').filter(x=>x.e==='s'&&x.st==='2º turno');
  for(const list of [previous,rows]){
    assert(list.length===2&&list.some(x=>x.sqcand===m.candidateId&&x.nmu===m.candidate)&&
      list.some(x=>x.sqcand===m.opponentId&&x.nmu===m.opponent),'ballot_changed');
  }
  const winner=one(rows,c=>c.e==='s'&&c.st==='Eleito');
  const loser=one(rows,c=>c.e==='n'&&c.st==='Não eleito');
  assert(Number(winner.vap)>Number(loser.vap)&&/^\d+$/.test(loser.vap),'inconsistent_winner');
  return {value:Number(winner.sqcand===m.candidateId),detail:{winner:winner.nmu,winnerId:winner.sqcand,electionId:m.electionId}};
}

const vlr='https://www.vlr.gg';
export const schedule=vlr+'/matches/';
export const eventHosts=[fpl,calendar,schedule,plMatches,bbcScores];
const plain=s=>s?.replaceAll('&amp;','&').replaceAll('&#039;',"'").trim();
const qualifier=/qualif|last chance|play.in|relegation|regional final|showmatch|promotion|\blcq\b/i;
function header(url,html){
  assert(html.includes('<link rel="canonical" href="'+url+'">'),'wrong_match');
  const block=html.split('class="match-header-super">')[1]?.split('class="match-header-link-name mod-2">')[0];
  assert(block,'missing_header');
  const event=block.match(/href="(\/event\/\d+\/[a-z0-9-]+)(?:\/[a-z0-9-]+)?" class="match-header-event">([\s\S]*?)<\/a>/);
  assert(event,'missing_event');
  const name=plain(event[2].match(/<div style="font-weight: 700;">([^<]+)<\/div>/)?.[1]);
  const series=event[2].match(/class="match-header-event-series">([^<]+)<\/div>/)?.[1]?.trim().replace(/\s+/g,' ');
  assert(name&&/^[\p{L}\p{M}0-9 .:’'&()_-]{2,72}$/u.test(name)&&!qualifier.test(name)&&
    /^(?:Main Event|Playoffs|Final|Finals|Phase \d+): Grand Finals?$/i.test(series),'not_championship');
  const t=Date.parse(block.match(/data-utc-ts="([\d :-]{19})"/)?.[1]?.replace(' ','T')+'Z');
  const sides=[...html.split('class="match-header-vs">')[1].split('</a>',3).slice(0,2)].map(part=>({
    id:part.match(/href="\/team\/(\d+)\//)?.[1],name:plain(part.match(/class="wf-title-med[^"]*">([^<]+)<\/div>/)?.[1])
  }));
  assert(Number.isFinite(t)&&sides.length===2&&sides[0].id!==sides[1].id&&sides[0].name!==sides[1].name&&
    sides.every(x=>x.id&&x.id!=='0'&&clean(x.name)&&!/^(TBD|TBA|Winner |Loser )/i.test(x.name)),'unknown_finalists');
  const bestOf=Number(block.match(/class="match-header-vs-note">\s*Bo([357])\s*<\/div>/i)?.[1]);
  assert(bestOf,'unknown_format');
  return {t,name,series,secondary:vlr+event[1],bestOf,sides,block};
}
export async function championship(path,read,archive=false){
  assert(/^\/\d+\/[a-z0-9-]+$/.test(path),'bad_match_path');
  const url=vlr+path;
  const {t,name,series,secondary,bestOf,sides:[a,b],block}=header(url,await read.raw(url));
  assert(archive||block.includes('match-header-vs-note mod-upcoming')&&!block.includes('match-header-vs-score-winner'),'already_started');
  const label=stamp(t)+' · ';
  return metric('valorant-champion','culture','VLR.gg',url,t,t+6*H,0,
    [label+'발로란트 '+name+', '+a.name+' 우승할까요?',label+'Will '+a.name+' win '+name+' in VALORANT?',
     label+'VALORANT '+name+'で'+a.name+'が優勝する？',label+a.name+' có vô địch giải VALORANT '+name+' không?'],
    [b.name+' 상대 결승 승리와 대회 1위 모두 확인','Grand final vs '+b.name+' and first place must agree',
     b.name+'との決勝結果と大会順位の一致を確認','Đối chiếu kết quả chung kết gặp '+b.name+' với vị trí nhất giải'],
    {route:'championship',key:'games',gameId:path.split('/')[1],event:name,series,secondary,bestOf,
     home:a.name,homeId:a.id,away:b.name,awayId:b.id});
}
export async function finals(day,read){
  const links=[...(await read.raw(schedule)).matchAll(/<a href="(\/\d+\/[a-z0-9-]+)" class="wf-module-item match-item[^"]*">([\s\S]*?)<\/a>/g)]
    .filter(([,path,body])=>/class="ml-status">Upcoming</.test(body)&&/&ndash;Grand Finals?\s*</i.test(body)&&
      !qualifier.test(path)&&!/(?:^|-)tbd(?:-|$)/.test(path));
  const jobs=await Promise.allSettled(links.slice(0,5).map(([,path])=>championship(path,read)));
  return jobs.filter(r=>r.status==='fulfilled'&&r.value.t>=day-8*H&&r.value.t<day+22*H).map(r=>r.value);
}
async function champion(m,read,{reviewedFinal=false}={}){
  const x=header(m.sourceUrl,await read.raw(m.sourceUrl));
  // The organizer moved this particular final forward by four hours.
  // Both kickoffs are after the daily cutoff. Keep all team, event, best-of,
  // final score and first-place checks. Never accept a generic schedule drift.
  const moved=reviewedFinal&&m.gameId==='802310'&&m.sourceUrl===vlr+'/802310/fut-esports-vs-eternal-fire-tesfed-turkish-cup-2026-main-event-gf'&&
    m.t===Date.UTC(2026,11,27,11)&&x.t===Date.UTC(2026,11,27,7)&&m.homeId==='1184'&&m.awayId==='6392'&&
    m.secondary===vlr+'/event/3247/tesfed-turkish-cup-2026'&&m.bestOf===5;
  assert((x.t===m.t||moved)&&x.name===m.event&&x.series===m.series&&x.secondary===m.secondary&&x.bestOf===m.bestOf&&
    x.sides[0].id===m.homeId&&x.sides[1].id===m.awayId&&x.sides[0].name===m.home&&x.sides[1].name===m.away,'fixture_changed');
  assert(/class="match-header-vs-note">\s*final\s*<\/div>/i.test(x.block),'not_final');
  const scores=[...x.block.matchAll(/class="match-header-vs-score-(winner|loser)">\s*(\d)\s*<\/span>/g)];
  const i=scores.findIndex(s=>s[1]==='winner');
  assert(scores.length===2&&i>=0&&scores[1-i][1]==='loser'&&Number(scores[i][2])===(m.bestOf+1)/2&&
    Number(scores[1-i][2])<Number(scores[i][2]),'invalid_score');
  const standings=await read.raw(m.secondary);
  assert(standings.includes('<link rel="canonical" href="'+m.secondary+'">'),'wrong_event');
  const first=standings.split('class="wf-ptable wf-ptable--standings"')[1]?.split('1<sup>st</sup>');
  const row=first?.[1]?.split('<div class="row')[0];
  const ids=[...(row??'').matchAll(/href="\/team\/(\d+)\//g)];
  assert(first?.length===2&&ids.length===1&&ids[0][1]===x.sides[i].id,'unconfirmed_champion');
  return {value:Number(i===0),detail:{winner:x.sides[i].name,homeScore:Number(scores[0][2]),awayScore:Number(scores[1][2]),event:x.name,...(moved?{scheduled:m.t,actualStart:x.t}:{})}};
}
export const eventReaders={hockeyGoal:scoreHockeyGoal,scorer:goals,election:elected,championship:champion};
