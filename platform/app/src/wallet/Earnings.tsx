import {useLayoutEffect,useRef,useState} from 'react';
import {F} from '../lib/fmt';
import {extraDigits,liveYield,maxEstimateAge,splitYield} from './liveYield';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {percent,qty,week,type Book} from './assetBook';

type Period='day'|'week'|'month';
const gain=(n?:number|null)=>n==null?'—':(n>0?'+':'')+qty(n);
const date=(at:number)=>new Date(at+9*3600000).toISOString().slice(0,10).replaceAll('-','/');

// Keep frame updates local to the counter. The ledger poll also refreshes on focus.
function LiveTotal({book,syncedAt}:{book?:Book;syncedAt:number}){
  const {lang}=useLang(),tr=inlineText(lang);
  const [amount,setAmount]=useState<number|null>(null);
  const clock=useRef<{revision:number;server:number;local:number}|null>(null);
  useLayoutEffect(()=>{
    if(!book?.invested||!book.rate||book.earnings?.microFraction==null){
      clock.current=null;setAmount(null);return;
    }
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    const started=performance.now(),age=Math.max(0,Date.now()-syncedAt);
    const prev=clock.current;
    // Ease small differences in response latency out over two seconds.
    const skew=prev?.revision===book.revision?prev.server+started-prev.local-book.now-age:0;
    const correction=Math.abs(skew)<1500?skew:0;
    let frame=0,timer=0,last=-Infinity;
    const tick=()=>{
      const now=performance.now(),dt=now-started;
      if(age+dt>=maxEstimateAge){
        clock.current=null;setAmount(null);return;
      }
      if(now-last>=30){
        const elapsed=age+dt+correction*Math.max(0,1-dt/2000);
        clock.current={revision:book.revision,server:book.now+elapsed,local:now};
        setAmount(liveYield(book,elapsed));
        last=now;
      }
      if(motion.matches)timer=window.setTimeout(tick,1000);
      else frame=requestAnimationFrame(tick);
    }
    function stop(){cancelAnimationFrame(frame);clearTimeout(timer)}
    function resume(){stop();if(!document.hidden)tick()}
    document.addEventListener('visibilitychange',resume);
    motion.addEventListener('change',resume);
    resume();
    return ()=>{
      stop();
      document.removeEventListener('visibilitychange',resume);
      motion.removeEventListener('change',resume);
    };
  },[book,syncedAt]);
  const parts=book&&amount!=null?splitYield(amount,extraDigits(book)):null;
  return <>
    <div className="se-yield-title"><b>{tr('내 누적 수익','My total earnings','累計収益','Tổng lãi của tôi')}</b>
      {parts?<span className="se-live-label">{tr('실시간 추정','Live estimate','リアルタイム推定','Ước tính trực tiếp')}</span>:
        <span>Kaia · {tr('모의 예치','Simulation','シミュレーション','Mô phỏng')}</span>}</div>
    <strong className="se-counter" aria-live="off">{parts?
      <>+{F.int(parts.whole)}{lang==='vi'?',':'.'}{parts.decimals}<span className="se-fine">{parts.tail}</span></>:
      gain(book?.earnings?.total)} <small>USDT</small></strong>
  </>;
}

export function YieldSummary({book,syncedAt}:{book?:Book;syncedAt:number}){
  const tr=inlineText(useLang().lang);
  const e=book?.earnings;
  return <section className="se-account se-personal">
    <LiveTotal book={book} syncedAt={syncedAt}/>
    <div className="se-comparison">
      <div><span>{tr('최근 7일 수익','Last 7 days','過去7日間の収益','Lãi 7 ngày qua')}</span>
        <b>{gain(e?.last7)} <small>USDT</small></b></div>
      <div><span>{tr('다음 7일 예상','Est. next 7 days','次の7日間の予想','Dự kiến 7 ngày tới')}</span>
        <b>{gain(book?week(book.invested,book.rate):null)} <small>USDT</small></b></div>
    </div>
  </section>;
}

export function Portfolio({book,rate}:{book?:Book;rate?:number}){
  const tr=inlineText(useLang().lang);
  const [period,setPeriod]=useState<Period>('day');
  const [point,select]=useState<number|null>(null);
  const labels={day:tr('일별','Daily','日別','Ngày'),week:tr('주별','Weekly','週別','Tuần'),month:tr('월별','Monthly','月別','Tháng')};
  const series=book?.earnings?.[period]??[];
  const peak=Math.max(1,...series.map(p=>p.amount??0));
  const selected=series.find(p=>p.from===point)??series.at(-1);
  const caption=(from:number)=>{
    if(period==='month')return date(from).slice(0,7);
    const start=date(from).slice(5);
    return period==='day'?start:start+' – '+date(Math.min(from+6*86400000,book!.now)).slice(5);
  };
  const empty=book&&!book.invested&&book.earnings?.total===0;
  return <>
    <dl className="se-balances-list">
      <div><dt>{tr('내 예치 잔액','My position','預入残高','Số dư đã gửi')}</dt><dd>{book?qty(book.invested):'—'} USDT</dd></div>
      <div><dt>{book?.invested?tr('내 적용 APY','My APY','適用APY','APY của tôi'):tr('신규 예치 APY','New deposit APY','新規預入APY','APY gửi mới')}</dt>
        <dd>{book?.invested?percent(book.rate):rate!=null?percent(rate):'—'}</dd></div>
      <div><dt>{tr('지갑 잔액','Wallet balance','ウォレット残高','Số dư ví')}</dt><dd>{book?qty(book.usdt):'—'} USDT</dd></div>
      {!!book?.usdt&&rate!=null&&<div className="se-potential"><dt>{tr('지갑 잔액 예치 시 연 예상 수익','Est. annual yield on wallet balance','未預入分の年間予想収益','Lãi năm ước tính nếu gửi số dư ví')}</dt>
        <dd>{gain(Math.round(book.usdt*rate))} USDT</dd></div>}
    </dl>
    <section className="se-yield">
      <div className="se-yield-head">
        <h2>{tr('내 수익','Earnings','収益','Tiền lãi')}</h2>
        <div>{(['day','week','month'] as const).map(p=><button key={p} aria-pressed={period===p}
          onClick={()=>{setPeriod(p);select(null)}}>{labels[p]}</button>)}</div>
      </div>
      {selected&&<><div className="se-columns">
        {series.map(p=><button key={p.from} aria-pressed={p===selected} onClick={()=>select(p.from)}
          aria-label={caption(p.from)+' KST · '+gain(p.amount)+' USDT'}>
          {p.amount==null?'—':<i style={{height:100*p.amount/peak+'%',minHeight:p.amount?4:0}}/>}
        </button>)}
      </div>
      <div className="se-readout" aria-live="polite"><span>{caption(selected.from)} · KST</span>
        <b>{gain(selected.amount)} USDT</b></div></>}
      {selected?.amount===null&&<p className="se-note">{tr('이 기간은 이율 기록이 부족해요.','Historical rates unavailable.','この期間の金利記録がありません。','Thiếu lịch sử lãi suất.')}</p>}
      {empty&&<p className="se-note">{tr('예치하면 여기에 수익이 쌓여요.','Your earnings will appear here after you deposit.','預入後、ここに収益が表示されます。','Lãi sẽ hiển thị ở đây sau khi gửi.')}</p>}
    </section>
  </>;
}
