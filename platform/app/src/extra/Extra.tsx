import { displayTitle } from '../i18n/questionText';
import {RecentRows} from '../ui/RecentRows';
import {useEffect,useState,useRef,useLayoutEffect} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useLocation} from 'react-router-dom';
import {F} from '../lib/fmt';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {Icon,Seg} from '../ui/kit';
import {artwork} from '../ui/editorial';
import {scene} from '../ui/scene';
import {useWalletStore} from '../wallet/wallet';
import {account,post} from '../api/mock/extraClient';
import {useExtra,type Item} from './useExtra';
import {SwipeCard} from './SwipeCard';
import {Discussion} from './Discussion';
import './extra.css';

// WebKit can wrap a decimal after the separator, especially next to Japanese text.
function QuestionTitle({title,as:Tag='h3'}:{title:string;as?:'h3'|'span'}){
  const {lang}=useLang();
  const parts=displayTitle(title,lang).split(/(\d+(?:[.,:/]\d+)+(?:\s(?:USDT|KST))?)/g);
  return <Tag>{parts.map((part,i)=>i%2?<span className="ex-number" key={i}>{part}</span>:part)}</Tag>;
}

function RecordRow({item:q,interactive=false}:{item:Item;interactive?:boolean}){
  const {lang}=useLang(),tr=inlineText(lang),text=q.text[lang];
  const score=q.homeScore!=null&&q.awayScore!=null?q.homeScore+' – '+q.awayScore:undefined;
  const actual=q.goals!=null?q.goals+tr('골',q.goals===1?' goal':' goals','得点',' bàn'):
    [q.winner,score].filter(Boolean).join(' · ')||q.value;
  return <article className="ex-record">
    <div className="ex-line"><b>{tr('내 답','My pick','自分の回答','Đã chọn')} · {q.choice===2?text.right:text.left}</b>
      <strong>{q.answer===null?tr('판정 대기','Pending','判定待ち','Chờ kết quả'):q.answer===0?tr('무효','Void','無効','Đã hủy'):
        q.amount?'+'+q.amount+'P':tr('미적중','Miss','不的中','Sai')}</strong></div>
    <QuestionTitle title={text.title}/>
    <small>{q.source} · {q.answer?tr('결과','Result','結果','Kết quả')+' '+(q.answer===2?text.right:text.left)+' · '+actual:F.date(q.due,true)}</small>
    {interactive&&<Discussion item={q}/>}
  </article>;
}
export function ExtraArchive(){
  const key=useWalletStore(()=>account());
  const {lang}=useLang(),tr=inlineText(lang);
  const q=useQuery({queryKey:['extraHistory',key],queryFn:({signal})=>post<Item[]>(key,{action:'history'},signal),refetchInterval:30000});
  if(!q.data?.length)return null;
  return <details className="ex-archive"><summary><span>{tr('추가 예측 기록','Extra picks','追加予想の履歴','Lịch sử dự đoán thêm')}</span><b>{q.data.length}</b><Icon name="down" size={18}/></summary>
    <RecentRows items={q.data}>{item=><RecordRow key={item.id} item={item}/>}</RecentRows></details>;
}
function ExtraSkeleton({list}:{list:boolean}){
  const title=<div className="ex-placeholder-title"><i className="skel"/><i className="skel"/></div>;
  const actions=<div className="ex-placeholder-actions"><i className="skel"/><i className="skel"/></div>;
  return <div className="ex-loading" aria-hidden="true">
    <div className="ex-placeholder-tabs"><i className="skel"/><i className="skel"/></div>
    {list ? <div className="ex-placeholder-list">
      <div><i className="skel"/>{title}<i className="skel"/>{actions}</div>
      <div><i className="skel"/>{title}</div>
      <div><i className="skel"/>{title}</div>
    </div> : <div className="ex-placeholder-deck">
      <div className="ex-placeholder-card">
        <div className="daily-scene skel"/>
        <div className="ex-line"><i className="skel"/><i className="skel"/></div>
        {title}
        <div className="ex-placeholder-rule"><i className="skel"/><i className="skel"/></div>
        {actions}
        <i className="skel"/>
      </div>
    </div>}
    <i className="skel"/>
  </div>;
}

