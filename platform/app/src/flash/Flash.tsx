import { WinSettingsButton } from './WinSettings';
import { prepareWinSound } from './win-feedback';
import { WinNotice } from './WinNotice';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {ChartCandlestick, ChevronRight, Clock3, History, TrendingUp, Zap} from 'lucide-react';
import {Shell} from '../ui/kit';
import {useLang, t as translate} from '../i18n';
import {inlineText} from '../i18n/inline';
import {post} from '../api/mock/extraClient';
import {useFlash,type FlashGame} from './use-flash';
import {FlashChart} from './flash-chart';
import {ActivePick,DirectionButtons,FlashBoard,Movement,StakeField,type StakeChoice} from './flash-board';
import {fill,flashCopy} from './flash-copy';
import {fmtPrice,fmtSigned,fmtWhen} from './flash-format';
import {roundProgress} from './flash-math';
import {useClock} from './use-flash-motion';
import {AssetLogo} from './AssetLogo';
import type {FlashRound} from './flash-types';
import './board.css';
import './live.css';

function useCopy(){
  const {lang}=useLang();
  return {lang,t:flashCopy[lang],tr:inlineText(lang)};
}
type Row={rank:number;mine:boolean;net:number;wins:number;n:number;name:string};
function Ranking({game}:{game:FlashGame}){
  const {lang,t,tr}=useCopy();
  const [period,choose]=useState('day');
  const q=useQuery({queryKey:['flashRanks',game.key,period],enabled:game.key!=='pending',refetchInterval:15000,retry:1,
    queryFn:({signal})=>post<Row[]>(game.key,{action:'flashRanks',period},signal)});
  const mine=q.data?.find(row=>row.mine);
  const stats=(r:Row)=>tr(r.n+'회 · '+r.wins+'회 적중',r.wins+' / '+r.n+' correct',r.n+'回中'+r.wins+'回的中',r.wins+'/'+r.n+' lần đúng');
  const title=tr('플래시 랭킹','Flash rankings','フラッシュランキング','Xếp hạng Flash');
  return <section className="fm-ranking">
    <div className="fm-line">
      <h2>{title}</h2>
      <div className="fm-period" data-all={period==='all'}>{['day','all'].map(p=><button key={p} aria-pressed={period===p} onClick={()=>choose(p)}>{p==='day'?t.rank24h:t.rankAll}</button>)}</div>
    </div>
    <div className="fm-score">
      <b><Zap size={15} fill="currentColor"/>{tr('내 순위','My rank','自分の順位','Hạng của tôi')}</b>
      {mine?<><div><strong>#{mine.rank}</strong><span data-loss={mine.net<0}>{fmtSigned(lang,mine.net)}P</span></div>
        <small>{stats(mine)}</small></>:<p>{q.isError?t.errUNAVAILABLE:!q.data?t.loading:
          tr('예측이 정산되면 순위가 표시돼요.','Your rank appears after a round settles.','精算後に順位が表示されます。','Thứ hạng sẽ hiện sau khi có kết quả.')}</p>}
    </div>
    {q.isError?<button className="btn" onClick={()=>void q.refetch()}>{t.retry}</button>:!q.data?null:!q.data.length?<p className="fm-empty">{t.rankEmpty}</p>:<>
      <div className="fm-line fm-rank-title"><strong>TOP 20</strong><span>{t.rankNote}</span></div>
      <ol className="fm-leaders">
        {q.data.filter(r=>r.rank<=20).map(r=><li key={r.rank} className="fm-rank" data-me={r.mine} data-place={r.rank}>
          <strong>{r.rank}</strong>
          <span><b>{r.name}</b> {r.mine&&<em>{tr('나','Me','自分','Tôi')}</em>}<small>{stats(r)}</small></span>
          <b data-loss={r.net<0}>{fmtSigned(lang,r.net)}P</b>
        </li>)}
      </ol>
    </>}
  </section>;
}
function RecordRow({r,summary=false}:{r:FlashRound;summary?:boolean}){
  const {lang,t,tr}=useCopy();
  return <div className="fm-record">
    <div className="fm-line"><b>{r.assetName} · {r.direction}</b><strong data-result={r.status}>{t[`s${r.status}`]} {r.status!=='OPEN'&&fmtSigned(lang,r.payout-r.initialStake)+'P'}</strong></div>
    {!summary&&<small>{fmtWhen(lang,r.startAt)} · {r.initialStake}P {r.feePaid>0&&' · '+fill(t.feeNote,{fee:r.feePaid})}</small>}
    <div className="fm-line fm-basis">
      <span>{r.changes?t.switchPrice:t.startPrice} {fmtPrice(lang,r.startPrice)}{r.settlePrice!==null&&' → '+fmtPrice(lang,r.settlePrice)}</span>
      {summary&&<b>{r.initialStake}P{r.feePaid>0&&' · '+fill(t.feeNote,{fee:r.feePaid})}</b>}
    </div>
    {r.status==='REFUNDED'&&<small>{r.refundReason==='TIE'?tr('동일 가격','Tie','同値','Hòa'):t.priceStale} · {r.payout}P</small>}
  </div>;
}
function Single({game,selected,select,value,setValue}:StakeChoice & {game:FlashGame;selected:string;select:(asset:string)=>void}){
  const {lang,t,tr}=useCopy();
  const [candles,setCandles]=useState(false);
  const config=game.config!;
  const now=useClock(true)+game.offset.current;
  const strip=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const node=strip.current, item=node?.querySelector<HTMLButtonElement>('[aria-pressed=true]');
    if(node&&item)node.scrollLeft+=item.getBoundingClientRect().left-node.getBoundingClientRect().left+(item.offsetWidth-node.clientWidth)/2;
  },[selected]);
  const asset=config.assets.find(a=>a.id===selected)!;
  const view=game.views[selected],r=view?.round;
  const active=view?.kind==='active';
  const remaining=active && r ? roundProgress(r,now,0) : null;
  const seconds=active && r ? Math.ceil(Math.max(0,Date.parse(r.endAt)-Math.max(now,Date.parse(r.startAt)))/1000) : config.durationSec;
  const ready=asset.open&&!!asset.priceAt&&now-Date.parse(asset.priceAt)<8000&&!game.configError;
  return <>
    <div ref={strip} className="fm-assets">{config.assets.map(a=><button key={a.id} aria-pressed={selected===a.id}
      onClick={()=>select(a.id)}>
      <AssetLogo id={a.id} symbol={a.symbol} size={20}/>{a.symbol.replace(/^xyz:/,'')}
      {game.views[a.id]&&<i data-active={game.views[a.id].kind==='active'}/>}
    </button>)}</div>
    <div className="fm-quote">
      <WinNotice key={game.key+selected} game={game} asset={selected}/>
      <div className="fm-quote-head">
        <div className="fm-instrument">
          <b>{asset.name} / USD</b>
          <span data-ready={ready}>{ready?'● LIVE':asset.closedReason==='schedule'?t.closed:asset.price?t.priceStale:t.priceLoading}</span>
        </div>
        <div className="mx-chart-mode">
          <button type="button" aria-label={t.lineChart} aria-pressed={!candles} onClick={()=>setCandles(false)}><TrendingUp size={14}/></button>
          <button type="button" aria-label={t.candles} aria-pressed={candles} onClick={()=>setCandles(true)}><ChartCandlestick size={14}/></button>
        </div>
      </div>
      <div className="fm-price"><strong>{fmtPrice(lang,asset.price)}</strong><Movement asset={asset} lang={lang} end={Date.parse(config.serverNow)}/></div>
      <FlashChart asset={selected} series={asset.series??[]} price={asset.price} offset={game.offset} lang={lang}
        round={r&&active?{startPrice:r.startPrice,direction:r.direction,startAt:Date.parse(r.startAt),referenceAt:Date.parse(r.referenceAt!),lockAt:Date.parse(r.lockAt),endAt:Date.parse(r.endAt)}:null}
        candles={candles} labels={{toBeat:t.toBeat,lock:t.lockZone}} emptyLabel={asset.price?t.loading:t.priceLoading}/>
      <div className="fm-line fm-source"><span>Hyperliquid · {tr('호가 기반','Order book','板価格','Sổ lệnh')}</span>
        {remaining!==null && <div className="fm-track" data-urgent={remaining<=.25} aria-hidden="true">
          <i style={{transform:'scaleX('+remaining+')'}}/>
        </div>}
        <span><Clock3 size={14}/>{seconds}s</span></div>
    </div>
    {r?<section className="fm-ticket" aria-live="polite">
      <RecordRow r={r} summary/>
      {active?<div className="fm-active"><ActivePick key={r.id} game={game} round={r} now={now} t={t} lang={lang} openChart={select} inChart/></div>:
        <button className="btn btn-primary btn-block" onClick={()=>game.dismiss(selected)}>{t.again}</button>}
    </section>:!config.enabled?null:
    <section className="fm-ticket fm-order">
      <StakeField {...{game,t,lang,value,setValue}}/>
      <DirectionButtons {...{game,value,asset,ready}}/>
    </section>}
  </>;
}
export default function Flash(){
  const {lang,t,tr}=useCopy();
  const [tab,setTab]=useState(0),[selected,select]=useState('btc');
  const game=useFlash(selected,tab!==2,tab===1);
  // Returning to a running pick from another page may require no further taps.
  useEffect(()=>{
    if(game.activeCount && navigator.userActivation?.hasBeenActive) prepareWinSound();
  },[game.activeCount]);
  const [amount,setValue]=useState<number>();
  const value=amount ?? (game.config ? Math.min(game.config.maxStake,Math.max(game.config.minStake,25)) : 25);
  const history=tr('최근 내역','Recent rounds','最近の履歴','Lịch sử gần đây');
  const error=game.configError?t.errUNAVAILABLE:game.failure==='422'?t.insufficient:game.failure==='503'?t.errPRICE_UNAVAILABLE:
    game.failure==='409'?tr('라운드가 변경됐어요. 내역을 확인해 주세요.','Round changed. Check history.','ラウンドが更新されました。履歴をご確認ください。','Vòng đã thay đổi. Hãy xem lịch sử.'):game.failure?t.errUNAVAILABLE:'';
  return <Shell tab="flash" docTitle={translate('flash.title')}>
    <div className="flash-dialog flash-body" onClickCapture={prepareWinSound}>
      <div className="fm-line fm-info">
        <h1><Zap size={16}/>{translate('tab.flash')} · 60s</h1>
        <div className="fm-balance">
          <span>{tr('참여 가능','Available','利用可能','Khả dụng')} {game.balance??'—'}P</span>
          <WinSettingsButton />
        </div>
      </div>
      <div className="fm-tabs">{[t.tabPlay,t.multi,t.tabRanking].map((title,i)=>
        <button key={i} aria-pressed={tab===i} onClick={()=>{setTab(i);game.clearFailure()}}>{title}</button>)}</div>
      {error&&<button role="alert" className="fm-error" onClick={()=>{game.clearFailure();void game.retry()}}>{error} · {t.retry}</button>}
      {!game.config?(!error&&<p>{t.loading}</p>):tab===2?<Ranking game={game}/>:tab===1?
        <FlashBoard value={value} setValue={setValue} game={game} t={t} lang={lang} openChart={id=>{select(id);setTab(0)}}/>:
        <Single value={value} setValue={setValue} selected={selected} select={select} game={game}/>}
      {tab!==2&&game.config&&!game.config.enabled&&<Link className="fm-unlock" to="/">{tr('오늘의 5문제를 풀면 참여할 수 있어요','Complete today’s five picks to play','今日の5問を終えると参加できます','Hoàn thành 5 câu hôm nay để chơi')}<ChevronRight size={18}/></Link>}
      {tab!==2&&<>
        <p className="fm-hint">{tr('적중 시 원금 포함 2배 · 첫 45초 동안 1회 전환 · 수수료 10%','2× including stake · One switch in the first 45s · 10% switch fee','的中で元本込み2倍 · 最初の45秒に1回変更可 · 手数料10%','Đúng nhận 2× cả vốn · Đổi hướng 1 lần trong 45 giây đầu · Phí 10%')}</p>
        <details><summary>{tr('참여 및 정산 규칙','Rules and settlement','参加・精算ルール','Quy tắc và thanh toán')}</summary>
          <p>{fill(t.rules,{fee:10,multiple:2})} {t.flipReset}</p>
          <p>{tr('수수료는 소수점을 버리고 최소 1P예요. 종료 후 60초 안의 첫 시세로 판정해요. 동률이거나 시세가 없으면 남은 참여 포인트를 돌려줘요.',
          'Switch fees round down, minimum 1P. The first quote within 60s after the end decides the result. A tie or missing quote returns your remaining stake.',
          '手数料は端数切り捨て、最低1Pです。終了後60秒以内の最初の価格で判定し、同値や価格未取得の場合は残りのポイントを返却します。',
          'Phí làm tròn xuống, tối thiểu 1P. Dùng giá đầu tiên trong 60 giây sau khi kết thúc. Nếu hòa hoặc thiếu giá, bạn nhận lại số điểm còn lại.')} {t.noCash}</p>
        </details>
      </>}
      {!!game.rounds.length&&<details><summary><History size={17}/>{history} · {game.rounds.length}</summary>{game.rounds.map(r=><RecordRow key={r.id} r={r}/>)}</details>}
    </div>
  </Shell>;
}
