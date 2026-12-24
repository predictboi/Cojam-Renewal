import {displayMetric} from './metric-copy.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseArt} from './art-choice.mjs';
import {competition,scoreCompetition} from './competitions.mjs';
import {reader,observe,D,H} from './topics.mjs';
import {readMetric,releaseMarket,indexMarket,nature,top10} from './metrics.mjs';
import {chainQuestion,readChain} from './eth-events.mjs';
import {topicVi} from './topic-vi.mjs';
const day=Date.UTC(2026,11,10);
const stub=x=>reader(async u=>typeof x==='function'?x(u):JSON.stringify(x));
test('art is randomly chosen without repeating the last version for the same market',()=>{
  for(let i=0;i<3;i++){
    const next=chooseArt({symbol:'ecb',c:'JPY'},[{symbol:'ecb',c:'USD',variant:2},{symbol:'ecb',c:'JPY',variant:i}]);
    assert([0,1,2].includes(next)&&i!==next);
  }
});
test('KBO scheduled, final, tie, suspended, swapped team and conflicting winner',async()=>{
  const game={gameId:'45',gameDateTime:'2026-12-10T17:00:00',statusCode:'BEFORE',categoryId:'kbo',cancel:false,suspended:false,
    homeTeamName:'한화',awayTeamName:'키움',homeTeamCode:'HH',awayTeamCode:'WO'};
  const get=()=>stub({success:true,code:200,result:{games:[game]}});
  const [m]=await competition('kbo',day,get(),false,'secondary');
  assert(m.text.vi.rule&&m.text.ja.title);
  await assert.rejects(scoreCompetition(m,get()),/not_final/);
  Object.assign(game,{statusCode:'RESULT',homeTeamScore:3,awayTeamScore:3,winner:'DRAW'});
  assert.equal((await observe(m,day+D,get())).value,0);
  game.homeTeamScore=4;
  await assert.rejects(scoreCompetition(m,get()),/source_conflict/);
  game.winner='HOME';game.suspended=true;
  await assert.rejects(scoreCompetition(m,get()),/not_final/);
  game.suspended=false;game.homeTeamCode='SS';
  await assert.rejects(scoreCompetition(m,get()),/fixture_changed/);
});
test('ESPN rejects moved games and absent final scores',async()=>{
  const pair=['home','away'].map((homeAway,i)=>({homeAway,team:{id:String(i+1),shortDisplayName:i?'B':'A'}}));
  const g={id:'15',date:new Date(day+H).toISOString(),status:{type:{state:'pre',name:'STATUS_SCHEDULED'}},competitions:[{competitors:pair}]};
  const get=()=>stub({leagues:[{slug:'ita.1'}],events:[g]});
  const [m]=await competition('serie-a',day,get(),false,'secondary');
  g.status.type={state:'post',name:'STATUS_FULL_TIME',completed:true};
  await assert.rejects(scoreCompetition(m,get()),/missing_score/);
  pair[0].score='3';pair[1].score='2';
  assert.equal((await scoreCompetition(m,get())).value,1);
  g.date=new Date(day+2*H).toISOString();
  await assert.rejects(scoreCompetition(m,get()),/fixture_changed/);
});
test('BLS uses exact month and calendar, never a previous value on publication delay',async()=>{
  const rows=[{year:'2026',period:'M10',value:'320.00'}];
  const get=()=>stub(u=>u.includes('schedule')?'<td>November 2026</td><td>Dec. 10, 2026</td><td>08:30 AM</td>':
    JSON.stringify({status:'REQUEST_SUCCEEDED',Results:{series:[{seriesID:'CUUR0000SA0',data:rows}]}}));
  const m=await releaseMarket('cpi',day,get());
  assert.equal(m.threshold,320);
  await assert.rejects(readMetric(m,get()),/missing_observation/);
  rows.unshift({year:'2026',period:'M11',value:'325.75'});
  assert.equal((await readMetric(m,get())).value,325.75);
  assert.equal(await releaseMarket('cpi',day+D,get()),undefined);
});
test('index and streaming observations must match the designated day and week',async()=>{
  const csv='observation_date,SP500\n2026-12-09,7000\n';
  const m=await indexMarket('sp500',day,stub(()=>csv));
  assert.match(m.text.vi.title,/10\/12.*S&P 500.*7\.000/);
  await assert.rejects(readMetric(m,stub(()=>csv)),/missing_observation/);
  assert.equal((await readMetric(m,stub(()=>csv+'2026-12-10,7200'))).value,7200);
  const old='week\tcategory\tweekly_rank\tshow_title\tseason_title\tweekly_hours_viewed\truntime\tweekly_views\n2026-12-06\tFilms (English)\t1\tX\t-\t0\t1\t15000000';
  const n=await top10(day+5*D,stub(()=>old));
  await assert.rejects(readMetric(n,stub(()=>old)),/missing_ranking/);
  assert.equal((await readMetric(n,stub(()=>old.replace('12-06','12-13')))).value,15000000);
});
test('partial NOAA and stale USGS never supply a false No',async()=>{
  const feed=Array.from({length:180},(_,i)=>({time_tag:new Date(day+i*60000).toISOString(),flux:i===15?1e-6:0,energy:'0.1-0.8nm'}));
  const m=await nature('flare',day,stub(feed),day);
  assert.match(m.text.ko.title,/12월 10일 09:00 KST부터 3시간.*C1 이상/);
  assert.match(m.text.en.title,/C1 or higher.*3 hours starting at 09:00 KST on Dec 10/);
  assert.match(m.text.vi.title,/3 giờ kể từ 09:00 KST ngày 10\/12.*C1 trở lên/);
  assert.match(m.text.ja.title,/12月10日 09:00 KSTから3時間以内.*C1以上/);
  assert.equal(m.text.vi.settle,'13:00 KST ngày 10/12');
  assert.equal((await readMetric(m,stub(feed))).value,1);
  await assert.rejects(readMetric(m,stub(feed.slice(1))),/missing_minutes/);
  const doc={type:'FeatureCollection',metadata:{generated:day,status:200,count:1},features:[{properties:{mag:4.6,time:day}}]};
  const q=await nature('quake',day,stub(doc),day);
  const late=await nature('quake',day+14*H,stub(doc),day);
  assert.match(late.text.ko.title,/12월 10일 23:00 KST부터 6시간.*규모 5.0 이상/);
  assert.match(late.text.en.title,/magnitude 5.0 or stronger.*6 hours starting at 23:00 KST on Dec 10/);
  assert.match(late.text.vi.title,/6 giờ kể từ 23:00 KST ngày 10\/12.*5,0 trở lên/);
  assert.equal(late.text.vi.settle,'06:00 KST ngày 11/12');
  assert.equal(late.text.ja.settle,'12月11日 06:00 KST');
  await assert.rejects(readMetric(q,stub(doc)),/incomplete_quake_feed/);
});
test('Ethereum requires matching finalized block and log evidence from both nodes',async()=>{
  const m=chainQuestion('whale',100,day);
  const rpc=async(host,method,args)=>method==='eth_getLogs'?[]:{number:args[0]==='finalized'?'0x100':'0x6f',hash:'0x'+'a'.repeat(64)};
  assert.equal((await readChain(m,day+D,rpc)).value,0);
  await assert.rejects(readChain(m,day+D,async()=>({number:2})),/not_final/);
  await assert.rejects(readChain(m,day+D,async(...args)=>{
    const r=await rpc(...args);if(r.hash&&args[0].includes('cloudflare'))r.hash='0x'+'b'.repeat(64);return r;
  }),/source_conflict/);
});
test('published legacy traffic questions still require the exact day and article',async()=>{
  const row={article:'Elon_Musk',access:'all-access',agent:'user',granularity:'daily',
    project:'en.wikipedia',timestamp:'2026121000',views:104};
  const m={symbol:'views-tech',key:row.article,sourceUrl:'legacy',t:day,at:day+30*H,threshold:103};
  assert.equal((await observe(m,day+2*D,stub({items:[row]}))).value,104);
  assert.match(topicVi(m).title,/Elon Musk/);
  await assert.rejects(observe(m,day+2*D,stub({items:[{...row,timestamp:'2026120900'}]})),/incomplete_day/);
});
test('new football feed binds the original league, fixture, kickoff and sides',async()=>{
  const g={Eid:'501',Esd:20261210120000,Eps:'NS',T1:[{Nm:'A',ID:'1'}],T2:[{Nm:'B',ID:'2'}]};
  const get=()=>stub({Stages:[{Cnm:'Japan',Snm:'J1 League',Events:[g]}]});
  const [m]=await competition('j-league',day,get());
  assert.equal(m.source,'LiveScore');
  assert.equal(m.t,day+12*H);
  g.Eps='HT';g.Tr1='2';g.Tr2='1';
  await assert.rejects(scoreCompetition(m,get()),/not_final/);
  g.Eps='FT';
  assert.equal((await scoreCompetition(m,get())).value,1);
  g.Esd=20261210130000;
  await assert.rejects(scoreCompetition(m,get()),/fixture_changed/);
});
test('official KBO requires a recorded final and normal game status',async()=>{
  const g={G_DT:'20261210',G_TM:'17:00',G_ID:'abcd',LE_ID:1,SR_ID:0,CANCEL_SC_ID:'0',GAME_STATE_SC:'1',GAME_RESULT_CK:0,HOME_NM:'LG',AWAY_NM:'KT',HOME_ID:'LG',AWAY_ID:'KT'};
  const get=()=>stub({game:[g]});
  const [m]=await competition('kbo',day,get());
  assert.equal(m.source,'KBO');
  Object.assign(g,{T_SCORE_CN:'2',B_SCORE_CN:'1',GAME_STATE_SC:'3',GAME_RESULT_CK:1});
  assert.equal((await scoreCompetition(m,get())).value,-1);
  g.CANCEL_SC_ID='1';
  await assert.rejects(scoreCompetition(m,get()),/not_final/);
});
test('NPB never infers a result from an in-progress or postponed schedule row',async()=>{
  const row=(a,b,proof)=>stub(()=>'<tr id="date1210" class=""><div class="team1">広島</div><a href="/scores/2026/1210/c-g-02/"><div class="score1">'+a+'</div><div class="state">-</div><div class="score2">'+b+'</div></a><div class="team2">巨人</div><div class="time">14:00</div>'+proof+'</tr>');
  const [m]=await competition('npb',day,row('&nbsp;','&nbsp;',''));
  assert.equal(m.source,'NPB');
  await assert.rejects(scoreCompetition(m,row(1,0,'')),/not_final/);
  await assert.rejects(scoreCompetition(m,row(1,0,'中止')),/not_final/);
  assert.equal((await scoreCompetition(m,row(1,0,'勝：投手'))).value,1);
});

