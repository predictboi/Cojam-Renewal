import {PageSkeleton} from '../ui/PageSkeleton';
// Pick a term, review its rate for the entered amount, then confirm in the transaction sheet.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LockKeyhole, X } from 'lucide-react';
import { sheet, useUi } from '../state/ui';
import { StakePlans, PlanName, stakeInterest, tierOf } from './StakePlans';
import { inlineText } from '../i18n/inline';
import { QA_ROUND } from '../api/mock/qaRound';
import { useConfig, useQuote, useWallet } from '../api';
import { t, currentLang } from '../i18n';
import { F, parseAmount } from '../lib/fmt';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { btn, errorNote, hold, note, qbtn, skel } from '../ui/h';
import { AmountField, Html, Shell } from '../ui/kit';
import { useHold, useOffline, usePreset } from '../state/app';
import { runTx, showTx, useTx, useTxBusy, type TxCfg } from '../ui/tx';
import { actions } from '../chain/chain';
import { DESIGN } from '../api/mock';

const PERIODS = [30, 90, 180, 365];
// Render the live form in the shared sheet. Review, signing and success replace
// the same sheet, so keep the draft and navigation state on the parent screen.
function useStakeDrawer(open: boolean, label: string, leave: () => void) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const owner = useRef<number | undefined>(undefined);
  const seq = useUi(s => s.sheet?.seq);
  useEffect(() => {
    if (!open) return;
    // A distinct portal host keeps React from reusing it for the HTML review step.
    sheet.open(<section key="stake-entry" className="stake-application" ref={setHost} />, { label });
    owner.current = useUi.getState().sheet?.seq;
    return () => {
      if (owner.current === useUi.getState().sheet?.seq && sheet.closable()) sheet.close(true);
      owner.current = undefined;
    };
  }, [open, label]);
  useEffect(() => {
    // Ignore the initial render, before the sheet store notifies React.
    if (open && owner.current !== undefined && !seq && !sheet.isOpen()) leave();
  }, [open, seq, leave]);
  return host;
}

/** New stake and My stakes; the count shows once it is known (never a "0" while the stakes still load) */
export function StakeTabs({ cur, n, hq }: { cur: 'new' | 'mine'; n?: number; hq: string }) {
  return (
    <nav className="mtabs" id="sw" aria-label={t('s.switch')}>
      <Link replace to={'/staking' + hq} aria-current={cur === 'new' ? 'page' : undefined}>{inlineText(currentLang())('스테이킹 상품','Plans','プラン一覧','Gói staking')}</Link>
      <Link replace to={'/stakes' + hq} aria-current={cur === 'mine' ? 'page' : undefined}>{t('s.tab.mine')}{n !== undefined && <span className="mtabs-n" id="sw-n">{n}</span>}</Link>
    </nav>
  );
}

