import {parseScores,scoreSource} from './score-feeds.mjs';
import assert from 'node:assert/strict';
const H=3600000;
const date=t=>new Date(t).toISOString().slice(0,10);
const leagues={
  'serie-a':['Serie A','ita.1'],bundesliga:['Bundesliga','ger.1'],'la-liga':['LaLiga','esp.1'],
  'ligue-1':['Ligue 1','fra.1'],'j-league':['J1 League','jpn.1'],mls:['MLS','usa.1'],
  saudi:['Saudi Pro League','ksa.1'],'k-league':['K League','kleague','kfootball'],
  kbo:['KBO','kbo','kbaseball'],npb:['NPB','npb','wbaseball'],
};
const provider=(key,t)=>{
  const [,slug,group]=leagues[key],day=date(t);
  return group?'https://api-gw.sports.naver.com/schedule/games?fields=basic&upperCategoryId='+group+'&categoryId='+slug+'&fromDate='+day+'&toDate='+day+'&size=100':
    'https://site.api.espn.com/apis/site/v2/sports/soccer/'+slug+'/scoreboard?dates='+day.replaceAll('-','');
};
const clean=x=>typeof x==='string'&&/^[\p{L}\p{M}\d .’'&()-]{1,36}$/u.test(x);
function parse(key,doc,final){
  const [,slug,group]=leagues[key];
  if(group){
    assert(doc.success&&doc.code===200&&Array.isArray(doc.result.games),'missing_schedule');
    return doc.result.games.filter(g=>g.categoryId===slug&&g.cancel===false&&g.suspended===false&&!g.neutralGround&&
      (final?g.statusCode==='RESULT':g.statusCode==='BEFORE')).map(g=>({
      id:g.gameId,t:Date.parse(g.gameDateTime+'+09:00'),home:g.homeTeamName,away:g.awayTeamName,
      homeId:g.homeTeamCode,awayId:g.awayTeamCode,a:g.homeTeamScore,b:g.awayTeamScore,winner:g.winner
    }));
  }
  assert(doc.leagues?.some(l=>l.slug===slug),'wrong_league');
  return doc.events.flatMap(g=>{
    const c=g.competitions?.[0],s=g.status?.type;
    if(!c||c.neutralSite||g.timeValid===false||!s)return [];
    if(final?!(s.completed&&s.state==='post'&&['STATUS_FINAL','STATUS_FULL_TIME'].includes(s.name)):
      !(s.state==='pre'&&s.name==='STATUS_SCHEDULED'&&!s.completed))return [];
    const side=k=>c.competitors.find(x=>x.homeAway===k);
    const a=side('home'),b=side('away');
    if(!a||!b)return [];
    return [{id:g.id,t:Date.parse(g.date),home:a.team.shortDisplayName,away:b.team.shortDisplayName,
      homeId:a.team.id,awayId:b.team.id,a:a.score,b:b.score}];
  });
}
export async function competition(key,day,read,archive=false,feed='primary'){
  const [preferred,endpoint]=scoreSource(key,day);
  const primary=feed==='primary';
  const url=primary?endpoint:provider(key,day);
  const [name,,group]=leagues[key];
  const source=primary?preferred:group?'NAVER Sports':'ESPN';
  const games=primary?parseScores(key,day,await read.raw(url),archive):parse(key,await read.json(url),archive);
  return games.filter(g=>g.id&&g.homeId&&g.awayId&&g.homeId!==g.awayId&&clean(g.home)&&clean(g.away)&&
    g.t>=day-8*H&&g.t<day+22*H).map(g=>{
    const {t,home,away,homeId,awayId}=g,baseball=['kbo','npb'].includes(key);
    const stamp=x=>new Date(x+9*H).toISOString().slice(5,16).replace('-','/').replace('T',' ')+' KST';
    const at=t+(baseball?5:3)*H,when=name+' '+stamp(t);
    const line=(title,left,right,rule)=>({title,left,right,rule:source+' · '+rule,settle:stamp(at)});
    // For Korean feeds retain the provider's team names and explicit team codes in other locales.
    const codes=group&&source!=='NPB'&&source!=='LiveScore';
    const h=codes?home+' ('+homeId+')':home,a=codes?away+' ('+awayId+')':away;
    const text={
      ko:line(when+' · '+home+' vs '+away+', 홈팀이 이길까요?','아니요','예',baseball?'연장 포함 · 무승부는 아니요':'무승부는 아니요'),
      en:line(when+' · Will '+h+' beat '+a+' at home?','No','Yes',baseball?'Includes extra innings · Tie counts as No':'Draw counts as No'),
      ja:line(when+' · '+h+' vs '+a+'、ホームチームが勝つ？','いいえ','はい',baseball?'延長を含む · 引き分けは「いいえ」':'引き分けは「いいえ」'),
      vi:line(when+' · Chủ nhà '+h+' có thắng '+a+' không?','Không','Có',baseball?'Tính cả hiệp phụ · Hòa tính là “Không”':'Hòa tính là “Không”')
    };
    return {category:'sports',symbol:key,route:'competition',gameId:String(g.id),homeId,awayId,home,away,
      source,sourceUrl:url,day,t,at,feed,threshold:0,level:'0',price:null,votes:[0,0],text};
  });
}
export async function scoreCompetition(m,read){
  const primary=m.feed==='primary';
  assert((primary?scoreSource(m.symbol,m.day)[1]:provider(m.symbol,m.day))===m.sourceUrl,'wrong_schedule');
  const games=primary?parseScores(m.symbol,m.day,await read.raw(m.sourceUrl),true):parse(m.symbol,await read.json(m.sourceUrl),true);
  const rows=games.filter(g=>String(g.id)===m.gameId);
  assert(rows.length===1,'not_final');
  const g=rows[0];
  assert(g.t===m.t&&g.homeId===m.homeId&&g.awayId===m.awayId&&g.home===m.home&&g.away===m.away,'fixture_changed');
  assert([g.a,g.b].every(s=>/^\d{1,3}$/.test(String(s))),'missing_score');
  const value=Number(g.a)-Number(g.b);
  if(g.winner)assert(g.winner===(value>0?'HOME':value<0?'AWAY':'DRAW'),'source_conflict');
  return {value,detail:{home:m.home,away:m.away,homeScore:+g.a,awayScore:+g.b}};
}
export async function competitions(day,read){
  const results=await Promise.allSettled(Object.keys(leagues).map(async key=>{
    try{return await competition(key,day,read)}
    catch{return competition(key,day,read,false,'secondary')}
  }));
  return results.flatMap(r=>r.status==='fulfilled'?r.value:[]);
}

// Find the same fixture on the other configured schedule after a publication delay.
// Different feed IDs are expected. Never substitute this for the published source.
export async function corroborateCompetition(m,read){
  const primary=m.feed!=='primary';
  const url=primary?scoreSource(m.symbol,m.day)[1]:provider(m.symbol,m.day);
  const games=primary?parseScores(m.symbol,m.day,await read.raw(url),true):parse(m.symbol,await read.json(url),true);
  const normal=s=>String(s).normalize('NFKC').trim().toLowerCase();
  const rows=games.filter(g=>g.t===m.t&&normal(g.home)===normal(m.home)&&normal(g.away)===normal(m.away));
  if(rows.length!==1||![rows[0].a,rows[0].b].every(x=>/^\d{1,3}$/.test(String(x))))return null;
  return {url,homeScore:Number(rows[0].a),awayScore:Number(rows[0].b)};
}
