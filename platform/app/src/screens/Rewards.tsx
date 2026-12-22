import {QA_ROUND} from '../api/mock/qaRound';
import { inlineText } from '../i18n/inline';
import { useEffect } from 'react';
import { useConfig, useToday, useResults, useInvite } from '../api';
import { useLang, t } from '../i18n';
import { Shell, Icon } from '../ui/kit';
import { useHold, useOffline } from '../state/app';
import { attendance, dailyCalendar } from '../lib/attendance';

export default function Rewards() {
  const {lang}=useLang();
  const tr=inlineText(lang);
  const today=useToday(), results=useResults(), config=useConfig(), invite=useInvite();
  const day=today.data, p=config.data?.params, v=invite.data;
  const offline=useOffline(), held=useHold();
  const title=tr('매일 받는 포인트','Daily rewards','毎日の報酬','Thưởng hằng ngày');
  useEffect(()=>{
    if(!day || offline) return;
    const refresh=()=>{void today.refetch();void results.refetch()};
    const ms=day.nextOpenAt-Date.now();
    if(ms<0)return;
    const timer=setTimeout(refresh,ms+1000);
    return ()=>clearTimeout(timer);
  },[day?.nextOpenAt,offline]);
  if (!day || !p) return <Shell tab="missions" back="/missions" title={title}>
    {today.isError || config.isError ? <button className="btn" data-reload>{t('common.retry')}</button> :
    <div className="earn-load" role="status" aria-label={t('common.loading')}><i className="skel"/><i className="skel"/><i className="skel"/></div>}
  </Shell>;
  const week=attendance(day,results.data?.days??[]);
  const n=day.markets.filter(m=>m.choice.chain).length;
  const open=day.state==='open' && day.nextOpenAt>Date.now();
  const next=new Intl.DateTimeFormat(lang,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Asia/Seoul'}).format(day.nextOpenAt);
  const potential=p.completionPoints+5*p.hitPoints;
  return <Shell tab="missions" back="/missions" title={title} cls="is-earn">
    <section className="earn">
      <h2>{day.completed?tr('오늘도 다 풀었어요','All five complete','今日の5問は完了です','Đã trả lời đủ 5 câu'):tr('다섯 문제에 도전하세요','Make five predictions','5問に挑戦しましょう','Thử sức với 5 câu')}</h2>
      <p>{tr('하루 최대','Earn up to','1日最大','Nhận tối đa')} <strong>{potential}P</strong>{tr('를 받을 수 있어요.',' a day.','獲得できます。',' mỗi ngày.')}</p>
      <div className="earn-line"><b>{tr('오늘의 예측','Today’s picks','今日の予想','Dự đoán hôm nay')}</b><strong>{n}/5</strong></div>
      <progress max="5" value={n} aria-label={title}/>
      <div className="earn-line"><span>{tr('5문제 완료','Complete all five','全5問に回答','Trả lời đủ 5 câu')}</span><b>{day.completed?tr('적립 완료','Credited','獲得済み','Đã cộng')+' ':''}+{p.completionPoints}P</b></div>
      <div className="earn-line"><span>{tr('한 문제 맞힐 때마다','Each correct pick','1問的中するごとに','Mỗi câu đúng')}</span><b>+{p.hitPoints}P</b></div>
      <p>{tr('다섯 번째 답변을 저장하면 완료 포인트를 받아요. 적중 포인트는 AI가 출처를 대조해 결과를 검증한 뒤 지급해요.','You earn completion points when your fifth answer is saved. Points for correct predictions are awarded after the AI verifies the results against the sources.','5問目の回答が保存されると完了ポイントを獲得できます。的中ポイントはAIが出典を照合し、結果を確認した後に付与されます。','Bạn nhận điểm hoàn thành khi câu trả lời thứ 5 được lưu. Điểm dự đoán đúng sẽ được cộng sau khi AI đối chiếu các nguồn và xác minh kết quả.')}</p>
      <a className="btn btn-primary" href={day.completed||!open||held?'/results':'/'}>{day.completed||!open||held?tr('결과 확인하기','View results','結果を見る','Xem kết quả'):n?tr('이어서 예측하기','Continue predicting','予想を続ける','Dự đoán tiếp'):tr('오늘의 예측 시작','Start today’s picks','今日の予想を始める','Bắt đầu dự đoán')}</a>
      <section>
        <h2>{tr('최근 7일 참여 기록','Last seven days','直近7日間の参加記録','Hoạt động 7 ngày qua')}</h2>
        {results.isError ? <button className="btn" onClick={()=>void results.refetch()}>{t('common.retry')}</button> :
         results.isPending ? <div className="skel" style={{height:64}}/> :
        <ol className="week">{week.map(({id,date,done},i)=><li key={id} className={done?'complete':''} aria-current={i===6?'date':undefined}>
          <span>{i===6?tr('오늘','Today','今日','Nay'):date}</span>
          <b aria-label={done?tr('완료','Complete','完了','Hoàn thành'):done===false?tr('미완료','Incomplete','未完了','Chưa hoàn thành'):tr('기록 없음','No record','記録なし','Không có dữ liệu')}>{done?'✓':done===false?'○':'–'}</b>
        </li>)}</ol>}
        <p>{tr('5문제를 모두 푼 날에 체크가 표시돼요.','A check marks each day you finished all five.','全5問に回答した日にチェックが付きます。','Dấu tích cho biết ngày bạn đã trả lời đủ 5 câu.')}</p>
        <p>{tr('다음 예측','Next set','次の予想','Vòng tiếp theo')} <b>{next} KST</b></p>
        {day.nextOpenAt>Date.now() && <a className="btn" href={'data:text/calendar;charset=utf-8,'+encodeURIComponent(dailyCalendar(day.nextOpenAt,lang))} download="Cojam-Daily.ics"><Icon name="clock" size={18}/>{tr('캘린더에 매일 알림 추가','Add a daily calendar reminder','毎日のリマインダーをカレンダーに追加','Thêm lời nhắc hằng ngày vào lịch')}</a>}
      </section>
      <section>
        <h2>{tr('친구와 함께 예측하기','Predict with friends','友達と一緒に予想','Dự đoán cùng bạn bè')}</h2>
        <p>{tr('초대 코드를 등록한 친구가 처음으로 5문제를 모두 풀면 친구에게 '+p.welcomePoints+'P를 지급해요. 나는 친구가 받은 완료·적중 포인트의 '+p.referralBps/100+'%를 추가로 받아요.', 'Friends who use your code get '+p.welcomePoints+'P on their first full set. Earn an extra '+p.referralBps/100+'% of their completion and correct-pick points.','招待コードを登録した友達が初めて全5問に回答すると、友達に'+p.welcomePoints+'Pが付与されます。あなたは、友達が獲得した完了・的中ポイントの'+p.referralBps/100+'%を追加で受け取れます。','Người dùng mã mời của bạn sẽ nhận '+p.welcomePoints+'P khi lần đầu trả lời đủ 5 câu. Bạn nhận thêm '+p.referralBps/100+'% số điểm họ kiếm được từ việc hoàn thành và dự đoán đúng.')}</p>
        {QA_ROUND&&<p>{tr('친구가 데일리·추가 예측에 참여하면 한 문제당 1P도 받아요.','You also get 1P for each daily or extra pick your friend makes.','友達のデイリー・追加予想1問ごとにさらに1Pもらえます。','Bạn còn nhận 1P cho mỗi câu dự đoán hằng ngày hoặc bổ sung của bạn bè.')}</p>}
        {v && <div className="earn-line"><span>{tr('이번 주 초대 보상','Invite earnings this week','今週の招待報酬','Thưởng mời bạn tuần này')}</span><b>{v.stats.bonusWeek}P</b></div>}
        {!held && <a className="btn" href="/invite?from=rewards">{t('inv.title')}</a>}
      </section>
    </section>
  </Shell>;
}