export default function Staking() {
  const st = usePreset();
  const cfg = useConfig();
  const w = useWallet();
  const offline = useOffline();
  const held = useHold() || st === 'hold';
  const busy = useTxBusy('stake');
  const params = cfg.data?.params;
  const rates = params?.ratesPct || (DESIGN.rates as unknown as Record<string, number[]>);
  const th = params?.tierThresholds || [1000, 10000];
  const minStake = params?.minStake ?? 100;
  const bal = w.data?.ct ?? 0;
  const loading = st === 'loading' || w.isPending;
  const initial = ({ empty: '', below: '50', above: '5,000', zero: '', big: '12,000', review: '12,000', loading: '', hold: '' } as Record<string, string>)[st] ?? '500';
  const [draft, setVal] = useState<string | null>(st ? initial : null);
  // Use the first threshold for the example, capped by the available balance.
  const rounded = Number(bal.toFixed(4));
  const limit = rounded <= bal ? rounded : Math.floor(bal * 10000) / 10000;
  const example = Math.max(minStake, Math.min(th[0] ?? minStake, limit));
  const val = draft ?? F.dec(example);
  const loc=useLocation(),navigate=useNavigate();
  const tr=inlineText(currentLang());
  const terms = (params?.lockDays ?? PERIODS).filter(d =>
    rates[d]?.length === th.length + 1 && rates[d].every(Number.isFinite));
  const query=new URLSearchParams(loc.search);
  const selected=Number(query.get('days'));
  const [choice, setChoice] = useState(selected || 90);
  const period = terms.includes(selected) ? selected : terms.includes(choice) ? choice : terms[0] ?? 90;
  const detail = (terms.includes(selected) || !!st) && !!params && !cfg.isError && !w.isError && st !== 'error' && !!terms.length;
  const apply = () => {
    if (sheet.isOpen()) return;
    setVal(val);
    query.set('days', String(period));
    navigate({ search: query.toString() }, { state: { fromPlans: true } });
  };
  const backToPlans=()=>{
    if(loc.state?.fromPlans){navigate(-1);return}
    query.delete('days');
    query.delete('state');
    navigate({search:query.toString()},{replace:true});
  };
  // A direct link can arrive before the balance. Do not open a half-height form
  // that resizes under the user's finger when the amount slider becomes available.
  const drawer = useStakeDrawer(detail && !w.isPending, t('s.title') + ' · ' + t('s.days',{d:period}), backToPlans);
  const paused = st === 'paused' || !!cfg.data?.flags.stakingPaused;
  const [qVal, setQVal] = useState(val);
  useEffect(() => { const tm = setTimeout(() => setQVal(val), 400); return () => clearTimeout(tm); }, [val]);
  const pa = parseAmount(qVal);
  const quote = useQuote(pa.value || 0, period, detail && !st && !paused && !!pa.value && (pa.value || 0) >= minStake && (pa.decimals || 0) <= 4);
  const p = parseAmount(val), a = p.value || 0;
  const currentQuote = pa.value === a ? quote.data : undefined;
  const room = st === 'full' ? 300 : st === 'fullnone' ? 0 : currentQuote?.capacityLeft ?? Infinity;
  const full = room <= 0;
  const max20 = st === 'max20' || (w.data?.openStakes ?? 0) >= (params?.maxOpenPositions ?? 20);
  const blocked = paused || st === 'fullnone' || max20 || bal === 0 || loading || offline || held;
  const ko = currentLang() === 'ko';

  let err = '', fix = '';
  if (p.bad) err = t('s.e.nan');
  else if ((p.decimals || 0) > 4) { const cut = Math.floor(a * 1e4) / 1e4; err = t('s.e.dec'); fix = btn(t('s.fix.dec', { b: F.dec(cut) }), { sm: true, attrs: 'data-fix="' + cut + '"' }); }
  else if (!p.empty && a < minStake) { err = t('s.btn.min', {n: F.dec(minStake)}); if (bal >= minStake) fix = btn(t('s.fix.stake',{x:F.dec(minStake)}), { sm: true, attrs: 'data-fix="' + minStake + '"' }); }
  else if (a > bal && !loading) { err = t('s.e.bal', { b: F.dec(bal) }); fix = btn(t('s.fix.bal', { b: F.dec(limit) }), { sm: true, attrs: 'data-fix="' + limit + '"' }); }
  const ti = err ? 0 : tierOf(a, th);
  const apr = rates[String(period)] ?? [0,0,0];
  // Only offer a higher tier the current balance can reach.
  const next = !err && a >= minStake && ti < th.length && th[ti] <= limit;
  const cue = next ? t('s.next.apr', { days: period, amount: F.dec(th[ti]), rate: F.dec(apr[ti + 1]) })
    : t('s.btn.min', { n: F.dec(minStake) });
  const msgHtml = err ? '<span>' + err + '</span>' + fix :
    '<span class="tier-cue">' + cue + '</span>' + (ko && a ? '<span>' + F.krw(a) + '</span>' : '');
  const preview = !p.empty && !err ? a : example;
  // over the room left: only when there is some room (with none, the one "full" notice says it and nothing offers "Stake 0 CT")
  const over = !err && room > 0 && a > room;
  const needsQuote = !st && detail && !err && !p.empty && !blocked;
  const quoteFailed = needsQuote && pa.value === a && quote.isError;
  const waiting = needsQuote && !quoteFailed && (!currentQuote || quote.isFetching);
  const valid = !waiting && !quoteFailed && detail && !!params && terms.includes(period) && !err && !p.empty && !blocked && !over && !full;
  const r = currentQuote?.aprPct ?? apr[ti];
  const interest = currentQuote?.interest ?? stakeInterest(a, r, period);
  const shown = !err && !p.empty;
  const unlock = F.stakeDate(Date.now() + period * 86400000);
  const txCfg = (amt: number): TxCfg => {
    const rr = r, A = F.ctReview(amt);
    return {
      key: 'stake', label: t('s.chip', { a: A }), stepsTitle: t('tx.stake.h', { a: A }), steps: [t('tx.step1', { a: A }), t('tx.step2', { a: A })], cancelMsg: t('s.cancelled'),
      review: { title: t('s.rv.h', { a: A, d: period }), rows: [[t('s.amount'), A + ' CT'], [t('s.period'), t('s.days', { d: period })], [t('s.apr'), rr + '%'], [t('s.interest', { d: period }), F.ct(interest), true]], warn: t('s.noexit', { date: unlock }), confirm: t('s.btn', { a: A }) },
      success: { stamp: 'pp.st.staked', fig: F.ct(amt), title: t('s.ok.h', { a: F.ctAmount(amt) }), rows: [[t('s.unlock'), unlock], [t('s.apr'), rr + '%']], btn: { label: t('s.ok.btn'), href: '/stakes' } },
      exec: (pr) => actions.stake(String(amt), period, pr),
      onSuccess: () => setVal(null),
      onDone: () => { if (!st) void w.refetch(); },
    };
  };
  // design review presets of the sheet
  useEffect(() => {
    if (!w.data) return;
    const show = ({ review: 'review', signing: 'signing', steps: 'steps2', sending: 'sending', slow: 'slow', success: 'success', failed: 'failed' } as const)[st as 'review'];
    if (show) showTx(show, txCfg(a && valid ? a : 500));
    if (st === 'hidden') showTx('sending', txCfg(500), true);
    return () => { if (show || st === 'hidden') useTx.setState({ pending: false }); };
  }, [st, !!w.data]);

  const onClick = (e: React.MouseEvent) => {
    const f = (e.target as Element).closest('[data-fix]'); if (f) setVal(F.dec(+f.getAttribute('data-fix')!));
  };
  const hq = held ? '?state=hold' : '';
  const openN = w.data ? w.data.openStakes + (st === 'hold' ? 1 : 0) : undefined;
  // a switched off action says why, like Convert and Withdraw: the state of staking first, then what is wrong with the amount
  const why = held || paused ? t('hold.stake.btn') : full ? t('s.btn.full') : max20 ? t('s.btn.max') : offline ? t('off.bar').split(/[.。]/)[0]
    : !loading && bal === 0 ? t('s.btn.nobal') : p.bad ? t('s.btn.nan') : (p.decimals || 0) > 4 ? t('s.btn.dec') : p.empty ? t('s.btn.empty')
      : a < minStake ? t('s.btn.min', { n: F.int(minStake) }) : a > bal ? t('s.btn.bal') : over ? t('s.btn.room', { x: F.ctReview(room) }) : t('s.btn.idle');
  const goLabel = busy || (waiting ? t('common.loading') : quoteFailed ? t('common.retry') : valid
    ? tr('예치 조건 확인', 'Review stake', '申込内容を確認する', 'Kiểm tra thông tin staking') : why);
  const help = <Html as="span" className="mast-help" html={qbtn('staking', t('s.title'))} />;
  if (st === 'error' || w.isError || cfg.isError || (!cfg.isPending && !terms.length)) return <Shell tab="stake" back="/wallet" title={t('s.title')} headerAction={help}><StakeTabs cur="new" n={openN} hq={hq} /><Html as="div" style={{ display: 'contents' }} html={errorNote()} /></Shell>;
  const notes = (paused ? note('warn', t('s.paused')) : '') + (full ? note('warn', t('s.full') + ' ' + t('s.full.none')) : '') + (max20 ? note('warn', t('s.max20'), btn(t('s.mine', { n: 20 }), { sm: true, href: '/stakes' })) : '');
  const after = (offline ? note('warn', t('s.offline')) : '') +
    (held ? hold(t('hold.stake'), { action: btn(t('s.tab.mine'), { sm: true, href: '/stakes?state=hold', id: 'hold-mine' }) }) : '') +
    (!loading && bal === 0 ? note('', t('s.zero'), QA_ROUND ? '' : '<div class="row">' + btn(t('w.deposit'), { sm: true, href: '/deposit' }) + btn(t('w.convert'), { sm: true, href: '/convert' }) + '</div>') : '');
  const info = <>
    {notes && <Html as="div" style={{display:'contents'}} html={notes}/>}
    {after && <Html as="div" style={{display:'contents'}} html={after}/>}
  </>;
  return (
    <Shell tab="stake" back="/wallet" cls="plan-shop" title={t('s.title')} headerAction={help}>
      <StakeTabs cur="new" n={openN} hq={hq}/>
      {!detail && info}
      {loading || !params ? <PageSkeleton kind="staking"/> :
        <StakePlans periods={terms} rates={rates} minimum={minStake} balance={bal}
          period={period} thresholds={th} example={preview} onSelect={setChoice} onApply={apply}
          disabled={blocked || !!busy || limit < minStake}
          reason={busy || (blocked ? why : limit < minStake ? t('s.btn.bal') : null)} />}
      {drawer && createPortal(<div className="stake-draft" onClick={onClick}>
        <div className="plan-chosen">
          <h2><PlanName days={period}/></h2>
          <button type="button" aria-label={t('common.close')} onClick={() => sheet.close()}><X size={21}/></button>
        </div>
        {info}
        {over && <Html as="div" id="full-note" html={note('warn', t('s.full.room', { d: period, x: F.ctReview(room) }),
          btn(t('s.fix.stake', { x: F.ctReview(room) }), { sm: true, attrs: 'data-fix="' + room + '"' }))} />}
        <div id="form">
          <AmountField id="amt" label={t('s.amount')} unit="CT" value={val} onChange={setVal} disabled={blocked}
            side={loading ? skel('110px', '40px') : t('s.avail') + ' <b id="avail">' + F.ct(bal) + '</b>'}
            msgHtml={msgHtml} error={!!err} onMax={() => setVal(F.dec(limit))} />
          {limit > minStake && <input className="plan-slider" type="range" min={minStake} max={limit} step="any"
            disabled={blocked} value={Math.max(minStake, Math.min(limit, a))}
            style={{backgroundSize: Math.min(100, Math.max(0, (a - minStake) / (limit - minStake) * 100))+'% 5px, 100% 5px'}}
            aria-label={t('s.amount')+' (CT)'} onChange={e=>{
              const n = e.currentTarget.valueAsNumber;
              setVal(F.dec(n === limit ? limit : Math.min(limit, Math.max(minStake, Math.round(n)))));
            }}/>}
        </div>
        <div className="plan-summary">
          <div className="plan-apr"><span>{t('s.apr')}</span><b>{shown ? F.dec(r)+'%' : '—'}</b></div>
          <div className="plan-yield" aria-live="polite">
            <span id="sum-l">{t('s.interest', { d: period })}</span>
            <strong id="sum-v">{shown ? '+'+F.ct(interest) : '—'}</strong>
          </div>
          <p id="rules"><LockKeyhole aria-hidden="true" size={15}/>{t('s.rules', { date: unlock })}</p>
        </div>
        {quoteFailed && <p role="alert">{tr('예치 조건을 불러오지 못했어요. 다시 시도해 주세요.', 'Unable to load staking terms.',
          'ステーキングの条件を読み込めませんでした。もう一度お試しください。', 'Không tải được thông tin staking. Vui lòng thử lại.')}</p>}
        <div className="stake-action">
          <button type="button" id="go" disabled={(!valid && !quoteFailed) || !!busy}
            onClick={() => { if (quoteFailed) void quote.refetch(); else if (valid) void runTx(txCfg(a)); }}>
            {goLabel}
          </button>
          <p>{held ? t('pp.youpay') : t('pp.nofee2')}</p>
        </div>
      </div>, drawer)}
    </Shell>
  );
}
