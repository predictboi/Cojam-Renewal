import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useToday } from '..';
import { Trends } from '../../insights/Trends';
import { readyForTrends } from '../../insights/trendStats';
import i18n, { useLang } from '../../i18n';
import { Shell } from '../../ui/kit';
import { multi, archived, stage, roundKind, clock, payout, CLOSE, OPEN, RESOLVE, getRound, outcome, split } from './qaRound';

export function stagingCopy() {
  const copy:Record<string,string[]>={
    'h.ai':['{time} 이후 판정','Checked after {time}','{time}以降に判定'],
    'h.ai.h':['판정 방법','How the price is checked','判定方法'],
    'h.ai.1':['한국 시간 '+clock(CLOSE)+'에 참여를 마감해요.','Entries close at '+clock(CLOSE)+' KST.',clock(CLOSE)+'（日本時間）に締め切ります。'],
    'h.ai.2':['마감 직후 시작하는 OKX 현물 1분봉의 종가를 확인해요.','We use the OKX spot one-minute candle that starts at the cutoff.','締切と同時に始まるOKX現物の1分足の終値を使います。'],
    'h.ai.3':['종가가 기준가보다 높아야 ‘예’예요. 같거나 낮으면 ‘아니요’예요.','Only a close above the threshold counts as Yes. A tie counts as No.','基準値を上回れば「超える」、同じか下回れば「超えない」です。'],
    'd.next':['마감까지','Closes in','締切まで'],
    'h.fin.b':['결과는 마감 후에 확인할 수 있어요.','Check back after the round closes.','締切後に結果を確認できます。'],
    'dr.says':['테스트 지갑 {share} {side}','Test wallets · {share} {side}','テストウォレット {share} {side}'],
    'dr.says.even':['테스트 지갑 50% : 50%','Test wallets · 50% : 50%','テストウォレット 50% : 50%'],
    'dr.empty.h':['마감 후 테스트 지갑의 선택을 공개해요.','Test wallet picks appear after closing.','締切後にテストウォレットの集計を公開します。'],
  };
  if(multi)Object.assign(copy,{
    'cat.world':['글로벌 이슈','Global issues','国際トピック'],
    'cat.politics':['정치','Politics','政治'],
    'cat.tech':['기술','Technology','テクノロジー'],
    'h.ai.h':['판정 기준과 출처','Rules and sources','判定基準と出典'],
    'h.ai.2':['문제마다 정해 둔 출처에서 결과를 확인해요. 발표가 늦어지면 판정도 기다려요.','We check each named source and wait for delayed results.','各問題の指定された出典で、結果の公表を待って確認します。'],
    'h.ai.3':['AI 판정과 서버 계산이 일치하면 다섯 문제를 함께 정산해요.','We settle the set once the AI and the server agree on all five answers.','全5問でAIの判定とサーバーの計算が一致すると、報酬が確定します。'],
  });
  for(const [key,values] of Object.entries(copy)) ['ko','en','ja'].forEach((lang,i)=>i18n.addResource(lang,'t',key,values[i]));
}

export function QaStyles() {
  return <style>{`
    .app>main::before{content:'TEST  ·  Demo balances only. Do not send funds.';display:block;flex:none;background:#d6ff3d;color:#0b1530;font-size:12px;line-height:16px;text-align:center;font-weight:750;padding:4px 8px}
    :lang(ko) .app>main::before{content:'테스트 전용 · 실제 자산을 보내지 마세요'}
    :lang(ja) .app>main::before{content:'テスト専用 · 実際の資産は送金しないでください'}
    .qa-archive{display:grid;gap:8px;margin-top:24px}
    .qa-archive a{display:flex;align-items:center;justify-content:space-between;padding:8px 16px;min-height:48px;background:var(--accent-tint);color:var(--ink);border-radius:16px;font-size:14px;text-decoration:none;font-weight:700}
    .qa-close .pg{display:grid;gap:16px;padding-bottom:24px}
    .qa-clock{padding:16px;background:var(--ink);color:white;border-radius:16px;display:grid;gap:8px}
    .qa-clock h1{font-size:22px;line-height:1.3;font-weight:850;color:white}
    .qa-clock p{color:#dce8ff;font-size:14px;line-height:1.5}
    .qa-clock strong{font-size:14px;color:var(--lime)}
    .qa-grid{display:grid;gap:8px}
    .qa-price{border:1px solid var(--line);border-radius:16px;padding:16px;display:grid;gap:8px;background:white}
    .qa-price h2,.qa-price p{display:flex;align-items:center;justify-content:space-between;gap:8px}
    .qa-price h3{margin:0;font-size:17px;line-height:1.45;word-break:keep-all;overflow-wrap:anywhere}
    .qa-price h2{font-size:18px;font-weight:850}
    .qa-price h2 b{font-size:13px;color:var(--accent);background:var(--accent-tint);padding:4px 8px;border-radius:16px}
    .qa-price p{font-size:14px;color:var(--ink-2)}
    .qa-price p strong{color:var(--ink);font-variant-numeric:tabular-nums}
    .qa-price .qa-result{border-top:1px solid var(--line);padding-top:8px}
    .qa-price .qa-result strong{font-size:16px}
    .qa-close .btn{display:flex;justify-content:center;align-items:center;min-height:48px;text-decoration:none}
    .app.sc-results .history-next{display:none}
    .app.sc-results .battle-link{margin-left:auto}
    .app .wrow--addr, .app .prow-addr, .app #dep, .app .mcontract, .app .help:has(.mcontract),
    #root a[href^="/qa-disabled"], #root a[href*="kaiascan.io"], #root [data-copy^="0x"], #root a[href^="https://cojam.app"]{display:none!important}
    .app .acts:has(#dep){grid-template-columns:1fr}
  `}</style>;
}

