import assert from 'node:assert/strict';
import {metric} from './metrics.mjs';
const H=3600000;
const api='https://api-web.nhle.com/v1/';
export async function hockeyGoals(day,read,archive=false){
  const url=api+'score/'+new Date(day-24*H).toISOString().slice(0,10);
  const games=(await read.json(url)).games.filter(g=>g.gameScheduleState==='OK'&&g.gameType===2&&
    g.gameState===(archive?'OFF':'FUT')&&Date.parse(g.startTimeUTC)>=day-8*H&&Date.parse(g.startTimeUTC)<day+16*H);
  if(!games.length)return [];
  const season=games[0].season;
  assert(/^\d{8}$/.test(season),'bad_season');
  const board=api+'skater-stats-leaders/'+season+'/2?categories=goals&limit=100';
  const {goals}=await read.json(board);
  return games.flatMap(g=>{
    const {homeTeam:h,awayTeam:a}=g;
    if(!Number.isSafeInteger(g.id)||g.season!==season||![h,a].every(t=>/^[A-Z]{2,4}$/.test(t.abbrev)&&Number.isInteger(t.id)))return [];
    const leader=goals.filter(p=>Number.isInteger(p.id)&&[h.abbrev,a.abbrev].includes(p.teamAbbrev)&&p.value>0)
      .sort((x,y)=>y.value-x.value)[0];
    if(!leader)return [];
    const who=leader.firstName.default+' '+leader.lastName.default,opp=leader.teamAbbrev===h.abbrev?a.abbrev:h.abbrev;
    if(!/^[\p{L}\p{M} .'’-]{2,42}$/u.test(who))return [];
    const t=Date.parse(g.startTimeUTC),label='NHL · '+new Date(t+9*H).toISOString().slice(5,16).replace('-','/').replace('T',' ')+' KST · ';
    return [metric('nhl-goals','sports','NHL',url,t,t+4*H,0,
      [label+who+', '+opp+'전에서 골을 넣을까요?',label+'Will '+who+' score against '+opp+'?',
       label+who+'は'+opp+'戦で得点する？',label+who+' có ghi bàn vào lưới '+opp+' không?'],
      ['연장 포함 · 승부치기 제외, 결장 시 아니요','Includes overtime, excludes shootouts · No appearance counts as No',
       '延長を含む · シュートアウトを除く。欠場は「いいえ」','Tính hiệp phụ, không tính loạt luân lưu · Không ra sân tính là Không'],
      {route:'hockeyGoal',key:'nhl',gameId:String(g.id),homeId:h.id,awayId:a.id,home:h.abbrev,away:a.abbrev,
       player:who,playerId:leader.id,team:leader.teamAbbrev,season,secondary:api+'gamecenter/'+g.id+'/boxscore'})];
  });
}
export async function scoreHockeyGoal(m,read){
  const games=(await read.json(m.sourceUrl)).games.filter(x=>String(x.id)===m.gameId);
  const box=await read.json(m.secondary);
  assert(games.length===1&&box.limitedScoring===false,'incomplete_box');
  const g=games[0];
  for(const x of [g,box]){
    assert(String(x.id)===m.gameId&&x.gameType===2&&x.season===m.season&&Date.parse(x.startTimeUTC)===m.t&&
      x.gameState==='OFF'&&x.gameScheduleState==='OK'&&x.homeTeam.id===m.homeId&&x.awayTeam.id===m.awayId&&
      x.homeTeam.abbrev===m.home&&x.awayTeam.abbrev===m.away,'not_final');
  }
  const end=g.gameOutcome.lastPeriodType;
  assert(['REG','OT','SO'].includes(end)&&box.gameOutcome.lastPeriodType===end&&g.homeTeam.score!==g.awayTeam.score,'not_final');
  assert(g.goals.every(x=>['REG','OT','SO'].includes(x.periodDescriptor.periodType)),'invalid_period');
  const events=g.goals.filter(x=>x.periodDescriptor.periodType!=='SO');
  assert(events.every(x=>Number.isSafeInteger(x.playerId)&&[m.home,m.away].includes(x.teamAbbrev)),'incomplete_goals');
  for(const side of ['homeTeam','awayTeam']){
    const {abbrev,score}=g[side];
    const {forwards,defense,goalies}=box.playerByGameStats[side];
    const players=[...forwards,...defense];
    const goals=events.filter(x=>x.teamAbbrev===abbrev);
    const shootout=end==='SO'&&score===Math.max(g.homeTeam.score,g.awayTeam.score);
    assert(Number.isInteger(score)&&score===box[side].score&&goals.length===score-Number(shootout)&&
      forwards.length&&defense.length&&players.every(p=>Number.isInteger(p.goals)&&p.goals>=0)&&
      goals.every(x=>players.some(p=>p.playerId===x.playerId)||goalies.some(p=>p.playerId===x.playerId))&&
      players.every(p=>p.goals===goals.filter(x=>x.playerId===p.playerId).length),'inconsistent_stats');
    if(abbrev!==m.team)assert(!players.some(p=>p.playerId===m.playerId),'wrong_side');
  }
  const value=events.filter(x=>x.playerId===m.playerId).length;
  return {value,detail:{player:m.player,playerId:m.playerId,gameId:m.gameId,goals:value}};
}
