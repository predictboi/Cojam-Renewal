import { inNativeApp } from '../lib/native';
import { warmRound } from './earlyRound';

// A separate, same-origin script starts while the application is downloading.
function startLaunch() {
  const screen = document.getElementById('brand-launch');
  const root = document.getElementById('root');
  if (!screen || !root || window.cojamAppStarted || !['/','/login','/list'].includes(location.pathname)) return;
  const query = new URLSearchParams(location.search);
  if (import.meta.env.VITE_QA_ROUND === '1' && !query.has('round')) {
    warmRound(query.has('topics') ? '/topics/round.json' : '/round.json');
  }
  const pwa = matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & {standalone?: boolean}).standalone || query.get('source') === 'pwa';
  const key = pwa ? 'cjp.launch.app' : 'cjp.launch.web';
  if (inNativeApp() || ['setup','invite','code','state','from','auth','privy_oauth_code'].some(k=>query.has(k)) ||
      matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  try {
    if (sessionStorage.getItem(key) || Date.now() - Number(sessionStorage.getItem('cjp.passkey.requested')) < 30000) return;
    sessionStorage.setItem(key, '1');
  } catch { /* Continue without a session marker. */ }

  let complete=false, wordShown=false, ready=false;
  let decoding: HTMLImageElement | null = null;
  const finish = () => {
    if (complete) return;
    complete=true;
    clearTimeout(timeout);
    observer.disconnect();
    screen.remove();
    root.inert=false;
    window.removeEventListener('keydown', finish);
    window.removeEventListener('pagehide', finish);
    window.dispatchEvent(new Event('cojam-launch-end'));
  };
  const reveal = () => {
    if (!complete && wordShown && ready) screen.classList.add('leaving');
  };
  const check = () => {
    const content = root.querySelector('[data-launch-ready]');
    const image = content?.querySelector<HTMLImageElement>('.qcard[data-pos="0"] img');
    if (!content) {
      // Other destinations and error screens must not wait for a card.
      decoding=null;
      ready=!!root.querySelector('.qa-clock, .boot-login button:not([hidden]), .sys, [role="alert"]') ||
        (!!root.querySelector('.app') && !['/','/login','/list'].includes(location.pathname));
    } else if (!image) {
      decoding=null;
      ready=true;
    } else if (image!==decoding) {
      decoding=image;
      ready=false;
      const decoded = () => {
        if (image===decoding && image.isConnected) {ready=true;reveal();}
      };
      if (image.decode) void image.decode().then(decoded,decoded);
      else if (image.complete) decoded();
      else {
        image.addEventListener('load',decoded,{once:true});
        image.addEventListener('error',decoded,{once:true});
      }
    }
    reveal();
  };
  const observer = new MutationObserver(check);
  observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['data-launch-ready','hidden']});
  // Keep the existing skeleton, retry button and offline flow accessible on slow connections.
  const timeout = window.setTimeout(finish, 3300);
  screen.addEventListener('click', finish, {once:true});
  window.addEventListener('keydown', finish);
  window.addEventListener('pagehide', finish);
  screen.addEventListener('animationend', event => {
    if(event.animationName==='cojam-word') {wordShown=true;check();}
    if(event.target===screen && event.animationName==='cojam-depart') finish();
  });
  screen.hidden=false;
  root.inert=true;
  check();
}
startLaunch();
