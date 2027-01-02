import {lazy,Suspense} from 'react';
import {ACTIVITY_ENABLED} from './api/mock/qaRound';
import {liveEarnEnabled} from './wallet/earnGate';
import {ActivityExtra} from './extra/Activity';
import {PageSkeleton} from './ui/PageSkeleton';
import InstallOffer from './screens/InstallOffer';
import {PushSync} from './push/PushSettings';
import {ExtraSync} from './extra/useExtra';
import Flash from './flash/Flash';
import { QA_ROUND, FLASH_ENABLED, qaSource, qaRoundId } from './api/mock/qaRound';
import { QaPlay, QaStyles } from './api/mock/QaStage';
import {PasskeyOffer} from './wallet/PasskeySettings';
import Operations from './screens/Operations';
import Insights from "./screens/Insights";
import Missions from "./screens/Missions";
import Oracle from "./screens/Oracle";
import Share from "./screens/Share";
import Friends from "./screens/Friends";
import Rewards from "./screens/Rewards";
// Routes, the install Gate (DEV-PLAN 9.4), sign in and setup guards, and the full screen system states.
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CONFIG } from './config';
import { useConfig, useMe } from './api';
import { setSessionEmail, setTokenSource } from './api/client';
import { setChainConfig } from './chain/chain';
import { startPlay } from './state/play';
import { useNet } from './state/app';
import { useWalletStore, walletApi } from './wallet/wallet';
import { setBehaviourHooks } from './ui/behaviours';
import { LiveRegion, SheetRoot, Toasts } from './ui/kit';
import { sheet } from './state/ui';
import { aiSheetHtml } from './ui/h';
import { qOf } from './ui/qcard';
import { setLang, t, useLang } from './i18n';
import { useTxNav } from './ui/tx';
import { loadPlayKey, playKeyValid } from './chain/playKey';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { toast } from './state/ui';
import type { Today } from './api/types';

import Gate, { InviteRedirect } from './screens/Gate';
import Login from './screens/Login';
import FirstRun from './screens/FirstRun';
import HomeCards from './screens/HomeCards';
import {homePath} from './state/homeView';
import HomeList from './screens/HomeList';
import Done from './screens/Done';
import Results from './screens/Results';
import Ranking from './screens/Ranking';
import Staking from './screens/Staking';
import Stakes from './screens/Stakes';
import Wallet from './screens/Wallet';
import {SuperEarn,AssetSend} from './wallet/Earn';
import Convert from './screens/Convert';
import Deposit from './screens/Deposit';
import Withdraw from './screens/Withdraw';
import Profile from './screens/Profile';
import Invite from './screens/Invite';
import System from './screens/System';
import Legal from './screens/Legal';
import DataRoom from './screens/DataRoom';


const SA_KEY = 'cjp.standalone';
export function isStandalone(): boolean {
  const sa = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (sa) return true;
  if (!CONFIG.dev) return false;
  const q = new URLSearchParams(location.search).get('standalone');
  try {
    if (q === '1') sessionStorage.setItem(SA_KEY, '1');
    if (q === '0') sessionStorage.removeItem(SA_KEY);
    return sessionStorage.getItem(SA_KEY) === '1';
  } catch { return q === '1'; }
}
const cmpVer = (a: string, b: string) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };

/** wires the delegated behaviours to the router and the query cache */
function Wiring() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const loc = useLocation();
  useTxNav();
  useLang(); // re-render on language change
  useEffect(() => {
    setBehaviourHooks({
      nav: (to) => nav(to),
      reload: () => { const u = new URL(location.href); u.searchParams.delete('state'); nav(u.pathname + u.search, { replace: true }); void qc.invalidateQueries(); },
      offline: () => !useNet.getState().online || /[?&]state=offline/.test(location.search),
      ai: (id) => {
        const today = qc.getQueriesData<Today>({ queryKey: ['today'] }).map(([, d]) => d).find(Boolean);
        const m = today?.markets.find((x) => x.marketId === id);
        if (!m) return;
        const q = qOf(m);
        sheet.open(aiSheetHtml(q.rule, t('h.ai.after', { time: q.settle }),QA_ROUND?qaSource(id):undefined));
      },
    });
  }, [nav, qc]);
  useLayoutEffect(() => { window.scrollTo(0, 0); sheet.close(true); }, [loc.pathname]);
  // a new version: "Update ready" (vite-plugin-pwa prompt mode)
  const { needRefresh: [need], updateServiceWorker } = useRegisterSW({ immediate: true });
  useEffect(() => { if (need) toast(t('toast.update'), { btn: t('toast.reload'), fn: () => void updateServiceWorker(true), key: 'update', ms: 60_000 }); }, [need]);
  return null;
}

