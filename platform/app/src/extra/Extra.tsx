import { displayTitle } from '../i18n/questionText';
import {RecentRows} from '../ui/RecentRows';
import {PickComparison} from '../ui/PickComparison';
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
import {QA_ROUND} from '../api/mock/qaRound';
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

function RecordRow({item:q,onView,detail=false}:{item:Item;onView?:()=>void;detail?:boolean}){
  const {lang}=useLang(),tr=inlineText(lang),text=q.text[lang];
  const score=q.homeScore!=null&&q.awayScore!=null?q.homeScore+' – '+q.awayScore:undefined;
  const actual=q.goals!=null?q.goals+tr('골',q.goals===1?' goal':' goals','得点',' bàn'):
    [q.winner,score].filter(Boolean).join(' · ')||q.value;
  const status=q.answer==null?tr('판정 대기','Pending','判定待ち','Chờ kết quả'):q.answer===0?tr('무효','Void','無効','Đã hủy'):
    q.choice===q.answer?tr('적중','Correct','的中','Đúng')+(q.amount?' +'+q.amount+'P':''):tr('미적중','Miss','不的中','Sai');
  const side=(value:number|null)=>value===1?text.left:value===2?text.right:undefined;
  const choice=side(q.choice),answer=side(q.answer);
  const observed=typeof actual==='number'?F.dec(actual,12):actual;
  const result=answer?(observed?tr('결과','Result','結果','Kết quả')+' '+observed:''):
    q.answer===0?'':q.due<=Date.now()?tr('출처 확인 중','Checking source','情報を確認中','Đang xác minh'):F.date(q.due,true);
  return <article className="ex-record">
    {detail && <QuestionTitle title={text.title}/>}
    <div className="ex-line">
      {choice && <PickComparison pick={choice} answer={answer}/>}
      <strong className="ex-verdict" data-hit={q.answer ? q.choice===q.answer : undefined}>{status}</strong>
    </div>
    {!detail && <QuestionTitle title={text.title}/>}
    <div className="ex-foot">
      <small>{[q.source,result].filter(Boolean).join(' · ')}</small>
      {onView&&<button className="ex-view" type="button" aria-haspopup="dialog" aria-label={tr('예측 분석 보기','View analysis','分析を見る','Xem phân tích')+' · '+text.title} onClick={onView}>
        {tr('분석 보기','Analysis','分析','Phân tích')}<Icon name="chev" size={16}/>
      </button>}
    </div>
    {detail && text.rule && <details className="ex-disclosure ex-basis">
      <summary>{tr('판정 기준','Decision rule','判定基準','Tiêu chí xác định kết quả')}</summary>
      <p>{text.rule}</p>
    </details>}
  </article>;
}

