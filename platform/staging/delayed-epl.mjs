import {optional,officialFinal,broadcaster} from './epl-scores.mjs';
import assert from 'node:assert/strict';
const name=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[.\s]+/gu,'');
function one(rows,test){
  const hits=rows?.filter(test);
  assert(hits?.length===1,'alternate_not_unique');
  return hits[0];
}
// The league may leave finished=false until a whole gameweek is reviewed.
// Only corroborate positive scorer records. Absence from a feed is never a No.
export async function corroborateGoal(m,g,home,minutes,value,read,urls){
  assert(g.finished===false&&g.finished_provisional===true&&g.provisional_start_time===false&&
    (minutes===null||minutes>0)&&Number.isSafeInteger(m.playerId)&&m.playerId>0&&Number.isSafeInteger(value)&&value>0,'not_final');
  const date=new Date(m.t).toISOString().slice(0,10).replaceAll('-','');
  const history='https://fantasy.premierleague.com/api/element-summary/'+m.playerId+'/';
  const board='https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates='+date;
  const [stats,espn]=await Promise.all([optional(read.json(history)),optional(read.json(board))]);
  assert(stats||minutes!==null,'player_stats_unavailable');
  if(stats){
    const record=one(stats.history,x=>String(x.fixture)===m.gameId&&x.element===m.playerId&&x.round===m.week&&
      x.was_home===home&&x.opponent_team===(home?m.awayId:m.homeId)&&Date.parse(x.kickoff_time)===m.t);
    assert(record.goals_scored===value&&Number.isSafeInteger(record.minutes)&&record.minutes>0&&
      (minutes===null||record.minutes===minutes)&&record.team_h_score===g.team_h_score&&
      record.team_a_score===g.team_a_score,'source_conflict');
    urls.push(history);
  }
  if(!stats||!espn||minutes===null)await officialFinal(m,g,read,urls);
  if(!espn)return broadcaster(m,g,home,value,read,urls);
  assert(espn.leagues?.length===1&&espn.leagues[0].slug==='eng.1','wrong_league');
  const event=one(espn.events,e=>Date.parse(e.date)===m.t&&e.competitions?.length===1&&
    e.competitions[0].competitors?.some(t=>t.homeAway==='home'&&t.team.shortDisplayName===m.home)&&
    e.competitions[0].competitors?.some(t=>t.homeAway==='away'&&t.team.shortDisplayName===m.away));
  const c=event.competitions[0];
  assert(!c.neutralSite&&event.timeValid!==false&&[event,c].every(x=>x.status?.type?.completed===true&&
    x.status.type.name==='STATUS_FULL_TIME'&&x.status.type.state==='post'),'not_final');
  const a=one(c.competitors,x=>x.homeAway==='home'),b=one(c.competitors,x=>x.homeAway==='away');
  assert(String(a.score)===String(g.team_h_score)&&String(b.score)===String(g.team_a_score),'source_conflict');
  assert(a.team.id&&b.team.id&&a.team.id!==b.team.id,'fixture_changed');
  const plays=c.details.filter(d=>d.scoringPlay);
  assert(plays.length===g.team_h_score+g.team_a_score&&plays.every(d=>d.ownGoal===false&&d.shootout===false&&
    d.scoreValue===1&&d.athletesInvolved?.length===1&&d.athletesInvolved[0].team?.id===d.team.id),'incomplete_scores');
  for(const team of [a,b])assert(plays.filter(p=>p.team.id===team.team.id).length===Number(team.score),'incomplete_scores');
  const scorers=plays.filter(d=>d.team.id===(home?a:b).team.id).map(d=>d.athletesInvolved[0])
    .filter(p=>p.id&&name(p.shortName)===name(m.player));
  assert(scorers.length===value&&new Set(scorers.map(p=>p.id)).size===1,'alternate_not_unique');
  urls.push(board);
  return {game:event.id,scorer:scorers[0].id};
}