const VaultPage=lazy(()=>import('./wallet/SuperEarnLive').then(m=>({default:m.SuperEarnLive})));
const VaultPreview=lazy(()=>import('./wallet/SuperEarnDemo').then(m=>({default:m.SuperEarnDemo})));
// Login, the PWA start URL and links from missions all enter through the root.
function HomeEntry() {
  const {search, hash, state} = useLocation();
  if (homePath() === '/list') return <Navigate replace to={{pathname:'/list', search, hash}} state={state}/>;
  return QA_ROUND ? <QaPlay><HomeCards /></QaPlay> : <HomeCards />;
}

/** signed in, set up on this device, and the outbox running */
function Guard({ children }: { children: ReactNode }) {
  const w = useWalletStore();
  const cfg = useConfig();
  const loc = useLocation();
  const [keyOk, setKeyOk] = useState<boolean | null>(CONFIG.mockApi ? true : null);
  const me = useMe(w.authenticated && (!QA_ROUND || !!qaRoundId));
  useEffect(() => { setTokenSource(() => walletApi().getAccessToken()); }, []);
  useEffect(() => { setSessionEmail(w.email); }, [w.email]);
  // a new device: the language saved on the account applies until the player picks one here (never the device language)
  useEffect(() => {
    let local: string | null = null; try { local = localStorage.getItem('cjp.lang'); } catch { /* */ }
    if (!local && me.data && me.data.language !== 'en') setLang(me.data.language);
  }, [me.data?.language]);
  useEffect(() => {
    if (CONFIG.mockApi || !w.authenticated || !w.address) return;
    void loadPlayKey().then((k) => setKeyOk(!!k && playKeyValid(k) && k.player === w.address!.toLowerCase()));
  }, [w.authenticated, w.address]);
  useEffect(() => { if (cfg.data && w.authenticated && keyOk) { setChainConfig(cfg.data); startPlay(cfg.data); } }, [cfg.data, w.authenticated, keyOk]);
  if (!w.ready) return <PageSkeleton kind="access"/>;
  const from = loc.pathname === '/friends' && /^#challenge=[A-F0-9]{10}$/i.test(loc.hash)
    ? loc.pathname + loc.hash : loc.pathname;
  if (!w.authenticated) return <Navigate to="/login" replace state={{ from }} />;
  if (!w.address) return <Navigate to="/login?setup=1" replace state={{from}} />;
  if (keyOk === null) return <PageSkeleton kind="access"/>;
  if (!keyOk || me.data?.registration === 'pending') return <Navigate to="/login?setup=1" replace state={{from}} />;
  return <>{children}{me.isSuccess && !['/profile','/operations'].includes(loc.pathname) && <PasskeyOffer/>}</>;
}

