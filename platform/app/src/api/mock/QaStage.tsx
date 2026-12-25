import { inlineText } from '../../i18n/inline';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {useQAInfo} from '../../extra/useExtra';
import { useToday } from '..';
import { Trends } from '../../insights/Trends';
import { readyForTrends } from '../../insights/trendStats';
import i18n, { useLang } from '../../i18n';
import { Shell } from '../../ui/kit';
import { qaRewards, multi, archived, stage, roundKind, clock, payout, CLOSE, OPEN, RESOLVE, getRound, outcome, split } from './qaRound';

export function stagingCopy() {
  const {completionPoints,hitPoints}=qaRewards();
  const interpolation=i18n.options.interpolation;
  if(interpolation) interpolation.defaultVariables={completionPoints,hitPoints};
  const review = ['테스트에서는 1시간의 이의 제기 기간 없이 바로 정산해요.', 'In test mode, we skip the one-hour appeal period.', 'テストでは1時間の異議申立期間を省略します。', 'Bản thử nghiệm bỏ qua thời hạn khiếu nại 1 giờ.'] as const;
  const copy:Record<string,[string,string,string,string]>={
    'd.hit.1':['맞힌 문제마다 결과가 확정되는 즉시 포인트를 받아요.','You earn points for each correct pick as soon as the result is confirmed.','各問題の結果が確定すると、的中した予想にポイントが付きます。','Bạn nhận điểm cho từng câu đoán đúng ngay khi kết quả được xác nhận.'],
    'd.hit.2':[...review],
    'r.o.pend.help':[...review],
    'h.ai':['{time} 이후 판정','Result after {time}','{time}以降に判定','Dự kiến có kết quả sau {time}'],
    'h.ai.h':['판정 방법','How the price is checked','判定方法','Cách xác minh giá'],
    'h.ai.1':['한국 시간 '+clock(CLOSE)+'에 참여를 마감해요.','Entries close at '+clock(CLOSE)+' KST.',clock(CLOSE)+'（日本時間）に締め切ります。','Bạn có thể dự đoán đến '+clock(CLOSE)+' KST.'],
    'h.ai.2':['마감 직후 시작하는 OKX 현물 1분봉의 종가를 확인해요.','We use the closing price of the one-minute OKX spot candle that starts at the cutoff.','締切と同時に始まるOKX現物の1分足の終値を使います。','Dùng giá đóng cửa của nến 1 phút trên thị trường giao ngay OKX bắt đầu ngay khi hết thời gian dự đoán.'],
    'h.ai.3':['종가가 기준가를 넘으면 ‘예’, 같거나 낮으면 ‘아니요’로 판정해요.','The answer is “Yes” if the close is above the threshold. An equal or lower close counts as “No”.','終値が基準値を上回れば「はい」、同じか下回れば「いいえ」です。','Kết quả là “Có” nếu giá đóng cửa cao hơn giá mốc. Nếu bằng hoặc thấp hơn, kết quả là “Không”.'],
    'r.bal.note':['보유 포인트와 적립 내역은 지갑에서 확인할 수 있어요. CT 전환은 준비 중이에요.','See your points and history in Wallet. Conversion to CT is coming soon.','ポイント残高と履歴はウォレットで確認できます。CTへの交換は準備中です。','Xem số dư và lịch sử điểm trong Ví. Tính năng đổi điểm sang CT sẽ sớm ra mắt.'],
    'inv.hero.line':['초대한 친구가 5문제를 풀 때마다 1P','Earn 1P for every 5 questions a friend answers','招待した友だちが5問答えるごとに1P','Nhận 1P mỗi khi một người bạn trả lời đủ 5 câu'],
    'inv.how.3':['친구 한 명이 하루에 참여한 ‘오늘의 예측’과 ‘추가 예측’을 합산해요. 나도 오늘의 예측 5문제를 모두 풀어야 보상을 받아요.','Answer all 5 daily questions to qualify that day. We count daily and extra picks together for each friend.','自分も「今日の予想」全5問に答えた日が対象です。友だちの回答は追加予想も含め、1人ずつ数えます。','Để nhận thưởng, bạn cần trả lời đủ 5 câu trong mục “Dự đoán hôm nay”. Số câu trả lời được tính riêng cho từng người bạn, kể cả các câu dự đoán thêm.'],
    'inv.hero.sub':['친구가 내 코드를 등록한 날부터 30일 동안 받을 수 있어요. 하루 한도는 친구 한 명당 3P, 전체 10P예요. 매일 한국 시간 자정에 한도가 초기화돼요.','Earn up to 3P per friend and 10P in total each day for 30 days, starting the day your friend uses your code. Daily limits reset at midnight KST.','友だちが招待コードを登録した日から30日間、1日につき友だち1人あたり最大3P、合計で最大10Pもらえます。毎日0時にリセットされます。','Bạn nhận thưởng trong 30 ngày, tính từ ngày người được mời nhập mã. Mỗi ngày, bạn nhận tối đa 3P từ mỗi người và 10P từ tất cả bạn bè. Hạn mức được đặt lại lúc 22 giờ Việt Nam (0 giờ KST).'],
    'inv.empty.b':['친구에게 링크를 보내고 오늘의 예측 5문제를 함께 풀어 보세요.','Share your link and answer today’s 5 questions together.','招待リンクを送って、一緒にデイリー5問に挑戦しましょう。','Chia sẻ liên kết mời và cùng trả lời 5 câu hằng ngày.'],
    'inv.example.daily':['한 친구가 10문제를 풀면 2P를 받아요. 두 친구가 각각 3문제와 2문제를 풀면 둘 다 5문제 미만이라 0P예요.','You earn 2P if one friend answers 10 questions. If one answers 3 and another answers 2, you earn 0P because neither has reached 5.','たとえば、友だち1人が10問答えると2Pもらえます。2人がそれぞれ3問と2問に答えた場合は0Pです。','Ví dụ, nếu một người bạn trả lời 10 câu, bạn nhận 2P. Nếu một người trả lời 3 câu và người kia trả lời 2 câu, bạn chưa được điểm nào.'],
    'inv.st.expired':['기간 종료','Expired','期間終了','Hết hạn'],
    'inv.today':['오늘 받은 초대 보상','Earned today','今日の招待ボーナス','Điểm mời bạn hôm nay'],
    'inv.unlock':['오늘의 예측을 마치면 친구가 앞서 푼 문제도 포함돼요.','Finish your daily picks to count your friends’ earlier picks today.','「今日の予想」全5問に答えると、招待ボーナスを受け取れます。','Hoàn thành “Dự đoán hôm nay” để nhận thưởng.'],
    'inv.ready':['오늘 친구가 나보다 먼저 푼 문제도 포함돼요.','Your friends’ earlier picks today count too.','友だちが今日先に答えた分も対象です。','Những câu bạn bè đã trả lời trước đó trong ngày cũng được tính.'],
    'inv.rule.2':['CT 전환은 준비 중이에요.','Conversion to CT is coming soon.','CTへの交換は準備中です。','Tính năng đổi điểm sang CT sẽ sớm ra mắt.'],
    's.zero':['아직 스테이킹할 CT가 없어요.','You have no CT to stake yet.','ステーキングできるCTがありません。','Bạn chưa có CT để stake.'],
    'w.offline':['출금하려면 인터넷에 연결해 주세요.','Connect to the internet to withdraw.','出金するにはインターネットに接続してください。','Kết nối Internet để rút tiền.'],
    'd.next':['마감까지','Closes in','締切まで','Còn lại'],
    'h.fin.b':['결과는 마감 후에 확인할 수 있어요.','Check back after the round closes.','締切後に結果を確認できます。','Xem kết quả sau khi kết thúc vòng dự đoán.'],
    'dr.i.2':['테스트 지갑의 선택은 마감 후에 공개해요.','Test wallet picks are published after entries close.','締切後にテスト用ウォレットの回答を公開します。','Lựa chọn của các ví thử nghiệm sẽ được công bố sau khi hết giờ dự đoán.'],
    'dr.says':['테스트 지갑 {share} {side}','Test wallets · {share} {side}','テスト用ウォレット {share} {side}','Ví thử nghiệm · {share} {side}'],
    'dr.says.even':['테스트 지갑 50% : 50%','Test wallets · 50% : 50%','テスト用ウォレット 50% : 50%','Ví thử nghiệm · 50% : 50%'],
    'dr.empty.h':['마감 후 테스트 지갑의 선택을 공개해요.','Test wallet picks appear after closing.','締切後にテスト用ウォレットの集計を公開します。','Lựa chọn của các ví thử nghiệm sẽ được công bố khi vòng kết thúc.'],
  };
  Object.assign(copy,{
    'cat.world':['글로벌 이슈','Global issues','国際トピック','Thế giới'],
    'cat.politics':['정치','Politics','政治','Chính trị'],
    'cat.tech':['기술','Technology','テクノロジー','Công nghệ'],
  });
  if(multi)Object.assign(copy,{
    'h.ai.h':['판정 기준과 출처','Rules and sources','判定基準と出典','Cách xác định kết quả và nguồn dữ liệu'],
    'h.ai.2':['문제별로 지정한 출처에서 결과를 확인해요. 발표가 늦어지면 판정도 미뤄져요.','We check the source listed for each question. If the result is delayed, we wait for it.','各問題の出典をもとに判定します。発表が遅れると、判定も遅れます。','Cojam đối chiếu từng câu với nguồn dữ liệu đã nêu. Nếu dữ liệu được công bố muộn, bạn sẽ nhận kết quả muộn hơn.'],
    'h.ai.3':['각 문제의 AI 판정과 서버 계산이 일치하면 적중한 분께 '+hitPoints+'P를 지급해요.','Each correct pick earns '+hitPoints+'P once the AI and server agree on that question.','問題ごとにAIとサーバーの判定が一致すると、正解者に'+hitPoints+'Pを付与します。','Khi kết quả của AI khớp với kết quả tính trên máy chủ, bạn nhận được '+hitPoints+'P cho mỗi câu đoán đúng.'],
  });
  for(const [key,values] of Object.entries(copy)) ['ko','en','ja','vi'].forEach((lang,i)=>i18n.addResource(lang,'t',key,values[i]));
}

