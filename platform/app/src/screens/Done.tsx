import {useHasShareableDay} from '../insights/usePerformance';
import { ACTIVITY_ENABLED, QA_ROUND, qaRewards, roundKind } from '../api/mock/qaRound';
import { readyForTrends } from '../insights/trendStats';
import { useWarmExtra } from '../extra/useExtra';
import { homePath } from '../state/homeView';
import { crowdLine } from '../ui/crowd';
import { useOnLeave } from '../lib/useOnLeave';
// H3 Day done: an extra edition (platform/design-variants/paper/done.html, MOTION.md section 2). It opens the moment the
// fifth pick is made. While that pick can still be undone, Undo sits in a pick bar pinned above the tab bar with its fuse,
// the press runs and the headline is set letter by letter; a tap on the headline area or the primary action means "finish
// now". The reward is never shown before it is confirmed on chain (DEV-PLAN 4.6): "Saving your last pick" while any of the
// five is not mined, then the band inks in as "Extra", the reward counts up from 0, a "Paid" stamp lands, the fifth box inks
// in, the dateline turns to "Next set in" and the points in the masthead count up. A tap after that skips to the settled page.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMe, useToday, useWallet, useConfig } from '../api';
import { t, useLang } from '../i18n';
import {inlineText} from '../i18n/inline';
import { esc, reduceMotion } from '../lib/fmt';
import { btn, count as countCell, datelineInner, pick, qbtn, rstamp, skel } from '../ui/h';
import { DaySteps, LastChoice, Html, Shell, Icon, latest } from '../ui/kit';
import { qOf } from '../ui/qcard';
import { usePreset } from '../state/app';
import { live, toast } from '../state/ui';
import { outbox, hasOutbox, kick, refreshOutbox, useOutbox } from '../chain/outbox/runner';
import { UNDO_MS } from '../chain/outbox/policy';
import { DESIGN } from '../api/mock';
import { CONFIG } from '../config';
import type { Today, WalletInfo } from '../api/types';

const num = (v: number) => '+' + String(Math.round(v)).replace(/\d/g, '<i class="dg">$&</i>') + 'P';
function letters(text: string) {
  let i = 0;
  return '<span aria-hidden="true">' + text.split(' ').map((w) => '<span class="wd">' + Array.from(w).map((c) => '<span class="ltr" style="--i:' + i++ + '">' + esc(c) + '</span>').join('') + '</span>').join(' ') + '</span>';
}
type Mode = 'undo' | 'saving' | 'paid' | 'settled';

