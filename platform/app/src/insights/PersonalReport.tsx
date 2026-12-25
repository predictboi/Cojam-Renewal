import {useState} from 'react';
import {useMutation,useQueryClient} from '@tanstack/react-query';
import {post} from '../api/mock/extraClient';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {usePerformance} from './usePerformance';
import {rate,review,scoreText,type Bundle} from './performance';
import './performance.css';

function Trend({points}:{points:ReturnType<typeof review>['trend']}){
  const tr=inlineText(useLang().lang);
  const [cursor,select]=useState<number>();
  const title=tr('날짜별 적중률','Daily accuracy','日別の的中率','Tỷ lệ đúng theo ngày');
  const idx=cursor??Math.max(0,...points.map((p,i)=>p.count?i:0));
  const point=points[idx];
  const value=point.count?scoreText(point.hits,point.count):tr('확정 결과 없음','No results','確定結果なし','Chưa có kết quả');
  return <section className="in-list in-trend">
    <h2>{title}</h2>
    <div className="in-row"><time>{point.day} · KST</time><b>{value}</b></div>
    <div className="in-bars">
      {points.map((p,i)=><div key={p.day} aria-hidden="true" className={i===idx?'selected':''}>
        {p.count>0&&<i style={{height:rate(p.hits,p.count)}}/>}
      </div>)}
      <input type="range" min={0} max={points.length-1} value={idx} aria-label={title}
        aria-valuetext={point.day+' · '+value} onChange={e=>select(e.target.valueAsNumber)}/>
    </div>
    <div aria-hidden="true" className="in-row in-note">
      {[0,Math.floor(points.length/2),points.length-1].map(i=><span key={i}>{points[i].day.slice(5).replace('-','/')}</span>)}
    </div>
  </section>;
}

function Metric({label,data}:{label:string;data:{hits:number;picks:number}}){
  return <div className="in-row in-stat"><span>{label}</span><b>{scoreText(data.hits,data.picks)}</b></div>;
}

