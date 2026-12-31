// Additional full-time records for delayed fixtures. Transport failures may
// select another provider. Never replace a returned but conflicting record.
import assert from 'node:assert/strict';
export const plMatches='https://sdp-prem-prod.premier-league-prod.pulselive.com/api/v2/matches/';
export const bbcScores='https://www.bbc.com/sport/football/scores-fixtures/';
export async function optional(request){
  try{const v=await request;assert(v,'invalid_source');return v}
  catch(e){
    if(!/^http_(403|404|429|5\d\d)$/.test(e.message)&&e.name!=='TimeoutError'&&e.message!=='fetch failed')throw e;
    return null;
  }
}
export async function officialFinal(m,g,read,urls){
  assert(Number.isSafeInteger(m.code)&&m.code>0,'bad_match_id');
  const url=plMatches+m.code;
  const match=await optional(read.json(url));
  assert(match,'league_match_unavailable');
  const dt=match.kickoff+'Z';
  assert(match.competition==='Premier League'&&match.competitionId==='8'&&match.matchId===String(m.code)&&
    match.period==='FullTime'&&match.resultType==='NormalResult'&&match.matchWeek===m.week&&match.tbc===0&&
    match.kickoffTimezone==='GMT'&&Date.parse(dt)===m.t,'not_final');
  assert(match.homeTeam.shortName===m.home&&match.awayTeam.shortName===m.away&&
    match.homeTeam.score===g.team_h_score&&match.awayTeam.score===g.team_a_score,'source_conflict');
  urls.push(url);
}
function one(items){
  assert(items.length===1,'alternate_not_unique');
  return items[0];
}
function label(s){
  return s.normalize('NFKC').trim().toLowerCase().replace(/^(\p{L})\p{L}*\.?\s+/u,'$1.').replace(/\s/g,'');
}
export async function broadcaster(m,g,home,value,read,urls){
  const day=new Date(m.t).toISOString().slice(0,10);
  const url=bbcScores+day;
  const body=await optional(read.raw(url));
  assert(body,'broadcaster_unavailable');
  // Read only the JSON string, never execute page scripts.
  const raw=one(body.split('window.__INITIAL_DATA__=').slice(1)).split('</script>')[0].trim().replace(/;$/,'');
  const entries=Object.entries(JSON.parse(JSON.parse(raw)).data);
  const [,feed]=one(entries.filter(([k])=>k.startsWith('sport-data-scores-fixtures?')));
  const games=feed.data.eventGroups.flatMap(g=>g.secondaryGroups.flatMap(s=>s.events));
  const event=one(games.filter(e=>e.tournament?.urn==='urn:bbc:sportsdata:football:tournament:premier-league'&&
    Date.parse(e.startDateTime)===m.t&&e.home.shortName===m.home&&e.away.shortName===m.away));
  assert(event.id&&event.status==='PostEvent'&&event.periodLabel.value==='FT'&&event.time.timeCertainty===true,'not_final');
  const goals=(team,n)=>{
    assert(team.score===String(n)&&team.runningScores.fulltime===team.score,'source_conflict');
    const plays=team.actions.filter(a=>a.actionType==='goal').flatMap(a=>a.actions.map(x=>({type:x.type,player:a})));
    assert(plays.length===n&&plays.every(x=>x.type==='Goal'&&x.player.playerUrn),'incomplete_scores');
    return plays.filter(x=>label(x.player.playerName)===label(m.player)).map(x=>x.player.playerUrn);
  };
  const a=goals(event.home,g.team_h_score),b=goals(event.away,g.team_a_score);
  const scorers=home?a:b;
  assert(!(home?b:a).length&&scorers.length===value&&new Set(scorers).size===1,'source_conflict');
  urls.push(url);
  return {provider:'BBC Sport',game:event.id,scorer:scorers[0]};
}
