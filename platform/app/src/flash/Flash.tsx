import {ACTIVITY_ENABLED} from '../api/mock/qaRound';
import {ActivityPoints} from '../extra/Activity';
import {PageSkeleton} from '../ui/PageSkeleton';
import {RecentRows} from '../ui/RecentRows';
import { WinSettingsButton } from './WinSettings';
import { prepareWinSound } from './win-feedback';
import { WinNotice } from './WinNotice';
import {orderedAssets,useAssetOrder} from './asset-order';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {ArrowUp, ArrowDown, ChartCandlestick, Clock3, History, TrendingUp, Zap} from 'lucide-react';
import {Shell} from '../ui/kit';
import {useLang, t as translate} from '../i18n';
import {inlineText} from '../i18n/inline';
import {post} from '../api/mock/extraClient';
import {useFlash,type FlashGame} from './use-flash';
import {FlashChart} from './flash-chart';
import {ActivePick,DirectionButtons,FlashBoard,Movement,StakeField,type StakeChoice} from './flash-board';
import {fill,flashCopy,flashRules} from './flash-copy';
import {fmtPrice,fmtSigned,fmtWhen} from './flash-format';
import {roundProgress, settledMove} from './flash-math';
import {useClock} from './use-flash-motion';
import {AssetLogo} from './AssetLogo';
import type {FlashAsset,FlashRound} from './flash-types';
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
          tr('첫 라운드 정산이 끝나면 순위를 확인할 수 있어요.','Your rank appears after a round settles.','最初のラウンドの精算後に自分の順位が表示されます。','Thứ hạng sẽ hiển thị sau khi lượt đầu được quyết toán.')}</p>}
    </div>
    {q.isError?<button className="btn" onClick={()=>void q.refetch()}>{t.retry}</button>:!q.data?<PageSkeleton kind="rows" label={t.loading}/>:!q.data.length?<p className="fm-empty">{t.rankEmpty}</p>:<>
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
function Move({direction}:{direction:FlashRound['direction']}){
  const Arrow=direction==='UP'?ArrowUp:ArrowDown;
  return <span className="fm-move" data-direction={direction}><Arrow size={14} strokeWidth={3} aria-hidden/>{direction}</span>;
}
function RecordRow({r,summary=false}:{r:FlashRound;summary?:boolean}){
  const {lang,t,tr}=useCopy();
  const result=settledMove(r);
  return <div className="fm-record">
    <div className="fm-line"><b className="fm-pick">{r.assetName} <span className="sr-only">{t.myPick}</span><Move direction={r.direction}/></b><strong data-result={r.status}>{t[`s${r.status}`]} {r.status!=='OPEN'&&fmtSigned(lang,r.payout-r.initialStake)+'P'}</strong></div>
    {!summary&&<small>{fmtWhen(lang,r.startAt)} · {r.initialStake}P {r.feePaid>0&&' · '+fill(t.feeNote,{fee:r.feePaid})}</small>}
    <div className="fm-line fm-basis">
      <span>{r.changes?t.switchPrice:t.startPrice} {fmtPrice(lang,r.startPrice)}{r.settlePrice!==null&&' → '+fmtPrice(lang,r.settlePrice)}</span>
      {result&&<span className="fm-pick">{tr('결과','Result','結果','Kết quả')} <Move direction={result}/></span>}
      {summary&&<b>{r.initialStake}P{r.feePaid>0&&' · '+fill(t.feeNote,{fee:r.feePaid})}</b>}
    </div>
    {r.status==='REFUNDED'&&<small>{r.refundReason==='TIE'?tr('같은 가격','Tie','同値','Giá không đổi'):t.priceStale} · {r.payout}P</small>}
  </div>;
}
function freshPrice(game:FlashGame,asset:FlashAsset,now:number){
  return asset.open&&!!asset.priceAt&&now-Date.parse(asset.priceAt)<8000&&!game.configError;
}

function TradeDock({game,asset,value}:{game:FlashGame;asset:FlashAsset;value:number}){
  const now=useClock(true)+game.offset.current;
  const {t}=useCopy();
  const edit=()=>{
    const panel=document.querySelector<HTMLDetailsElement>('.fm-adjust');
    if(!panel)return;
    panel.open=true;
    panel.querySelector('summary')?.focus({preventScroll:true});
    panel.scrollIntoView({block:'nearest'});
  };
  return <div role="region" className="pin flash-dialog fm-dock" aria-label={asset.name} onClickCapture={prepareWinSound}>
    <button type="button" className="fm-selection" onClick={edit}>
      <span>{asset.symbol.replace(/^xyz:/,'')}</span><span className="sr-only">{t.stake}</span><b>{value}P</b>
    </button>
    <DirectionButtons game={game} asset={asset} value={value} ready={freshPrice(game,asset,now)}/>
  </div>;
}

function AssetStrip({game, selected, select}: {game:FlashGame;selected:string;select:(id:string)=>void}) {
  const bar = useRef<HTMLDivElement>(null);
  const {tr} = useCopy();
  const assets = game.config!.assets;
  // Leave the strip where the user scrolled it when quotes refresh.
  const sequence = assets.map(a => a.id).join(',');
  useLayoutEffect(() => {
    const row = bar.current!;
    const current = row.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!current) return;
    const left = current.offsetLeft;
    const right = left + current.offsetWidth;
    if (left < row.scrollLeft || right > row.scrollLeft + row.clientWidth)
      row.scrollLeft = left - (row.clientWidth - current.offsetWidth) / 2;
  }, [selected, sequence]);

  return <div ref={bar} className="fm-assets" role="group" aria-label={tr('종목 선택','Select asset','銘柄を選択','Chọn tài sản')}>
    {assets.map(a => <button type="button" key={a.id} aria-pressed={selected===a.id} onClick={()=>select(a.id)}>
      <AssetLogo id={a.id} symbol={a.symbol} size={20}/>{a.symbol.replace(/^xyz:/,'')}
      {game.views[a.id]&&<i data-active={game.views[a.id].kind==='active'}/>}
    </button>)}
  </div>;
}