const phase=()=>Date.now()<OPEN?'early':Date.now()<CLOSE?'open':Date.now()<RESOLVE?'pending':'post';

// Show all five results after close even if the visitor made no picks.
export function QaPlay({children}:{children:ReactNode}) {
  const [status,change]=useState(phase);
  const home=useLocation().pathname!=='/done';
  const today=useToday(home && status==='open');
  const client=useQueryClient();
  const {lang}=useLang();
  const tr=(ko:string,en:string,ja:string)=>lang==='ko'?ko:lang==='ja'?ja:en;
  const round=useQuery({queryKey:['qaRound'],queryFn:getRound,enabled:status!=='open',
    refetchInterval:q=>(multi&&status==='pending'||status==='post') && !q.state.data?.every(m=>outcome(m))?15000:false,
    networkMode:'always',retry:1});
  useEffect(()=>{
    const next=status==='early'?OPEN:status==='open'?CLOSE:status==='pending'?RESOLVE:0;
    const refresh=()=>change(phase());
    const timer=next?setTimeout(refresh, Math.max(0,next-Date.now())+1):undefined;
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    if(status==='post' || status==='pending') {
      for(const key of ['qaRound','today','wallet','results','data']) void client.invalidateQueries({queryKey:[key]});
    }
    return ()=>{clearTimeout(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};
  },[status,client]);
  useEffect(()=>{
    if(!round.data?.some(q=>outcome(q))) return;
    for(const key of ['wallet','results','data','me']) void client.invalidateQueries({queryKey:[key]});
  },[round.data,client]);
  if(status==='open' && home && readyForTrends(today.data))return <Trends day={today.data}/>;
  if(status==='open') return <>{children}</>;
  const count=round.data?.filter(q=>outcome(q)).length || 0;
  const title=status==='early'?tr('오픈 전입니다','Not open yet','受付開始前です'):tr('예측을 마감했어요','Round closed','受付を終了しました');
  if(multi)return <Shell tab="home" cls="qa-close" badges={{home:0}} docTitle={title}>
    <section className="qa-clock">
      <strong>COJAM · {new Date(OPEN+9*3600000).toISOString().slice(0,10)} · {clock(CLOSE)} KST</strong>
      <h1>{roundKind==='replay'?tr('지난 기록으로 판정 검수','Historical replay','過去データで検証'):title}</h1>
      <p>{stage==='held'?tr('출처 또는 판정 검증을 통과하지 못해 지급을 보류했어요.','Payout on hold pending verification.','検証が完了せず、付与を保留しています。'):count===5?
        tr('다섯 문제의 출처와 판정 결과를 확인하세요.','Check the results and sources for all five questions.','全5問の結果と出典を確認できます。'):
        tr('각 출처의 발표를 기다리고 있어요. 다섯 문제의 판정이 끝나면 보상을 지급해요.','We settle after all five sources report their results.','全5問の判定後に報酬を付与します。')}</p>
      <strong role="status">{round.data?.filter(q=>q.observed).length||0}/5 · {tr('자료 확인','Sources checked','資料確認済み')}</strong>
      {payout&&<p>{payout.points.toLocaleString('en-US')}P · {payout.ct.toLocaleString('en-US')} {tr('테스트 CT','test CT','テストCT')}</p>}
    </section>
    {archived&&<a className="btn btn-primary" href={'/?topics=1&lang='+lang}>{tr('오늘의 예측','Today’s predictions','今日の予想')}</a>}
    <div className="qa-grid">{round.data?.map(q=>{
      const result=outcome(q);
      return <section key={q.symbol} className="qa-price">
        <h2>{i18n.t('cat.'+q.category)}<b>{result?q.text[lang][result===2?'right':'left']:tr('판정 대기','Pending','判定待ち')}</b></h2>
        <h3>{q.text[lang].title}</h3>
        <p>{q.text[lang].rule}</p>
        <p className="qa-result">{result?tr('확인 결과','Recorded result','確認結果'):tr('확인 예정','Expected','確認予定')} <strong>{result?(q.detail?.homeScore!=null?q.detail.homeScore+' – '+q.detail.awayScore:q.symbol==='fed'?q.text[lang][result===2?'right':'left']:q.price?.toLocaleString('en-US',{maximumFractionDigits:10})):q.text[lang].settle}</strong></p>
      </section>
    })}</div>
  </Shell>;
  return <Shell tab="home" cls="qa-close" badges={{home:0}} docTitle={title}>
    <section className="qa-clock">
      <strong>OKX · {clock(OPEN)} – {clock(CLOSE)} KST</strong>
      <h1>{title}</h1>
      <p>{tr('OKX 현물 1분봉 종가가 기준가를 넘으면 ‘예’, 같거나 낮으면 ‘아니요’입니다.',
        'Yes if the OKX spot one-minute candle closes above the threshold. A tie counts as No.',
        'OKX現物の1分足終値が基準値を上回れば「はい」、同値以下なら「いいえ」です。')}</p>
      <strong role="status">{count}/5 · {count===5?tr('판정 완료','Resolved','判定完了'):tr(clock(RESOLVE)+'부터 종가 확인 중','Checking from '+clock(RESOLVE)+' KST',clock(RESOLVE)+'から終値を確認中')}</strong>
      {count===5&&payout&&<p>{tr('테스트 지갑 '+payout.wallets+'개에 지급 완료','Paid to '+payout.wallets+' test wallets','テスト用ウォレット'+payout.wallets+'件に付与済み')}<br/>{payout.points.toLocaleString('en-US')}P · {payout.ct.toLocaleString('en-US')} {tr('테스트 CT','test CT','テストCT')}</p>}
    </section>
    <Link className="btn btn-primary" to="/results">{tr('내 예측 결과','My results','自分の結果')}</Link>
    {round.isError && <button className="btn" onClick={()=>void round.refetch()}>{tr('가격 다시 불러오기','Retry','再読み込み')}</button>}
    <div className="qa-grid">{round.data?.map(q=>{
      const price=(v:number)=>v.toLocaleString('en-US',{maximumFractionDigits:10})+' USDT';
      const answer=outcome(q);
      const votes=split(q);
      return <section key={q.symbol} className="qa-price">
        <h2>{q.symbol}/USDT <b>{answer?q.text[lang][answer===1?'left':'right']:tr('판정 대기','Pending','判定待ち')}</b></h2>
        <p>{tr('기준가','Threshold','基準値')}<strong>{price(q.threshold)}</strong></p>
        <p>{tr('종가','Close','終値')}<strong>{answer?price(q.price!):'—'}</strong></p>
        {status!=='early' && votes.rightShare!==null && <p>{tr('테스트 지갑','Test wallets','テストウォレット')} {votes.players}
          <strong>{q.text[lang].right} {votes.rightShare}%</strong></p>}
      </section>;
    })}</div>
    <Link className="btn" to="/data">{tr('테스트 지갑 응답 분포','Test wallet breakdown','テストウォレットの集計')}</Link>
  </Shell>;
}

export function QaArchive(){
  const {lang}=useLang();
  const rows=useQuery<{id:string;status:string;closesAt:string}[]>({queryKey:['qaArchive'],queryFn:async()=>{
    const r=await fetch('/topics/history.json',{cache:'no-store'});
    if(!r.ok)return [];
    return (await r.json()).filter((x:{id:string;closesAt:string})=>/^world-\d{4}-\d{2}-\d{2}$/.test(x.id)&&Date.parse(x.closesAt)<=Date.now()).slice(0,7);
  },staleTime:30000});
  const tr=(ko:string,en:string,ja:string)=>lang==='ko'?ko:lang==='ja'?ja:en;
  return rows.data?.length?<section className="qa-archive">
    <h2>{tr('지난 문제와 판정 근거','Past rounds and sources','過去の問題と出典')}</h2>
    {rows.data.map(row=><a key={row.id} href={'/?round='+row.id+'&lang='+lang}>{row.id.slice(6)}
      <span>{row.status==='settled'?tr('판정 완료','Settled','判定済み'):row.status==='held'?tr('보류','On hold','保留'):tr('판정 대기','Pending','判定待ち')} ↗</span>
    </a>)}
  </section>:null;
}
