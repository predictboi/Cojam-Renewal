import { useRewardReset } from '../missions/useRewardReset';
import { Check, CircleCheck, ListChecks, MessageSquareText, Sparkles, Target, UserPlus, Zap } from 'lucide-react';
import { inlineText } from '../i18n/inline';
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {dailyProgress} from '../missions/dailyProgress';
import { QA_ROUND,qaRewards } from '../api/mock/qaRound';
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
  useRewardReset(today.data?.nextOpenAt);

  const title=tr('미션','Missions','ミッション','Nhiệm vụ');
  const tabs={day:tr('오늘','Daily','今日','Hôm nay'),week:tr('이번 주','Weekly','今週','Tuần này'),streak:tr('연속 참여','Streak','連続参加','Chuỗi ngày')};
  const tasks=state?.tasks.filter(m=>period==='day'?m.kind!=='week' && m.kind!=='streak':m.kind===period)??[];
  const labels=tr('월 화 수 목 금 토 일','M T W T F S S','月 火 水 木 金 土 日','T2 T3 T4 T5 T6 T7 CN').split(' ');
  const {complete,daily,extra}=dailyProgress(state,today.data);
  const picked=QA_ROUND ? daily : today.data?.markets.filter(m=>m.choice.chain).length??0;
  const play=tr('참여','Play','参加','Tham gia');
  const view=tr('보기','View','見る','Xem');
  function missionDetails(m: Mission) {
    switch (m.kind) {
      case 'ten':
        return { Badge: ListChecks, link: '/?mission=extra', go: play,
          heading: tr('추가 예측 5문제 풀기 · 선택','5 extra picks · Optional','追加予想5問（任意）','5 câu dự đoán bổ sung · Tùy chọn') };
      case 'flash':
        return { Badge: Zap, link: '/live', go: play,
          heading: tr('플래시 한 번 참여하기','Play Flash once','フラッシュに1回参加する','Chơi Flash 1 lần') };
      case 'insight':
        return { Badge: MessageSquareText, link: '/?mission=insight', go: tr('쓰기','Write','投稿','Viết'),
          heading: tr('토론에 예측한 이유 쓰기','Share your reasoning in a discussion','予想の理由を投稿する','Chia sẻ lý do bạn chọn đáp án') };
      case 'invite':
        return { Badge: UserPlus, link: '/invite?from=missions', go: tr('초대','Invite','招待','Mời'),
          heading: tr('친구가 내 초대 코드로 가입하면 완료','Get a friend to join with your code','友だちが招待コードで登録すると達成','Mời bạn đăng ký bằng mã của bạn') };
      case 'briefing':
        return { Badge: Sparkles, link: '/insights', go: view,
          heading: tr('AI 브리핑 읽기','Read the AI briefing','AIの分析を読む','Đọc bản tin AI') };
      case 'results':
        return { Badge: CircleCheck, link: '/results', go: view,
          heading: tr('예측 결과 확인하기','Check your results','予想結果を確認する','Xem kết quả dự đoán') };
      case 'streak':
        return { heading: tr(m.goal+'일 연속 참여','Play '+m.goal+' days in a row',m.goal+'日連続で参加する','Tham gia '+m.goal+' ngày liên tiếp') };
      case 'week':
        return { heading: tr('이번 주 '+m.goal+'일 참여','Play '+m.goal+' days this week','今週中に'+m.goal+'日参加する','Tham gia '+m.goal+' ngày trong tuần này') };
      case 'perfect': {
        const date = new Date(Number(m.key.split(':')[1])*86400000).toLocaleDateString(lang,{month:'short',day:'numeric',timeZone:'UTC'});
        return { heading: date+tr(' 5문제 모두 적중',' · All five correct','の5問に全問正解',' · Đoán đúng cả 5 câu') };
      }
    }
  }
  function row(m: Mission) {
    const ready = m.progress >= m.goal;
    const { heading, Badge = Target, link, go } = missionDetails(m);
    return <div className="ms-row"  key={m.key} data-mission={m.kind}>
      {QA_ROUND&&period==='day'&&<i className="ms-symbol" data-claimed={m.claimed} aria-hidden="true">{m.claimed?<Check size={19}/>:<Badge size={19}/>}</i>}
      <div><h3>{heading}</h3><span>+{m.reward}P</span>
        {m.goal>1 && <small>{m.kind==='ten'?extra:m.progress} / {m.kind==='ten'?5:m.goal}{m.kind==='ten'?tr('개',' picks','問',' câu'):tr('일',' days','日',' ngày')}</small>}
        {m.kind==='invite'&&<small>{tr('처음 한 번만','Once','初回のみ','Chỉ một lần')}</small>}</div>
      {m.claimed?<b className="ms-paid">{tr('받음','Claimed','受取済み','Đã nhận')}</b>:
       ready?<button className="ms-action" aria-label={tr('받기','Claim','受け取る','Nhận')+' · '+heading+' +'+m.reward+'P'} disabled={offline||held||claim.isPending}
         onClick={()=>claim.mutate(m)}>{claim.isPending&&claim.variables?.key===m.key?'…':tr('받기','Claim','受け取る','Nhận')}</button>:
       m.kind==='ten'&&!complete?<small className="ms-next">{tr('데일리 완료 후','After daily picks','今日の5問の後','Sau 5 câu hằng ngày')}</small>:
       link?<a className="ms-action secondary"  href={link} aria-label={go+' · '+heading}>{go}</a>:
       <b className="ms-meter" aria-hidden="true"><i style={{transform:'scaleX('+m.progress/m.goal+')'}}/></b>}
    </div>;
  }
  const invite = !QA_ROUND && state && !held ? <div className="pin invite-tray">
    <a className="btn" href="/invite?from=missions">{tr('친구 초대하기','Invite friends','友だちを招待','Mời bạn bè')}</a>
  </div> : undefined;
  return <Shell pin={invite} tab="missions"  cls={QA_ROUND?'is-missions ms-live':'is-missions'} docTitle={title} head={<WalletHeader missions/>}>
    {!state ? query.isError || me.isError ?
      <button className="btn" onClick={()=>void (wallet?query.refetch():me.refetch())}>{t('common.retry')}</button>:
      <div className="ms-loading" role="status" aria-label={t('common.loading')}><i className="skel"/><i className="skel"/><i className="skel"/></div>:
    <>
      <section className="ms-check">
        <div className="ms-top"><h2>{state.streak?tr(state.streak+'일 연속 참여',state.streak+'-day streak',state.streak+'日連続で参加中',state.streak+' ngày liên tiếp'):tr('오늘부터 연속 참여에 도전해 보세요','Start a streak','今日から連続参加を始めましょう','Bắt đầu chuỗi tham gia hôm nay')}</h2>
          <div><span>{tr('미션 보너스','Mission bonus','ミッションボーナス','Thưởng nhiệm vụ')}</span><strong key={state.balance}>{state.balance.toLocaleString(lang)}P</strong></div></div>
        <ol aria-label={tr('이번 주 참여 기록','This week’s activity','今週の参加記録','Hoạt động tuần này')}>{state.week.map((done,i)=>{
          const current=state.day===i+state.monday;
          if(QA_ROUND&&current&&complete)done=true;
          return <li key={i} aria-current={current?'date':undefined} className={done?'done':''}>
            <span>{current?tr('오늘','Today','今日','Hôm nay'):labels[i]}</span>
            <b role="img" aria-label={done?tr('완료','Complete','完了','Hoàn thành'):tr('미완료','Incomplete','未完了','Chưa hoàn thành')}>{done?'✓':current?'•':''}</b></li>;
        })}</ol>
        {!QA_ROUND&&<p>{tr('오늘의 예측 5문제를 모두 풀면 연속 참여 기록이 이어져요.','Answer all 5 daily questions to keep your streak going.','毎日5問に答えると、連続参加日数が増えます。','Trả lời đủ 5 câu mỗi ngày để duy trì chuỗi dự đoán.')}</p>}
        {!QA_ROUND && (state.week[state.day-state.monday] ? <b className="ms-finished">{tr('오늘의 예측 완료','All 5 daily questions answered','今日の5問に回答済み','Đã hoàn thành 5 câu hôm nay')} ✓</b>:
          !held && <a className="btn btn-primary" href="/">{picked?tr('이어서 예측하기','Continue today’s picks','予想を続ける','Dự đoán tiếp'):tr('오늘의 예측 시작','Start today’s picks','今日の予想を始める','Bắt đầu dự đoán')} · {picked}/5</a>)}
      </section>
      <section className="ms-tasks">
        <nav aria-label={tr('미션 기간','Mission period','ミッションの種類','Chọn nhóm nhiệm vụ')}>{(Object.keys(tabs) as Array<keyof typeof tabs>).map(key=>
          <button key={key} aria-pressed={period===key} onClick={()=>setPeriod(key)}>{tabs[key]}</button>)}</nav>
        <div key={period} className="ms-list">
          {QA_ROUND && period==='day' && <div className="ms-row" data-mission="daily" role="status">
            <i className="ms-symbol" data-claimed={complete} aria-hidden="true">{complete?<Check size={19}/>:<Target size={19}/>}</i>
            <div><h3>{tr('오늘의 예측 5문제 풀기','Make 5 daily picks','今日の5問に回答','Trả lời 5 câu dự đoán hằng ngày')}</h3>
              <span>+{qaRewards().completionPoints}P</span>
              <small>{picked} / 5 · {complete ? tr('자동 지급 완료','Credited','付与済み','Đã cộng điểm') : tr('완료 시 자동 지급','Automatic reward','達成時に自動付与','Tự động cộng điểm')}</small>
            </div>
            {complete ? <b className="ms-paid">{tr('완료','Done','完了','Hoàn thành')}</b> :
              !held && <a className="ms-action secondary" href="/">{picked?tr('계속하기','Continue','続ける','Tiếp tục'):play}</a>}
          </div>}
          {tasks.map(row)}
        </div>
        {QA_ROUND && !held && period==='day'&&<a className="ms-ref" href="/invite?from=missions">
          <span>{tr('친구가 5문제를 풀 때마다','For every 5 picks a friend makes','友だちが5問答えるごとに','Mỗi khi một người bạn trả lời đủ 5 câu')}</span>
          <b>+1P</b>
          <small>{tr('나도 오늘의 예측 5문제를 모두 푼 날에만 받아요. 30일 동안 하루 최대 10P예요.','Finish all 5 daily questions to earn up to 10P a day for 30 days.','自分もデイリー5問に答えた日が対象です。30日間、1日最大10Pです。','Bạn cũng phải trả lời đủ 5 câu hằng ngày hôm đó. Tối đa 10P mỗi ngày trong 30 ngày.')}</small>
        </a>}
        <p>{QA_ROUND&&period==='day'?tr('미션은 매일 자정에 바뀌어요. 오늘의 예측 5문제를 모두 맞히면 100P를 받아요.','Missions reset at midnight KST. Get all 5 daily picks right for an extra 100P.','毎日0時更新 · デイリー全5問的中で+100P','Đoán đúng cả 5 câu hôm nay được thêm 100P. Nhiệm vụ mới bắt đầu lúc 0 giờ (giờ Hàn Quốc).'):
          QA_ROUND&&period==='week'?tr('이번 주 보너스는 일요일까지 받아 주세요.','Claim your weekly bonus before 00:00 KST on Monday.','月曜0時までにお受け取りください。','Nhận thưởng trước 0 giờ thứ Hai theo giờ Hàn Quốc.'):
          period==='day'?tr('매일 오전 9시 갱신 · 5문제 모두 적중 시 +100P','Resets at 09:00 KST · Get all five right for +100P.','毎朝9時に更新 · 全5問的中で+100P','Đặt lại lúc 9 giờ KST mỗi ngày · Đúng cả 5 câu được +100P'):
          period==='week'?tr('매주 월요일 오전 9시까지 보너스를 받아 주세요.','Claim weekly bonuses before Monday at 09:00 KST.','週間ボーナスは月曜の午前9時までにお受け取りください。','Nhận thưởng tuần trước 9 giờ KST thứ Hai.'):
          tr('연속 참여 기록이 끊기기 전에 보너스를 받아 주세요.','Claim your bonuses before your streak ends.','連続記録が途切れる前に、達成したボーナスをお受け取りください。','Nhận thưởng cho các mốc đã đạt trước khi chuỗi ngày bị gián đoạn.')}</p>
        <p>{tr('미션 보너스는 따로 쌓여요. CT로 바꿀 수 없어요.','Mission bonuses are tracked separately and can’t be converted to CT.','ミッション報酬は別に貯まります。CTには交換できません。','Thưởng nhiệm vụ được tích riêng và không thể đổi lấy CT.')}</p>
        {held && <p role="status">{tr('계정 이용이 제한돼 있어 보너스를 받을 수 없어요.','Claims are unavailable while your account is on hold.','アカウントが保留中のため、ボーナスを受け取れません。','Bạn không thể nhận thưởng khi tài khoản đang bị tạm giữ.')}</p>}
      </section>
    </>}
  </Shell>;
}