test('localize known legacy prompts without changing archived questions, custom copy or rules', () => {
  const t = Date.UTC(2026,11,25,6);
  const vi = Object.freeze({title:'12/25 15:00 KST · Tia X Mặt Trời có đạt mức C1 trong 3 giờ tiếp theo không?',rule:'≥1 µW/m²',settle:'12/25 19:00 KST'});
  const ja = Object.freeze({title:'12/25 15:00 KSTから3時間以内に太陽X線がC1以上になる？',settle:'12/25 19:00 KST'});
  const text = Object.freeze({vi,ja,en:{title:'Original'}});
  const q = {symbol:'flare', t, at:t+4*H};
  const localized=displayMetric(q,text);
  assert.match(localized.vi.title,/15:00 KST ngày 25\/12.*C1 trở lên/);
  assert.equal(localized.vi.rule,vi.rule);
  assert.equal(localized.vi.settle,'19:00 KST ngày 25/12');
  assert.match(localized.ja.title,/太陽のX線強度はC1以上/);
  assert.equal(localized.en,text.en);
  assert.deepEqual(displayMetric(q,localized),localized);
  assert.deepEqual(displayMetric({...q,t:t+H},text),text);
  assert.deepEqual(displayMetric({...q,symbol:'ecb'},text),text);
  const custom={...vi,title:'Câu hỏi riêng'};
  assert.equal(displayMetric(q,{...text,vi:custom}).vi,custom);
});

test('legacy nature questions name the original observation window in Korean and English',()=>{
  const t=Date.parse('2026-12-25T06:00:00Z');
  const text=Object.freeze({
    ko:Object.freeze({title:'12/25 15:00 KST부터 3시간 안에 태양 X선이 C1 이상에 도달할까요?',rule:'1 µW/m² 이상'}),
    en:Object.freeze({title:'12/25 15:00 KST · Will solar X-rays reach C1 or higher in the next 3 hours?',settle:'12/25 19:00 KST'}),
  });
  const q={symbol:'flare',t,at:t+4*H};
  const copy=displayMetric(q,text);
  assert.match(copy.ko.title,/12월 25일 15:00 KST부터 3시간/);
  assert.equal(copy.ko.rule,text.ko.rule);
  assert.match(copy.en.title,/3 hours starting at 15:00 KST on Dec 25/);
  assert.equal(copy.en.settle,'19:00 KST on Dec 25');
  assert.deepEqual(displayMetric({...q,t:t+H},text),text);
  assert.deepEqual(displayMetric(q,copy),copy);
});
