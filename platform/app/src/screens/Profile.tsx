import {PageSkeleton} from '../ui/PageSkeleton';
import {getHomeView, saveHomeView} from '../state/homeView';
import {PushSettings} from '../push/PushSettings';
import {Bell, ChevronDown, UserRound, UsersRound, SlidersHorizontal} from 'lucide-react';
import {confirmLogout} from '../wallet/Logout';
import {requestPasskey} from '../wallet/returnLogin';
import './profile.css';
import MemberSupport from './MemberSupport';
import { inlineText } from '../i18n/inline';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {useQAInfo} from '../extra/useExtra';
import { useQueryClient } from '@tanstack/react-query';
import { api, useConfig, useInvite, useMe, useWallet } from '../api';
import { ApiError } from '../api/errors';
import { LANGS, LANG_NAMES, setLang, t, useLang, type Lang } from '../i18n';
import { esc, F } from '../lib/fmt';
import { addr, btn, contact, icon, qbtn, tag } from '../ui/h';
import { Html, Icon, Seg, Shell } from '../ui/kit';
import { useHold, useOffline, usePreset } from '../state/app';
import { live, sheet, toast } from '../state/ui';
import { loadPlayKey } from '../chain/playKey';
import { ExportWallet } from '../wallet/ExportWallet';
import { PasskeySettings } from '../wallet/PasskeySettings';
import { inNativeApp } from '../lib/native';
import { WinSettings } from '../flash/WinSettings';
import { FLASH_ENABLED, QA_ROUND } from '../api/mock/qaRound';
import { useWalletStore } from '../wallet/wallet';
import { CONFIG } from '../config';
import { DESIGN } from '../api/mock';

function validate(v: string): string {
  if (v === '') return '';
  if (/\*|fuck|shit/i.test(v)) return 'p.name.e.word';
  if (v.length < 2 || v.length > 20 || v !== v.trim()) return 'p.name.e.len';
  if (!/^[\p{L}\p{N} _.]+$/u.test(v)) return 'p.name.e.chars';
  if (/^0x[0-9a-f]+$/i.test(v) || /cojam|admin/i.test(v)) return 'p.name.e.staff';
  return '';
}
const linkRow = (label: string, href: string, ext?: boolean) => '<a class="rowlink" href="' + href + '"' + (ext ? ' target="_blank" rel="noopener"' : '') + '><span>' + label + '</span>' + icon(ext ? 'ext' : 'chev', 18) + '</a>';

