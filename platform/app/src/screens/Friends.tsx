import { inlineText } from '../i18n/inline';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useMe, useResults, useToday } from '../api';
import { CONFIG } from '../config';
import { QA_ROUND } from '../api/mock/qaRound';
import { account } from '../api/mock/extraClient';
import { useWalletStore } from '../wallet/wallet';
import { useLang } from '../i18n';
import { F } from '../lib/fmt';
import { useHold, useOffline, usePreset } from '../state/app';
import { toast } from '../state/ui';
import { Btn, Shell } from '../ui/kit';
import { challenge, challengeLink, codeFromLink, sampleCode, type Action } from '../friends/challenge';
import '../friends/friends.css';

const clean = (text: string) => text.toUpperCase().replace(/[^A-F0-9]/g, '').slice(0, 10);

export default function Friends() {
  const { lang, t } = useLang();
  const tr = inlineText(lang);
  const [params] = useSearchParams();
  const loc = useLocation();
  const navigate = useNavigate();
  const [code, setCode] = useState(() => codeFromLink(loc.hash,params.get('code')));
  useEffect(()=>{
    if(!loc.hash.startsWith('#challenge=')&&!params.has('code'))return;
    // Keep the invitation only in the editable form. Joining always requires a tap.
    setCode(codeFromLink(loc.hash,params.get('code')));
    const query=new URLSearchParams(params);
    query.delete('code');
    navigate({pathname:loc.pathname,search:query.toString(),hash:''},{replace:true});
  },[loc.hash,loc.pathname,params,navigate]);
  const [leaving, setLeaving] = useState(false);
  const preset = usePreset();
  const offline = useOffline();
  const held = useHold() || preset === 'hold';
  const me = useMe();
  const today = useToday(!QA_ROUND);
  const demo = CONFIG.mockApi && !QA_ROUND;
  const key = useWalletStore(()=>account());
  const results = useResults(demo);
  const wallet = QA_ROUND ? (key==='pending'?'':key) : me.data?.wallet || '';
  const day = QA_ROUND ? Math.floor((Date.now()+9*3600000)/86400000) : today.data?.dayId ?? Math.floor(Date.now()/86400000);
  const week = Math.floor((day+3)/7);
  const client = useQueryClient();
  const queryKey = ['friend-challenge', wallet, week];
  const room = useQuery({
    queryKey, queryFn: () => challenge(wallet, week, results.data),
    enabled: !!wallet && !held && (!demo || !!results.data),
    refetchInterval: 30_000, staleTime: 0,
  });
  const update = useMutation({
    mutationFn: (action: Action) => challenge(wallet, week, results.data, action),
    onMutate: () => client.cancelQueries({ queryKey }),
    onSuccess: (next) => {
      client.setQueryData(queryKey, next);
      setLeaving(false);
      if(next.code)setCode('');
      toast(next.code ? tr('챌린지에 참여했어요.', 'You’re in!','チャレンジに参加しました。','Bạn đã tham gia thử thách!') : tr('챌린지에서 나왔어요.', 'You left the challenge.','チャレンジを退出しました。','Bạn đã rời thử thách.'));
    },
    onError: () => { void room.refetch(); },
  });
  const errors: Record<string, string> = {
    INVITE_UNKNOWN: tr('코드가 맞지 않거나 챌린지가 끝났어요.', 'The code is incorrect or the challenge has ended.','コードが正しくないか、チャレンジが終了しています。','Mã không đúng hoặc thử thách đã kết thúc.'),
    INVITE_LIMIT: tr('이미 12명이 참여하고 있어요.', 'This challenge already has 12 players.','すでに12人が参加しています。','Thử thách đã đủ 12 người.'),
    INVITE_ALREADY_LINKED: tr('이미 참여 중이에요.', 'You’re already in a challenge.','すでにチャレンジに参加しています。','Bạn đã tham gia một thử thách.'),
    RATE_LIMITED_USER: tr('요청이 많아요. 잠시 후 다시 시도해 주세요.', 'Too many requests. Try again later.','リクエストが多すぎます。しばらくしてからもう一度お試しください。','Có quá nhiều yêu cầu. Vui lòng thử lại sau.'),
  };
  const error = update.isError && <p role="alert">{errors[(update.error as { code?: string }).code || ''] ||
    tr('변경하지 못했어요. 다시 시도해 주세요.', 'Couldn’t save the change. Please try again.','変更を保存できませんでした。もう一度お試しください。','Không thể lưu thay đổi. Vui lòng thử lại.')}</p>;
  const busy = offline || update.isPending || !wallet;
  const members = room.data?.members || [];
  const own = members.find(m => m.me);
  const active = room.data?.code;
  const gap = members.length && own ? members[0].points - own.points : 0;
  const title = tr('친구 챌린지', 'Friend challenge','友だちチャレンジ','Thi đấu cùng bạn bè');
  const canShare = typeof navigator.share === 'function';
  const link = active && !demo ? challengeLink(CONFIG.appUrl,active,QA_ROUND?(key==='demo'?'demo':'privy'):'app') : '';
  const [manualLink,showLink] = useState('');
  async function copy(text:string, isLink=false) {
    try {
      await navigator.clipboard.writeText(text);
      showLink('');
      toast(isLink?tr('챌린지 링크를 복사했어요.','Challenge link copied.','参加リンクをコピーしました。','Đã sao chép liên kết thử thách.'):
        tr('코드를 복사했어요.', 'Code copied.','コードをコピーしました。','Đã sao chép mã.'));
    } catch {
      if (isLink) showLink(text);
      toast(tr('길게 눌러 복사해 주세요.', 'Press and hold to copy.','長押ししてコピーしてください。','Nhấn giữ để sao chép.'));
    }
  }
  async function share(){
    if(!link)return;
    if(canShare){
      try {
        await navigator.share({title,url:link,text:tr('이번 주에는 누가 더 많이 맞힐까요?', 'Who can get more picks right this week?', '今週はどちらが多く当てられるかな？', 'Tuần này ai sẽ đoán đúng nhiều hơn?')});
        return;
      } catch(e){if((e as Error).name==='AbortError')return}
    }
    await copy(link,true);
  }
  const failed = (!QA_ROUND && me.isError) || (room.isError && !room.data) || (demo && results.isError) || preset === 'error';
  return <Shell cls="is-friends" back={params.get('from') === 'missions' ? '/missions' : '/ranking'} title={t('battle.title')}>
    {held ? <section className="fc-stack"><p>{t('hold.invite')}</p>
      <Btn disabled={busy} onClick={() => update.mutate({ action: 'leave' })}>{tr('챌린지 나가기', 'Leave challenge','参加を取り消す','Rút khỏi thử thách')}</Btn>{error}</section>
    : failed || (offline && !room.data) ? <section className="fc-stack">
      <p>{tr('순위를 불러오지 못했어요.', 'Couldn’t load the standings.','順位を読み込めませんでした。','Không thể tải bảng xếp hạng.')}</p>
      <Btn disabled={offline} onClick={() => { void me.refetch(); if (demo) void results.refetch(); if (wallet) void room.refetch(); }}>{t('common.retry')}</Btn>
    </section>
    : !room.data || preset === 'loading' ? <section key="room-loading" className="fc-stack" role="status" aria-busy="true">
      <span className="sr-only">{t('common.loading')}</span><div className="skel" style={{height:160}}/><div className="skel" style={{height:48}}/>
    </section> : <>
      <section className="fc-intro">
        <div className="fc-stack">
          <h2>{!active ? tr('이번 주에는 누가 더 많이 맞힐까요?', 'Who’s ahead this week?','今週は誰が一番当てられる？','Tuần này ai sẽ đoán đúng nhiều hơn?') :
            members.length < 2 ? tr('친구를 기다리고 있어요', 'Waiting for friends','友だちの参加を待っています','Đang chờ bạn bè') :
            gap ? tr('1위까지 ' + F.pts(gap), F.pts(gap) + ' behind first','1位まであと'+F.pts(gap),'Còn '+F.pts(gap)+' để bắt kịp hạng nhất') : tr('지금 1위예요!', 'You’re in first place!','現在1位です！','Bạn đang dẫn đầu!')}</h2>
          <p>{QA_ROUND ? tr('월요일 0시(한국 시간)부터 시작해요. 이번 주 데일리 5문제 완료 보너스와 적중 포인트만 합산해요.','Starts Monday at midnight KST. Only daily set bonuses and correct daily picks count.','毎週月曜の午前0時にスタート。今週のデイリー5問の完了ボーナスと的中ポイントを集計します。','Bắt đầu lúc 0 giờ thứ Hai (giờ Hàn Quốc). Chỉ tính điểm hoàn thành bộ 5 câu hằng ngày và điểm trả lời đúng của bộ câu hỏi đó.') : tr('매주 월요일 오전 9시(한국 시간)에 새로 시작해요.', 'A new challenge starts every Monday at 00:00 UTC.','毎週月曜の午前9時にリセットされます。','Bắt đầu lại lúc 0 giờ UTC thứ Hai hằng tuần.')}</p>
        </div>
        <svg aria-hidden="true" width="88" height="88" viewBox="0 0 88 88" stroke="currentColor" strokeWidth="3" strokeLinejoin="round">
          <path d="M13 12h62v10q0 22-31 22T13 22z" fill="white"/>
          <path d="M24 6h40v19q0 19-16 23v13l12 5v7H28v-7l12-5V48Q24 44 24 25z" fill="var(--lime)"/>
          <path d="m44 14 3 7 8 1-6 6 2 8-7-4-7 4 2-8-6-6 8-1z" fill="var(--ink)" strokeWidth="1"/>
          <rect x="21" y="70" width="46" height="11" rx="4" fill="var(--accent)"/>
        </svg>
      </section>
      {!active ? <>
        <section className="fc-stack">
          <p>{tr('최대 12명이 이번 주에 모은 포인트로 겨뤄요. 다른 참가자에게는 이름 없이 이번 주 포인트, 맞힌 문제 수, 5문제를 모두 푼 날의 수만 보여요.',
            'Up to 12 players compete to earn the most points this week. Other players see only your weekly points, correct picks and the number of days you answered all 5 questions. Your name stays private.','最大12人で今週のポイントを競います。参加すると、今週のポイント、的中数、完了日数だけが他の参加者に匿名で公開されます。','Tối đa 12 người thi đấu theo điểm tuần. Khi tham gia, bạn chỉ chia sẻ ẩn danh số điểm, số câu đúng và số ngày hoàn thành trong tuần với nhóm.')}</p>
          <Btn block kind={code.length===10?undefined:'primary'} disabled={busy} onClick={() => update.mutate({ action: 'create' })}>{tr('챌린지 만들기', 'Create challenge','チャレンジを作成','Tạo thử thách')}</Btn>
        </section>
        <form className="fc-stack" onSubmit={e => { e.preventDefault(); if (!busy && code.length === 10) update.mutate({ action: 'join', code }); }}>
          <label htmlFor="fc-code">{tr('친구에게 받은 챌린지 코드', 'Challenge code from a friend','友だちから受け取った参加コード','Mã thử thách từ bạn bè')}</label>
          <div className="fc-pair">
            <input id="fc-code" type="text" autoComplete="off" spellCheck={false} placeholder={tr('코드 10자리', '10 characters','10文字のコード','Mã 10 ký tự')} value={code}
              onChange={e => { setCode(clean(e.target.value)); if (update.isError) update.reset(); }} />
            <button type="submit" className={code.length===10?"btn btn-primary":"btn"} disabled={busy || code.length !== 10}>{tr('참여하기', 'Join','参加する','Tham gia')}</button>
          </div>
          {error}
          {demo && <button type="button" className="fc-text" onClick={() => { update.reset(); setCode(sampleCode); }}>{tr('체험용 코드 채우기', 'Use demo code','体験用コードを入力','Điền mã dùng thử')}</button>}
        </form>
      </> : <>
        <section className="fc-stack">
          <h2>{tr('이번 주 순위', 'This week’s standings','今週の順位','Xếp hạng tuần này')}</h2>
          {demo && <p>{tr('이 브라우저에서만 이용할 수 있는 체험용 챌린지예요.', 'Demo challenge, available in this browser only.','このブラウザ限定の体験用チャレンジです。','Thử thách dùng thử chỉ có trên trình duyệt này.')}</p>}
          <ol className="fc-board">
            {members.map(m => <li key={m.slot} className={m.me ? 'fc-own' : undefined}>
              <b>{members.findIndex(other => other.points === m.points) + 1}</b>
              <div><strong>{m.me ? tr('나', 'Me','自分','Tôi') : tr('친구', 'Friend','友だち','Bạn bè')} #{m.slot}</strong>
                <small>{tr('적중 ' + m.hits + '개 · ' + m.days + '일 완료', m.hits + (m.hits === 1 ? ' hit · ' : ' hits · ') + m.days + (m.days === 1 ? ' day' : ' days'),m.hits+'問的中 · '+m.days+'日完了','Đúng '+m.hits+' câu · Hoàn thành '+m.days+' ngày')}</small>
              </div><b>{F.pts(m.points)}</b>
            </li>)}
          </ol>
        </section>
        <section className="fc-stack">
          <h2>{tr('챌린지 코드', 'Challenge code','参加コード','Mã thử thách')}</h2>
          <div className="fc-pair">
            <code translate="no">{active}</code>
            <Btn disabled={busy} icon="copy" onClick={()=>void copy(active)}>{tr('복사','Copy','コピー','Sao chép')}</Btn>
          </div>
          {link&&<>
            <Btn block kind="primary" icon={canShare?'share':'copy'} disabled={busy} onClick={()=>void share()}>
              {canShare?tr('챌린지 링크 공유','Share challenge link','参加リンクをシェア','Chia sẻ liên kết thử thách'):
                tr('챌린지 링크 복사','Copy challenge link','参加リンクをコピー','Sao chép liên kết thử thách')}
            </Btn>
            {manualLink===link&&<code className="fc-url" translate="no" tabIndex={0}>{link}</code>}
            <p>{tr('링크나 코드를 받은 사람은 누구나 참여할 수 있어요.','Anyone with the link or code can join.','リンクまたはコードを知っていれば誰でも参加できます。','Ai có liên kết hoặc mã đều có thể tham gia.')}</p>
          </>}
          {code.length===10&&code!==active&&<p role="status">{tr('다른 챌린지에 참여하려면 먼저 지금 챌린지에서 나가세요.','Leave your current challenge before joining another one.','別のチャレンジに参加するには、先に今のチャレンジから退出してください。','Hãy rời thử thách hiện tại trước khi tham gia thử thách khác.')}</p>}
          {leaving ? <>
            <p>{tr('나가면 내 순위가 사라져요. 포인트는 그대로 유지돼요.', 'Leaving removes you from the standings. You keep your points.','退出すると順位表から外れますが、ポイントは残ります。','Khi rời thử thách, bạn sẽ không còn trên bảng xếp hạng nhưng vẫn giữ điểm.')}</p>
            <div className="fc-pair">
              <Btn block disabled={busy} onClick={() => setLeaving(false)}>{tr('취소', 'Cancel','キャンセル','Hủy')}</Btn>
              <Btn block disabled={busy} kind="danger" onClick={() => update.mutate({ action: 'leave' })}>{tr('나가기', 'Leave','退出する','Rời khỏi')}</Btn>
            </div>
          </> : <button type="button" className="fc-text" disabled={busy} onClick={() => setLeaving(true)}>{tr('챌린지 나가기', 'Leave challenge','チャレンジを退出','Rời thử thách')}</button>}
          {error}
        </section>
      </>}
      <aside className="fc-stack fc-rule">
        <p>{tr('처음 가입하는 친구에게는 초대 링크를 보내 주세요. 챌린지 코드는 순위를 겨룰 때만 써요.', 'Send new players an invite link. It’s separate from the challenge code.','初めて登録する友だちには招待リンクを送ってください。チャレンジコードは順位を競うときに使います。','Gửi liên kết mời cho bạn bè chưa đăng ký. Mã thử thách chỉ dùng để thi xếp hạng.')}</p>
        <Btn block to="/invite?from=friends">{tr('친구 초대하고 포인트 받기', 'Invite friends and earn points','友だちを招待してポイントを獲得','Mời bạn bè nhận điểm')}</Btn>
      </aside>
    </>}
  </Shell>;
}
