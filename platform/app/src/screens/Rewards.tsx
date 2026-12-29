import { useRewardReset } from '../missions/useRewardReset';
import {QA_ROUND} from '../api/mock/qaRound';
import { inlineText } from '../i18n/inline';
import { useConfig, useToday, useResults, useInvite } from '../api';
import { useLang, t } from '../i18n';
import { Shell, Icon } from '../ui/kit';
import { useHold } from '../state/app';
import { attendance, dailyCalendar } from '../lib/attendance';

export default function Rewards() {
  const {lang}=useLang();
  const tr=inlineText(lang);
  const today=useToday(), results=useResults(), config=useConfig(), invite=useInvite();
  const day=today.data, p=config.data?.params, v=invite.data;
  const held=useHold();
  const title=tr('매일 받는 포인트','Daily rewards','毎日の報酬','Điểm mỗi ngày');
  const resetAt=useRewardReset(day?.nextOpenAt);
  if (!day || !p || resetAt==null) return <Shell tab="missions" back="/missions" title={title}>
    {today.isError || config.isError ? <button className="btn" data-reload>{t('common.retry')}</button> :
    <div className="earn-load" role="status" aria-label={t('common.loading')}><i className="skel"/><i className="skel"/><i className="skel"/></div>}
  </Shell>;
  const week=attendance(day,results.data?.days??[]);
  const n=day.markets.filter(m=>m.choice.chain).length;
  const open=day.state==='open' && day.nextOpenAt>Date.now();
  const next=new Intl.DateTimeFormat(lang,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Asia/Seoul'}).format(resetAt);
  const potential=p.completionPoints+5*p.hitPoints;
  return <Shell tab="missions" back="/missions" title={title} cls="is-earn">
    <section className="earn">
      <h2>{day.completed?tr('오늘의 예측을 모두 마쳤어요','You’ve answered all 5 questions','今日の5問は完了です','Đã trả lời đủ 5 câu'):tr('오늘의 예측 보상','Rewards for today’s picks','5問に挑戦しましょう','Thử sức với 5 câu')}</h2>
      <p>{tr('오늘의 예측 5문제로 최대','Earn up to','今日の5問で最大','Trả lời 5 câu hôm nay để nhận tối đa')} <strong>{potential}P</strong>{tr('를 받을 수 있어요.',' for today’s five picks.','獲得できます。','.')}</p>
      <div className="earn-line"><b>{tr('오늘의 예측','Today’s picks','今日の予想','Dự đoán hôm nay')}</b><strong>{n}/5</strong></div>
      <progress max="5" value={n} aria-label={title}/>
      <div className="earn-line"><span>{tr('5문제 완료','Complete all five','全5問に回答','Trả lời đủ 5 câu')}</span><b>{day.completed?tr('적립 완료','Credited','獲得済み','Đã cộng')+' ':''}+{p.completionPoints}P</b></div>
      <div className="earn-line"><span>{tr('한 문제 맞힐 때마다','Each correct pick','1問的中するごとに','Mỗi câu đúng')}</span><b>+{p.hitPoints}P</b></div>
      <p>{tr('다섯 번째 답을 저장하면 완료 보상을 받아요. 맞힌 문제는 결과가 확정될 때마다 포인트를 따로 받아요.','You get the completion bonus when your fifth answer is saved. You earn points for each correct pick as its result is confirmed.','5問目の回答が保存されると完了ボーナスが加算されます。的中報酬は問題ごとに結果が確定した後に加算されます。','Bạn nhận thưởng hoàn thành khi câu trả lời thứ 5 được lưu. Điểm cho từng câu đúng được cộng sau khi kết quả câu đó được xác nhận.')}</p>
      <a className="btn btn-primary" href={day.completed||!open||held?'/results':'/'}>{day.completed||!open||held?tr('결과 확인하기','View results','結果を見る','Xem kết quả'):n?tr('이어서 예측하기','Continue today’s picks','予想を続ける','Dự đoán tiếp'):tr('오늘의 예측 시작','Start today’s picks','今日の予想を始める','Bắt đầu dự đoán')}</a>
      <section>
        <h2>{tr('최근 7일 참여 기록','Last seven days','直近7日間の参加記録','Hoạt động 7 ngày qua')}</h2>
        {results.isError ? <button className="btn" onClick={()=>void results.refetch()}>{t('common.retry')}</button> :
         results.isPending ? <div className="skel" style={{height:64}}/> :
        <ol className="week">{week.map(({id,date,done},i)=><li key={id} className={done?'complete':''} aria-current={i===6?'date':undefined}>
          <span>{i===6?tr('오늘','Today','今日','Hôm nay'):date}</span>
          <b aria-label={done?tr('완료','Complete','完了','Hoàn thành'):done===false?tr('미완료','Incomplete','未完了','Chưa hoàn thành'):tr('기록 없음','No record','記録なし','Không có dữ liệu')}>{done?'✓':done===false?'○':'–'}</b>
        </li>)}</ol>}
        <p>{tr('5문제를 모두 푼 날에는 체크 표시가 있어요.','A checkmark means you answered all 5 questions that day.','全5問に回答した日にチェックが付きます。','Dấu tích cho biết ngày bạn đã trả lời đủ 5 câu.')}</p>
        <p>{QA_ROUND?tr('다음 미션 시작','Missions reset','ミッション更新','Nhiệm vụ mới lúc'):tr('다음 예측','Next set','次の予想','Vòng tiếp theo')} <b>{next} KST</b></p>
        {resetAt>Date.now() && <a className="btn" href={'data:text/calendar;charset=utf-8,'+encodeURIComponent(dailyCalendar(resetAt,lang))} download="Cojam-Daily.ics"><Icon name="clock" size={18}/>{tr('캘린더에 매일 알림 추가','Add a daily calendar reminder','毎日のリマインダーをカレンダーに追加','Tạo lời nhắc mỗi ngày')}</a>}
      </section>
      <section>
        <h2>{tr('친구와 함께 예측하기','Predict with friends','友だちと一緒に予想','Dự đoán cùng bạn bè')}</h2>
        {QA_ROUND?<><p>{t('inv.hero.line')} · {t('inv.how.3')}</p><p>{t('inv.hero.sub')}</p><p>{t('inv.how.2',{w:p.welcomePoints})}</p></>:
          <p>{tr('초대 코드를 등록한 친구가 처음으로 5문제를 모두 풀면 친구에게 '+p.welcomePoints+'P를 지급해요. 나는 친구가 받은 완료·적중 포인트의 '+p.referralBps/100+'%를 추가로 받아요.', 'Friends who use your code get '+p.welcomePoints+'P on their first full set. Earn an extra '+p.referralBps/100+'% of their completion and correct-pick points.','招待コードを登録した友だちが初めて全5問に回答すると、友だちに'+p.welcomePoints+'Pが付与されます。あなたは、友だちが獲得した完了・的中ポイントの'+p.referralBps/100+'%を追加で受け取れます。','Người dùng mã mời của bạn sẽ nhận '+p.welcomePoints+'P khi lần đầu trả lời đủ 5 câu. Bạn nhận thêm '+p.referralBps/100+'% số điểm họ kiếm được từ việc hoàn thành và dự đoán đúng.')}</p>}
        {v && <div className="earn-line"><span>{tr('이번 주 초대 보상','Invite bonuses this week','今週の招待報酬','Điểm mời bạn tuần này')}</span><b>{v.stats.bonusWeek}P</b></div>}
        {!held && <a className="btn" href="/invite?from=rewards">{t('inv.title')}</a>}
      </section>
    </section>
  </Shell>;
}