export default function Done() {
  const st0 = usePreset();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const today = useToday();
  const tr = inlineText(useLang().lang);
  const wallet = useWallet();
  const meQ = useMe();
  const items = useOutbox((s) => s.items);
  // until today's read answers, the set the deck was showing a moment ago stands in (never a made up value)
  const td = today.data ?? (QA_ROUND ? undefined : latest<Today>('today'));
  const dayItems = items.filter((i) => td && i.dayId === td.dayId);
  // the reward moment plays once: a reload of a paid day shows the settled screen
  const momentReq = st0 === 'moment' || sp.get('moment') === '1';
  const demo = CONFIG.mockApi && !QA_ROUND;
  const allMined = !!td && td.markets.length === 5 && td.markets.every((m) => m.choice.chain || dayItems.some((i) => i.marketId === m.marketId && (i.state === 'mined' || i.state === 'done_elsewhere')));
  const [simPaid, setSimPaid] = useState(false);
  const paidNow = (!!td && td.completed) || simPaid;
  const [wasPaidAtOpen] = useState(() => paidNow);
  const st = st0 === 'moment' && wasPaidAtOpen ? '' : st0;
  const preset = st === 'saving' || st === 'results' || st === 'zero' || st === 'welcome' || st === 'offline';
  const wel = st === 'welcome' || !!td?.welcomePaid;
  const params = useConfig().data?.params;
  const W = params?.welcomePoints ?? DESIGN.invite.welcome;
  const reward = params?.completionPoints ?? qaRewards().completionPoints;
  const animate = !preset && momentReq && !wasPaidAtOpen;
  // the Undo of the fifth pick, carried over from the deck: what is left of its window
  const undoQ = sp.get('q') || '';
  const [undoMs] = useState(() => (animate ? Math.max(0, Math.min(UNDO_MS, +(sp.get('undo') || 0))) : 0));
  const heldLast = dayItems.find((i) => i.marketId === undoQ && i.state === 'held');
  const [mode, setMode] = useState<Mode>(() => (!animate ? 'settled' : undoMs ? 'undo' : 'saving'));
  const phase: 'saving' | 'paid' = st === 'saving' ? 'saving' : preset ? 'paid' : paidNow ? 'paid' : !demo || momentReq || !allMined ? 'saving' : 'paid';
  const heroRef = useRef<HTMLElement>(null);
  const figRef = useRef<HTMLParagraphElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const at = (ms: number, fn: () => void) => { timers.current.push(setTimeout(fn, reduceMotion() ? Math.min(ms, 300) : ms)); };
  const modeRef = useRef(mode); modeRef.current = mode;

  // the design preset "moment" opened on its own: the mock pays after the prototype's 0.9 s
  useEffect(() => { if (st0 === 'moment' && CONFIG.mockApi && td && !td.completed && !undoMs) { const tm = setTimeout(() => setSimPaid(true), 900); return () => clearTimeout(tm); } }, [st0, !!td]);
  // A read can take longer than a polling interval. Never cancel an in-flight
  // confirmation or send another answer from this screen.
  const confirming = !preset && (mode==='saving' || mode==='undo' || (!demo && phase==='saving'));
  const [timedOut, setTimedOut] = useState(false);
  const pending = dayItems.some(i=>['held','queued','signing','sent'].includes(i.state));
  const missing = !demo && !!today.data && !pending && !today.data.completed && mode!=='undo';
  const saved=today.data?.markets.filter(m=>m.choice.chain).length;
  const unfinished=missing && !momentReq && !allMined && saved!=null && saved<5 && !today.isError && today.isFetchedAfterMount;
  useEffect(() => {
    if (!confirming || timedOut || unfinished) return;
    const poll = setInterval(()=>void today.refetch({cancelRefetch:false}),1200);
    const deadline = setTimeout(()=>setTimedOut(true),missing ? 2500 : 12000);
    return ()=>{clearInterval(poll);clearTimeout(deadline);};
  },[confirming,timedOut,missing,unfinished,today.refetch]);

  // the picks actually made today (chain choices, or held and sent picks)
  const sample = [2, 2, 1, 2, 2]; // the prototype's sample picks when a preset is opened on its own
  const picks = (td?.markets || []).map((m) => {
    const it = dayItems.find((i) => i.marketId === m.marketId);
    const c = m.choice.chain || (it && it.state!=='failed' ? it.choice : 0) || (demo ? sample[m.slot] : 0);
    if (!c) return null;
    return { m, q: qOf(m), dir: (c === 1 ? 'l' : 'r') as 'l' | 'r' };
  }).filter(p=>p!==null);
  // today's answers are set only after the day ends: every pick waits ("results" shows the hit points of an earlier day on their way)
  const waiting = demo ? 5 : picks.length;

  /* ---------- the moment ---------- */
  // the Undo window of the fifth pick closes (or the player finished now): the pick is sent, then the points are paid
  const toSaving = () => {
    if (modeRef.current !== 'undo') return;
    setMode('saving');
    if (hasOutbox()) void outbox().flush().then(() => kick());
  };
  useEffect(() => {
    if (mode !== 'undo') return;
    const tm = setTimeout(toSaving, undoMs);
    document.getElementById('undo-last')?.focus({ preventScroll: true });   // the focus goes to Undo, where it also was on the deck
    return () => clearTimeout(tm);
  }, []); // eslint-disable-line
  // leaving inside the window sends the held pick at once (it can no longer be undone)
  useOnLeave(() => { if (modeRef.current === 'undo' && hasOutbox()) void outbox().flush().then(() => kick()); });
  // the points are credited with the fifth pick: only then does anything say "paid"
  useEffect(() => {
    if (!animate || phase !== 'paid' || mode === 'paid' || mode === 'settled') return;
    if (mode === 'undo') return;
    setMode('paid');
    try { (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive && navigator.vibrate?.([12, 40, 18]); } catch { /* */ }
    live(t('toast.paid', { n: reward }));
    // the figure stood here in outline; it fills in (CSS), it never shows another amount
    if (figRef.current) figRef.current.innerHTML = num(reward);
    at(640, () => {
      if (modeRef.current === 'settled') return;
      const s = document.querySelector('#seal .rstamp') as HTMLElement | null;
      if (s && !reduceMotion()) { s.style.setProperty('--d', '0ms'); s.classList.remove('is-land'); void s.offsetWidth; s.classList.add('is-land'); }
      flipDateline(true);
    });
    at(1400, settle);
  }, [phase, mode]); // eslint-disable-line
  function flipDateline(anim: boolean) {
    const f = document.getElementById('dl-flip'); if (!f || f.getAttribute('data-k') === 'd.next') return;
    f.setAttribute('data-k', 'd.next'); (f.firstChild as HTMLElement).textContent = t('d.next');
    const sr = f.parentNode?.querySelector('[data-cd-sr]'); if (sr) sr.setAttribute('data-cd-sr', 'd.next');
    if (anim && !reduceMotion()) { f.classList.remove('is-flip'); void f.offsetWidth; f.classList.add('is-flip'); }
  }
  function settle() {
    if (modeRef.current === 'settled') return;
    timers.current.forEach(clearTimeout);
    const fig = figRef.current as (HTMLElement & { _roll?: number }) | null;
    if (fig) { if (fig._roll) cancelAnimationFrame(fig._roll); fig.innerHTML = num(reward); }
    flipDateline(false);
    setMode('settled');
    heroRef.current?.getAnimations?.({ subtree: true }).forEach((a) => { try { a.finish(); } catch { /* */ } });
  }
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // "Finish now" ends the window; when the button gives its place to the way on, the focus follows it
  const hadFin = useRef(false);
  useEffect(() => {
    const on = (e: FocusEvent) => { hadFin.current = (e.target as Element)?.id === 'fin-btn'; };
    document.addEventListener('focusin', on); return () => document.removeEventListener('focusin', on);
  }, []);
  useEffect(() => { if (mode !== 'undo' && hadFin.current) { hadFin.current = false; document.getElementById('rank-btn')?.focus({ preventScroll: true }); } }, [mode]);
  /* Undo on this page takes the fifth pick back and returns to the deck, where its card is on top again */
  const undoLast = async () => {
    if (modeRef.current !== 'undo') return;
    timers.current.forEach(clearTimeout);
    modeRef.current = 'saving';   // the unmount must not send it
    if (hasOutbox()) {
      const it = await outbox().undo();
      if (!it) { setMode('saving'); return; }
      // Home builds the deck on mount. Wait for the deleted pick to leave
      // the UI store as well as IndexedDB before navigating back.
      await refreshOutbox();
      live(t('h.undone', { n: it.slot + 1 }));
    }
    nav('/', { replace: true });
  };
  // a tap or a key: during the Undo window only the headline area or the primary action ends it early; after the points are paid it skips the show
  useEffect(() => {
    if (!animate) return;
    const skip = (e: Event) => {
      const tg = e.target as Element | null;
      if (tg?.closest?.('#undo-bar')) return;
      if (modeRef.current === 'undo') {
        const k = e as KeyboardEvent;
        if (e.type === 'keydown' ? (k.key === 'Enter' && tg?.closest?.('.btn-primary')) : (tg?.closest?.('#hero') || tg?.closest?.('.pg .btn-primary'))) toSaving();
      } else if (modeRef.current === 'paid') settle();
    };
    const zkey = (e: KeyboardEvent) => { if (modeRef.current === 'undo' && (e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') && !e.repeat) { e.preventDefault(); void undoLast(); } };
    document.addEventListener('pointerdown', skip, true); document.addEventListener('keydown', skip, true); document.addEventListener('keydown', zkey);
    return () => { document.removeEventListener('pointerdown', skip, true); document.removeEventListener('keydown', skip, true); document.removeEventListener('keydown', zkey); };
  }, []); // eslint-disable-line
  useEffect(() => {
    const z = () => { if (st !== 'zero') setTimeout(() => nav('/'), 1200); };
    document.addEventListener('cd:zero', z);
    if (st === 'zero') setTimeout(() => toast(t('h.new')), 600);
    return () => document.removeEventListener('cd:zero', z);
  }, [st]);

  // Keep the fifth pick's undo and reward animation. Once credited, Home owns the breakdown.
  const confirmed = QA_ROUND && readyForTrends(today.data);
  useWarmExtra(confirmed && mode === 'paid');
  useLayoutEffect(() => {
    if (confirmed && mode === 'settled') {
      nav(homePath() + (roundKind === 'preview' ? '?topics=1' : ''), { replace: true });
    }
  }, [mode, confirmed, nav]);

  /* ---------- the page ---------- */
  const shownPhase: 'undo' | 'saving' | 'paid' = !animate ? (phase === 'saving' ? 'saving' : 'paid') : mode === 'undo' ? 'undo' : mode === 'saving' ? 'saving' : 'paid';
  const [undoLeft, setUndoLeft] = useState(undoMs);
  useEffect(() => { if (mode !== 'undo') return; const t0 = Date.now(); const i = setInterval(() => setUndoLeft(Math.max(0, undoMs - (Date.now() - t0))), 200); return () => clearInterval(i); }, [mode]);
  // the row under the figure has one height in every phase: Undo's countdown, then "Saving your last pick", then the "Paid" stamp
  const row = shownPhase === 'undo'
    ? '<p class="done-st" id="reward"><span>' + t('h.end.in', { n: '<b id="fin-n">' + Math.max(1, Math.ceil(undoLeft / 1000)) + '</b>' }) + '</span></p>'
    : shownPhase === 'saving' ? '<p class="done-st" id="reward">' + t('d.saving.st') + '</p>'
      : '<span class="seal" id="seal" aria-hidden="true">' + rstamp('hit', t('pp.paid')) + '</span>' + (wel ? '<p class="done-st" id="reward">' + t('d.wel.st', { n: reward + W }) + '</p>' : '<p class="sr-only" id="reward">' + t('toast.paid',{n:reward}) + '</p>');
  const statusTitle=shownPhase!=='paid'
    ? tr('오늘의 예측을 저장하고 있어요','Saving today’s picks','今日の予想を保存しています','Đang lưu dự đoán hôm nay') : t('d.h1');
  const segs = shownPhase === 'paid' ? ['done', 'done', 'done', 'done', 'done'] : ['done', 'done', 'done', 'done', 'pend'];
  const heroCls = 'done-hero' + (animate ? ' is-moment' : '') + (shownPhase !== 'paid' ? ' is-saving' : '') + (animate && shownPhase === 'paid' ? ' is-paid' : '') + (mode === 'settled' && animate ? ' is-settled' : '');
  const [figInit] = useState(() => num(reward));
  const hero = (
    <section className={heroCls} id="hero" ref={heroRef}>
      <div className="done-mark" aria-hidden="true" data-phase={shownPhase}>
        {shownPhase === 'paid' ? <Icon name="check" size={40} /> : <>
          <svg className="done-ring" viewBox="0 0 64 64" fill="none">
            <circle cx="32" cy="32" r="29" strokeWidth="4" stroke="currentColor" strokeLinecap="round"
              pathLength="100" strokeDasharray="100" strokeDashoffset={shownPhase === 'undo' ? 100 * (1 - undoLeft / UNDO_MS) : 68} />
          </svg>
          <Icon name={shownPhase === 'undo' ? 'undo' : 'clock'} size={28} />
        </>}
      </div>
      <div className="extra" id="extra"><span className="extra-run" aria-hidden="true" /><p className="extra-ink"><b>{t('pp.extra')}</b></p></div>
      <h1 aria-label={statusTitle} dangerouslySetInnerHTML={{ __html: letters(statusTitle) }} />
      {shownPhase==='paid' && <div className="done-figs">
        <p className="done-fig" id="done-fig" data-dg="" aria-hidden="true" ref={figRef} dangerouslySetInnerHTML={{ __html: figInit }} />
        {wel && <p className="done-wel" id="done-wel" aria-hidden="true"><b>+{W}P</b><span>{t('d.wel.tag')}</span></p>}
      </div>}
      <Html className="done-row" aria-live="polite" id="reward-wrap" html={row} />
      <div className="ph-line"><DaySteps states={segs} /></div>
    </section>
  );
  // while the last pick can be undone the primary action is "Finish now"; then it gives its place to the way on
  const hasHistory=useHasShareableDay(undefined,QA_ROUND && shownPhase==='paid');
  const body = '<div id="done-act">' + (ACTIVITY_ENABLED && shownPhase==='paid' && td?.completed
    ? btn(tr('추가 예측 풀기','Try extra picks','追加予想に挑戦','Dự đoán thêm'),{kind:'primary',block:true,href:'/extra'})+btn(t('d.rank'),{href:'/ranking'})
    : mode === 'undo' ? btn(t('pp.finishnow'), { kind: 'primary', block: true, id: 'fin-btn' }) : btn(t('d.rank'), { kind: 'primary', block: true, href: '/ranking', id: 'rank-btn' })) + '</div>' +
    (shownPhase === 'paid' ? '<div class="done-more"><a href="/missions">'+t('tab.missions')+'</a>'+(!QA_ROUND || hasHistory ? '<a href="/share?from=done">'+t('daily.past')+'</a>' : '<a href="/insights">'+t('tab.insights')+'</a>')+'</div>' : '') +
    (wel ? '<p class="done-welnote">' + t('d.wel.note', { name: '<b translate="no">' + esc(td?.inviterName || meQ.data?.referrer?.name || (CONFIG.mockApi ? DESIGN.invite.by : '')) + '</b>', w: W }) + '</p>' : '') +
    '<section class="sec sec-rule"><div class="sh"><h2>' + t('d.picks') + '</h2><a class="linkish" href="/results">' + t('d.results') + '</a></div>' +
    (waiting ? '<p class="done-wait-n">' + t('d.waitn', { n: waiting }) + qbtn('hits', t('h.ai.h')) + '</p>' : '') +
    '<ul class="list">' + picks.map((p) => '<li class="pick"><span class="pick-q">' + esc(p.q.title) + crowdLine(p.m) + '</span><span class="pick-c">' + pick(p.dir, esc(p.q[p.dir])) + '</span></li>').join('') + '</ul></section>';
  // the dateline: while the last pick is saved it still reads "Closes in" (this edition is on the press); once paid it turns to the next set.
  // It counts down to the real time of today's set (the source Home uses); until that is known it holds a placeholder, so no made up
  // countdown can reach zero and send the player home.
  const nextAt = td?.nextOpenAt;
  const dl = useMemo(() => {
    if (st === 'zero') return datelineInner('<span class="spin"></span> ' + t('d.loading'));
    if (!nextAt) return datelineInner(skel('96px', '12px'));
    const k = animate && (modeRef.current === 'undo' || modeRef.current === 'saving') ? 'h.closes' : 'd.next';
    return datelineInner(countCell(k, nextAt, 'dl-flip').replace('id="dl-flip"', 'id="dl-flip" data-k="' + k + '"'));
  }, [nextAt, st]); // eslint-disable-line
  // the masthead: count up the completion reward when paid. Mock presets add it locally; on chain the wallet read already has it
  const pts = (wallet.data ?? (QA_ROUND ? undefined : latest<WalletInfo>('wallet')))?.points;
  const paidShown = shownPhase === 'paid';
  const mockCredit = CONFIG.mockApi && !td?.completed ? (preset && st !== 'saving' ? reward + (wel ? W : 0) : simPaid ? reward : 0) : 0;
  const shownPts = pts === undefined ? undefined : animate && !paidShown ? pts + mockCredit - (paidNow ? (mockCredit ? mockCredit : reward) : 0) : pts + mockCredit;
  const lastQ = td?.markets.find((m) => m.marketId === undoQ);
  const lq = lastQ ? qOf(lastQ) : null, ldir: 'l' | 'r' | null = heldLast ? (heldLast.choice === 1 ? 'l' : 'r') : null;
  const undoBar = mode === 'undo' ? (
    <div className="pin pin--undo" id="undo-bar">
      <LastChoice n={lq?.n ?? 5} dir={ldir} answer={lq && ldir ? lq[ldir] : undefined} />
      <button type="button" className="undo" id="undo-last" aria-label={t('h.undo.aria', { n: lq ? lq.n : 5, choice: lq && ldir ? lq[ldir] : '' })} onClick={() => void undoLast()}>
        <span className="fuse fuse--fill" aria-hidden="true"><i style={{ ['--gone' as string]: '-' + (UNDO_MS - undoMs) + 'ms' }} /></span>
        <Icon name="undo" size={18} /><span>{t('h.undo')}</span><kbd aria-hidden="true">Z</kbd>
      </button>
    </div>
  ) : undefined;
  if ((timedOut || unfinished) && confirming && mode!=='undo') {
    const label=unfinished ? tr('오늘의 예측을 이어서 풀어 보세요','Continue today’s picks','今日の予想を続けましょう','Tiếp tục dự đoán hôm nay') : tr('저장 상태를 확인해 주세요','Check your saved picks','保存状況をご確認ください','Kiểm tra dự đoán đã lưu');
    return <Shell tab="home" docTitle={label}>
      <section className="studio-empty" role="status">
        <span className="studio-symbol"><Icon name="list" size={26}/></span>
        <h1>{label}</h1>
        {saved!=null&&<strong>{tr('서버에서 확인한 답','Confirmed picks','保存済みの回答','Đã lưu trên máy chủ')} · {saved}/5</strong>}
        <p>{missing ? tr('오늘의 예측에서 남은 문제를 풀어 주세요.','Finish the remaining questions in today’s picks.','今日の予想に戻り、残りの問題に回答してください。','Quay lại để trả lời các câu còn lại hôm nay.') :
          tr('저장 확인이 늦어지고 있어요. 다시 확인해도 답을 중복 제출하지 않아요.','Confirmation is taking longer than usual. Checking again won’t resubmit your picks.','保存の確認に時間がかかっています。再確認しても二重には送信されません。','Quá trình xác nhận đang mất nhiều thời gian. Kiểm tra lại sẽ không gửi đáp án lần nữa.')}</p>
        {!unfinished && <button className="btn btn-primary btn-block" type="button" disabled={today.isFetching} onClick={()=>void today.refetch({cancelRefetch:false})}>
          {tr('저장 상태 다시 확인','Check again','保存状況を再確認','Kiểm tra lại')}
        </button>}
        <button className="btn btn-block" type="button" onClick={()=>nav('/',{replace:true})}>{tr('오늘의 예측으로 돌아가기','Back to daily picks','今日の予想に戻る','Quay lại dự đoán hôm nay')}</button>
      </section>
    </Shell>;
  }
  return (
    <Shell tab="home" cls="is-done" docTitle={statusTitle} points={shownPts} pts={!paidShown ? 'pending' : st === 'results' ? 'hits' : ''} badges={{ home: 0 }} pin={undoBar}
      raw={<><div className="dateline" dangerouslySetInnerHTML={{ __html: dl }} />{hero}<Html className="pg" html={body} /></>} />
  );
}
