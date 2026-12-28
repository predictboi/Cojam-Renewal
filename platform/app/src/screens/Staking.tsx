// Pick a term, review its rate for the entered amount, then confirm in the transaction sheet.
import { useEffect, useState } from 'react';
import { StakePlans, PlanName } from './StakePlans';
import { inlineText } from '../i18n/inline';
import { QA_ROUND } from '../api/mock/qaRound';
import { useConfig, useQuote, useWallet } from '../api';
import { t, currentLang } from '../i18n';
import { F, parseAmount } from '../lib/fmt';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { btn, errorNote, hold, icon, note, qbtn, skel } from '../ui/h';
import { AmountField, Html, Shell, useRoll } from '../ui/kit';
import { useHold, useOffline, usePreset } from '../state/app';
import { runTx, showTx, useTx, useTxBusy, type TxCfg } from '../ui/tx';
import { actions } from '../chain/chain';
import { DESIGN } from '../api/mock';

const PERIODS = [30, 90, 180, 365];
const tierOf = (a: number, th: number[]) => (a >= th[1] ? 2 : a >= th[0] ? 1 : 0);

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
  const [val, setVal] = useState(initial);
  const loc=useLocation(),navigate=useNavigate();
  const tr=inlineText(currentLang());
  const terms=(params?.lockDays??PERIODS).filter(d=>rates[d]?.length);
  const query=new URLSearchParams(loc.search);
  const selected=Number(query.get('days'));
  const detail=terms.includes(selected)||!!st;
  const period=terms.includes(selected)?selected:terms.includes(90)?90:terms[0]??90;
  const backToPlans=()=>{
    if(loc.state?.fromPlans){navigate(-1);return}
    query.delete('days');
    query.delete('state');
    navigate({search:query.toString()},{replace:true});
  };
  const paused = st === 'paused' || !!cfg.data?.flags.stakingPaused;
  const [qVal, setQVal] = useState(val);
  useEffect(() => { const tm = setTimeout(() => setQVal(val), 400); return () => clearTimeout(tm); }, [val]);
  const pa = parseAmount(qVal);
  const quote = useQuote(pa.value || 0, period, detail && !st && !paused && !!pa.value && (pa.value || 0) >= minStake && (pa.decimals || 0) <= 4);
  const room = st === 'full' ? 300 : st === 'fullnone' ? 0 : quote.data?.capacityLeft ?? Infinity;
  const full = room <= 0;   // no room left at all: one notice, and the action says so
  const max20 = st === 'max20' || (w.data?.openStakes ?? 0) >= (params?.maxOpenPositions ?? 20);
  const blocked = paused || st === 'fullnone' || max20 || bal === 0 || loading || offline || held;
  const ko = currentLang() === 'ko';

  const p = parseAmount(val), a = p.value || 0;
  let err = '', fix = '';
  if (p.bad) err = t('s.e.nan');
  else if ((p.decimals || 0) > 4) { const cut = Math.floor(a * 1e4) / 1e4; err = t('s.e.dec'); fix = btn(t('s.fix.dec', { b: F.dec(cut) }), { sm: true, attrs: 'data-fix="' + cut + '"' }); }
  else if (!p.empty && a < minStake) { err = t('s.e.min'); if (bal >= minStake) fix = btn(t('s.fix.min'), { sm: true, attrs: 'data-fix="' + minStake + '"' }); }
  else if (a > bal && !loading) { err = t('s.e.bal', { b: F.dec(bal) }); fix = btn(t('s.fix.bal', { b: F.dec(bal) }), { sm: true, attrs: 'data-fix="' + bal + '"' }); }
  const ti = err ? 0 : tierOf(a, th);
  // under the field: the minimum until it is met, then the next tier as a short cue (the full sentence is in the "?" sheet)
  const apr = rates[String(period)] ?? [0,0,0];
  const cue = a < minStake ? t('s.min') : ti < th.length
    ? t('s.next.apr', { days: period, amount: F.int(th[ti]), rate: F.dec(apr[ti + 1]) })
    : t('s.top.apr', { days: period, rate: F.dec(apr[ti]) });
  const msgHtml = err ? '<span>' + err + '</span>' + fix : '<span class="tier-cue' + (a >= minStake && ti ? ' is-on' : '') + '">' + (a >= minStake && ti ? icon('check', 16) : '') + '<span>' + cue + '</span></span>' + (ko && a ? '<span>' + F.krw(a) + '</span>' : '');
  // over the room left: only when there is some room (with none, the one "full" notice says it and nothing offers "Stake 0 CT")
  const over = !err && room > 0 && a > room;
  const valid = detail && !!params && terms.includes(period) && !err && !p.empty && !blocked && !over && !full;
  const r = apr[ti], interest = ((a * r) / 100) * period / 365;
  const shown = !err && !p.empty;
  const unlock = F.dateLong(Date.now() + period * 86400000);
  const sumHtml = useRoll(shown ? interest : 0, (x) => (shown ? F.ctAmount(x) + '<small>CT</small>' : '<span class="is-zero">' + F.ct(0) + '</span>'));

  const txCfg = (amt: number): TxCfg => {
    const rr = apr[tierOf(amt, th)], A = F.ctReview(amt);
    return {
      key: 'stake', label: t('s.chip', { a: A }), stepsTitle: t('tx.stake.h', { a: A }), steps: [t('tx.step1', { a: A }), t('tx.step2', { a: A })], cancelMsg: t('s.cancelled'),
      review: { title: t('s.rv.h', { a: A, d: period }), rows: [[t('s.amount'), A + ' CT'], [t('s.period'), t('s.days', { d: period })], [t('s.apr'), rr + '%'], [t('s.interest', { d: period }), F.ct(((amt * rr) / 100) * period / 365), true]], warn: t('s.noexit', { date: unlock }), confirm: t('s.btn', { a: A }) },
      success: { stamp: 'pp.st.staked', fig: F.ct(amt), title: t('s.ok.h', { a: F.ctAmount(amt) }), rows: [[t('s.unlock'), unlock], [t('s.apr'), rr + '%']], btn: { label: t('s.ok.btn'), href: '/stakes' } },
      exec: (pr) => actions.stake(String(amt), period, pr),
      onSuccess: () => setVal(''),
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
  const why = held || paused ? t('hold.stake.btn') : full ? t('s.btn.full') : max20 ? t('s.btn.max') : offline ? t('off.bar').split('.')[0]
    : !loading && bal === 0 ? t('s.btn.nobal') : p.bad ? t('s.btn.nan') : (p.decimals || 0) > 4 ? t('s.btn.dec') : p.empty ? t('s.btn.empty')
      : a < minStake ? t('s.btn.min', { n: F.int(minStake) }) : a > bal ? t('s.btn.bal') : over ? t('s.btn.room', { x: F.ctAmount(room) }) : t('s.btn.idle');
  const goLabel = busy ? null : valid ? t('s.btn', { a: F.ctReview(a) }) : why;
  const pin = st === 'error' || w.isError ? null : (
    <div role="region" aria-label={t('s.title')} className="pin pin--act">
      <p className="pin-fig" id="pin-fig" aria-hidden="true"><span>{t('s.interest', { d: period })}</span><b className="nw">{F.ctAmount(shown ? interest : 0)} CT</b></p>
      {/* short phones: the lock line (no early exit) rides in the pinned bar above the action, so it is never under the bar */}
      <p className="pin-lock" id="pin-lock" dangerouslySetInnerHTML={{ __html: icon('lock', 16) + '<span>' + t('s.rules', { date: unlock }) + '</span>' }} />
      <button type="button" className={'btn btn-primary btn-block' + (busy ? ' is-busy' : '')} id="go" disabled={!valid || !!busy} onClick={() => { if (valid) void runTx(txCfg(a)); }}>
        {busy ? <><span className="spin" /><span>{busy}</span></> : <span>{goLabel}</span>}
      </button>
      <p className="pin-note">{held ? t('pp.youpay') : t('pp.nofee2')}</p>
    </div>
  );
  const help = <Html as="span" className="mast-help" html={qbtn('staking', t('s.title'))} />;
  if (st === 'error' || w.isError || cfg.isError || !terms.length) return <Shell tab="stake" back="/wallet" title={t('s.title')} headerAction={help}><StakeTabs cur="new" n={openN} hq={hq} /><Html as="div" style={{ display: 'contents' }} html={errorNote()} /></Shell>;
  const notes = (paused ? note('warn', t('s.paused')) : '') + (full ? note('warn', t('s.full') + ' ' + t('s.full.none')) : '') + (max20 ? note('warn', t('s.max20'), btn(t('s.mine', { n: 20 }), { sm: true, href: '/stakes' })) : '');
  const after = (offline ? note('warn', t('s.offline')) : '') +
    (held ? hold(t('hold.stake'), { action: btn(t('s.tab.mine'), { sm: true, href: '/stakes?state=hold', id: 'hold-mine' }) }) : '') +
    (!loading && bal === 0 ? note('', t('s.zero'), QA_ROUND ? '' : '<div class="row">' + btn(t('w.deposit'), { sm: true, href: '/deposit' }) + btn(t('w.convert'), { sm: true, href: '/convert' }) + '</div>') : '');
  if(!detail)return (
    <Shell tab="stake" back="/wallet" cls="plan-shop" title={t('s.title')} headerAction={help}>
      <StakeTabs cur="new" n={openN} hq={hq}/>
      {notes&&<Html as="div" style={{display:'contents'}} html={notes}/>}
      {after&&<Html as="div" style={{display:'contents'}} html={after}/>}
      {loading||!params?<p role="status">{t('common.loading')}</p>:
        <StakePlans periods={terms} rates={rates} minimum={minStake} balance={bal}/>}
    </Shell>
  );
  return (
    <Shell tab="stake" back="/staking" previousStep={backToPlans} cls="plan-detail" title={t('s.title')} headerAction={help} pin={pin} pts={loading ? 'loading' : ''}>
      <div style={{display:'contents'}} onClick={onClick}>
        <div className="plan-chosen">
          <PlanName days={period}/>
          <button type="button" onClick={backToPlans}>{tr('상품 변경','Change plan','プラン変更','Đổi gói')}</button>
        </div>
        {notes && <Html as="div" style={{ display: 'contents' }} html={notes} />}
        <div id="full-note" hidden={!over} dangerouslySetInnerHTML={{ __html: over ? note('warn', t('s.full') + ' ' + t('s.full.room', { x: F.ctAmount(room), d: period }), btn(t('s.fix.stake', { x: F.ctAmount(room) }), { sm: true, attrs: 'data-fix="' + room + '"' })) : '' }} />
        {after && <Html as="div" style={{ display: 'contents' }} html={after} />}
        <section className="msec" id="form">
          <AmountField id="amt" label={t('s.amount')} unit="CT" value={val} onChange={setVal} disabled={blocked}
            side={loading ? skel('110px', '12px') : t('s.avail') + ' <b id="avail">' + F.ct(bal) + '</b>'} msgHtml={msgHtml} error={!!err} onMax={() => setVal(F.dec(bal))} />
        </section>
        <section className="msec stk-sum">
          <div className="plan-apr"><span>{t('s.apr')}</span><b>{shown?F.dec(r)+'%':'—'}</b></div>
          <div className="mhero" aria-live="polite">
            <h2 className="lbl" id="sum-l">{t('s.interest', { d: period })}</h2>
            <p className="fig" id="sum-v" dangerouslySetInnerHTML={{ __html: loading ? skel('170px', '40px') : sumHtml }} />
            <p className="sub" id="sum-k" hidden={!(ko && shown)}>{shown ? F.krw(interest) : ''}</p>
          </div>
          <p className="stk-lock" id="rules" dangerouslySetInnerHTML={{ __html: icon('lock', 18) + '<span>' + t('s.rules', { date: unlock }) + '</span>' }} />
        </section>
      </div>
    </Shell>
  );
}