/** the invite code sheet: Apply checks the code; only a code that passed shows "Link this code", and linking is final */
export function CodeSheet({ preset, own, onLinked }: { preset?: string; own: string; onLinked: (name: string) => void }) {
  const offline = useOffline() || usePreset() === 'code-offline';
  const [val, setVal] = useState(preset || '');
  const [state, setState] = useState<{ kind: '' | 'checking' | 'ok' | 'error'; key?: string; name?: string }>({ kind: '' });
  const [linking, setLinking] = useState(false);
  const norm = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  const check = async (now?: boolean) => {
    const v = norm(val); setVal(v); if (!v || state.kind === 'checking') return;
    if (offline) return setState({ kind: 'error', key: 'o.code.offline' });
    if (v.length < 6) return setState({ kind: 'error', key: 'o.code.short' });
    if (v === own) return setState({ kind: 'error', key: 'o.code.own' });
    if (!now) setState({ kind: 'checking' });
    try {
      const r = await api.inviteLookup(v);
      setState(r.valid ? { kind: 'ok', name: r.inviterName } : { kind: 'error', key: 'o.code.unknown' });
    } catch { setState({ kind: 'error', key: 'o.code.offline' }); }
  };
  useEffect(() => { if (preset) void check(true); }, []);
  const link = async () => {
    if (state.kind !== 'ok' || linking) return;
    setLinking(true);
    try { const r = await api.inviteRedeem(norm(val)); sheet.close(); onLinked(r.inviterName); }
    catch (e) {
      const c = (e as ApiError).code;
      setState({ kind: 'error', key: c === 'INVITE_OWN' ? 'o.code.own' : c === 'INVITE_UNKNOWN' ? 'o.code.unknown' : c === 'INVITE_SHORT' ? 'o.code.short' : c === 'NETWORK' ? 'o.code.offline' : 'o.code.unknown' });
    } finally { setLinking(false); }
  };
  const ok = state.kind === 'ok';
  const msg = state.kind === 'checking' ? '<span class="spin"></span><span>' + t('o.code.checking') + '</span>'
    : state.kind === 'error' ? icon('warn', 16) + '<span>' + t(state.key!) + '</span>'
      : ok ? icon('check', 16) + '<span>' + t('p.code.ok', { name: '<b translate="no">' + esc(state.name || '') + '</b>' }) + '</span>' : '';
  return (
    <>
      <h2>{t('p.code.h')}</h2>
      <p className="sheet-lead">{t('p.code.lead')}</p>
      <div className="onb-code">
        <div className={'field-box field-box--text' + (ok ? ' is-ok' : '') + (state.kind === 'error' ? ' is-error' : '')}>
          <input id="code" name="invite-code" type="text" inputMode="text" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="done" maxLength={8}
            placeholder={t('o.code.ph')} value={val} readOnly={ok} aria-label={t('p.code.label')} aria-describedby="code-msg" aria-invalid={state.kind === 'error' ? 'true' : undefined}
            onChange={(e) => { setVal(norm(e.target.value)); setState({ kind: '' }); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void check(); } }} />
          <button type="button" className="field-max" id="code-apply" disabled={!val || state.kind === 'checking'} onClick={() => { if (ok) { setState({ kind: '' }); } else void check(); }}>{ok ? t('o.code.change') : t('o.code.apply')}</button>
        </div>
        <div className={'onb-code-msg' + (state.kind && state.kind !== 'checking' ? ' is-' + state.kind : '')} id="code-msg" aria-live="polite" dangerouslySetInnerHTML={{ __html: msg }} />
      </div>
      <div className="sheet-acts">
        <button type="button" className="btn btn-primary btn-block" id="code-link" hidden={!ok} onClick={link}>{linking && <span className="spin" />}<span>{t('p.code.link')}</span></button>
        <button type="button" className="btn btn-ghost btn-block" data-sheet-close=""><span>{t('common.cancel')}</span></button>
      </div>
    </>
  );
}

