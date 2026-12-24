import {stamp, natureTitle} from './metric-copy.mjs';
import assert from 'node:assert/strict';
const H=3600000,D=24*H;
const iso=t=>new Date(t).toISOString(),date=t=>iso(t).slice(0,10);
const quake='https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson';
const flare='https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json';
export const netflix='https://www.netflix.com/tudum/top10/data/all-weeks-global.tsv';
const series={nasdaq:'NASDAQCOM',sp500:'SP500',jobs:'CES0000000001',cpi:'CUUR0000SA0'};
export const fred=id=>'https://fred.stlouisfed.org/graph/fredgraph.csv?id='+series[id];
export const bls=id=>'https://api.bls.gov/publicAPI/v1/timeseries/data/'+series[id];
export const calendar=id=>'https://www.bls.gov/schedule/news_release/'+(id==='jobs'?'empsit':'cpi')+'.htm';
export const metricHosts=[quake,flare,netflix,fred('nasdaq'),bls('jobs'),calendar('jobs')];
export function metric(symbol,category,source,sourceUrl,t,at,threshold,titles,rules,extra={}){
  assert(Number.isFinite(threshold)&&at>t,'bad_metric');
  const text={};
  for(const [i,[lang,left,right]] of [['ko','아니요','예'],['en','No','Yes'],['ja','いいえ','はい'],['vi','Không','Có']].entries())
    text[lang]={title:titles[i],rule:source+' · '+rules[i],left,right,settle:stamp(at,lang)};
  return {symbol,category,source,sourceUrl,t,at,threshold,level:String(threshold),text,route:'metric',price:null,votes:[0,0],...extra};
}
function usgs(doc,after){
  assert(Number.isFinite(doc.metadata?.generated)&&doc.type==='FeatureCollection'&&doc.metadata.status===200&&doc.features.length>0&&doc.metadata.count===doc.features.length&&doc.metadata.generated>=after&&
    doc.features.every(f=>Number.isFinite(f.properties.time)&&Number.isFinite(f.properties.mag)),'incomplete_quake_feed');
  return doc.features;
}
const rays=rows=>rows.filter(r=>r.energy==='0.1-0.8nm'&&Number.isFinite(r.flux)&&r.flux>=0&&r.electron_contaminaton!==true&&r.electron_contamination!==true);
export async function nature(id,t,read,now){
  const start=stamp(t);
  if(id==='quake'){
    usgs(await read.json(quake),now-H);
    return metric(id,'world','USGS',quake,t,t+7*H,0,
      [start+'부터 6시간 동안 전 세계에서 규모 5.0 이상 지진이 발생할까요?',start+' · Will there be a magnitude 5.0+ earthquake worldwide in the next 6 hours?',natureTitle('quake',t,'ja'),natureTitle('quake',t,'vi')],
      ['최초 판정 시점의 전 세계 목록 · 발생 시각 기준','Global catalog at first check · Origin time','初回判定時の世界の観測一覧 · 発生時刻基準','Danh mục toàn cầu khi đối chiếu lần đầu · Theo giờ xảy ra']);
  }
  const data=rays(await read.json(flare));
  assert(data.some(r=>Date.parse(r.time_tag)>=now-H),'stale_xray');
  return metric(id,'world','NOAA GOES',flare,t,t+4*H,0,
    [start+'부터 3시간 안에 태양 X선이 C1 이상에 도달할까요?',start+' · Will solar X-rays reach C1 or higher in the next 3 hours?',natureTitle('flare',t,'ja'),natureTitle('flare',t,'vi')],
    ['1분 관측치 · 0.1–0.8 nm · 1 µW/m² 이상','1-minute flux · 0.1–0.8 nm · ≥1 µW/m²','1分値 · 0.1–0.8 nm · 1 µW/m²以上','Số liệu từng phút · 0,1–0,8 nm · ≥1 µW/m²']);
}
function closes(raw,id){
  const [header,...rows]=raw.trim().split(/\r?\n/);
  assert(header==='observation_date,'+series[id],'invalid_series');
  return rows.map(row=>row.split(',')).filter(([d,v])=>/^\d{4}-\d\d-\d\d$/.test(d)&&Number(v)>0&&Number.isFinite(Number(v)));
}
// No prediction on weekends, full exchange holidays or announced closures without a reference.
function trading(t){
  const d=new Date(t),n=d.getUTCDay(),k=d.getUTCDate(),m=d.getUTCMonth()+1;
  if(!n||n===6||m===1&&n===1&&k>=15&&k<=21||m===2&&n===1&&k>=15&&k<=21||m===5&&n===1&&k>=25||
    m===9&&n===1&&k<=7||m===11&&n===4&&k>=22&&k<=28)return false;
  if([[1,1],[6,19],[7,4],[12,25]].some(([month,day])=>m===month&&(k===day||n===1&&k===day+1||n===5&&k===day-1)))return false;
  // Good Friday is two days before Gregorian Easter.
  const year=d.getUTCFullYear(),a=year%19,b=Math.floor(year/100),c=year%100;
  const h=(19*a+b-Math.floor(b/4)-Math.floor((b-Math.floor((b+8)/25)+1)/3)+15)%30;
  const l=(32+2*(b%4)+2*Math.floor(c/4)-h-c%4)%7;
  const offset=h+l-7*Math.floor((a+11*h+22*l)/451)+114;
  return t!==Date.UTC(year,Math.floor(offset/31)-1,offset%31+1)-2*D;
}
export async function indexMarket(id,day,read){
  if(!trading(day))return;
  const url=fred(id);
  const ref=closes(await read.raw(url),id).filter(([d])=>d<date(day)).at(-1);
  assert(ref&&day-Date.parse(ref[0])<=6*D,'no_previous_close');
  const name=id==='nasdaq'?'Nasdaq Composite':'S&P 500',s=date(day)+' '+name,v=Number(ref[1]);
  return metric(id,'markets','FRED',url,day+13*H,day+25*H,v,
    [s+' 종가가 '+v+'을 넘을까요?',s+' · Will the closing value exceed '+v+'?',date(day).slice(5).replace('-','月')+'日の'+name+'の終値は'+v+'を超えますか？','Ngày '+date(day).slice(8)+'/'+date(day).slice(5,7)+', chỉ số '+name+' có đóng cửa trên '+v.toLocaleString('vi-VN',{maximumFractionDigits:20})+' điểm không?'],
    ['미국 거래일 · 종가 기준','US trading date · Closing index','米国取引日 · 終値','Ngày giao dịch Mỹ · Điểm đóng cửa'],{day,referenceDate:ref[0]});
}
function release(raw,day){
  const entries=[...raw.matchAll(/<td>\s*([A-Za-z]+ \d{4})\s*<\/td>\s*<td>\s*([A-Za-z.]+ \d+, \d{4})\s*<\/td>\s*<td>\s*08:30 AM\s*<\/td>/gi)];
  const row=entries.find(m=>Date.parse(m[2]+' UTC')===day);
  return row&&date(Date.parse('1 '+row[1]+' UTC')).slice(0,7);
}
function seriesRows(doc,id){
  const s=doc.Results?.series?.[0];
  assert(doc.status==='REQUEST_SUCCEEDED'&&s?.seriesID===series[id],'wrong_series');
  return s.data.filter(r=>/^M(0[1-9]|1[0-2])$/.test(r.period)&&Number(r.value)>0).map(r=>[r.year+'-'+r.period.slice(1),Number(r.value)]);
}
export async function releaseMarket(id,day,read){
  const secondary=calendar(id),month=release(await read.raw(secondary),day);
  if(!month)return;
  const ref=date(Date.parse(month+'-01')-D).slice(0,7);
  const url=bls(id),rows=seriesRows(await read.json(url),id);
  assert(rows[0][0]===ref,'release_not_upcoming');
  const v=rows[0][1],s=month+' ',jobs=id==='jobs';
  const names=jobs?['미국 비농업 고용(천 명)','US nonfarm payrolls (thousands)','米非農業部門雇用者数（千人）','Việc làm phi nông nghiệp Mỹ (nghìn người)']:['미국 CPI-U','US CPI-U','米CPI-U','CPI-U Mỹ'];
  return metric(id,'markets','BLS',url,day+12*H,day+16*H,v,
    [s+names[0]+' 지표가 '+v+' 초과일까요?',s+names[1]+' · Above '+v+'?',s+names[2]+'は'+v+'を超える？',s+names[3]+' có vượt '+String(v).replace('.',',')+' không?'],
    [jobs?'계절조정 고용 총계':'계절조정 전 종합지수',jobs?'Seasonally adjusted total':'All items · Not seasonally adjusted',jobs?'季節調整済み総数':'季節調整前・総合',jobs?'Tổng đã điều chỉnh mùa vụ':'Chỉ số chung chưa điều chỉnh mùa vụ'],{secondary,month,day});
}
function leaders(raw){
  assert(raw.startsWith('week\tcategory\tweekly_rank\t'),'invalid_top10');
  return raw.split(/\r?\n/).map(row=>row.split('\t')).filter(r=>r[1]==='Films (English)'&&r[2]==='1'&&Number(r[7])>0);
}
export async function top10(day,read){
  if(new Date(day).getUTCDay()!==2)return;
  const week=date(day-2*D),prev=date(day-9*D),rows=leaders(await read.raw(netflix));
  assert(rows[0]?.[0]===prev,'stale_ranking');
  const v=Number(rows[0][7]);
  return metric('netflix-top','culture','Netflix',netflix,day+6*H,day+23*H,v,
    [week+' 종료 주 넷플릭스 영어 영화 1위가 '+v+'뷰를 넘을까요?',week+' week ending · Will the #1 English film exceed '+v+' views on Netflix?',week+'終了週、Netflix英語映画1位は'+v+'ビューを超える？','Tuần kết thúc '+week+', phim tiếng Anh số 1 Netflix có vượt '+v+' lượt xem không?'],
    ['글로벌 주간 조회 수','Global weekly views','全世界の週間ビュー','Lượt xem toàn cầu trong tuần'],{week});
}
export async function readMetric(m,read){
  const {symbol:id,t,sourceUrl:url}=m;
  if(id==='quake'){
    const doc=await read.json(url);
    const rows=usgs(doc,t+6*H).filter(f=>f.properties.time>=t&&f.properties.time<t+6*H&&f.properties.mag>=5);
    assert(doc.metadata.generated<=t+D,'window_lost');
    return {value:rows.length,detail:{events:rows.map(f=>f.id)}};
  }
  if(id==='flare'){
    const rows=rays(await read.json(url)).filter(r=>Date.parse(r.time_tag)>=t&&Date.parse(r.time_tag)<t+3*H);
    const minutes=new Set(rows.map(r=>Math.floor(Date.parse(r.time_tag)/60000)));
    assert(rows.length===180&&minutes.size===180,'missing_minutes');
    return {value:rows.filter(r=>r.flux>=1e-6).length,detail:{peak:Math.max(...rows.map(r=>r.flux))}};
  }
  if(id==='netflix-top'){
    const rows=leaders(await read.raw(url)).filter(r=>r[0]===m.week);
    assert(rows.length===1,'missing_ranking');
    return {value:Number(rows[0][7]),detail:{week:m.week,title:rows[0][3]}};
  }
  const index=['nasdaq','sp500'].includes(id);
  assert(index||['cpi','jobs'].includes(id),'unknown_metric');
  const period=index?date(m.day):m.month;
  if(!index)assert(release(await read.raw(m.secondary),m.day)===period,'release_rescheduled');
  const rows=(index?closes(await read.raw(url),id):seriesRows(await read.json(url),id)).filter(row=>row[0]===period);
  assert(rows.length===1,'missing_observation');
  return {value:Number(rows[0][1]),detail:{period,series:series[id]}};
}
