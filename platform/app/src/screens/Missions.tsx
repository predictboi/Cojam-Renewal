import { Check, CircleCheck, ListChecks, MessageSquareText, Sparkles, Target, UserPlus, Zap } from 'lucide-react';
import { inlineText } from '../i18n/inline';
import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { QA_ROUND } from '../api/mock/qaRound';
import { queryClient, useMe, useToday } from '../api';
import { useLang, t } from '../i18n';
import { useHold, useOffline } from '../state/app';
import { toast } from '../state/ui';
import { WalletHeader } from './WalletHeader';
import { Shell } from '../ui/kit';
import { loadMissions, claimMission } from '../missions/visit';
import type { Mission } from '../../../shared/src/missions.ts';
import '../missions/missions.css';

export default function Missions() {
  const {lang}=useLang();
  const tr=inlineText(lang);
  const me=useMe(), today=useToday(), held=useHold(), offline=useOffline();
  const wallet=me.data?.wallet;
  const queryKey=['missions',wallet,today.data?.dayId,today.data?.completed];
  const query=useQuery({queryKey,queryFn:()=>loadMissions(wallet!),enabled:!!wallet,staleTime:0,refetchInterval:QA_ROUND?15_000:60_000});
  const state=query.data;
  const [period,setPeriod]=useState<'day'|'week'|'streak'>('day');
  const claim=useMutation({
    mutationFn:(task:Mission)=>claimMission(wallet!,task.key),
    onSuccess:(data,task)=>{
      queryClient.setQueryData(queryKey,data);
      toast(tr('미션 보너스 +','Mission bonus +','ミッションボーナス +','Thưởng nhiệm vụ +')+task.reward+'P');
    },
    onError:()=>{
      toast(tr('보너스 지급 내역을 확인한 뒤 다시 시도해 주세요.','Check your bonus history and try again.','ボーナスの獲得履歴を確認してから、もう一度お試しください。','Vui lòng kiểm tra lịch sử nhận thưởng rồi thử lại.'));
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

  const title=tr('미션','Missions','ミッション','Nhiệm vụ');
  const tabs={day:tr('오늘','Daily','今日','Hôm nay'),week:tr('이번 주','Weekly','今週','Tuần này'),streak:tr('연속 참여','Streak','連続参加','Chuỗi ngày')};
  const tasks=state?.tasks.filter(m=>period==='day'?m.kind!=='week' && m.kind!=='streak':m.kind===period)??[];
  const labels=tr('월 화 수 목 금 토 일','M T W T F S S','月 火 水 木 金 土 日','T2 T3 T4 T5 T6 T7 CN').split(' ');
  const picked=today.data?.markets.filter(m=>m.choice.chain).length??0;
  function row(m:Mission) {
    const ready=m.progress>=m.goal;
    const heading=m.kind==='ten'?tr('데일리 5개 + 추가 예측 5개','5 daily picks + 5 extra picks','デイリー5問＋追加予想5問','5 câu hằng ngày + 5 câu bổ sung'):
      m.kind==='flash'?tr('플래시 마켓 1회 참여','Play Flash once','フラッシュに1回参加','Tham gia Flash 1 lần'):
      m.kind==='insight'?tr('토론에 내 인사이트 남기기','Post an insight in a discussion','予想の理由を投稿する','Chia sẻ nhận định trong thảo luận'):
      m.kind==='invite'?tr('내 코드로 친구 가입','A friend joins with your code','友達が招待コードで登録','Bạn bè đăng ký bằng mã mời'):
      m.kind==='briefing'?tr('AI 브리핑 읽기','Read the AI briefing','AIの分析を読む','Đọc bản tin AI'):
      m.kind==='results'?tr('예측 결과 확인하기','Check your results','予想結果を確認する','Xem kết quả dự đoán'):
      m.kind==='streak'?tr(m.goal+'일 연속 참여','Play '+m.goal+' days in a row',m.goal+'日連続で参加する','Tham gia '+m.goal+' ngày liên tiếp'):
      m.kind==='week'?tr('이번 주 '+m.goal+'일 참여','Play '+m.goal+' days this week','今週は'+m.goal+'日参加する','Tham gia '+m.goal+' ngày trong tuần này'):
      new Date(Number(m.key.split(':')[1])*86400000).toLocaleDateString(lang,{month:'short',day:'numeric',timeZone:'UTC'})+tr(' 5문제 모두 적중',' · All five correct',' · 全5問的中',' · Đúng cả 5 câu');
    const link=m.kind==='flash'?'/live':m.kind==='invite'?'/invite?from=missions':
      m.kind==='ten'?'/?mission=extra':m.kind==='insight'?'/?mission=insight':m.kind==='briefing'?'/insights':'/results';
    const go=m.kind==='invite'?tr('초대','Invite','招待','Mời'):
      m.kind==='insight'?tr('쓰기','Write','投稿','Viết'):
      m.kind==='ten'||m.kind==='flash'?tr('참여','Play','参加','Tham gia'):tr('보기','View','見る','Xem');
    const Badge=m.kind==='flash'?Zap:m.kind==='ten'?ListChecks:m.kind==='insight'?MessageSquareText:
      m.kind==='invite'?UserPlus:m.kind==='briefing'?Sparkles:m.kind==='results'?CircleCheck:Target;
    return <div className="ms-row"  key={m.key} data-mission={m.kind}>
      {QA_ROUND&&period==='day'&&<i className="ms-symbol" data-claimed={m.claimed} aria-hidden="true">{m.claimed?<Check size={19}/>:<Badge size={19}/>}</i>}
      <div><h3>{heading}</h3><span>+{m.reward}P</span>
        {m.goal>1 && <small>{m.progress} / {m.goal}{m.kind==='ten'?tr('개',' picks','問',' câu'):tr('일',' days','日',' ngày')}</small>}
        {m.kind==='invite'&&<small>{tr('최초 1회','Once','初回のみ','Một lần')}</small>}</div>
      {m.claimed?<b className="ms-paid">{tr('받음','Claimed','獲得済み','Đã nhận')} ✓</b>:
       ready?<button className="ms-action" aria-label={heading+' · '+tr('보너스 받기','Claim bonus','ボーナスを受け取る','Nhận điểm thưởng')} disabled={offline||held||claim.isPending}
         onClick={()=>claim.mutate(m)}>{claim.isPending&&claim.variables?.key===m.key?'…':tr('받기','Claim','受け取る','Nhận')}</button>:
       m.goal===1||m.kind==='ten'?<a className="ms-action secondary" href={link} aria-label={heading}>{go}</a>:
       <b className="ms-meter" aria-hidden="true"><i style={{transform:'scaleX('+m.progress/m.goal+')'}}/></b>}
    </div>;
  }
  const invite = !QA_ROUND && state && !held ? <div className="pin invite-tray">
    <a className="btn" href="/invite?from=missions">{tr('친구 초대하기','Invite friends','友達を招待','Mời bạn bè')}</a>
  </div> : undefined;
  return <Shell pin={invite} tab="missions"  cls={QA_ROUND?'is-missions ms-live':'is-missions'} docTitle={title} head={<WalletHeader missions/>}>
    {!state ? query.isError || me.isError ?
      <button className="btn" onClick={()=>void (wallet?query.refetch():me.refetch())}>{t('common.retry')}</button>:
      <div className="ms-loading" role="status" aria-label={t('common.loading')}><i className="skel"/><i className="skel"/><i className="skel"/></div>:
    <>
      <section className="ms-check">
        <div className="ms-top"><h2>{state.streak?tr(state.streak+'일 연속 참여',state.streak+'-day streak',state.streak+'日連続で参加中',state.streak+' ngày liên tiếp'):tr('오늘부터 연속 참여','Start a streak','今日から連続参加','Bắt đầu chuỗi ngày')}</h2>
          <div><span>{tr('미션 보너스','Mission bonus','ミッションボーナス','Thưởng nhiệm vụ')}</span><strong key={state.balance}>{state.balance.toLocaleString(lang)}P</strong></div></div>
        <ol aria-label={tr('이번 주 참여 기록','This week’s activity','今週の参加記録','Hoạt động tuần này')}>{state.week.map((done,i)=>{
          const current=state.day===i+state.monday;
          return <li key={i} aria-current={current?'date':undefined} className={done?'done':''}>
            <span>{current?tr('오늘','Today','今日','Nay'):labels[i]}</span>
            <b aria-label={done?tr('완료','Complete','完了','Hoàn thành'):tr('미완료','Incomplete','未完了','Chưa hoàn thành')}>{done?'✓':current?'•':''}</b></li>;
        })}</ol>
        {(!QA_ROUND||!state.week[state.day-state.monday])&&<p>{tr('하루 5문제를 모두 풀면 참여한 날로 기록돼요.','Complete all five predictions for the day to count.','5問すべてに回答すると、参加日として記録されます。','Mỗi ngày trả lời đủ 5 câu được tính là một ngày tham gia.')}</p>}
        {state.week[state.day-state.monday] ? <b className="ms-finished">{tr('오늘의 예측 완료','Today’s set complete','今日の予想は完了です','Đã hoàn thành 5 câu hôm nay')} ✓</b>:
          !held && <a className="btn btn-primary" href="/">{picked?tr('이어서 예측하기','Continue predicting','予想を続ける','Dự đoán tiếp'):tr('오늘의 예측 시작','Start today’s picks','今日の予想を始める','Bắt đầu dự đoán')} · {picked}/5</a>}
      </section>
      <section className="ms-tasks">
        <nav aria-label={tr('미션 기간','Mission period','ミッション期間','Thời gian nhiệm vụ')}>{(Object.keys(tabs) as Array<keyof typeof tabs>).map(key=>
          <button key={key} aria-pressed={period===key} onClick={()=>setPeriod(key)}>{tabs[key]}</button>)}</nav>
        <div key={period} className="ms-list">{tasks.map(row)}</div>
        {QA_ROUND && !held && period==='day'&&<a className="ms-ref" href="/invite?from=missions">
          <span>{tr('친구가 5문제를 풀 때마다','Every 5 picks by a friend','友達が5問答えるごとに','Mỗi 5 câu một người bạn trả lời')}</span>
          <b>+1P <span aria-hidden="true">›</span></b>
          <small>{tr('내 데일리 완료 시 · 30일간 하루 최대 10P','Finish your daily five · Up to 10P/day for 30 days','自分のデイリー完了で30日間、1日最大10P','Hoàn thành 5 câu mỗi ngày · Tối đa 10P/ngày trong 30 ngày')}</small>
        </a>}
        <p>{QA_ROUND&&period==='day'?tr('매일 자정 갱신 · 데일리 5개 모두 적중 시 +100P','Resets at midnight KST · +100P for five correct daily picks','毎日0時更新 · デイリー全5問的中で+100P','Đặt lại lúc 0 giờ KST · Đúng cả 5 câu được +100P'):
          QA_ROUND&&period==='week'?tr('월요일 0시 전에 주간 보너스를 받아 주세요.','Claim before Monday at 00:00 KST.','月曜0時までにお受け取りください。','Nhận thưởng trước 0 giờ thứ Hai theo giờ Hàn Quốc.'):
          period==='day'?tr('매일 오전 9시 갱신 · 5문제 모두 적중 시 +100P','Resets at 09:00 KST · Get all five right for +100P.','毎朝9時に更新 · 全5問的中で+100P','Đặt lại lúc 9 giờ KST mỗi ngày · Đúng cả 5 câu được +100P'):
          period==='week'?tr('매주 월요일 오전 9시까지 보너스를 받아 주세요.','Claim weekly bonuses before Monday at 09:00 KST.','週間ボーナスは月曜の午前9時までにお受け取りください。','Nhận thưởng tuần trước 9 giờ KST thứ Hai.'):
          tr('연속 기록이 끊기기 전에 달성한 보너스를 받아 주세요.','Claim milestones before your streak ends.','連続記録が途切れる前に、達成したボーナスをお受け取りください。','Nhận thưởng cho các mốc đã đạt trước khi chuỗi ngày bị gián đoạn.')}</p>
        <p>{tr('미션 보너스는 별도 적립되며 CT로 바꿀 수 없어요.','Mission bonuses are tracked separately and can’t be converted to CT.','ミッションボーナスは別に貯まり、CTには交換できません。','Điểm thưởng nhiệm vụ được tính riêng và không thể đổi sang CT.')}</p>
        {held && <p role="status">{tr('계정이 보류되어 보너스를 받을 수 없어요.','Claims are unavailable while your account is on hold.','アカウントが保留中のため、ボーナスを受け取れません。','Bạn không thể nhận thưởng khi tài khoản đang bị tạm giữ.')}</p>}
      </section>
    </>}
  </Shell>;
}
