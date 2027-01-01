import {LogOut} from 'lucide-react';
import {confirmLogout} from '../wallet/Logout';
import {useWalletStore} from '../wallet/wallet';
import {requestPasskey} from '../wallet/returnLogin';
import { inlineText } from '../i18n/inline';
// React parts of the shell (port of App.mount, C.header, C.tabbar, toasts, sheet and live region in components.js).
// Markup and class names match the prototype, so tokens.css and components.css style them unchanged.
import { createElement, forwardRef, isValidElement, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { currentLang, t } from '../i18n';
import {homePath} from '../state/homeView';
export {homePath} from '../state/homeView';
import { CONFIG } from '../config';
import { QA_ROUND, FLASH_ENABLED } from '../api/mock/qaRound';
import { F, reduceMotion } from '../lib/fmt';
import { datelineInner, icon, skel } from './h';
import { useSheetGrip } from './useSheetGrip';
import { dropToast, sheet, useUi } from '../state/ui';
import { queryClient, useMe, usePositions, useToday, useWallet } from '../api';
import { useOffline } from '../state/app';
import { useOutbox } from '../chain/outbox/runner';
import { useScrollHeader } from './useScrollHeader';
import type { WalletInfo } from '../api/types';

/* ---------- raw HTML from the string builders ---------- */
type HtmlProps = { as?: string; html: string; className?: string; id?: string; style?: CSSProperties; [k: string]: unknown };
export const Html = forwardRef<HTMLElement, HtmlProps>(function Html({ as = 'div', html, ...rest }, ref) {
  return createElement(as as string, { ...(rest as Record<string, unknown>), ref, dangerouslySetInnerHTML: { __html: html as string } });
});
export const Icon = ({ name, size = 18, cls }: { name: string; size?: number; cls?: string }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={cls} dangerouslySetInnerHTML={{ __html: icon(name, size).replace(/^<svg[^>]*>|<\/svg>$/g, '') }} />
);

// Keep each step mounted when a pick is queued, confirmed or undone.
export function DaySteps({ states }: { states: string[] }) {
  const n = states.filter(s => s === 'pend' || s === 'done').length;
  return <div className="day5" id="day5" role="img" aria-label={t('h.prog.sr', { n })}>
    {[0, 1, 2, 3, 4].map(i => <i key={i} className={states[i] ? 'is-' + states[i] : undefined} />)}
  </div>;
}

/** The same last choice is shown while undo is available on the deck and after the fifth pick. */
export function LastChoice({ n, dir, answer }: { n: number; dir?: 'l' | 'r' | null; answer?: string }) {
  return <span className="pickbar-msg last-choice" id="pick-msg">
    <span className="choice-number">{t('h.pickedNumber', { n })}</span>
    {answer && <strong className={'choice-value pk--' + dir}><Icon name="check" size={18} />{answer}</strong>}
  </span>;
}

/* ---------- buttons and controls ---------- */
export interface BtnProps {
  kind?: 'primary' | 'ghost' | 'danger' | 'onband' | 'onink';
  block?: boolean; sm?: boolean; cls?: string; loading?: boolean; busy?: string | null;
  icon?: string; id?: string; to?: string; href?: string; ext?: boolean; disabled?: boolean;
  onClick?: () => void; children?: ReactNode; attrs?: Record<string, string | boolean | undefined>;
}
export function Btn(p: BtnProps) {
  const cls = 'btn' + (p.kind ? ' btn-' + p.kind : '') + (p.block ? ' btn-block' : '') + (p.sm ? ' btn-sm' : '') + (p.cls ? ' ' + p.cls : '') + (p.busy ? ' is-busy' : '');
  const inner = p.busy ? (<><span className="spin" /><span>{p.busy}</span></>) : (
    <>{p.loading && <span className="spin" />}{p.icon && <Icon name={p.icon} size={18} />}<span>{p.children}</span></>
  );
  if (p.to && !p.disabled) return <Link className={cls} to={p.to} id={p.id} data-rr="" {...p.attrs}>{inner}</Link>;
  if (p.href && !p.disabled) return <a className={cls} href={p.href} id={p.id} target={p.ext ? '_blank' : undefined} rel={p.ext ? 'noopener' : undefined} {...p.attrs}>{inner}</a>;
  return <button type="button" className={cls + (p.loading ? ' is-loading' : '')} id={p.id} disabled={p.disabled || !!p.busy} onClick={p.onClick} {...p.attrs}>{inner}</button>;
}

export function Seg<V extends string>({ items, value, onChange, label, disabled, lang }: { items: { label: string; value: V }[]; value: V; onChange: (v: V) => void; label: string; disabled?: boolean; lang?: boolean }) {
  return (
    <div className={lang ? "seg lang-options" : "seg"} role="group" aria-label={label}>
      {items.map((it) => (
        <button key={it.value} type="button" className="seg-btn" data-value={it.value} aria-pressed={it.value === value} disabled={disabled} lang={lang ? it.value : undefined} onClick={() => onChange(it.value)}>{it.label}</button>
      ))}
    </div>
  );
}

/** C.amount: label row, the field box with its unit and Max, and the message line */
export function AmountField(p: {
  id: string; label: string; unit: string; value: string; onChange: (v: string) => void; side?: string; msg?: ReactNode; msgHtml?: string; error?: boolean;
  disabled?: boolean; mode?: 'decimal' | 'numeric'; onMax?: () => void; max?: boolean;
}) {
  return (
    <div className="field">
      <div className="field-label"><label htmlFor={p.id}><b>{p.label}</b></label>{p.side !== undefined && <span dangerouslySetInnerHTML={{ __html: p.side }} />}</div>
      <div className={'field-box field-box--fig' + (p.error ? ' is-error' : '') + (p.disabled ? ' is-off' : '')}>
        <input id={p.id} name={p.id} type="text" inputMode={p.mode || 'decimal'} autoComplete="off" spellCheck={false} placeholder="0" value={p.value} disabled={p.disabled}
          aria-describedby={p.id + '-msg'} aria-invalid={p.error ? 'true' : 'false'} onChange={(e) => p.onChange(e.target.value)} />
        <span className="field-unit">{p.unit}</span>
        {p.max !== false && <button type="button" className="field-max" data-max={p.id} disabled={p.disabled} onClick={p.onMax}>{t('s.max')}</button>}
      </div>
      {p.msgHtml !== undefined
        ? <div className={'field-msg' + (p.error ? ' is-error' : '')} id={p.id + '-msg'} aria-live="polite" dangerouslySetInnerHTML={{ __html: p.msgHtml }} />
        : <div className={'field-msg' + (p.error ? ' is-error' : '')} id={p.id + '-msg'} aria-live="polite">{p.msg}</div>}
    </div>
  );
}

/* ---------- a figure that rolls to its new value (App.countTo); a new target retargets from where the figure is ---------- */
export function useRoll(target: number, fmt: (n: number) => string, dur = 260): string {
  const [shown, setShown] = useState(target);
  const cur = useRef(target);
  useEffect(() => {
    const from = cur.current;
    if (from === target) return;
    if (from === undefined || target === undefined) { setShown(target); return; }
    if (reduceMotion()) { cur.current = target; setShown(target); return; }
    const t0 = performance.now(); let raf = 0;
    const step = (now: number) => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 4); cur.current = from + (target - from) * e; setShown(cur.current); if (k < 1) raf = requestAnimationFrame(step); else cur.current = target; };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return fmt(shown);
}

/* ---------- count up (App.countTo) ---------- */
export function useCountUp(target: number | undefined, fmt: (n: number) => string = F.pts): [string, boolean] {
  const [shown, setShown] = useState(target);
  const [pulse, setPulse] = useState(false);
  const prev = useRef(target);
  useEffect(() => {
    const from = prev.current; prev.current = target;
    if (from === target) return;
    if (from === undefined || target === undefined) { setShown(target); return; }
    if (reduceMotion()) { setShown(target); return; }
    setPulse(true); setTimeout(() => setPulse(false), 220);
    const t0 = performance.now(); let raf = 0;
    const step = (now: number) => { const k = Math.min(1, (now - t0) / 400), e = 1 - Math.pow(1 - k, 3); setShown(from + (target - from) * e); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return [fmt(shown ?? target ?? 0), pulse];
}

/** the newest data of a read that is already in the cache (any key of that name): what stands in while the same read loads again */
export function latest<T>(name: string): T | undefined {
  const all = queryClient.getQueryCache().findAll({ predicate: (q) => q.queryKey[0] === name && q.state.data !== undefined });
  all.sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
  return all[0]?.state.data as T | undefined;
}

/* ---------- masthead ---------- */
export type PtsState = '' | 'loading' | 'pending' | 'hits' | 'stale';
function AppMenu() {
  const signedIn = useWalletStore(s=>s.authenticated) && !(QA_ROUND && CONFIG.mockWallet);
  const stake = useStakeTab();
  const loc = useLocation();
  const tr = inlineText(currentLang());
  const groups = [
    { heading:tr('예측과 기록','Predictions','予想と記録','Dự đoán và kết quả'), links:[
      ['/results','list',t('daily.history')],
      ['/insights?view=report','chartRing',tr('내 성적표','My report','成績表','Thành tích')],
      ['/oracle','shield',t('daily.verify')], ['/data','chart',tr('참여 통계','Participation stats','参加データ','Số liệu tham gia')],
    ]},
    { heading:tr('참여와 보상','Activities and rewards','参加と報酬','Hoạt động và thưởng'), links:[
      ...(FLASH_ENABLED ? [['/live','bolt',t('flash.title')]] : []),
      ['/missions','check',t('tab.missions')], [stake.href,'lock',t('tab.stake')],
      ['/rewards','coin',tr('매일 받는 포인트','Daily rewards','毎日の報酬','Điểm mỗi ngày')],
      ['/friends','podium',t('battle.title')], ['/invite','share',t('inv.title')],
    ]},
  ];
  const current = loc.pathname + (loc.pathname==='/insights' && new URLSearchParams(loc.search).get('view')==='report' ? '?view=report' : '');
  return <>
    <div className="menu-title"><h2>{t('hd.menu')}</h2>
      <button type="button" aria-label={t('common.close')} onClick={()=>sheet.close()}><Icon name="x" size={22}/></button>
    </div>
    <nav className="quick-menu studio-menu" aria-label={t('hd.menu')}>
      {QA_ROUND && CONFIG.mockWallet && <a href="/login?topics=1" data-rr="" onClick={requestPasskey}><Icon name="lock" size={20}/>{tr('로그인','Sign in','ログイン','Đăng nhập')}</a>}
      <Link to="/profile" onClick={()=>sheet.close()} aria-current={current==='/profile'?'page':undefined}>
        <Icon name="user" size={20}/>{t('hd.profile')}<Icon name="chev" size={18}/>
      </Link>
      {groups.map(({heading,links})=><div key={heading} className="studio-group">
        <h3>{heading}</h3>
        {links.map(([href,icon,label])=><Link key={href} to={href} aria-current={current===href?'page':undefined} onClick={()=>sheet.close()}>
          <Icon name={icon} size={19}/>{label}
        </Link>)}
      </div>)}
      {signedIn && <button type="button" className="menu-logout" onClick={confirmLogout}>
        <LogOut size={20} aria-hidden="true"/>{t('p.logout')}
      </button>}
    </nav>
  </>;
}

function PageHeading({back,title,previousStep}:{back:string;title?:string;previousStep?:()=>void}) {
  const nav = useNavigate();
  const loc = useLocation();
  const onBack = (e:React.MouseEvent) => {
    if (previousStep) { e.preventDefault(); previousStep(); return; }
    if ((window.history.state?.idx ?? 0) > 0 && !/[?&]state=/.test(loc.search)) {
      e.preventDefault(); nav(-1);
    }
  };
  return <div className="page-heading">
    <Link className="mast-back" to={back} aria-label={t('hd.back')} onClick={onBack} data-rr=""><Icon name="back" size={22}/></Link>
    <h1>{title}</h1>
  </div>;
}

// Public documents share the same bar without subscribing to wallet or account data.
function Mast({heading,home,children}:{heading?:ReactNode;home?:ReactNode;children:ReactNode}) {
  const bar = useScrollHeader(useLocation().pathname);
  return <header className={heading ? 'mast mast--detail' : 'mast'} ref={bar}>
    <div className="mast-in">
      {heading ?? home}
      <div className="mast-end">{children}</div>
    </div>
  </header>;
}

export function Header({ pts = '', points, heading, action }: { pts?: PtsState; points?: number; heading?: ReactNode; action?: ReactNode }) {
  const menuOpen = useUi(s => isValidElement(s.sheet?.content) && s.sheet.content.type === AppMenu);
  const w = useWallet();
  const wd = w.data ?? (QA_ROUND ? undefined : latest<WalletInfo>('wallet'));
  const loading = pts === 'loading' || (points === undefined && !wd);
  const value = points ?? wd?.points ?? 0;
  const [txt, pulse] = useCountUp(loading ? undefined : value);
  const hit = wd?.pendingHit;
  const label = loading ? t('hd.points.loading') : t('hd.points', { p: F.pts(value) }) + (pts === 'pending' ? ' ' + t('hd.points.pending') : pts === 'hits' && hit ? ' ' + t('hd.points.hits', { n: hit.points, time: F.time(hit.landsAt) }) : pts === 'stale' ? ' ' + t('hd.points.stale') : '');
  const homeHref = homePath();
  const plateRef = useRef<HTMLSpanElement>(null);
  usePlateFit(plateRef, '.mast-end', []);
  return (
    <Mast heading={heading} home={<Link className="mast-home" to={homeHref} aria-label={t('hd.home')} data-rr="">
      <span className="plate" translate="no" ref={plateRef}><img src="/assets/cojam-mark.svg" alt="" width={28} height={28} /><span>{t('daily.brand')}</span></span>
    </Link>}>
      {action ?? <Link className={'pts' + (pulse ? ' is-pulse' : '')} id="pts" to="/wallet" aria-label={label} data-rr="">
        <span className="pts-in">
          {loading ? <span dangerouslySetInnerHTML={{ __html: skel('44px', '12px') }} style={{ display: 'contents' }} /> : (
            <>{pts === 'pending' && <span className="spin" />}<span id="pts-val">{txt}</span>{pts === 'hits' && hit && <span className="pts-tag">+{hit.points}</span>}{pts === 'stale' && <span className="pts-dot" />}</>
          )}
        </span>
      </Link>}
      <button className="menu-toggle" type="button" aria-label={t('hd.menu')} aria-haspopup="dialog" aria-controls="sheet" aria-expanded={menuOpen}
        onClick={() => sheet.open(<AppMenu/>,{label:t('hd.menu')})}>
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/></svg>
      </button>
    </Mast>
  );
}
/** The nameplate gives way to the mark alone when its words do not fit (any bar that carries it: the masthead, the system bar) */
export function usePlateFit(ref: React.RefObject<HTMLElement | null>, watch?: string, deps: unknown[] = []) {
  useLayoutEffect(() => {
    const pl = ref.current; if (!pl) return;
    const box = pl.closest('.mast-home') as HTMLElement | null;
    const fit = () => {
      pl.classList.remove('is-mark'); const sp = pl.querySelector('span');
      if ((sp && sp.scrollWidth > sp.clientWidth + 1) || (box && box.scrollWidth > box.clientWidth + 1)) pl.classList.add('is-mark');
    };
    fit();
    window.addEventListener('resize', fit);
    void document.fonts?.ready.then(fit);
    document.fonts?.addEventListener?.('loadingdone', fit);
    const end = watch ? pl.closest('.mast-in, .gate-bar')?.querySelector(watch) : null;
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fit()) : null; if (ro && end) ro.observe(end);
    return () => { ro?.disconnect(); window.removeEventListener('resize', fit); document.fonts?.removeEventListener?.('loadingdone', fit); };
  }, deps); // eslint-disable-line
}
/* ---------- tab bar: the section index ---------- */
const TABS = [
  { id: 'home', icon: 'cards', href: homePath },
  { id: 'insights', icon: 'chartRing', href: () => '/insights' },
  { id: 'rank', icon: 'podium', href: () => '/ranking' },
  FLASH_ENABLED ? { id: 'flash', icon: 'bolt', href: () => '/live' }
    : { id: 'missions', icon: 'list', href: () => '/missions' },
  { id: 'wallet', icon: 'wallet', href: () => '/wallet' },
];
const TAB_ORDER: Record<string, number> = { home: 0, results: 1, insights: 1, rank: 2, flash: 3, missions: FLASH_ENABLED ? 4 : 3, stake: 4, wallet: 4 };
export type Badges = Partial<Record<'home' | 'results' | 'stake', 'dot' | number | 0>>;
export const SEEN_KEY = 'cjp.seen';
/** the player's stakes as the tab bar needs them: where the Staking tab opens, and whether any stake is unlocked (CT ready) */
export function useStakeTab(enabled = true): { href: string; ready: boolean } {
  const pos = usePositions(enabled);
  const w = useWallet(enabled);
  const list = pos.data?.positions;
  const now = Date.now();
  const ready = !!list?.some((p) => !p.closed && now >= p.start + p.lockDays * 86400000);
  const any = list ? list.length > 0 : (w.data?.openStakes ?? 1) > 0;
  return { href: any ? '/stakes' : '/staking', ready };
}
export function useBadges(over?: Badges, enabled = true): Badges {
  // a bare screen (log in, the legal pages, the public data room) has no tab bar: it reads nothing that needs a sign in
  const today = useToday(enabled);
  const me = useMe(enabled);
  const stake = useStakeTab(enabled);
  const items = useOutbox((s) => s.items);
  const answered = today.data ? today.data.markets.filter((m) => m.choice.chain || items.some((i) => i.marketId === m.marketId && i.state !== 'failed')).length : 5;
  let seen = false; try { seen = sessionStorage.getItem(SEEN_KEY) === '1'; } catch { /* */ }
  const b: Badges = { home: today.data && today.data.state === 'open' && answered < 5 && !me.data?.frozen ? 'dot' : 0, results: seen ? 0 : me.data?.stats.newAnswers || 0, stake: stake.ready ? 'dot' : 0 };
  // the badges follow the session: no "predictions left" once the five are picked, no "new answers" once Results was opened
  const out = { ...b, ...over };
  if (answered >= 5) out.home = 0;
  if (seen) out.results = 0;
  return out;
}
export function TabBar({ current, badges }: { current?: string; badges: Badges }) {
  const { pathname, search } = useLocation();
  const from = new URLSearchParams(search).get('from');
  const sections: Record<string,string> = { '/invite':from==='friends'?'rank':from==='wallet'?'wallet':'missions', '/friends':'rank', '/oracle':'insights', '/share':from==='done'?'home':'insights', '/data':'insights', '/rewards':'missions' };
  current = sections[pathname] ?? (current === 'stake' ? 'wallet' : current === 'results' ? 'insights' : current);
  if (FLASH_ENABLED && current === 'missions') current = 'wallet';
  const active = current ? TAB_ORDER[current] : undefined;
  const [previous] = useState(() => {
    try { return Number(sessionStorage.getItem('cjp.prevTab') ?? active); } catch { return active; }
  });
  useLayoutEffect(() => { if (active != null) try { sessionStorage.setItem('cjp.prevTab', String(active)); } catch { /* private */ } }, [active]);
  return (
    <nav className="tb" aria-label={t('nav.tabs')}>
      {TABS.map((tb) => {
        const href = tb.href();
        const source = tb.id === 'insights' ? 'results' : tb.id === 'wallet' ? 'stake' : tb.id;
        const b = source === 'results' && current === 'insights' ? 0 : badges[source as keyof Badges];
        const said = b === 'dot' ? t('tab.badge.' + source) : typeof b === 'number' && b > 0 ? t('tab.badge.results', { n: b }) : '';
        return (
          <Link key={tb.id} to={href} data-tab={tb.id} style={current === tb.id && active != null && previous != null && Number.isFinite(previous) ? { '--travel': previous - active } as CSSProperties : undefined} aria-current={tb.id === current ? 'page' : undefined} data-rr="">
            <span className="tb-ic">
              <Icon name={tb.id === current ? tb.icon + 'On' : tb.icon} size={22} />
              {b === 'dot' && <span className="tb-dot" />}
              {typeof b === 'number' && b > 0 && <span className="tb-n" aria-hidden="true">{b > 9 ? '9+' : b}</span>}
            </span>
            <span>{t('tab.' + tb.id)}</span>
            {said && <span className="sr-only">, {said}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

export function OffBar() {
  const [since] = useState(() => Date.now() - 23 * 60000);
  return <div className="offbar" role="status"><Icon name="offline" size={16} /><div>{t('off.bar')}<small>{t('off.last', { time: F.date(since, true) })}</small></div></div>;
}

/** the dateline: date, issue and one live fact of the screen */
export const Dateline = ({ live, cls }: { live?: string; cls?: string }) => <div className={'dateline' + (cls ? ' ' + cls : '')} dangerouslySetInnerHTML={{ __html: datelineInner(live) }} />;

// These pairs navigate to a new screen, so the old switch does not survive the route.
let previousPath = '';
const pairedViews: Record<string,string> = {'/':'/list', '/list':'/', '/staking':'/stakes', '/stakes':'/staking', '/wallet':'/missions', '/missions':'/wallet'};

/* ---------- the screen shell (App.mount) ---------- */
export interface ShellProps {
  headerAction?: ReactNode; previousStep?: () => void;
  tab?: string; back?: string; title?: string; docTitle?: string; head?: ReactNode; pin?: ReactNode; bare?: boolean; offline?: boolean;
  /** the dateline's live cell (HTML); the dateline shows on every tab root (not on sub pages, bare or raw screens) */
  live?: string; noDateline?: boolean;
  pts?: PtsState; points?: number; me?: boolean; badges?: Badges; cls?: string; raw?: ReactNode; children?: ReactNode;
}
export function Shell(p: ShellProps) {
  const off = useOffline();
  const offline = p.offline ?? off;
  const badges = useBadges(p.badges, !p.bare);
  const appRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const loc = useLocation();
  useEffect(() => { document.title = (p.docTitle || p.title || 'Cojam') + ' | Cojam Daily'; }, [p.docTitle, p.title]);
  useEffect(() => { useUi.setState({ bare: !!p.bare }); }, [p.bare]);
  useEffect(() => { if (p.tab === 'results' || p.tab === 'insights') { try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* */ } } }, [p.tab]);
  /* a section change is a quick page turn (under 200 ms, on the content only, never on the chrome): a tab further right comes
     from the right, a sub page comes from the right, going back comes from the left; the same section again only settles */
  useLayoutEffect(() => {
    if (pairedViews[loc.pathname] === previousPath && !reduceMotion()) {
      mainRef.current?.querySelector('.mtabs')?.setAttribute('data-slide-in', '');
    }
    previousPath = loc.pathname;
    const now = { i: p.tab && TAB_ORDER[p.tab] !== undefined && !p.back ? TAB_ORDER[p.tab] : 5, sub: !!p.back || !!p.bare };
    let was: { i: number; sub: boolean } | null = null;
    try { was = JSON.parse(sessionStorage.getItem('cjp.nav') || 'null'); sessionStorage.setItem('cjp.nav', JSON.stringify(now)); } catch { /* */ }
    const dir = !was ? 'same' : now.sub && !was.sub ? 'fwd' : !now.sub && was.sub ? 'back' : now.i > was.i ? 'fwd' : now.i < was.i ? 'back' : 'same';
    if (mainRef.current && !reduceMotion()) mainRef.current.setAttribute('data-in', dir);
  }, [loc.pathname]); // eslint-disable-line
  // the page's bottom padding equals the height of the pinned bar; a bar taller than a quarter of the view unpins (App.pinFit)
  useLayoutEffect(() => {
    const app = appRef.current; if (!app || !p.pin) return;
    const fit = () => {
      const pin = app.querySelector(':scope > .pin') as HTMLElement | null; if (!pin) { app.style.setProperty('--pin-h', '0px'); return; }
      pin.classList.remove('is-flow'); const big = pin.offsetHeight > innerHeight * 0.25; pin.classList.toggle('is-flow', big);
      app.style.setProperty('--pin-h', (big ? 0 : pin.offsetHeight) + 'px');
    };
    fit();
    const pin = app.querySelector(':scope > .pin');
    const ro = new ResizeObserver(fit); if (pin) ro.observe(pin);
    window.addEventListener('resize', fit);
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); };
  });
  const heading = p.back ? <PageHeading back={p.back} title={p.title} previousStep={p.previousStep}/> : null;
  const showDateline = !!p.live && !p.back && !p.bare && !p.raw && !p.noDateline;
  return (
    <>
      <a className="skip" href="#main" data-rr="">{t('nav.skip')}</a>
      <div ref={appRef} className={'app' + (p.back ? ' app--detail' : '') + (p.pin ? ' app--pin' : '') + (p.bare ? ' app--bare' : '') + (p.cls ? ' ' + p.cls : '')}>
        {p.bare
          ? heading && <Mast heading={heading}>{p.headerAction}</Mast>
          : <Header pts={p.pts} points={p.points} heading={heading} action={p.headerAction} />}
        {offline && !p.bare && <OffBar />}
        <main id="main" tabIndex={-1} ref={mainRef}>
          {p.raw ?? (<>{showDateline && <Dateline live={p.live} />}{p.head && <section className="ph">{p.head}</section>}<div className="pg">{p.children}</div></>)}
        </main>
        {p.pin}
        {!p.bare && <TabBar current={p.tab} badges={badges} />}
      </div>
    </>
  );
}

/* ---------- toasts, sheet, live region (rendered once, beside .app) ---------- */
export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const bare = useUi((s) => s.bare);
  const cur = toasts[0];
  const [out, setOut] = useState(false);
  useEffect(() => {
    if (!cur) return;
    setOut(false);
    // a toast with an action stays 8 s (the update notice sets its own time); a tap anywhere else lets it go
    const tm = setTimeout(() => setOut(true), cur.o.ms || (cur.o.btn ? 8000 : 4000));
    const away = (e: PointerEvent) => { if (!(e.target as Element)?.closest?.('.toast')) setOut(true); };
    if (cur.o.btn) document.addEventListener('pointerdown', away, true);
    return () => { clearTimeout(tm); document.removeEventListener('pointerdown', away, true); };
  }, [cur?.id]);
  useEffect(() => { if (!out || !cur) return; const tm = setTimeout(() => dropToast(cur.id), 200); return () => clearTimeout(tm); }, [out, cur?.id]);
  return (
    <div className={'toasts' + (bare ? ' is-bare' : '')} id="toasts" role="status" aria-live="polite">
      {cur && (
        <div className={'toast' + (out ? ' is-out' : '')} key={cur.id}>
          <span dangerouslySetInnerHTML={{ __html: cur.msg }} />
          {cur.o.btn && <button type="button" onClick={() => { cur.o.fn?.(); setOut(true); }}>{cur.o.btn}</button>}
        </div>
      )}
    </div>
  );
}
export function LiveRegion() { const msg = useUi((s) => s.live); return <div className="sr-only" id="live" aria-live="polite">{msg}</div>; }

export function SheetRoot() {
  const s = useUi((x) => x.sheet);
  const [shown, setShown] = useState<typeof s>(null);
  const ref = useRef<HTMLDivElement>(null);
  const grip = useSheetGrip(ref, s?.seq);
  const lastFocus = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!ref.current) return;
    ref.current.inert = !s;
    if (s) ref.current.scrollTop = 0;
  }, [s?.seq]);
  useEffect(() => {
    const app = document.querySelector('.app');
    if (s) {
      if (!shown || !ref.current?.contains(document.activeElement)) lastFocus.current = document.activeElement;
      setShown(s); app?.setAttribute('inert', '');
      const focus = requestAnimationFrame(() => {
        if (!ref.current?.contains(document.activeElement)) ref.current?.focus({preventScroll:true});
      });
      return () => cancelAnimationFrame(focus);
    } else {
      app?.removeAttribute('inert');
      if (shown) { if (lastFocus.current instanceof HTMLElement && lastFocus.current.isConnected) lastFocus.current.focus({preventScroll:true}); const tm = setTimeout(() => setShown(null), 260); return () => clearTimeout(tm); }
    }
  }, [s]);
  useLayoutEffect(() => {
    const h = ref.current?.querySelector('h2');
    if (h) { h.id = 'sheet-h'; ref.current!.setAttribute('aria-labelledby', 'sheet-h'); } else ref.current?.removeAttribute('aria-labelledby');
  });
  const c = (s || shown)?.content;
  return (
    <div className={'sheet-root' + (s ? ' is-open' : shown ? ' is-closing' : '')} id="sheet-root">
      <div className="sheet-scrim" data-sheet-scrim="" onClick={() => { if (sheet.closable()) sheet.close(); }} />
      <div className="sheet" id="sheet" role="dialog" aria-modal="true" tabIndex={-1} ref={ref} aria-label={(s || shown)?.o.label}>
        <div className="sheet-grip" data-grip="" {...grip} aria-hidden="true" />
        {typeof c === 'string' ? <div style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: c }} /> : c}
      </div>
    </div>
  );
}

/* ---------- countdown and ticker as React (for parts React owns) ---------- */
export function useNow(every = 1000) {
  const [n, setN] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setN(Date.now()), every); return () => clearInterval(i); }, [every]);
  return n;
}
