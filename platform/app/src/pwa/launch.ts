import { inNativeApp } from '../lib/native';
import './launch.css';

// This runs alongside boot. Do not delay the API, the wallet or React mounting.
export function startLaunch() {
  const screen = document.getElementById('brand-launch');
  if (!screen) return;
  const query = new URLSearchParams(location.search);
  const pwa = matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & {standalone?: boolean}).standalone || query.get('source') === 'pwa';
  const key = pwa ? 'cjp.launch.app' : 'cjp.launch.web';
  if (inNativeApp() || !['/','/login','/list'].includes(location.pathname) ||
      ['setup','invite','code','state','from','auth','privy_oauth_code'].some(k=>query.has(k)) ||
      matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  try {
    if (sessionStorage.getItem(key) || Date.now() - Number(sessionStorage.getItem('cjp.passkey.requested')) < 30000) return;
    sessionStorage.setItem(key, '1');
  } catch { /* Continue without a session marker. */ }
  screen.hidden = false;
  const root = document.getElementById('root');
  if (root) root.inert = true;
  const finish = () => {
    clearTimeout(timeout);
    screen.remove();
    if (root) root.inert = false;
    window.removeEventListener('keydown', finish);
    window.removeEventListener('pagehide', finish);
    window.dispatchEvent(new Event('cojam-launch-end'));
  };
  const timeout = window.setTimeout(finish, 3000);
  screen.addEventListener('click', finish, {once:true});
  window.addEventListener('keydown', finish);
  window.addEventListener('pagehide', finish);
  screen.addEventListener('animationend', event => {
    if (event.target === screen && event.animationName === 'cojam-depart') finish();
  });
}