function Single({game,selected,select,value,setValue}:StakeChoice & {game:FlashGame;selected:string;select:(asset:string)=>void}){
  const {lang,t,tr}=useCopy();
  const [candles,setCandles]=useState(false);
  const config=game.config!;
  const now=useClock(true)+game.offset.current;
  const asset=config.assets.find(a=>a.id===selected);
  // A suspended market can disappear between polls. Never redirect a stake.
  if(!asset)return <div className="fm-empty" role="status">
    <p>{t.errUNAVAILABLE}</p>
    <AssetStrip game={game} selected={selected} select={select}/>
    {!config.assets.length&&<button className="btn" onClick={()=>void game.retry()}>{t.retry}</button>}
  </div>;
  const view=game.views[selected],r=view?.round;
  const active=view?.kind==='active';
  const remaining=active && r ? roundProgress(r,now,0) : null;
  const seconds=active && r ? Math.ceil(Math.max(0,Date.parse(r.endAt)-Math.max(now,Date.parse(r.startAt)))/1000) : config.durationSec;
  const ready=freshPrice(game,asset,now);
  return <>
    <AssetStrip game={game} selected={selected} select={select}/>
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
    </section>}
  </>;
}
export default function Flash(){
  const {lang,t,tr}=useCopy();
  const [tab,setTab]=useState(0),[choice,select]=useState<string>();
  const order=useAssetOrder();
  const feed=useFlash(choice ?? 'btc',tab!==2,tab===1);
  const config=feed.config;
  const game=config ? {...feed,config:{...config,assets:orderedAssets(config.assets,order)}} : feed;
  // Choose from server-listed assets once. Reordering must never change the trade target.
  const first=game.config?.assets[0]?.id;
  const selected=choice ?? first ?? 'btc';
  useEffect(()=>{if(!choice && first) select(first)},[choice,first]);
  // Returning to a running pick from another page may require no further taps.
  useEffect(()=>{
    if(game.activeCount && navigator.userActivation?.hasBeenActive) prepareWinSound();
  },[game.activeCount]);
  const [amount,setValue]=useState<number>();
  const value=amount ?? (game.config ? Math.min(game.config.maxStake,Math.max(game.config.minStake,25)) : 25);
  const rules = game.config && flashRules(lang, game.config);
  const history=tr('최근 내역','Recent rounds','最近の履歴','Lịch sử gần đây');
  const error=game.configError?t.errUNAVAILABLE:game.failure==='422'?t.insufficient:game.failure==='503'?t.errPRICE_UNAVAILABLE:
    game.failure==='409'?tr('라운드가 바뀌었어요. 최근 내역을 확인해 주세요.','The round has changed. Check your recent rounds.','ラウンドが更新されました。履歴をご確認ください。','Vòng đã thay đổi. Hãy xem lịch sử.'):game.failure?t.errUNAVAILABLE:'';
  const orderAsset=tab===0 && game.config?.enabled && !game.views[selected]?.round
    ?game.config.assets.find(a=>a.id===selected):undefined;
  const dock=!game.config && !error && tab===0
    ? <div className="pin flash-dialog load-trade" aria-hidden="true"><PageSkeleton kind="dock" label={t.loading}/></div>
    : orderAsset && <TradeDock game={game} asset={orderAsset} value={value}/>;
  return <Shell tab="flash" docTitle={translate('flash.title')} pin={dock}>
    <div className="flash-dialog flash-body" onClickCapture={prepareWinSound}>
      <div className="fm-line fm-info">
        <h1><Zap size={16}/>{translate('tab.flash')}{game.config && ' · '+game.config.durationSec+'s'}</h1>
        <WinSettingsButton assets={config?.assets ?? []}/>
      </div>
      {ACTIVITY_ENABLED&&<ActivityPoints compact amount={game.balance}/>}
      <div className="fm-tabs">{[t.tabPlay,t.multi,t.tabRanking].map((title,i)=>
        <button key={i} aria-pressed={tab===i} onClick={()=>{setTab(i);game.clearFailure()}}>{title}</button>)}</div>
      {error&&<button role="alert" className="fm-error" onClick={()=>{game.clearFailure();void game.retry()}}>{error} · {t.retry}</button>}
      {!game.config?(!error&&<PageSkeleton kind={tab===2?'rows':tab===1?'board':'flash'} label={t.loading}/>):tab===2?<Ranking game={game}/>:tab===1?
        <FlashBoard value={value} setValue={setValue} game={game} t={t} lang={lang} openChart={id=>{select(id);setTab(0)}}/>:
        <Single value={value} setValue={setValue} selected={selected} select={select} game={game}/>}
      {tab!==2&&game.config&&!game.config.enabled&&<Link className="fm-unlock" to="/">{tr('오늘의 예측 5문제를 모두 풀면 참여할 수 있어요','Answer all 5 daily questions to play','今日の5問にすべて答えると参加できます','Trả lời đủ 5 câu hôm nay để tham gia')}</Link>}
      {tab!==2&&rules&&<>
        <p className="fm-hint">{rules.hint}</p>
        <details><summary>{tr('참여 방법과 정산 기준','How Flash works','遊び方とポイントの計算','Cách chơi và tính điểm')}</summary>
          <p>{rules.rules} {t.flipReset}</p>
          <p>{tr('방향을 바꾸면 수수료가 최소 1P 들어요. 소수점 아래는 버려요. 종료 후 60초 안에 처음 확인한 가격으로 결과를 정해요. 기준가와 같거나 60초 안에 가격을 확인할 수 없으면 남은 참여 포인트를 돌려드려요.',
          'We round the switch fee down to the nearest point, with a minimum of 1P. We use the first price we get within 60 seconds after the round ends. If it matches the target or we get no price in time, you get your remaining stake back.',
          '方向変更手数料は小数点以下を切り捨て、最低1Pです。終了後60秒以内に最初に取得した価格で判定します。基準価格と同じ場合や時間内に価格を取得できなかった場合は、残った参加ポイントをお返しします。',
          'Phí đổi hướng được làm tròn xuống, tối thiểu 1P. Giá chốt là giá đầu tiên ghi nhận trong 60 giây sau khi kết thúc. Nếu giá bằng giá tham chiếu hoặc không lấy được giá trong khoảng này, bạn được hoàn số điểm tham gia còn lại.')} {t.noCash}</p>
        </details>
      </>}
      {!!game.rounds.length&&<details><summary><History size={17}/>{history} · {game.rounds.length}</summary><RecentRows items={game.rounds}>{r=><RecordRow key={r.id} r={r}/>}</RecentRows></details>}
    </div>
  </Shell>;
}
