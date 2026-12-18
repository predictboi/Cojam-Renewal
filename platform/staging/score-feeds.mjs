import assert from 'node:assert/strict';
const date=t=>new Date(t).toISOString().slice(0,10);
const digits=t=>date(t).replaceAll('-','');
const soccer={
  'serie-a':['Italy','Serie A'],bundesliga:['Germany','Bundesliga'],'la-liga':['Spain','LaLiga'],
  'ligue-1':['France','Ligue 1'],'j-league':['Japan','J1 League'],mls:['USA','MLS'],
  saudi:['Saudi Arabia','Saudi Professional League'],'k-league':['Republic of Korea','K-League 1']
};
const kbo='https://www.koreabaseball.com/ws/Main.asmx/GetKboGameList';
const npb='https://npb.jp/games/';
const live='https://prod-public-api.livescore.com/v1/api/app/date/soccer/';
export const scoreHosts=[kbo,npb,live];
export function requestSpec(url){
  if(!url.startsWith(kbo))return [url,{}];
  const d=new URL(url).searchParams.get('date');
  assert(/^\d{8}$/.test(d)&&url===kbo+'?date='+d,'invalid_date');
  // KBO's public scoreboard takes its date in a form body.
  return [kbo,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8',
    Referer:'https://www.koreabaseball.com/Schedule/Schedule.aspx'},body:'leId=1&srId=0&date='+d}];
}
export function scoreSource(key,t){
  if(key==='kbo')return ['KBO',kbo+'?date='+digits(t)];
  if(key==='npb')return ['NPB',npb+date(t).slice(0,4)+'/schedule_'+date(t).slice(5,7)+'_detail.html'];
  assert(Object.hasOwn(soccer,key),'unknown_league');
  return ['LiveScore',live+digits(t)+'/0?MD=1'];
}
function japan(body,day,final){
  const d=digits(day).slice(4);
  const rows=body.matchAll(new RegExp('<tr id="date'+d+'"[^>]*>([\\s\\S]*?)</tr>','g'));
  const out=[];
  for(const [,row] of rows){
    const field=name=>row.match(new RegExp('<div class="'+name+'">([^<]*)</div>'))?.[1]?.trim();
    const home=field('team1'),away=field('team2'),time=field('time'),a=field('score1'),b=field('score2');
    if(!home||!away||!/^\d\d?:\d\d$/.test(time)||field('state')!=='-'||/中止|延期|中断|ノーゲーム|サスペンデッド/.test(row))continue;
    const result=/href="\/scores\/\d{4}\/\d{4}\/[^"]+\/"/.test(row)&&/^\d+$/.test(a)&&/^\d+$/.test(b)&&(/勝：/.test(row)||/引き分け|引分/.test(row));
    if(final?!result:![a,b].every(s=>s===''||s==='&nbsp;'))continue;
    const t=Date.parse(date(day)+'T'+time.padStart(5,'0')+':00+09:00');
    out.push({id:[digits(day),home,away,t].join('-'),t,home,away,homeId:home,awayId:away,a,b});
  }
  return out;
}
export function parseScores(key,day,raw,final){
  if(key==='npb')return japan(raw,day,final);
  const doc=JSON.parse(raw);
  if(key==='kbo')return doc.game.filter(g=>g.G_DT===digits(day)&&g.LE_ID===1&&g.SR_ID===0&&g.CANCEL_SC_ID==='0'&&
    (final?g.GAME_STATE_SC==='3'&&g.GAME_RESULT_CK===1:g.GAME_STATE_SC==='1'&&!Number(g.GAME_RESULT_CK)))
    .map(g=>({id:g.G_ID,t:Date.parse(date(day)+'T'+g.G_TM+':00+09:00'),home:g.HOME_NM,away:g.AWAY_NM,
      homeId:g.HOME_ID,awayId:g.AWAY_ID,a:g.B_SCORE_CN,b:g.T_SCORE_CN}));
  const [country,name]=soccer[key];
  return doc.Stages.filter(s=>s.Cnm===country&&s.Snm===name).flatMap(s=>s.Events).flatMap(g=>{
    const a=g.T1?.[0],b=g.T2?.[0],d=String(g.Esd);
    if(!a||!b||g.Eps!==(final?'FT':'NS')||!d.startsWith(digits(day))||!/^\d{14}$/.test(d))return [];
    return [{id:g.Eid,t:Date.parse(date(day)+'T'+d.slice(8,10)+':'+d.slice(10,12)+':00Z'),
      home:a.Nm,away:b.Nm,homeId:a.ID,awayId:b.ID,a:g.Tr1,b:g.Tr2}];
  });
}
