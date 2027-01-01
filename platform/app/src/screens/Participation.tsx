import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ChevronDown,UsersRound,ChevronLeft,ChevronRight} from 'lucide-react';
import {useLang} from '../i18n';
import {displayTitle} from '../i18n/questionText';
import {useWalletStore} from '../wallet/wallet';
import {post} from '../api/mock/extraClient';
import {requestWithRecovery} from '../api/mock/availability';
import {majority,scores,type Participation as Report} from '../lib/participation';
import {Shell} from '../ui/kit';
import './participation.css';

const words={
  ko:{
    title:"참여 통계",
    week:"최근 7일",
    month:"최근 30일",
    players:"데일리 참여자",
    completed:"5문제 완료",
    completion:"완료율",
    accuracy:"다수 의견 적중률",
    personal:"내 적중률",
    agree:"다수와 일치",
    questions:"문제별 선택",
    mine:"내 답",
    answer:"정답",
    pending:"판정 대기",
    skipped:"참여하지 않음",
    after:"선택 비율은 마감 후 참여자가 {n}명 이상이면 공개해요.",
    minimum:"참여자가 {n}명 미만이라 비율은 공개하지 않아요.",
    count:"참여",
    today:"오늘",
    previous:"이전 날짜",
    next:"다음 날짜",
    rule:"인증 계정만 집계해요. 선택 비율은 마감 후 {n}명 이상 참여한 문제에서 공개해요. 다수 의견 적중률은 정답이 확정된 문제 중 동률을 제외하고 계산해요.",
    signIn:"로그인하면 내 답과 정답을 비교할 수 있어요.",
    failed:"통계를 불러오지 못했어요.",
    retry:"다시 시도",
    empty:"아직 참여 기록이 없어요.",
    insufficient:"집계된 문제가 없어요",
    trend:"참여 추이",
    choose:"날짜 선택",
    tie:"동률",
    majority:"다수 의견",
    loading:"참여 통계를 불러오고 있어요",
    how:"집계 기준",
  },
  en:{
    title:"Participation stats",
    week:"Last 7 days",
    month:"Last 30 days",
    players:"Daily players",
    completed:"All 5 done",
    completion:"Completion",
    accuracy:"Majority accuracy",
    personal:"My accuracy",
    agree:"With majority",
    questions:"Picks by question",
    mine:"My pick",
    answer:"Answer",
    pending:"Pending",
    skipped:"No pick",
    after:"Splits appear after close with at least {n} players.",
    minimum:"At least {n} players needed to show the split.",
    count:"Players",
    today:"Today",
    previous:"Previous day",
    next:"Next day",
    rule:"Only verified accounts count. Splits appear after close for questions with at least {n} players. Majority accuracy excludes ties and pending results.",
    signIn:"Sign in to compare your picks with the answers.",
    failed:"Could not load stats.",
    retry:"Retry",
    empty:"No participation yet.",
    insufficient:"No eligible questions yet",
    trend:"Participation trend",
    choose:"Choose a date",
    tie:"Tie",
    majority:"Majority",
    loading:"Loading stats",
    how:"How we count",
  },
  ja:{
    title:"参加データ",
    week:"過去7日間",
    month:"過去30日間",
    players:"デイリー参加者",
    completed:"全5問に回答",
    completion:"完了率",
    accuracy:"多数派の的中率",
    personal:"自分の的中率",
    agree:"多数派と一致",
    questions:"問題ごとの回答",
    mine:"自分の回答",
    answer:"正解",
    pending:"判定待ち",
    skipped:"未回答",
    after:"参加者が{n}人以上の場合、締め切り後に割合を公開します。",
    minimum:"参加者が{n}人未満のため割合は非公開です。",
    count:"参加者",
    today:"今日",
    previous:"前の日",
    next:"次の日",
    rule:"認証済みのアカウントのみ集計します。回答の割合は参加者が{n}人以上の問題で締め切り後に公開します。多数派の的中率は同票と判定待ちの問題を除いて計算します。",
    signIn:"ログインすると自分の回答と正解を比較できます。",
    failed:"データを取得できませんでした。",
    retry:"再試行",
    empty:"参加記録はまだありません。",
    insufficient:"対象の問題はまだありません",
    trend:"参加者の推移",
    choose:"日付を選択",
    tie:"同票",
    majority:"多数派",
    loading:"集計を読み込み中",
    how:"集計方法",
  },
  vi:{
    title:"Thống kê tham gia",
    week:"7 ngày qua",
    month:"30 ngày qua",
    players:"Người tham gia",
    completed:"Đủ 5 câu",
    completion:"Tỷ lệ hoàn tất",
    accuracy:"Số đông đoán đúng",
    personal:"Tôi đoán đúng",
    agree:"Cùng số đông",
    questions:"Lựa chọn theo câu",
    mine:"Tôi chọn",
    answer:"Đáp án",
    pending:"Chờ kết quả",
    skipped:"Chưa chọn",
    after:"Tỷ lệ sẽ được công bố sau khi đóng nếu có ít nhất {n} người tham gia.",
    minimum:"Cần ít nhất {n} người tham gia để công bố tỷ lệ.",
    count:"Người tham gia",
    today:"Hôm nay",
    previous:"Ngày trước",
    next:"Ngày sau",
    rule:"Chỉ tính tài khoản đã xác thực. Tỷ lệ lựa chọn được công bố sau khi đóng với ít nhất {n} người tham gia. Độ chính xác của số đông không tính câu hòa hoặc chưa có kết quả.",
    signIn:"Đăng nhập để so sánh lựa chọn của bạn với đáp án.",
    failed:"Không thể tải thống kê.",
    retry:"Thử lại",
    empty:"Chưa có dữ liệu tham gia.",
    insufficient:"Chưa có câu đủ điều kiện",
    trend:"Xu hướng tham gia",
    choose:"Chọn ngày",
    tie:"Hòa",
    majority:"Số đông",
    loading:"Đang tải thống kê",
    how:"Cách tính",
  },
};
async function load(key:string,lang:string,signal:AbortSignal):Promise<Report>{
  const body={action:'participation',lang};
  if(key!=='public')return post(key,body,signal);
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(12000)]);
  const res=await requestWithRecovery(()=>fetch('/qa/extra',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
    headers:{'content-type':'application/json','x-cojam-extra':'1'},body:JSON.stringify(body),signal:deadline}),deadline,'participation');
  if(!res.ok)throw Error(String(res.status));
  return res.json();
}
const percent=(n:number,d:number)=>d?Math.round(n*100/d)+'%':'—';
export default function Participation({inApp}:{inApp:boolean}){
  const {lang}=useLang(),w=words[lang];
  const signed=useWalletStore(s=>s.authenticated);
  const key=useWalletStore(s=>s.authenticated&&s.kind==='privy'&&s.address?s.address.toLowerCase():'public');
  const q=useQuery({queryKey:['participation',key,lang],queryFn:({signal})=>load(key,lang,signal),
    refetchInterval:60000,retry:1,gcTime:0,staleTime:15000});
  return <Shell bare={!inApp||!signed} back={inApp?'/insights':'/'} title={w.title}>
    <article className="pt-report">
      {q.isError&&<div role="alert">{w.failed} <button onClick={()=>q.refetch()}>{w.retry}</button></div>}
      {q.data?<Stats data={q.data}/>:q.isPending&&<div role="status" aria-label={w.loading}>{[42,220,100,174].map(h=><div className="skel" key={h} style={{height:h,marginBottom:14,borderRadius:18}}/>)}</div>}
    </article>
  </Shell>;
}
function Stats({data}:{data:Report}){
  const {lang}=useLang(),w=words[lang];
  const [period,setPeriod]=useState(7),[selected,select]=useState('');
  const days=data.days.slice(-period),available=days.filter(d=>d.players!==null);
  const day=available.find(d=>d.day===selected)??available.at(-1);
  if(!day)return <p>{w.empty}</p>;
  const i=available.indexOf(day),best=Math.max(1,...days.map(d=>d.players??0));
  const date=(iso:string)=>{const [,m,d]=iso.split('-').map(Number);return lang==='vi'?d+'/' +m:m+'/'+d};
  const fmt=(n:number)=>n.toLocaleString(lang);
  const {group,mine,agree}=scores(days);
  const metric=(label:string,v:{n:number;hits:number})=><div><span>{label}</span><strong>{percent(v.hits,v.n)}</strong><small>{v.n?fmt(v.hits)+' / '+fmt(v.n):w.insufficient}</small></div>;
  return <>
    <div className="pt-tabs">{[7,30].map((n,j)=><button key={n} aria-pressed={period===n} onClick={()=>{setPeriod(n);select('')}}>{j===0?w.week:w.month}</button>)}</div>
    <section className="pt-overview" aria-label={w.trend}>
      <div className="pt-top"><span><UsersRound size={17}/>{w.players}</span><span>{day===days.at(-1)?w.today+' · ':''}{date(day.day)} KST</span></div>
      <div className="pt-numbers" aria-live="polite"><b>{fmt(day.players!)}</b><div>{w.completed} <strong>{fmt(day.completed!)}</strong><br/>{w.completion} <strong>{percent(day.completed!,day.players!)}</strong></div></div>
      <div className={'pt-bars pt-'+period}>{days.map((d,j)=><button key={d.day} disabled={d.players===null} aria-pressed={day===d}
        aria-label={date(d.day)+' · '+w.count+' '+(d.players??'—')} onClick={()=>select(d.day)}>
        <i style={{height:Math.max(3, (d.players??0)/best*64)+'px'}}/>
        {(period===7||j===0||j===29)&&<small>{date(d.day)}</small>}
      </button>)}</div>
    </section>
    <section className="pt-scores" aria-label={period===7?w.week:w.month}>{metric(w.accuracy,group)}{data.personal&&<>{metric(w.personal,mine)}{metric(w.agree,agree)}</>}</section>
    {!data.personal&&<p>{w.signIn}</p>}
    <details><summary>{w.how}</summary><p>{w.rule.replace('{n}',String(data.minimum))}</p></details>
    <div className="pt-picker"><h2>{w.questions}</h2><div>
      <button disabled={i<1} aria-label={w.previous} onClick={()=>select(available[i-1].day)}><ChevronLeft/></button>
      <label><select aria-label={w.choose} value={day.day} onChange={e=>select(e.target.value)}>{available.slice().reverse().map(d=><option key={d.day} value={d.day}>{date(d.day)}</option>)}</select><ChevronDown size={15}/></label>
      <button disabled={i===available.length-1} aria-label={w.next} onClick={()=>select(available[i+1].day)}><ChevronRight/></button>
    </div></div>
    {day.markets.map((m,k)=>{
      const side=majority(m),right=m.right===null?null:Math.round(1000*m.right/m.players)/10;
      const badge=(n:number|null,empty:string)=>n?<b className={'pt-side-'+n}>{m.labels[n-1]}</b>:<em>{empty}</em>;
      return <section className="pt-question" key={day.day+k}>
        <div className="pt-top"><span>{String(k+1).padStart(2,'0')} / 05</span><span>{w.count} {fmt(m.players)}</span></div>
        <h3>{displayTitle(m.title,lang)}</h3>
        <div className="pt-answers">{data.personal&&<div>{w.mine} {badge(m.mine,w.skipped)}</div>}<div>{w.answer} {badge(m.answer,w.pending)}</div></div>
        {right===null?<p>{(!day.closed?w.after:w.minimum).replace('{n}',String(data.minimum))}</p>:<>
          <div className="pt-track"><i style={{width:right+'%'}}/></div>
          <div className="pt-top"><span>{m.labels[0]} {fmt(Math.round((100-right)*10)/10)}%</span><span>{m.labels[1]} {fmt(right)}%</span></div>
          <p>{side?w.majority+' · '+m.labels[side-1]:w.tie}</p>
        </>}
      </section>;
    })}
  </>;
}