// One native dialog keeps its focus trap while individual questions change.
// Never switch another question under an active text input or a pending post.
function Analysis({items,id,show}:{items:Item[];id:string;show:(s:string)=>void}){
  const {lang,t}=useLang(),tr=inlineText(lang);
  const {busy}=useExtra();
  const dialog=useRef<HTMLDialogElement>(null);
  const start=useRef<{x:number;y:number}|null>(null);
  const [direction,setDirection]=useState(0);
  const at=items.findIndex(q=>q.id===id);
  const q=items[at];
  const step=(d:number)=>{
    if(!busy&&items[at+d]){setDirection(d);show(items[at+d].id)}
  };
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    const old=document.documentElement.style.overflow;
    document.documentElement.style.overflow='hidden';
    return ()=>{el.close();document.documentElement.style.overflow=old};
  },[]);
  return <dialog ref={dialog} className="ex-analysis" aria-labelledby="ex-analysis-title"
    onCancel={e=>{e.preventDefault();show('')}}
    onClick={e=>{if(e.target===e.currentTarget)show('')}}
    onKeyDown={e=>{
      if((e.target as HTMLElement).closest('textarea,input,[contenteditable]'))return;
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();step(e.key==='ArrowLeft'?-1:1)}
    }}>
    <div className="ex-modal-frame"
      onTouchStart={e=>{
        const p=e.touches[0];
        start.current=e.touches.length===1&&!(e.target as HTMLElement).closest('button,a,textarea,input')?{x:p.clientX,y:p.clientY}:null;
      }}
      onTouchMove={e=>{if(e.touches.length!==1)start.current=null}}
      onTouchCancel={()=>{start.current=null}}
      onTouchEnd={e=>{
        const a=start.current,p=e.changedTouches[0];start.current=null;
        if(!a||!p||e.touches.length)return;
        const dx=p.clientX-a.x;
        if(Math.abs(dx)>56&&Math.abs(dx)>Math.abs(p.clientY-a.y)*1.7)step(dx<0?1:-1);
      }}>
      <header><h2 id="ex-analysis-title">{tr('예측 분석과 토론','Analysis & discussion','分析とコメント','Phân tích và thảo luận')}</h2>
        <button type="button" aria-label={t('common.close')} onClick={()=>show('')}><Icon name="x" size={22}/></button>
      </header>
      <div className="ex-focus" key={id} data-dir={direction}>
        <RecordRow item={q} detail/>
        <Discussion item={q} focused/>
      </div>
      {items.length>1&&<footer>
        <button type="button" disabled={busy||at===0} onClick={()=>step(-1)}><Icon name="left" size={18}/>{tr('이전','Previous','前へ','Trước')}</button>
        <span aria-live="polite" aria-atomic="true">{at+1} / {items.length}<span className="sr-only">{q.text[lang].title}</span></span>
        <button type="button" disabled={busy||at===items.length-1} onClick={()=>step(1)}>{tr('다음','Next','次へ','Sau')}<Icon name="chev" size={18}/></button>
      </footer>}
    </div>
  </dialog>;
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
  const {feed,failed,retry,send,busy,open,thread}=useExtra();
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
    open('');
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
    {!QA_ROUND&&<small>{tr('추가 예측으로 받은 참여 포인트는 CT로 바꿀 수 없어요.',
      'Activity points from extra picks can’t be converted to CT.',
      '追加予想で獲得した参加ポイントはCTに交換できません。',
      'Điểm tham gia nhận được từ dự đoán thêm không thể đổi sang CT.')}</small>}
    <Seg<'open'|'mine'> label={title} value={page} onChange={v=>{setPage(v);open('')}} items={[
      {value:'open',label:tr('참여 가능','Open','受付中','Đang mở')+' '+available.length},
      {value:'mine',label:tr('내 기록','My picks','履歴','Lịch sử')+' '+history.length}]}/>
    {failed&&<button className="ex-retry" onClick={()=>void retry()}>{tr('불러오지 못했어요 · 다시 시도','Refresh failed · Retry','更新できませんでした · 再試行','Chưa cập nhật được · Thử lại')}</button>}
    {page==='mine'?<>
      <div className="ex-line ex-stats"><b>{statsLabel}</b>
        <strong>{stats.decided?Math.round(stats.hits/stats.decided*100)+'% · '+stats.hits+'/'+stats.decided:'—'}</strong></div>
      {!history.length&&<p className="ex-empty">{tr('아직 추가 예측에 참여하지 않았어요.','No extra picks yet.','まだ追加予想がありません。','Bạn chưa dự đoán thêm.')}</p>}
      <RecentRows items={history}>{m=><RecordRow item={m} key={m.id} onView={()=>open(m.id)}/>}</RecentRows>
      {thread&&history.some(m=>m.id===thread)&&<Analysis items={history} id={thread} show={open}/>}
    </>:questions||<p className="ex-empty">{!enabled?tr('지금은 새 예측을 받지 않아요.','New picks are paused.','新規の受付を停止中です。','Tạm dừng nhận dự đoán mới.'):stats.today>=limit?tr('오늘 참여할 수 있는 문제를 모두 풀었어요.','You’ve reached today’s limit.','本日の参加上限に達しました。','Bạn đã đạt giới hạn hôm nay.'):
      tr('지금은 풀 문제가 없어요. 매시 정각에 새 문제가 있는지 확인해요.','No questions are open right now. We check for new ones every hour.','今は回答できる問題がありません。毎時0分に新しい問題を確認します。','Hiện chưa có câu hỏi nào. Hệ thống kiểm tra câu mới vào đầu mỗi giờ.')}</p>}
    <details className="ex-more">
      <summary>{QA_ROUND?tr('새 문제 알림과 보상','Alerts and rewards','新着通知と報酬','Thông báo và phần thưởng'):
        tr('참여 포인트와 마감 시간','Activity points and timing','参加ポイントと締切','Điểm tham gia và thời hạn')}</summary>
      {QA_ROUND&&<button className="ex-alert" role="switch" aria-checked={feed.enabled} disabled={busy} onClick={()=>void send('notice',{enabled:!feed.enabled})}>
        {alertLabel}<span/>
      </button>}
      <div className="ex-line ex-next">
        <span><Icon name="clock" size={16}/>{tr('다음 확인','Next check','次の更新','Cập nhật sau')} <b>{remaining(feed.next)}</b></span>
      </div>
      <p>{tr('오늘 참여 순서에 따른 적중 보상','Reward per correct pick in the order played today','本日の回答順に応じた的中報酬','Thưởng đoán đúng theo thứ tự tham gia hôm nay')}</p>
      {bands.map(b=><p key={b}>{b}</p>)}
      <p>{QA_ROUND?tr('매일 자정에 참여 횟수가 초기화돼요. 판정 예정 시각에서 24시간이 지나도 결과를 확인할 수 없으면 해당 문제는 무효가 돼요.',
        'Resets at midnight KST. A question is void if still unverified 24 hours after its expected result.',
        '参加回数は毎日午前0時（韓国時間）にリセットされます。判定予定時刻から24時間たっても結果を確認できない問題は無効になります。',
        'Số lượt được đặt lại lúc 0 giờ mỗi ngày (giờ Hàn Quốc). Nếu sau giờ dự kiến 24 tiếng vẫn chưa xác định được kết quả, câu đó sẽ bị hủy.'):
        tr('매일 한국 시간 오전 9시에 참여 횟수가 초기화돼요. 판정 예정 시각부터 24시간 안에 결과를 확인할 수 없으면 그 문제는 무효예요.',
          'Your daily limit resets at 00:00 UTC. Questions are void if the result can’t be verified within 24 hours of the expected time.',
          '参加回数は毎日午前9時（日本時間）にリセットされます。判定予定時刻から24時間以内に結果を確認できなかった問題は無効になります。',
          'Số lượt tham gia được đặt lại lúc 7 giờ sáng hằng ngày (giờ Việt Nam). Câu hỏi sẽ bị hủy nếu sau 24 giờ kể từ thời điểm dự kiến vẫn chưa xác minh được kết quả.')}</p>
    </details>
  </section>;
}