export function App() {
  const cfg = useConfig();
  const online = useNet((s) => s.online);
  const loc = useLocation();
  useEffect(() => { if (cfg.data) setChainConfig(cfg.data); }, [cfg.data]);
  // Login links must continue inside a wallet webview without asking to install the PWA.
  const [webLogin,setWebLogin] = useState(()=>{
    try{return sessionStorage.getItem('cjp.browser-login')==='1'}catch{return false}
  });
  useEffect(()=>{
    setTokenSource(() => walletApi().getAccessToken());
    if(loc.pathname==='/login'){
      setWebLogin(true);
      try{sessionStorage.setItem('cjp.browser-login','1')}catch{}
    }
  },[loc.pathname]);
  // Inside an installed staging app external links may open a separate
  // browser profile. Five taps on the test banner keep QA in this window.
  useEffect(()=>{
    if(!QA_ROUND || !qaRoundId || loc.pathname==='/operations')return;
    let count=0, last=0;
    function hit(event:MouseEvent){
      const target=event.target;
      if(!(target instanceof HTMLElement) || !target.matches('.app>main'))return;
      const inset=parseFloat(getComputedStyle(target).paddingTop)||0;
      const offset=event.clientY-target.getBoundingClientRect().top+target.scrollTop-inset;
      if(offset<0 || offset>25)return;
      const now=performance.now();
      count=now-last<950?count+1:1;
      last=now;
      if(count===5)location.assign('/system/maintenance?topics=1&measure=1');
    }
    document.addEventListener('pointerup',hit);
    return ()=>document.removeEventListener('pointerup',hit);
  },[loc.pathname]);
  const sa = QA_ROUND || isStandalone() || webLogin || loc.pathname==='/login';
  const bootRound=QA_ROUND&&!qaRoundId&&!['/operations','/login'].includes(loc.pathname);
  useEffect(()=>{if(bootRound)location.reload()},[bootRound]);
  if(bootRound)return null;
  const gateRoute = /^\/gate/.test(loc.pathname);

  let content: ReactNode;
  if (!CONFIG.mockApi && CONFIG.network === 'kaia' && (cfg.isError || !cfg.data)) {
    content = !online ? <System kind="offline"/> : cfg.isError ?
      <main className="sys sys--center" role="alert">
        <p>{t('e.rpc')}</p>
        <button className="btn btn-primary" onClick={()=>void cfg.refetch()}>{t('common.retry')}</button>
      </main> : <PageSkeleton kind="access"/>;
  }
  else if (cfg.data?.flags.maintenance) content = <System kind="maintenance" />;
  else if (cfg.data && cmpVer(CONFIG.appVersion, cfg.data.minAppVersion) < 0 && !/^\/system/.test(loc.pathname)) content = <System kind="update" />;
  else if (!online && cfg.isError && !cfg.data) content = <System kind="offline" />;
  else if (!sa || gateRoute) content = (
    <Routes>
      <Route path="/system/:kind" element={<System />} />
      <Route path="/terms" element={<Legal kind="terms" />} />
      <Route path="/privacy" element={<Legal kind="privacy" />} />
      <Route path="/data" element={<DataRoom inApp={false} />} />
      <Route path="*" element={<Gate />} />
    </Routes>
  );
  else content = (
    <Routes>
      <Route path="/i/:code" element={<InviteRedirect />} />
      <Route path="/login" element={<Login />} />
      <Route path="/welcome" element={<FirstRun />} />
      <Route path="/terms" element={<Legal kind="terms" />} />
      <Route path="/privacy" element={<Legal kind="privacy" />} />
      <Route path="/data" element={<DataRoom inApp />} />
      <Route path="/system/:kind" element={<System />} />
      <Route path="/" element={<Guard><HomeEntry /></Guard>} />
      <Route path="/list" element={<Guard>{QA_ROUND ? <QaPlay><HomeList /></QaPlay> : <HomeList />}</Guard>} />
      <Route path="/done" element={<Guard>{QA_ROUND ? <QaPlay><Done /></QaPlay> : <Done />}</Guard>} />
      <Route path="/results" element={<Guard><Results /></Guard>} />
      <Route path="/ranking" element={<Guard><Ranking /></Guard>} />
      <Route path="/staking" element={<Guard><Staking /></Guard>} />
      <Route path="/stakes" element={<Guard><Stakes /></Guard>} />
      <Route path="/wallet" element={<Guard><Wallet /></Guard>} />
      {ACTIVITY_ENABLED&&<Route path="/extra" element={<Guard><ActivityExtra/></Guard>} />}
      {liveEarnEnabled&&<Route path="/wallet/earn" element={<Guard><Suspense fallback={<PageSkeleton kind="wallet"/>}><VaultPage/></Suspense></Guard>} />}
      {QA_ROUND&&<Route path="/wallet/earn-preview" element={<Suspense fallback={<PageSkeleton kind="wallet"/>}><VaultPreview/></Suspense>} />}
      {QA_ROUND&&<Route path="/wallet/earn"  element={<Guard><SuperEarn /></Guard>} />}
      {QA_ROUND&&<Route path="/wallet/send/:asset" element={<Guard><AssetSend /></Guard>} />}
      <Route path="/convert" element={<Guard>{QA_ROUND ? <Navigate to="/wallet" replace/> : <Convert />}</Guard>} />
      <Route path="/deposit" element={<Guard>{QA_ROUND ? <Navigate to="/wallet" replace/> : <Deposit />}</Guard>} />
      <Route path="/withdraw" element={<Guard><Withdraw /></Guard>} />
      {QA_ROUND && <Route path="/operations" element={<Guard><Operations/></Guard>} />}
      <Route path="/profile" element={<Guard><Profile /></Guard>} />
      <Route path="/rewards" element={<Guard><Rewards /></Guard>} />
      <Route path="/insights" element={<Guard><Insights /></Guard>} />
      <Route path="/missions" element={<Guard><Missions /></Guard>} />
      <Route path="/oracle" element={<Guard><Oracle /></Guard>} />
      <Route path="/share" element={<Guard><Share /></Guard>} />
      {FLASH_ENABLED&&<Route path="/live" element={<Guard><Flash /></Guard>} />}
      <Route path="/friends" element={<Guard><Friends /></Guard>} />
      <Route path="/invite" element={<Guard><Invite /></Guard>} />
      <Route path="*" element={<System kind="notfound" />} />
    </Routes>
  );
  return (
    <>
      {QA_ROUND && !!qaRoundId && <><QaStyles /><ExtraSync />{FLASH_ENABLED&&<PushSync/>}</>}
      <Wiring />
      {content}
      {sa && (loc.pathname === '/' || loc.pathname === '/list') && !cfg.data?.flags.maintenance && <InstallOffer home/>}
      <Toasts />
      <LiveRegion />
      <SheetRoot />
    </>
  );
}
