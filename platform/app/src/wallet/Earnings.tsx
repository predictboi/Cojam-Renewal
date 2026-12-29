import {useLayoutEffect,useRef,useState} from 'react';
import {F} from '../lib/fmt';
import {extraDigits,liveYield,maxEstimateAge,splitYield} from './liveYield';
import {t,useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {percent,qty,week,type Book} from './assetBook';

type Period='day'|'week'|'month';
const gain=(n?:number|null)=>n==null?'—':(n>0?'+':'')+qty(n);
const date=(at:number)=>F.chartDate(at,'KST');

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
    <div className="se-yield-title"><b>{tr('누적 수익','Total earnings','累計収益','Lãi tích lũy')}</b>
      {parts?<span className="se-live-label">{tr('실시간 추정치','Live estimate','推定値・随時更新','Ước tính hiện tại')}</span>:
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
      <div><span>{tr('향후 7일 예상 수익','Next 7 days (est.)','今後7日間の予想収益','Lãi dự kiến 7 ngày tới')}</span>
        <b>{gain(book?week(book.invested,book.rate):null)} <small>USDT</small></b></div>
    </div>
  </section>;
}

export function Portfolio({book,rate,ratePending}:{book?:Book;rate?:number;ratePending:boolean}){
  const tr=inlineText(useLang().lang);
  const [period,setPeriod]=useState<Period>('day');
  const [point,select]=useState<number|null>(null);
  const labels={day:tr('일별','Daily','日別','Ngày'),week:tr('주별','Weekly','週別','Tuần'),month:tr('월별','Monthly','月別','Tháng')};
  const series=book?.earnings?.[period]??[];
  const peak=Math.max(1,...series.map(p=>p.amount??0));
  const selected=series.find(p=>p.from===point)??series.at(-1);
  const caption=(from:number)=>{
    if(period==='month')return F.chartDate(from,'KST',true);
    const start=date(from);
    return period==='day'?start:start+' – '+date(Math.min(from+6*86400000,book!.now));
  };
  const empty=book&&!book.invested&&book.earnings?.total===0;
  return <>
    <dl className="se-balances-list">
      <div><dt>{tr('예치 잔액','Deposited balance','預入残高','Số dư đã gửi')}</dt><dd>{book?qty(book.invested):'—'} USDT</dd></div>
      <div><dt>{book?.invested?tr('적용 중인 APY','Current APY','適用APY','APY của tôi'):tr('신규 예치 APY','APY on new deposits','新規預入APY','APY khi gửi mới')}</dt>
        <dd>{book?.invested?percent(book.rate):rate!=null?percent(rate):'—'}</dd></div>
      <div><dt>{tr('지갑 잔액','Wallet balance','ウォレット残高','Số dư ví')}</dt><dd>{book?qty(book.usdt):'—'} USDT</dd></div>
      {!!book?.usdt&&<div className="se-potential"><dt>{tr('지갑 잔액을 모두 예치하면\n1년간 예상 수익','If you deposit your full wallet balance\nEstimated earnings for 1 year','ウォレット残高をすべて預けた場合\n1年間の収益の目安','Nếu gửi toàn bộ số dư ví\nLãi ước tính sau 1 năm')}</dt>
        <dd>{ratePending
          ? <span className="skel" role="status" aria-label={t('common.loading')} style={{width:'7em',height:'1em'}}/>
          : rate==null ? '—' : gain(Math.round(book.usdt*rate))+' USDT'}</dd></div>}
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
      {selected?.amount===null&&<p className="se-note">{tr('이 기간의 수익을 계산할 이율 정보가 부족해요.','There isn’t enough rate history to estimate earnings for this period.','この期間の利回りデータが不足しているため、収益を計算できません。','Không đủ dữ liệu lãi suất để tính thu nhập trong khoảng thời gian này.')}</p>}
      {empty&&<p className="se-note">{tr('예치하면 여기에서 수익을 확인할 수 있어요.','Your earnings will appear here after you deposit.','預入後、ここに収益が表示されます。','Lãi sẽ hiển thị ở đây sau khi gửi.')}</p>}
    </section>
  </>;
}
