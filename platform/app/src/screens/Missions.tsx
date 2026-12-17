import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { queryClient, useMe, useToday } from '../api';
import { useLang, t } from '../i18n';
import { useHold, useOffline } from '../state/app';
import { toast } from '../state/ui';
import { Shell } from '../ui/kit';
import { loadMissions, claimMission } from '../missions/visit';
import type { Mission } from '../../../shared/src/missions.ts';
import '../missions/missions.css';

export default function Missions() {
  const {lang}=useLang();
  const tr=(ko:string,en:string)=>lang==='ko'?ko:en;
  const me=useMe(), today=useToday(), held=useHold(), offline=useOffline();
  const wallet=me.data?.wallet;
  const queryKey=['missions',wallet,today.data?.dayId,today.data?.completed];
  const query=useQuery({queryKey,queryFn:()=>loadMissions(wallet!),enabled:!!wallet,staleTime:0,refetchInterval:60_000});
  const state=query.data;
  const [period,setPeriod]=useState<'day'|'week'|'streak'>('day');
  const claim=useMutation({
    mutationFn:(task:Mission)=>claimMission(wallet!,task.key),
    onSuccess:(data,task)=>{
      queryClient.setQueryData(queryKey,data);
      toast(tr('미션 보너스 +','Mission bonus +')+task.reward+'P');
    },
    onError:()=>{
      toast(tr('보너스 지급 내역을 다시 확인해 주세요.','Please check your bonus balance and try again.'));
      void query.refetch();
    },
  });
  useEffect(()=>{
    if(!today.data || offline)return;
    const ms=today.data.nextOpenAt-Date.now();
    if(ms<0)return;
    const timer=setTimeout(()=>{void today.refetch();void query.refetch()},ms+1000);
    return ()=>clearTimeout(timer);
  },[today.data?.nextOpenAt,offline]);

  const title=tr('미션','Missions');
  const tabs={day:tr('오늘','Daily'),week:tr('이번 주','Weekly'),streak:tr('연속 참여','Streak')};
  const tasks=state?.tasks.filter(m=>period==='day'?m.kind!=='week' && m.kind!=='streak':m.kind===period)??[];
  const labels=tr('월화수목금토일','MTWTFSS');
  const picked=today.data?.markets.filter(m=>m.choice.chain).length??0;
  function row(m:Mission) {
    const ready=m.progress>=m.goal;
    const heading=m.kind==='briefing'?tr('AI 브리핑 읽기','Read the AI briefing'):
      m.kind==='results'?tr('예측 결과 확인하기','Check your results'):
      m.kind==='streak'?tr(m.goal+'일 연속 참여','Play '+m.goal+' days in a row'):
      m.kind==='week'?tr('이번 주 '+m.goal+'일 참여','Play '+m.goal+' days this week'):
      new Date(Number(m.key.split(':')[1])*86400000).toLocaleDateString(lang,{month:'short',day:'numeric',timeZone:'UTC'})+tr(' 5문제 모두 적중',' · All five correct');
    return <div className="ms-row" key={m.key}>
      <div><h3>{heading}</h3><span>+{m.reward}P</span>
        {m.goal>1 && <small>{m.progress} / {m.goal}{tr('일',' days')}</small>}</div>
      {m.claimed?<b className="ms-paid">{tr('받음','Claimed')} ✓</b>:
       ready?<button className="ms-action" aria-label={heading+' · '+tr('보너스 받기','Claim bonus')} disabled={offline||held||claim.isPending}
         onClick={()=>claim.mutate(m)}>{claim.isPending&&claim.variables?.key===m.key?'…':tr('받기','Claim')}</button>:
       m.goal===1?<a className="ms-action secondary" href={m.kind==='briefing'?'/insights':'/results'} aria-label={heading}>{tr('보기','View')}</a>:
       <b className="ms-meter" aria-hidden="true"><i style={{transform:'scaleX('+m.progress/m.goal+')'}}/></b>}
    </div>;
  }
  const invite = state && !held ? <div className="pin invite-tray">
    <a className="btn" href="/invite?from=missions">{tr('친구 초대하기','Invite friends')}</a>
  </div> : undefined;
  return <Shell pin={invite} tab="missions"  cls="is-missions" docTitle={title} head={<div className="ph-top"><h1>{title}</h1>
    <a href="/rewards" className="rewards-link">{tr('보상 안내','Rewards guide')}</a></div>}>
    {!state ? query.isError || me.isError ?
      <button className="btn" onClick={()=>void (wallet?query.refetch():me.refetch())}>{t('common.retry')}</button>:
      <div className="ms-loading" role="status" aria-label={t('common.loading')}><i className="skel"/><i className="skel"/><i className="skel"/></div>:
    <>
      <section className="ms-check">
        <div className="ms-top"><h2>{state.streak?tr(state.streak+'일 연속 참여',state.streak+'-day streak'):tr('오늘부터 1일 차','Start a streak')}</h2>
          <div><span>{tr('미션 보너스','Mission bonus')}</span><strong key={state.balance}>{state.balance.toLocaleString()}P</strong></div></div>
        <ol aria-label={tr('이번 주 참여 기록','This week’s activity')}>{state.week.map((done,i)=>{
          const current=state.day===i+state.monday;
          return <li key={i} aria-current={current?'date':undefined} className={done?'done':''}>
            <span>{current?tr('오늘','Today'):labels[i]}</span>
            <b aria-label={done?tr('완료','Complete'):tr('미완료','Incomplete')}>{done?'✓':current?'•':''}</b></li>;
        })}</ol>
        <p>{tr('하루 5문제를 다 풀면 참여 기록이 남아요.','Finish all five picks to count a day.')}</p>
        {state.week[state.day-state.monday] ? <b className="ms-finished">{tr('오늘의 예측 완료','Today’s set complete')} ✓</b>:
          !held && <a className="btn btn-primary" href="/">{picked?tr('이어서 예측하기','Continue predicting'):tr('오늘의 예측 시작','Start today’s picks')} · {picked}/5</a>}
      </section>
      <section className="ms-tasks">
        <nav aria-label={tr('미션 기간','Mission period')}>{(Object.keys(tabs) as Array<keyof typeof tabs>).map(key=>
          <button key={key} aria-pressed={period===key} onClick={()=>setPeriod(key)}>{tabs[key]}</button>)}</nav>
        <div key={period} className="ms-list">{tasks.map(row)}</div>
        <p>{period==='day'?tr('매일 오전 9시 갱신 · 5문제 모두 적중 시 +100P','Resets at 09:00 KST · Get all five right for +100P.'):
          period==='week'?tr('매주 월요일 오전 9시까지 보너스를 받아 주세요.','Claim weekly bonuses before Monday at 09:00 KST.'):
          tr('연속 기록이 끊기기 전에 달성한 보너스를 받아 주세요.','Claim milestones before your streak ends.')}</p>
        <p>{tr('미션 보너스는 별도 적립되며 CT로 바꿀 수 없어요.','Mission bonuses are separate and cannot convert to CT.')}</p>
        {held && <p role="status">{tr('계정이 보류되어 보너스를 받을 수 없어요.','Claims are unavailable while your account is on hold.')}</p>}
      </section>
    </>}
  </Shell>;
}
