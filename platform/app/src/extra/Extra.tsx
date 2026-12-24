import {useEffect,useState,useRef,useLayoutEffect} from 'react';
import {useQuery} from '@tanstack/react-query';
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
function QuestionTitle({title}:{title:string}){
  const parts=title.split(/(\d+(?:[.,:/]\d+)+(?:\s(?:USDT|KST))?)/g);
  return <h3>{parts.map((part,i)=>i%2?<span className="ex-number" key={i}>{part}</span>:part)}</h3>;
}

function RecordRow({item:q,interactive=false}:{item:Item;interactive?:boolean}){
  const {lang}=useLang(),tr=inlineText(lang),text=q.text[lang];
  const score=q.homeScore!=null&&q.awayScore!=null?q.homeScore+' – '+q.awayScore:undefined;
  const actual=q.goals!=null?q.goals+tr('골',q.goals===1?' goal':' goals','得点',' bàn'):
    [q.winner,score].filter(Boolean).join(' · ')||q.value;
  return <article className="ex-record">
    <div className="ex-line"><b>{tr('내 답','My pick','自分の回答','Đã chọn')} · {q.choice===2?text.right:text.left}</b>
      <strong>{q.answer===null?tr('판정 대기','Pending','判定待ち','Chờ kết quả'):q.answer===0?tr('무효','Void','無効','Đã hủy'):
        q.amount?'+'+q.amount+'P':tr('오답','Miss','不正解','Sai')}</strong></div>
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
    {q.data.map(item=><RecordRow key={item.id} item={item}/>)}</details>;
}
export function Extra(){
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
  if(!feed)return failed?<button className="ex-retry" onClick={()=>void retry()}>{tr('추가 예측 다시 불러오기','Retry extra predictions','追加予想を再読み込み','Tải lại dự đoán thêm')}</button>:<div className="skel ex-wait" aria-busy="true"/>;
  const {items,stats}=feed;
  const available=items.filter(q=>!q.choice&&q.closes>time&&stats.nextReward);
  const history=items.filter(q=>q.choice).sort((a,b)=>b.picked-a.picked);
  const q=available.find(m=>m.id===selected)??available[0];
  const text=q?.text[lang];
  async function pick(side:1|2){
    if(busy || !q || q.closes<=time)return;
    const result=await send('pick',{id:q.id,side});
    if(!result)return;
    const more=result.stats.nextReward&&result.items.some(m=>!m.choice&&m.closes>result.now);
    select('');
    setTime(result.now);
    setSaved(q.id);
    setPage(more?'open':'mine');
    open(more?'':q.id);
  }
  const remaining=(end:number)=>F.hms(Math.max(0,Math.ceil((end-time)/1000))).join(':');
  const title=tr('추가 예측','Extra predictions','追加予想','Dự đoán thêm');
  const statsLabel=tr('최근 7일 적중률','7-day accuracy','7日間の的中率','Tỷ lệ đoán đúng trong 7 ngày qua');
  const alertLabel=tr('앱 내 새 문제 알림','In-app alerts','アプリ内通知','Báo trong ứng dụng');
  return <section className="ex" ref={root} aria-label={title}>
    <div className="ex-line ex-title"><h2>{title}</h2>
      <button className="ex-alert" role="switch" aria-checked={feed.enabled} disabled={busy} onClick={()=>void send('notice',{enabled:!feed.enabled})}>
        {alertLabel}<span/>
      </button>
    </div>
    <div className="ex-line ex-next">
      <span>{tr('오늘 참여','Today','今日の参加','Hôm nay')} <b>{stats.today}/24</b> · +{stats.earned}P</span>
      <span><Icon name="clock" size={16}/>{tr('다음 확인','Next check','次の更新','Cập nhật sau')} <b>{remaining(feed.next)}</b></span>
    </div>
    <Seg<'open'|'mine'> label={title} value={page} onChange={v=>{setPage(v);open('')}} items={[
      {value:'open',label:tr('참여 가능','Open','受付中','Đang mở')+' '+available.length},
      {value:'mine',label:tr('내 기록','My picks','履歴','Lịch sử')+' '+history.length}]}/>
    {failed&&<button className="ex-retry" onClick={()=>void retry()}>{tr('갱신 실패 · 다시 시도','Refresh failed · Retry','更新失敗・再試行','Lỗi cập nhật · Thử lại')}</button>}
    {page==='mine'?<>
      <div className="ex-line ex-stats"><b>{statsLabel}</b>
        <strong>{stats.decided?Math.round(stats.hits/stats.decided*100)+'% · '+stats.hits+'/'+stats.decided:'—'}</strong></div>
      {!history.length&&<p className="ex-empty">{tr('아직 추가 예측에 참여하지 않았어요.','No extra picks yet.','まだ追加予想がありません。','Bạn chưa dự đoán thêm.')}</p>}
      {history.map(m=><RecordRow item={m} key={m.id} interactive/>)}
    </>:q&&text?<SwipeCard key={q.id} busy={busy} left={text.left} right={text.right} pick={pick}>
      <div className="ex-line"><b>{t('cat.'+q.category)}</b>
        <span>{tr('마감까지','Closes in','締切まで','Còn')} <strong>{remaining(q.closes)}</strong></span>
      </div>
      <QuestionTitle title={text.title}/>
      <div dangerouslySetInnerHTML={{__html:scene(q.category,artwork(q.category,q),q.symbol+' '+text.title)}}/>
      <div className="ex-rule">{text.rule}<small>{tr('판정 예정','Expected','判定予定','Dự kiến')} · {F.date(q.due,true)}</small></div>
      <div className="ex-choices">
        <button disabled={busy} onClick={()=>void pick(1)}><Icon name="left" size={18}/>{text.left}</button>
        <button disabled={busy} onClick={()=>void pick(2)}>{text.right}<Icon name="right" size={18}/></button>
      </div>
      <small>{tr('밀거나 누르면 확정 · 적중 시','Swipe or tap to lock in · Win','スワイプかタップで確定・的中で','Vuốt hoặc chạm để chọn · Đoán đúng')} +{stats.nextReward}P</small>
      {available.length>1&&<button className="ex-expand" disabled={busy} onClick={()=>select(available[(available.indexOf(q)+1)%available.length].id)}>
        {tr('다른 문제 보기','Another question','別の問題を見る','Xem câu khác')} {available.indexOf(q)+1}/{available.length}
      </button>}
    </SwipeCard>:<p className="ex-empty">{stats.today>=24?tr('오늘 24문제를 모두 풀었어요.','All 24 extra picks complete.','今日の24問が完了しました。','Đã hoàn thành 24 câu hôm nay.'):
      tr('지금 풀 수 있는 문제가 없어요. 매시 정각에 출처가 확인된 문제를 추가해요.','No open questions. We check for verified events every hour.','現在受付中の問題はありません。毎時、出典を確認して追加します。','Chưa có câu hỏi mở. Mỗi giờ chúng tôi kiểm tra và thêm sự kiện đã xác minh.')}</p>}
    <details><summary>{tr('참여와 보상 안내','How rewards work','参加と報酬','Quy tắc nhận điểm')}</summary>
      <p>{tr('매일 한국 시간 자정부터 참여 순서대로 1~5번째는 15P, 6~10번째는 10P, 이후는 5P를 적중 시 받아요. 하루 최대 195P예요. 출처가 늦으면 기다리고, 판정 예정 시각 24시간 뒤에도 확인되지 않으면 무효예요.',
      'Correct picks earn 15P for entries 1–5, 10P for 6–10 and 5P thereafter, up to 195P per day. Resets at midnight KST. Unverified results are void 24 hours after the expected time.',
      '毎日0時（日本時間）から参加順に1〜5問目は15P、6〜10問目は10P、以降は5P。的中で1日最大195P。判定予定から24時間確認できない場合は無効です。',
      'Mỗi câu đoán đúng được 15P cho 5 câu đầu, 10P cho 5 câu tiếp theo và 5P từ câu thứ 11. Mỗi ngày bạn nhận tối đa 195P. Lượt chơi được tính lại lúc 0 giờ (giờ Hàn Quốc). Câu hỏi sẽ bị hủy nếu sau 24 giờ kể từ giờ dự kiến vẫn chưa có kết quả.')}</p>
    </details>
  </section>;
}
