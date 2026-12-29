import { inlineText } from '../i18n/inline';
import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { qrSvg } from '../lib/qr';
import { useConfig, useInvite } from '../api';
import { t, useLang } from '../i18n';
import '../friends/friends.css';
import { esc, F } from '../lib/fmt';
import { btn, code, empty, hold, icon, note, qbtn, skel, tag } from '../ui/h';
import { Btn, Html, Shell } from '../ui/kit';
import { useHold, useOffline, usePreset } from '../state/app';
import { live, toast } from '../state/ui';
import { DESIGN } from '../api/mock';
import { QA_ROUND } from '../api/mock/qaRound';
import { CONFIG } from '../config';

export default function Invite() {
  const st = usePreset();
  const [sp] = useSearchParams();
  const q = useInvite();
  const offline = useOffline();
  const held = useHold() || st === 'hold';
  const loading = st === 'loading' || q.isPending;
  const V = q.data;
  const { lang } = useLang();
  const tr = inlineText(lang);
  const active = V ? Math.min(V.stats.joined ?? 0, V.stats.firstDay ?? 0) : 0;
  const target = [5, 10, 30].find(n => n > active) ?? 30;
  const rate = V ? V.referralBps / 100 : DESIGN.invite.rate, welcome = V?.welcomePoints ?? DESIGN.invite.welcome;
  const back = ({missions:'/missions',friends:'/friends',wallet:'/wallet',rewards:'/rewards',done:'/done'} as Record<string,string>)[sp.get('from')||''] || '/profile';
  const p=useConfig().data?.params;
  const day=(p?.completionPoints??100)+5*(p?.hitPoints??50), cut=Math.floor((p?.completionPoints??100)*rate/100)+5*Math.floor((p?.hitPoints??50)*rate/100);
  useEffect(() => { if (st === 'shared') toast(t('inv.shared')); }, [st]);

  const highlight=QA_ROUND?'1P':rate+'%';
  const offer=esc(t('inv.hero.line',{r:rate})).replace(highlight,'<strong>'+highlight+'</strong>');
  const summary=QA_ROUND
    ? '<div class="inv-progress"><b>'+t('inv.today')+'</b><strong>'+F.pts(V?.today?.points??0)+' / 10P</strong>'+
      '<small>'+t(V?.today?.unlocked?'inv.ready':'inv.unlock')+'</small></div>'
    : '<p class="example-caption">'+t('earn.example')+'</p><div class="inv-ex" role="img" aria-label="' + esc(t('inv.ex.sr', { a: day, b: cut })) + '"><div><span>' + t('inv.ex.friend') + '</span><b>+' + F.pts(day) + '</b></div>' + icon('right', 18) + '<div><span>' + t('inv.ex.you') + '</span><b>+' + F.pts(cut) + '</b></div></div>';
  const hero = '<section class="sec inv-hero"><div class="inv-offer"><p class="inv-line">'+offer+'</p>'+qbtn('invite',t('inv.title'))+'</div>'+summary+'</section>';
  const rules = '<section class="sec inv-rules">'+(QA_ROUND?
    '<h2>'+tr('보상 조건','Reward rules','特典の条件','Điều kiện nhận thưởng')+'</h2>'+
    '<p class="fact">'+t('inv.how.3')+'</p><p class="fact">'+t('inv.hero.sub')+'</p>':'')+
    '<p class="fact" id="inv-gets"><span>' + t('inv.friend', { w: '<b>' + welcome + '</b>' }).replace(/\+<b>(\d+)<\/b>P/, '<b>+$1P</b>') + '</span></p></section>';
  const M = CONFIG.mockApi && !QA_ROUND; // the design's sample code shows only in mock mode while the read is loading
  const c = V?.code || (M ? DESIGN.invite.code : ''), link = V?.link || (M ? DESIGN.invite.link : '');
  const qr=/^https:\/\/[!-~]+$/.test(link) ? qrSvg(link) : '';
  const codeSec = loading || !c || !link ? (loading?'<section class="sec" aria-busy="true">'+skel('100%','144px')+'</section>':held?hold(t('hold.invite')):note('error',t('inv.error'),btn(t('common.retry'),{attrs:'data-reload'}))) : held
    ? '<section class="sec inv-code" aria-labelledby="code-h"><h2 class="lbl" id="code-h">' + t('inv.code.h') + '</h2>' + hold(t('hold.invite')) + '</section>'
    : '<section class="sec inv-code" aria-labelledby="code-h"><h2 class="lbl" id="code-h">' + t('inv.code.h') + '</h2>' + code(c, { id: 'code', done: st === 'copied' }) +
      '<div class="inv-acts">' + btn(t('inv.share'), { kind: 'primary', block: true, id: 'share' }) +
      btn(t('inv.copylink'), { block: true, icon: 'copy', id: 'copylink', attrs: 'data-copy="' + esc(link) + '" data-done="' + esc(t('inv.linkcopied')) + '"' }) + '</div>' +
      (qr ? '<details class="invite-qr"><summary>'+t('earn.qr')+'</summary><div>'+qr+'</div></details>' : '') +
      (offline ? '<p class="hold-why" id="inv-off">' + icon('offline', 16) + '<span>' + t('inv.offline') + '</span></p>' : '') +
      '</section>';
  let results: string;
  if (loading) results = '<section class="sec" aria-busy="true">' + skel('120px', '20px') + '<div class="tri">' + [1, 2, 3].map(() => '<div class="tri-c">' + skel('64px', '24px') + skel('72px', '12px') + '</div>').join('') + '</div>' +
    [1, 2, 3].map(() => '<div class="inv-friend">' + skel('110px', '16px') + skel('70px', '22px') + skel('56px', '16px') + '</div>').join('') + '<p class="sr-only" role="status">' + t('common.loading') + '</p></section>';
  else if (st === 'error' || q.isError) results = '<section class="sec" aria-labelledby="res-h"><h2 id="res-h">' + t('inv.res.h') + '</h2>' + note('error', t('inv.error'), btn(t('common.retry'), { sm: true, icon: 'refresh', attrs: 'data-reload' })) + '</section>';
  // no friend yet: the one notice pattern of every empty state (a stamp, the headline, one line)
  else if (!V!.stats.joined) results = '<section class="sec" aria-labelledby="res-h"><h2 id="res-h">' + t('inv.res.h') + '</h2>' + empty({ title: t('inv.empty.h'), body: t('inv.empty.b') }) + '</section>';
  else results = '<section class="sec" aria-labelledby="res-h"><h2 id="res-h">' + t('inv.res.h') + '</h2>' + (offline ? '<p class="hold-why" id="inv-stale">' + icon('info', 16) + '<span>' + t('inv.stale') + '</span></p>' : '') +
    (held ? '<p class="hold-why" id="inv-hold">' + icon('info', 16) + '<span>' + t('hold.invite.bonus') + '</span></p>' : '') + '<div class="tri">' +
    '<div class="tri-c"><p class="tri-fig">' + V!.stats.joined + '</p><p class="tri-sub">' + t('inv.res.joined') + '</p></div><div class="tri-c"><p class="tri-fig">' + F.pts(V!.stats.bonusWeek) + '</p><p class="tri-sub">' + t('inv.res.week') + '</p></div><div class="tri-c"><p class="tri-fig">' + F.pts(V!.stats.bonusTotal) + '</p><p class="tri-sub">' + t('inv.res.total') + '</p></div></div>' +
    '<h3 class="inv-sub-h">' + t('inv.friends.h') + '</h3><ul class="list">' + V!.friends.map((f) => '<li class="inv-friend"><span translate="no">' + esc(f.name) + '</span>' + tag(t('inv.st.' + (f.expired?'expired':f.state)), !f.expired&&f.state === 'first' ? 'ink' : '') +
      '<b' + (f.points ? '' : ' class="is-zero"') + '>' + (f.points ? '+' + F.pts(f.points) : '0P') + '</b></li>').join('') + '</ul></section>';

  const busy = useRef(false);
  const onClick = async (e: React.MouseEvent) => {
    const share = (e.target as Element).closest('#share') as HTMLButtonElement | null; if (!share) return;
    const data = { title: 'Cojam', text: t('inv.share.text', { code: c, w: welcome }), url: link };
    if (busy.current) return; busy.current = true;
    if (navigator.share && !offline) {
      try { await navigator.share(data); toast(t('inv.shared'));busy.current=false;return; }
      catch(e){if((e as Error).name==='AbortError'){busy.current=false;return;}}
    }
    try { await navigator.clipboard.writeText(link); } catch { busy.current=false;toast(t('earn.copy'));return; }
    const lab = share.querySelector('span')!; const old = lab.textContent; lab.textContent = t('inv.linkcopied'); share.classList.add('is-done'); live(t('inv.linkcopied'));
    setTimeout(() => { lab.textContent = old; share.classList.remove('is-done'); busy.current = false; }, 2000);
  };
  return (
    <Shell cls="is-invite" back={back} title={t('inv.title')} pts={loading ? 'loading' : ''}>
      <Html as="div" style={{ display: 'contents' }} html={(loading ? '<section class="sec earn-load" aria-busy="true">'+skel('60%','56px')+skel('100%','88px')+'</section>' : V ? hero : '') + codeSec + (V && !loading ? rules : '') + (loading || V ? results : '')} onClick={onClick} />
      {!loading && V && !held && !q.isError && st !== 'error' && <aside className="fc-stack fc-mark fc-rule">
        <h2>{tr('첫날 5문제를 모두 푼 친구','Friends who completed day one','初日に5問すべてに答えた友だち','Bạn bè trả lời đủ 5 câu ngày đầu')}</h2>
        <strong>{active + tr('명','','人','')}{active < target && ' / ' + target + tr('명','','人','')}</strong>
        <progress max={target} value={Math.min(active, target)} aria-label={tr('첫날 완료 목표','First-day goal','初日の目標人数','Mục tiêu hoàn thành ngày đầu')} />
        <p>{active < target ? tr('친구 ' + (target - active) + '명이 더 완료하면 이번 목표를 달성해요.',
          (target - active) + ' more to reach your goal.', 'あと'+(target-active)+'人が完了すると目標達成です。', 'Cần thêm '+(target-active)+' người hoàn thành để đạt mục tiêu.')
          : tr('친구 30명이 첫날 예측을 마쳐 목표를 달성했어요!', 'You reached your goal of 30 friends!', '目標の30人を達成しました！', 'Đã đạt mục tiêu 30 người hoàn thành ngày đầu!')}</p>
        {back !== '/friends' && <Btn block to="/friends">{tr('친구와 주간 챌린지 시작하기','Start a weekly challenge','週間チャレンジを始める','Bắt đầu thử thách tuần')}</Btn>}
      </aside>}
    </Shell>
  );
}