export function Extra(){
  const list=useLocation().pathname==='/list';
  const {lang,t}=useLang(),tr=inlineText(lang);
  const {feed,failed,retry,send,busy,open}=useExtra();
  const [page,setPage]=useState<'open'|'mine'>('open');
  const [selected,select]=useState('');
  const [time,setTime]=useState(Date.now);
  const root=useRef<HTMLElement>(null);
  const [saved,setSaved]=useState('');
  useLayoutEffect(()=>{
    if(!saved)return;
    const el=root.current;
    if(el&&el.getBoundingClientRect().top<0)el.scrollIntoView({block:'start'});
    setSaved('');
  },[saved]);
  useEffect(()=>{
    if(!feed)return;
    const offset=feed.now-Date.now();
    const tick=()=>setTime(Date.now()+offset);
    tick();const id=setInterval(tick,1000);return ()=>clearInterval(id);
  },[feed?.now]);
  const title=tr('추가 예측','Extra predictions','追加予想','Dự đoán thêm');
  if(!feed)return <section className="ex" ref={root} aria-label={title} aria-busy={!failed}>
    <div className="ex-line ex-title"><h2>{title}</h2></div>
    {failed ? <button className="ex-retry" onClick={()=>void retry()}>{tr('추가 예측 다시 불러오기','Retry extra predictions','追加予想を再読み込み','Tải lại dự đoán thêm')}</button> :
      <><span className="sr-only" role="status">{t('common.loading')}</span><ExtraSkeleton list={list}/></>}
  </section>;
  const {items,stats}=feed;
  const {limit,tiers,enabled}=feed.extraPolicy??{limit:24,tiers:[15,10,5],enabled:true};
  const bands=[1,6,11].filter(n=>n<=limit).map((n,i)=>n+'–'+Math.min([5,10,limit][i],limit)+' · '+tiers[i]+'P');
  const available=items.filter(q=>!q.choice&&q.closes>time&&stats.nextReward);
  const history=items.filter(q=>q.choice).sort((a,b)=>b.picked-a.picked);
  const q=available.find(m=>m.id===selected)??available[0];
  const text=q?.text[lang];
  async function pick(side:1|2){
    if(busy || !q || q.closes<=time)return;
    const result=await send('pick',{id:q.id,side,expectedReward:stats.nextReward});
    if(!result){void retry();return;}
    const more=result.stats.nextReward&&result.items.some(m=>!m.choice&&m.closes>result.now);
    select('');
    setTime(result.now);
    setSaved(q.id);
    setPage(more?'open':'mine');
    open(more?'':q.id);
  }
  const remaining=(end:number)=>F.hms(Math.max(0,Math.ceil((end-time)/1000))).join(':');
  const statsLabel=tr('최근 7일 적중률','7-day accuracy','7日間の的中率','Tỷ lệ đoán đúng trong 7 ngày qua');
  const alertLabel=tr('앱 내 새 문제 알림','In-app alerts','アプリ内通知','Báo trong ứng dụng');
  const meta=(item:Item)=><span className="ex-line">
    <b>{t('cat.'+item.category)}</b>
    <span>{tr('마감까지','Closes in','締切まで','Còn')} <strong>{remaining(item.closes)}</strong></span>
  </span>;
  const actions=q&&text&&<>
      <div className="ex-rule">{text.rule}<small>{tr('결과 확인 예정','Result expected','判定予定','Dự kiến')} · {F.date(q.due,true)}</small></div>
      <div className="ex-choices">
        <button disabled={busy} onClick={()=>void pick(1)}>{!list&&<Icon name="left" size={18}/>}{text.left}</button>
        <button disabled={busy} onClick={()=>void pick(2)}>{text.right}{!list&&<Icon name="right" size={18}/>}</button>
      </div>
      <small>{list
        ?tr('누르면 바로 확정 · 적중 시','Tap to confirm · Correct pick','タップで確定 · 的中で','Nhấn để chốt ngay · Đúng')
        :tr('밀거나 누르면 바로 확정 · 적중 시','Swipe or tap to confirm now · Correct pick','スワイプかタップで確定 · 的中で','Vuốt hoặc nhấn để chốt · Đúng')} +{stats.nextReward}P</small>
  </>;
  const questions=q&&text&&(list
    ? <ol className="ex-list">
        {available.map((item,index)=>{
          const active=item.id===q.id;
          return <li key={item.id} className={active?'is-open':''}>
            <button type="button" className="ex-question" aria-expanded={active}
              disabled={busy} onClick={()=>select(item.id)}>
              <span className="ex-index" aria-hidden="true">{index+1}</span>
              <span>{meta(item)}<QuestionTitle as="span" title={item.text[lang].title}/></span>
            </button>
            {active&&actions}
          </li>;
        })}
      </ol>
    : <SwipeCard key={q.id} busy={busy} left={text.left} right={text.right} pick={pick}>
      <div dangerouslySetInnerHTML={{__html:scene(q.category,artwork(q.category,q),q.symbol+' '+text.title)}}/>
      {meta(q)}
      <QuestionTitle title={text.title}/>
      {actions}
      {available.length>1&&<button className="ex-expand" disabled={busy} onClick={()=>select(available[(available.indexOf(q)+1)%available.length].id)}>
        {tr('다른 문제','Next question','別の問題','Câu khác')} {available.indexOf(q)+1}/{available.length}
      </button>}
    </SwipeCard>);
  return <section className="ex ex-ready" ref={root} aria-label={title}>
    <div className="ex-line ex-title"><h2>{title}</h2>
      <div className="ex-next">
        <span>{tr('오늘 참여','Today','今日の参加','Hôm nay')} <b>{stats.today}/{limit}</b>{stats.earned>0&&' · +'+stats.earned+'P'}</span>
      </div>
    </div>
    <Seg<'open'|'mine'> label={title} value={page} onChange={v=>{setPage(v);open('')}} items={[
      {value:'open',label:tr('참여 가능','Open','受付中','Đang mở')+' '+available.length},
      {value:'mine',label:tr('내 기록','My picks','履歴','Lịch sử')+' '+history.length}]}/>
    {failed&&<button className="ex-retry" onClick={()=>void retry()}>{tr('불러오지 못했어요 · 다시 시도','Refresh failed · Retry','更新できませんでした · 再試行','Chưa cập nhật được · Thử lại')}</button>}
    {page==='mine'?<>
      <div className="ex-line ex-stats"><b>{statsLabel}</b>
        <strong>{stats.decided?Math.round(stats.hits/stats.decided*100)+'% · '+stats.hits+'/'+stats.decided:'—'}</strong></div>
      {!history.length&&<p className="ex-empty">{tr('아직 추가 예측에 참여하지 않았어요.','No extra picks yet.','まだ追加予想がありません。','Bạn chưa dự đoán thêm.')}</p>}
      <RecentRows items={history}>{m=><RecordRow item={m} key={m.id} interactive/>}</RecentRows>
    </>:questions||<p className="ex-empty">{!enabled?tr('지금은 새 예측을 받지 않아요.','New picks are paused.','新規の受付を停止中です。','Tạm dừng nhận dự đoán mới.'):stats.today>=limit?tr('오늘 참여할 수 있는 문제를 모두 풀었어요.','You’ve reached today’s limit.','本日の参加上限に達しました。','Bạn đã đạt giới hạn hôm nay.'):
      tr('지금은 풀 문제가 없어요. 매시 정각에 새 문제가 있는지 확인해요.','No questions are open right now. We check for new ones every hour.','今は回答できる問題がありません。毎時0分に新しい問題を確認します。','Hiện chưa có câu hỏi nào. Hệ thống kiểm tra câu mới vào đầu mỗi giờ.')}</p>}
    <details className="ex-more">
      <summary>{tr('새 문제 알림과 보상','Alerts and rewards','新着通知と報酬','Thông báo và phần thưởng')}</summary>
      <button className="ex-alert" role="switch" aria-checked={feed.enabled} disabled={busy} onClick={()=>void send('notice',{enabled:!feed.enabled})}>
        {alertLabel}<span/>
      </button>
      <div className="ex-line ex-next">
        <span><Icon name="clock" size={16}/>{tr('다음 확인','Next check','次の更新','Cập nhật sau')} <b>{remaining(feed.next)}</b></span>
      </div>
      <p>{tr('오늘 참여 순서에 따른 적중 보상','Reward per correct pick in the order played today','本日の回答順に応じた的中報酬','Thưởng đoán đúng theo thứ tự tham gia hôm nay')}</p>
      {bands.map(b=><p key={b}>{b}</p>)}
      <p>{tr('매일 자정에 참여 횟수가 초기화돼요. 판정 예정 시각에서 24시간이 지나도 결과를 확인할 수 없으면 해당 문제는 무효가 돼요.',
        'Resets at midnight KST. A question is void if still unverified 24 hours after its expected result.',
        '参加回数は毎日午前0時（韓国時間）にリセットされます。判定予定時刻から24時間たっても結果を確認できない問題は無効になります。',
        'Số lượt được đặt lại lúc 0 giờ mỗi ngày (giờ Hàn Quốc). Nếu sau giờ dự kiến 24 tiếng vẫn chưa xác định được kết quả, câu đó sẽ bị hủy.')}</p>
    </details>
  </section>;
}