export default function Profile() {
  const st = usePreset();
  const nav = useNavigate();
  const info=useQAInfo();
  const qc = useQueryClient();
  const me = useMe();
  const w = useWallet();
  const inv = useInvite();
  const cfg = useConfig();
  const held = useHold() || st === 'hold';
  const { lang } = useLang();
  const d = me.data;
  const [name, setName] = useState(st === 'nameerror' ? 'cojam_admin' : st === 'nameword' ? 'f**k' : '');
  const [savedName, setSavedName] = useState<string | null>(null);
  const [linked, setLinked] = useState<string | null>(null);
  const [view, setView] = useState(getHomeView);
  const [device, setDevice] = useState<{ until?: number; state: 'ready' | 'notset' | 'other' } | null>(null);
  const init = useRef(false);
  useEffect(() => { if (d && !init.current) { init.current = true; if (!name) setName(d.name || ''); } }, [d]);
  useEffect(() => {
    if (st === 'notset') return setDevice({ state: 'notset' });
    if (st === 'otherdevice') return setDevice({ state: 'other' });
    void loadPlayKey().then((k) => setDevice(k?.expiresAt ? { state: 'ready', until: k.expiresAt * 1000 } : CONFIG.mockApi ? { state: 'ready', until: Date.now() + 30 * 86400000 } : { state: 'notset' }));
  }, [st]);

  const current = savedName ?? d?.name ?? '';
  const nameExample = inlineText(lang)('예) 달빛고래', 'e.g. MoonWhale', '例）月のくじら', 'Ví dụ như Mây');
  const [taken, setTaken] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const err = taken ? 'pp.name.taken' : validate(name);
  const canSave = !!d && !savingName && !err && name !== current;
  const save = async () => {
    if (!canSave) return;
    setSavingName(true);
    try {
      await api.patchMe({ name });
      setSavedName(name);
      toast(t(name ? 'p.name.saved' : 'pp.name.removed'));
      void qc.invalidateQueries({ queryKey: ['me'] });
    } catch (e) {
      if (/TAKEN|EXISTS|DUPLICATE/i.test((e as ApiError)?.code || '')) setTaken(true);
      else toast(inlineText(lang)('이름을 저장하지 못했어요. 다시 시도해 주세요.', 'Couldn’t save your name. Try again.',
        '名前を保存できませんでした。もう一度お試しください。', 'Không lưu được tên. Vui lòng thử lại.'));
    } finally {
      setSavingName(false);
    }
  };
  const ownCode = inv.data?.code || (CONFIG.mockApi && !QA_ROUND ? DESIGN.invite.code : '');
  const codePreset: Record<string, string> = { 'code-valid': 'DALGONA4', 'code-unknown': 'KAIA999', 'code-own': ownCode, 'code-offline': 'DALGONA4' };
  const signedUp = d ? Date.parse(d.signedUpAt) : 0;
  const within = !!d && !d.referrer && Date.now() - signedUp < 24 * 3600000;
  const inviter = linked || (st === 'code-linked' ? 'dalgona' : d?.referrer?.name || null);
  const codeState: '' | 'open' | 'linked' = inviter && (QA_ROUND || linked || st === 'code-linked' || within) ? 'linked' : within ? 'open' : '';
  const openCode = (preset?: string) => sheet.open(<CodeSheet preset={preset} own={ownCode} onLinked={(n) => { setLinked(n); toast(t('p.code.done', { name: n })); void qc.invalidateQueries({ queryKey: ['me'] }); }} />);
  useEffect(() => {
    if (!d) return;
    const incoming=new URLSearchParams(location.search).get('invite');
    if(QA_ROUND && incoming && /^[PD][A-F0-9]{7}$/.test(incoming)){
      if(codeState==='open')openCode(incoming);
      else if(!inviter)toast(inlineText(lang)('가입 후 24시간이 지나 초대 코드를 등록할 수 없어요.','The 24-hour invitation window has closed.','登録から24時間を過ぎたため、招待コードを登録できません。','Đã quá 24 giờ kể từ khi đăng ký nên không thể nhập mã mời.'));
    }
    if (codeState === 'open' && /^code-/.test(st) && st !== 'code-open') openCode(codePreset[st]);
    if (st === 'logout') confirmLogout();
    if (st === 'saved') toast(t('p.name.saved'));
    if (st === 'update') toast(t('toast.update'), { btn: t('toast.reload'), fn: () => location.reload(), key: 'update', ms: 60_000 });
    if (st === 'session') sheet.open('<div class="sheet-state"><div class="sheet-ic">' + icon('lock', 28) + '</div><h2>' + t('p.session.h') + '</h2><p class="sheet-lead">' + t('p.session.b') + '</p></div><div class="sheet-acts">' + btn(t('p.session.btn'), { kind: 'primary', block: true, href: '/login' }) + '</div>', { closable: false });
  }, [!!d, st]);

  const login=useWalletStore(state=>state.loginKind);
  const label=login==='telegram'?'Telegram':login==='wallet'?inlineText(lang)('외부 지갑','External wallet','外部ウォレット','Ví ngoài'):d?.email;
  const a = d?.wallet || w.data?.address || '';
  const nm = current || (a ? F.short(a) : '');
  const rank = d?.stats.weekRank ?? null;
  const summary = [
    [rank ? t('p.rank') : t('p.norank'), rank && !held ? F.int(rank) : '–'],
    [t('r.week'), F.pts(d?.stats.weekPoints || 0)],
    [t('p.pts'), F.pts(w.data?.points ?? d?.stats.points ?? 0)],
  ];
  const hLeft = Math.max(1, Math.ceil(24 - (Date.now() - signedUp) / 3600000));
  const codeRow = codeState === 'linked'
    ? '<div class="prow" id="code-row">' + icon('check', 18) + '<p class="grow"><b>' + t('p.code.by', { name: '<span translate="no">' + esc(inviter || '') + '</span>' }) + '</b></p></div>'
    : codeState === 'open' ? '<button type="button" class="rowlink" id="code-row"><span><b>' + t('p.code') + '</b></span>' + tag(hLeft + 'h', '', 'clock') + icon('chev', 18) + '</button>' : '';
  const dev = device?.state === 'notset' ? '<div class="row">' + icon('phone', 18) + '<p class="grow">' + t('p.device.notset') + '</p></div>' + btn(t('p.device.setup'), { block: true, href: '/login?setup=1' })
    : device?.state === 'other' ? '<div class="row">' + icon('phone', 18) + '<p class="grow">' + t('p.device.other') + '</p></div>' + btn(t('h.other.btn'), { block: true, href: '/login?setup=1' })
      // ready to play on this device: the status in the row; until when, and how it renews, behind "?"
      : '<div class="row">' + icon('check', 18) + '<p class="grow"><b>' + t('p.device.ready') + '</b></p>' + qbtn('device', t('pp.i.device')) + '</div>';
  const explorer = cfg.data?.explorer || CONFIG.chain.explorer;
  const account = '<h2>' + t('p.account') + '</h2><div class="list">' +
    (held ? '<a class="rowlink" id="hold-row" href="/system/blocked"><span><b>' + t('hold.t') + '</b></span>' + tag(t('hold.tag'), '', 'pause') + icon('chev', 18) + '</a>' : '') +
    (label ? '<div class="prow">' + icon(login==='wallet'?'wallet':login==='telegram'?'user':'mail', 18) + '<p class="grow"><b translate="no">' + esc(label) + '</b></p></div>' : '') +
    '<div id="code-slot">' + codeRow + '</div>' +
    '<div class="prow-addr"><p class="lbl">' + t('pp.addr') + '</p>' + (a ? addr(a) : '') + '</div>' +
    linkRow('Kaiascan', explorer + '/address/' + a, true) +
    '<div class="prow-dev stack-8">' + dev + '</div></div>';
  // the four help links sit behind one row
  // help: how it works, how answers are set, the swap, the site, the terms and the privacy policy, and the way to support
  const helpSheet = () => sheet.open('<h2>' + t('p.help') + '</h2><div class="list">' + linkRow(t('p.how'), '/welcome?from=profile') +
    '<details class="help help--row"><summary>' + t('p.answers.q') + icon('down', 18) + '</summary><div class="help-body">' + t('p.answers.a') + '</div></details>' +
    linkRow(t('p.swap'), CONFIG.swapUrl, true) + linkRow(t('p.site'), 'https://cojam.app', true) + linkRow(t('a.terms'), '/terms') + linkRow(t('a.privacy'), '/privacy') + '</div>' + contact() +
    '<div class="sheet-acts">' + btn(t('common.close'), { block: true, attrs: 'data-sheet-close' }) + '</div>');
  useEffect(() => { if (st === 'help') helpSheet(); }, [st]); // eslint-disable-line
  const onClick = (e: React.MouseEvent) => { if ((e.target as Element).closest('button#code-row')) openCode(); };
  // "Check for update": the answer replaces the label for 2 s (as a copy control does), so no toast covers the control
  const [upToDate, setUpToDate] = useState(false);
  const checkUpdate = () => { if (upToDate) return; setUpToDate(true); live(t('p.uptodate')); setTimeout(() => setUpToDate(false), 2000); };
  const languages = useRef<HTMLDetailsElement>(null);
  const closeLanguages = () => {
    if (!languages.current?.open) return;
    languages.current.open = false;
    languages.current.querySelector('summary')?.focus({preventScroll:true});
  };
  const changeLang = (l: Lang) => {
    closeLanguages();
    if (l === lang) return;
    setLang(l);
    void api.patchMe({ language: l }).catch(() => {});
  };
  if (!d) return <Shell cls="is-profile" me back="/wallet" title={t('p.title')}>
    {me.isError ? <button className="btn btn-block" onClick={()=>void me.refetch()}>{t('common.retry')}</button> : <PageSkeleton kind="profile"/>}
  </Shell>;
  return (
    <Shell cls="is-profile" me back="/wallet" title={t('p.title')}>
      <div style={{ display: 'contents' }} onClick={onClick}>
        <section className="pid" aria-label={t('p.title')}>
          <div className="pid-head">
            <p className="pid-name" id="pid-name" translate="no">{nm}</p>
            <span className="pid-badge" aria-hidden="true"><img src="/assets/cojam-mark.svg" width="36" height="36" alt=""/></span>
          </div>
          <dl className="pid-summary">
            {summary.map(([label, value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <Link id="to-invite" to="/invite" data-rr="">
            <UsersRound size={19} aria-hidden="true"/><strong>{t('inv.entry')}</strong>
            {inv.isPending ? <span className="skel" style={{width:72,height:14}} aria-label={t('common.loading')}/> :
              <span>{inv.data ? t('inv.entry.n', { n: inv.data.stats?.joined ?? 0 }) : '—'}</span>}
          </Link>
        </section>
        {/* the language and the home view come before the account: the one place to change the language after log in */}
        <section className="sec profile-prefs">
          <h2><SlidersHorizontal size={19} aria-hidden="true"/>{t('p.prefs')}</h2>
          <details className="profile-language" ref={languages} onKeyDown={e => { if (e.key === 'Escape') closeLanguages(); }}>
            <summary>
              <Icon name="globe" size={19}/>{t('lang.label')}
              <strong lang={lang}>{LANG_NAMES[lang]}</strong>
              <ChevronDown size={18} aria-hidden="true"/>
            </summary>
            <Seg<Lang> label={t('lang.label')} value={lang} onChange={changeLang} items={LANGS.map(l => ({ label: LANG_NAMES[l], value: l }))} lang />
          </details>
          <div className="stack-8"><p className="small">{t('p.view')}</p>
            <Seg<'card' | 'term'> label={t('p.view')} value={view} onChange={(v) => { saveHomeView(v); setView(v); }} items={[{ label: t('h.view.card'), value: 'card' }, { label: t('h.view.term'), value: 'term' }]} /></div>
        </section>
        {QA_ROUND && info?.operator && <button className="btn btn-block" onClick={()=>nav('/operations')}>{inlineText(lang)('운영자 대시보드','Operations dashboard','運用ダッシュボード','Trang quản trị')}</button>}
        {QA_ROUND && <MemberSupport/>}
        {FLASH_ENABLED && <details className="profile-options">
          <summary>
            <Bell size={19} aria-hidden="true"/>
            {(!QA_ROUND || inNativeApp())
              ? inlineText(lang)('플래시 적중 효과','Flash win effects','フラッシュ的中時の演出','Hiệu ứng khi thắng Flash')
              : inlineText(lang)('알림과 효과','Notifications and effects','通知と演出','Thông báo và hiệu ứng')}
            <ChevronDown size={18} aria-hidden="true"/>
          </summary>
          {QA_ROUND && !inNativeApp() && <PushSettings />}
          <div className="sec"><WinSettings /></div>
        </details>}
        <section className="sec">
          <Html as="div" style={{display:'contents'}} html={account} />
          <PasskeySettings/>
          <ExportWallet/>
          {QA_ROUND && CONFIG.mockWallet && <a className="btn btn-block" href="/login?topics=1" data-rr="" onClick={requestPasskey}>{inlineText(lang)('로그인','Sign in','ログイン','Đăng nhập')}</a>}
        </section>
        <section className="sec">
          <div className="field profile-name">
            <div className="field-label"><label htmlFor="name"><b>{t('p.name')}</b></label><span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: qbtn('name', t('p.name')) }} /></div>
            <div className="profile-name-row">
              <div className={'field-box field-box--text' + (err ? ' is-error' : '')}>
                <UserRound size={18} aria-hidden="true"/>
                <input id="name" name="nickname" type="text" autoComplete="nickname" spellCheck={false} maxLength={24}
                  placeholder={nameExample} value={name} readOnly={savingName} enterKeyHint="done"
                  aria-describedby="name-msg" aria-invalid={!!err}
                  onChange={(e) => { setName(e.target.value); setTaken(false); }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || e.repeat) return;
                    e.preventDefault();
                    void save();
                  }} />
              </div>
              <button type="button" className="profile-name-save" id="save" disabled={!canSave} onClick={save}
                aria-label={savingName ? t('common.saving') : t('p.name.save')} aria-busy={savingName}>
                {savingName ? <span className="spin" aria-hidden="true" /> : t('p.name.save.short')}
              </button>
            </div>
            {/* the line under the field appears only when there is something to fix; what the name is for is behind "?" */}
            <div className={'field-msg' + (err ? ' is-error' : '')} id="name-msg" aria-live="polite">{err ? t(err) : ''}</div>
          </div>
        </section>
        <section className="sec">
          <div className="list"><Html as="div" style={{ display: 'contents' }} html={linkRow(t('dr.link'), '/data').replace('<a ', '<a id="to-data" ')} /><button type="button" className="rowlink" id="help-row" onClick={helpSheet}><span><b>{t('pp.help')}</b></span><Icon name="chev" size={18} /></button></div>
          <div className="pfoot">
            <button type="button" className="btn btn-danger" id="logout" onClick={confirmLogout}><span>{t('p.logout')}</span></button>
            <button type="button" className="linkish muted-link" id="upd" aria-label={(upToDate ? t('p.uptodate.short') : t('p.version', { v: CONFIG.appVersion }))+' · '+t('p.update')} onClick={checkUpdate}>{upToDate ? t('p.uptodate.short') : t('p.version', { v: CONFIG.appVersion })}</button>
          </div>
        </section>
      </div>
    </Shell>
  );
}