export function PersonalReport(){
  const {lang,t}=useLang();
  const tr=inlineText(lang);
  const {query,key,queryKey}=usePerformance();
  const [days,setDays]=useState<7|30>(30);
  const client=useQueryClient();
  const ai=useMutation({
    mutationFn:async()=>({target:queryKey,data:await post<Bundle>(key,{action:'weeklyCoach',lang})}),
    onSuccess:({target,data})=>client.setQueryData(target,data),
  });
  if(!query.data)return query.isError
    ? <button className="btn btn-block" onClick={()=>void query.refetch()}>{t('common.retry')}</button>
    : <div className="in-load" role="status"><i/><i/><i/></div>;
  const {report,stats,analysis,enabled,minimum}=query.data;
  const {count,hits,run,best,groups,strong,trend,prior,recent}=review(report,days);
  const category=(c:string)=>c==='other'?tr('기타','Other','その他','Khác'):t('cat.'+c);
  const {last,previous}=stats;
  const interval=days===7?7:15;
  const recentLabel=tr('최근 '+interval+'일','Last '+interval+' days','直近'+interval+'日間',interval+' ngày qua');
  const priorLabel=tr('직전 '+interval+'일','Previous '+interval+' days','その前の'+interval+'日間',interval+' ngày trước đó');
  return <>
    <div className="in-nav">{([7,30] as const).map(n=><button key={n} className={'btn btn-block '+(days===n?'btn-primary':'')} aria-pressed={days===n} onClick={()=>setDays(n)}>
      {tr('최근 '+n+'일','Last '+n+' days','直近'+n+'日間',n+' ngày qua')}</button>)}</div>
    <section className="in-hero">
      <div className="in-row"><b>{tr('데일리와 추가 예측','Daily and extra picks','デイリー・追加予想','Dự đoán hằng ngày và câu hỏi thêm')}</b><span>{hits} / {count}</span></div>
      <h2>{tr('적중률','Accuracy','的中率','Tỷ lệ đúng')} {rate(hits,count)}</h2>
      <div className="in-track" aria-hidden><i style={{width:count?rate(hits,count):0}}/></div>
      {count?<p>{tr('현재 연속 적중','Current streak','現在の連続的中','Chuỗi đúng hiện tại')} {run} · {tr('최고 기록','Best','最長','Kỷ lục')} {best}</p>
        :<p>{tr('결과가 확정되면 여기에 표시돼요.','Your stats will appear after results are confirmed.','結果が確定すると表示されます。','Thống kê sẽ hiện khi có kết quả chính thức.')}</p>}
    </section>
    {count>0&&<>
      <Trend key={days+report.today} points={trend}/>
      <div className="in-pair in-comparison">
        <div>{recentLabel}<strong>{scoreText(recent.hits,recent.count)}</strong></div>
        <div>{priorLabel}<strong>{scoreText(prior.hits,prior.count)}</strong></div>
      </div>
    </>}
    {count>0&&<section className="in-list">
      <h2>{tr('분야별 적중률','Accuracy by category','分野別の的中率','Tỷ lệ đúng theo chủ đề')}</h2>
      {strong&&<p>{tr('강점 분야','Top category','得意分野','Thế mạnh')} · <b>{category(strong.category)}</b> {tr('(3문제 이상)','(3+ picks)','（3問以上）','(từ 3 câu)')}</p>}
      {groups.map(g=><div className="in-chart" key={g.category}>
        <div className="in-row"><b>{category(g.category)}</b><span>{g.hits}/{g.count} · <b>{rate(g.hits,g.count)}</b></span></div>
        <div className="in-track" aria-hidden><i style={{width:rate(g.hits,g.count)}}/></div></div>)}
      <p className="in-note">{tr('확정된 예측만 참여 순서대로 집계해요.','Only confirmed picks count, in the order you made them.','確定した予想を参加順に集計します。','Chỉ tính câu đã có kết quả theo thứ tự bạn dự đoán.')}</p>
    </section>}
    <section className="in-list">
      <h2>{tr('지난주 돌아보기','Last week in review','先週の振り返り','Nhìn lại tuần qua')}</h2>
      <p>{stats.week} · {tr('월요일부터 7일간','7 days from Monday','月曜から7日間','7 ngày từ thứ Hai')} (KST)</p>
      <Metric label={tr('지난주','Last week','先週','Tuần trước')} data={last}/>
      <Metric label={tr('그 전 주','Week before','前々週','Hai tuần trước')} data={previous}/>
      {stats.daily&&stats.extra&&<div className="in-pair in-comparison">
        <div>{tr('지난주 데일리','Daily picks','先週のデイリー','Câu hằng ngày')}
          <strong>{scoreText(stats.daily.hits,stats.daily.picks)}</strong></div>
        <div>{tr('지난주 추가 예측','Extra picks','先週の追加予想','Câu hỏi thêm')}
          <strong>{scoreText(stats.extra.hits,stats.extra.picks)}</strong></div>
      </div>}
      <Metric label={tr('지난주 ‘예’ 선택','Yes picks last week','先週の「はい」','Chọn “Có” tuần trước')} data={{picks:last.picks,hits:last.yes}}/>
      {analysis?<><h3>{tr('AI 주간 리포트','Weekly AI report','AI週間レポート','Báo cáo AI hằng tuần')}</h3><p>{analysis.pattern}</p><p>{analysis.practice}</p></>
        :last.picks<minimum?<p>{tr('확정된 예측이 더 쌓이면 습관을 분석할 수 있어요.','More confirmed picks are needed to spot patterns.','結果がもう少しそろうと傾向を分析できます。','Cần thêm kết quả để phân tích thói quen.')}</p>
        :<>
          <p>{last.yes/last.picks>=.75||last.yes/last.picks<=.25
            ?tr('한쪽 답을 자주 골랐어요. 다음엔 반대쪽을 뒷받침하는 근거도 찾아보세요.','You often chose the same side. Next time, look for evidence for the other side too.','片方の回答に偏りました。次は反対の選択肢を支持する根拠も探してみましょう。','Bạn thường nghiêng về một đáp án. Lần sau, hãy thử tìm lý do ủng hộ đáp án còn lại.')
            :tr('다음 예측에는 선택한 이유를 한 줄 남기고 결과가 나오면 비교해 보세요.','Write down one reason for your next pick and revisit it after the result.','次は予想の理由を一言残し、結果が出たら振り返ってみましょう。','Lần tới, hãy ghi lại lý do bạn chọn rồi xem lại khi có kết quả.')}</p>
          {enabled&&<>
            <p className="in-note">{tr('요청하면 최근 두 주의 집계만 Anthropic에 보내고 분석 결과를 저장해요.','On request, we send two weeks of totals to Anthropic and save the report.','希望すると2週間の集計値だけをAnthropicに送り、分析結果を保存します。','Khi bạn yêu cầu, chúng tôi gửi số liệu tổng hợp của hai tuần cho Anthropic và lưu báo cáo.')}</p>
            <button className="btn btn-block btn-primary" disabled={ai.isPending} onClick={()=>ai.mutate()}>{ai.isPending?'…':tr('AI 주간 리포트 받기','Get my AI report','AIレポートを作成','Tạo báo cáo AI')}</button>
            {ai.isError&&<p role="alert">{tr('지금은 생성할 수 없어요. 잠시 후 다시 시도해 주세요.','Please try again later.','しばらくしてからお試しください。','Vui lòng thử lại sau.')}</p>}
          </>}
        </>}
    </section>
    <section className="in-list"><h2>{tr('플래시 종목별 성적 · 30일','Flash by market · 30 days','フラッシュ銘柄別成績・30日間','Flash theo tài sản · 30 ngày')}</h2>
      {report.instruments.map(x=><div key={x.symbol} className="in-stat">
        <div className="in-row">
          <b>{x.symbol==='skhynix'?'SKHX':x.symbol.toUpperCase()}</b>
          <b>{x.net>0?'+':''}{x.net.toLocaleString(lang)}P</b>
        </div>
        <div className="in-row in-note">
          <span>{tr('적중','Correct','的中','Đúng')} {scoreText(x.hits,x.decided)}</span>
          <span>{tr('환불','Refunds','返金','Hoàn điểm')} {x.refunds}</span>
        </div>
      </div>)}
      <p className="in-note">{report.instruments.length
        ?tr('환불은 적중률에서 제외해요. 포인트는 순손익이에요.','Accuracy excludes refunds. Points show net gains or losses.','返金分は的中率に含めません。ポイントは純損益です。','Tỷ lệ đúng không tính lượt hoàn điểm. Điểm thể hiện lãi lỗ ròng.')
        :tr('최근 30일 동안 정산된 플래시 기록이 없어요.','No Flash rounds settled in the last 30 days.','直近30日間に精算済みのフラッシュはありません。','Chưa có lượt Flash nào được quyết toán trong 30 ngày qua.')}</p>
    </section>
  </>;
}
