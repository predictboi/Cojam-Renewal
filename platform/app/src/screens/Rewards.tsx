import { useEffect } from 'react';
import { useConfig, useToday, useResults, useInvite } from '../api';
import { useLang, t } from '../i18n';
import { Shell, Icon } from '../ui/kit';
import { useHold, useOffline } from '../state/app';
import { attendance, dailyCalendar } from '../lib/attendance';

export default function Rewards() {
  const {lang}=useLang();
  const tr=(ko:string,en:string)=>lang==='ko'?ko:en;
  const today=useToday(), results=useResults(), config=useConfig(), invite=useInvite();
  const day=today.data, p=config.data?.params, v=invite.data;
  const offline=useOffline(), held=useHold();
  const title=tr('매일 받는 포인트','Daily rewards');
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
      <h1>{day.completed?tr('오늘도 다 풀었어요','All five complete'):tr('다섯 문제에 도전하세요','Make five predictions')}</h1>
      <p>{tr('하루 최대','Earn up to')} <strong>{potential}P</strong>{tr('를 받을 수 있어요.',' a day.')}</p>
      <div className="earn-line"><b>{tr('오늘의 예측','Today’s picks')}</b><strong>{n}/5</strong></div>
      <progress max="5" value={n} aria-label={title}/>
      <div className="earn-line"><span>{tr('5문제 완료','Complete all five')}</span><b>{day.completed?tr('적립 완료','Credited')+' ':''}+{p.completionPoints}P</b></div>
      <div className="earn-line"><span>{tr('한 문제 맞힐 때마다','Each correct pick')}</span><b>+{p.hitPoints}P</b></div>
      <p>{tr('완료 포인트는 다섯 번째 응답이 저장되면 받아요. 정답 보상은 AI가 출처를 대조하고 검증한 뒤 지급돼요.','Finish all five to earn completion points. Correct picks earn points after AI checks the sources and results are verified.')}</p>
      <a className="btn btn-primary" href={day.completed||!open||held?'/results':'/'}>{day.completed||!open||held?tr('결과 확인하기','View results'):n?tr('이어서 예측하기','Continue predicting'):tr('오늘의 예측 시작','Start today’s picks')}</a>
      <section>
        <h2>{tr('최근 7일 참여 기록','Last seven days')}</h2>
        {results.isError ? <button className="btn" onClick={()=>void results.refetch()}>{t('common.retry')}</button> :
         results.isPending ? <div className="skel" style={{height:64}}/> :
        <ol className="week">{week.map(({id,date,done},i)=><li key={id} className={done?'complete':''} aria-current={i===6?'date':undefined}>
          <span>{i===6?tr('오늘','Today'):date}</span>
          <b aria-label={done?tr('완료','Complete'):done===false?tr('미완료','Incomplete'):tr('기록 없음','No record')}>{done?'✓':done===false?'○':'–'}</b>
        </li>)}</ol>}
        <p>{tr('5문제를 모두 푼 날에 체크가 표시돼요.','A check marks each day you finished all five.')}</p>
        <p>{tr('다음 예측','Next set')} <b>{next} KST</b></p>
        {day.nextOpenAt>Date.now() && <a className="btn" href={'data:text/calendar;charset=utf-8,'+encodeURIComponent(dailyCalendar(day.nextOpenAt,lang==='ko'))} download="Cojam-Daily.ics"><Icon name="clock" size={18}/>{tr('캘린더에 매일 알림 추가','Add a daily calendar reminder')}</a>}
      </section>
      <section>
        <h2>{tr('친구와 함께 예측하기','Predict with friends')}</h2>
        <p>{tr('친구가 초대 코드를 등록하고 처음 5문제를 완료하면 '+p.welcomePoints+'P를 받아요. 나는 친구가 받는 완료·정답 포인트의 '+p.referralBps/100+'%를 추가로 받아요.', 'Friends who use your code get '+p.welcomePoints+'P on their first full set. Earn an extra '+p.referralBps/100+'% of their completion and correct-pick points.')}</p>
        {v && <div className="earn-line"><span>{tr('이번 주 초대 보상','Invite earnings this week')}</span><b>{v.stats.bonusWeek}P</b></div>}
        {!held && <a className="btn" href="/invite?from=rewards">{t('inv.title')}</a>}
      </section>
    </section>
  </Shell>;
}