export function QaStyles() {
  return <style>{`
    .app>main::before{content:'TEST  ·  Demo balances only. Do not send funds.';display:block;flex:none;background:#d6ff3d;color:#0b1530;font-size:12px;line-height:16px;text-align:center;font-weight:750;padding:4px 8px}
    :lang(vi) .app>main::before{content:'Bản thử nghiệm · Không gửi tiền thật'}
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
    .app .wrow--addr, .app .prow-addr, .app #dep, .app .mcontract, .app .help:has(.mcontract),
    #root a[href^="/qa-disabled"], #root a[href*="kaiascan.io"], #root [data-copy^="0x"], #root a[href^="https://cojam.app"]:not([href^="https://cojam.app/terms/"],[href^="https://cojam.app/privacy/"]){display:none!important}
    .app .acts:has(#dep){grid-template-columns:1fr}
  `}</style>;
}

const phase=()=>Date.now()<OPEN?'early':Date.now()<CLOSE?'open':Date.now()<RESOLVE?'pending':'post';

// Show all five results after close even if the visitor made no picks.
export function QaPlay({children}:{children:ReactNode}) {
  const {hitPoints}=qaRewards();
  const [status,change]=useState(phase);
  const home=useLocation().pathname!=='/done';
  const today=useToday(home && status==='open');
  const info=useQAInfo();
  const client=useQueryClient();
  const {lang}=useLang();
  const tr=inlineText(lang);
  const round=useQuery({queryKey:['qaRound'],queryFn:getRound,enabled:status!=='open',
    refetchInterval:q=>(multi&&status==='pending'||status==='post') && stage!=='held' && (!q.state.data?.every(m=>outcome(m))||stage==='paying')?15000:false,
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
  if(status==='open' && home && info?.dailyOpen===false && !archived){
    const label=tr('데일리 참여를 잠시 쉬고 있어요','Daily picks are paused','デイリー予想の受付を一時停止しています','Tạm dừng nhận dự đoán hằng ngày');
    return <Shell tab="home" cls="qa-close" docTitle={label}><section className="qa-clock">
      <h1>{label}</h1>
      <p>{tr('이미 제출한 예측은 그대로 유지돼요.','Your saved picks still count.','すでに参加した予想はそのまま有効です。','Những dự đoán đã gửi vẫn được giữ nguyên.')}</p>
      <Link className="btn btn-block" to="/results">{tr('결과 내역','Results','結果履歴','Lịch sử kết quả')}</Link>
    </section></Shell>;
  }
  if(status==='open') return <>{children}</>;
  const count=round.data?.filter(q=>outcome(q)).length || 0;
  const title=status==='early'?tr('아직 참여 시간이 아니에요','Not open yet','受付開始前です','Chưa mở dự đoán'):tr('예측을 마감했어요','Round closed','受付を終了しました','Đã đóng dự đoán');
  if(multi)return <Shell tab="home" cls="qa-close" badges={{home:0}} docTitle={title}>
    <section className="qa-clock">
      <strong>COJAM · {new Date(OPEN+9*3600000).toISOString().slice(0,10)} · {clock(CLOSE)} KST</strong>
      <h1>{roundKind==='replay'?tr('지난 판정 다시 확인하기','Review past results','過去データで検証','Đối chiếu dữ liệu cũ'):title}</h1>
      <p>{count===5?
        tr('다섯 문제의 출처와 판정 결과를 확인하세요.','Check the results and sources for all five questions.','全5問の結果と出典を確認できます。','Xem kết quả và nguồn của cả 5 câu.'):
        stage==='held'?tr('결과가 나오지 않은 문제는 검토 중이에요. 이미 받은 포인트는 그대로예요.','Unresolved questions are under review. Previous rewards are unchanged.','未確定の問題は確認中です。付与済みのポイントは変わりません。','Các câu chưa chốt đang được kiểm tra. Điểm đã nhận vẫn được giữ.'):
        tr('적중한 문제마다 '+hitPoints+'P를 받아요. 테스트에선 1시간의 정정 기간을 건너뛰어요.','Each correct pick earns '+hitPoints+'P. Tests fast-forward the one-hour review.','的中ごとに'+hitPoints+'Pを付与します。テストでは1時間の確認期間を早送りします。','Mỗi câu đúng nhận '+hitPoints+'P. Bản thử nghiệm bỏ qua thời hạn khiếu nại 1 giờ.')}</p>
      <strong role="status">{count}/5 · {tr('판정 완료','Resolved','判定完了','Đã có kết quả')}</strong>
      {payout&&<p>{tr('모의 지갑 합계','Total across test wallets','テストウォレット合計','Tổng ví thử nghiệm')} · {payout.points.toLocaleString(lang)}P · {payout.ct.toLocaleString(lang)} {tr('테스트 CT','test CT','テストCT','CT thử nghiệm')}</p>}
    </section>
    {archived&&<a className="btn btn-primary" href={'/?topics=1&lang='+lang}>{tr('오늘의 예측','Today’s picks','今日の予想','Dự đoán hôm nay')}</a>}
    <div className="qa-grid">{round.data?.map(q=>{
      const result=outcome(q);
      const {winner,goals,homeScore,awayScore}=q.detail??{};
      const score=homeScore!=null&&awayScore!=null?homeScore+' – '+awayScore:undefined;
      const actual=goals!=null?goals+tr('골',goals===1?' goal':' goals','得点',' bàn'):
        [winner,score].filter(Boolean).join(' · ')||(q.symbol==='fed'?q.text[lang][result===2?'right':'left']:q.price?.toLocaleString(lang,{maximumFractionDigits:10}));
      return <section key={q.symbol} className="qa-price">
        <h2>{i18n.t('cat.'+q.category)}<b>{result?q.text[lang][result===2?'right':'left']:q.decision==='held'?tr('판정 보류','On hold','保留','Tạm hoãn'):tr('판정 대기','Pending','判定待ち','Chờ kết quả')}</b></h2>
        <h3>{q.text[lang].title}</h3>
        <p>{q.text[lang].rule}</p>
        <p className="qa-result">{result?tr('확인 결과','Verified result','確認結果','Kết quả ghi nhận'):tr('결과 확인 예정','Expected','確認予定','Dự kiến xác minh')} <strong>{result?actual:q.text[lang].settle}</strong></p>
      </section>
    })}</div>
  </Shell>;
  return <Shell tab="home" cls="qa-close" badges={{home:0}} docTitle={title}>
    <section className="qa-clock">
      <strong>OKX · {clock(OPEN)} – {clock(CLOSE)} KST</strong>
      <h1>{title}</h1>
      <p>{tr('OKX 현물 1분봉 종가가 기준가를 넘으면 ‘예’, 같거나 낮으면 ‘아니요’입니다.',
        'The answer is “Yes” if the one-minute OKX spot candle closes above the threshold. An equal or lower close counts as “No”.',
        'OKX現物の1分足終値が基準値を上回れば「はい」、同値以下なら「いいえ」です。','Kết quả là “Có” nếu giá đóng cửa nến 1 phút trên thị trường giao ngay OKX cao hơn giá mốc. Nếu bằng hoặc thấp hơn, kết quả là “Không”.')}</p>
      <strong role="status">{count}/5 · {count===5?tr('판정 완료','Resolved','判定完了','Đã xác định kết quả'):tr(clock(RESOLVE)+'부터 종가 확인 중','Checking from '+clock(RESOLVE)+' KST',clock(RESOLVE)+'から終値を確認中','Kiểm tra giá đóng cửa từ '+clock(RESOLVE)+' KST')}</strong>
      {count===5&&payout&&<p>{tr('테스트 지갑 '+payout.wallets+'개에 지급 완료','Paid to '+payout.wallets+' test wallets','テスト用ウォレット'+payout.wallets+'件に付与済み','Đã trả thưởng cho '+payout.wallets+' ví thử nghiệm')}<br/>{payout.points.toLocaleString(lang)}P · {payout.ct.toLocaleString(lang)} {tr('테스트 CT','test CT','テストCT','CT thử nghiệm')}</p>}
    </section>
    <Link className="btn btn-primary" to="/results">{tr('내 예측 결과','My results','自分の結果','Kết quả của tôi')}</Link>
    {round.isError && <button className="btn" onClick={()=>void round.refetch()}>{tr('가격 다시 불러오기','Reload prices','再読み込み','Tải lại giá')}</button>}
    <div className="qa-grid">{round.data?.map(q=>{
      const price=(v:number)=>v.toLocaleString(lang,{maximumFractionDigits:10})+' USDT';
      const answer=outcome(q);
      const votes=split(q);
      return <section key={q.symbol} className="qa-price">
        <h2>{q.symbol}/USDT <b>{answer?q.text[lang][answer===1?'left':'right']:tr('판정 대기','Pending','判定待ち','Chờ kết quả')}</b></h2>
        <p>{tr('기준가','Threshold','基準値','Giá mốc')}<strong>{price(q.threshold)}</strong></p>
        <p>{tr('종가','Close','終値','Giá đóng cửa')}<strong>{answer?price(q.price!):'—'}</strong></p>
        {status!=='early' && votes.rightShare!==null && <p>{tr('테스트 지갑','Test wallets','テスト用ウォレット','Ví thử nghiệm')} {votes.players}
          <strong>{q.text[lang].right} {votes.rightShare}%</strong></p>}
      </section>;
    })}</div>
    <Link className="btn" to="/data">{tr('테스트 지갑 응답 분포','Test wallet breakdown','テスト用ウォレットの集計','Tỷ lệ lựa chọn của các ví thử nghiệm')}</Link>
  </Shell>;
}

export function QaArchive(){
  const {lang}=useLang();
  const rows=useQuery<{id:string;status:string;closesAt:string}[]>({queryKey:['qaArchive'],queryFn:async()=>{
    const r=await fetch('/topics/history.json',{cache:'no-store'});
    if(!r.ok)return [];
    return (await r.json()).filter((x:{id:string;closesAt:string})=>/^world-\d{4}-\d{2}-\d{2}$/.test(x.id)&&Date.parse(x.closesAt)<=Date.now()).slice(0,7);
  },staleTime:30000});
  const tr=inlineText(lang);
  return rows.data?.length?<section className="qa-archive">
    <h2>{tr('지난 문제와 판정 근거','Past rounds and sources','過去の問題と出典','Các vòng trước và nguồn xác minh')}</h2>
    {rows.data.map(row=><a key={row.id} href={'/?round='+row.id+'&lang='+lang}>{row.id.slice(6)}
      <span>{row.status==='settled'?tr('판정 완료','Settled','判定済み','Đã có kết quả'):row.status==='held'?tr('보류','On hold','保留','Tạm hoãn'):tr('판정 대기','Pending','判定待ち','Chờ kết quả')}</span>
    </a>)}
  </section>:null;
}
