import {useSyncExternalStore} from 'react';
import {inNativeApp} from '../lib/native';

type Choice = 'accepted' | 'dismissed';
type InstallEvent = Event & {prompt(): Promise<void>; userChoice: Promise<{outcome: Choice}>};
type Related = {platform: string; url?: string; id?: string};
const browser = navigator as Navigator & {standalone?:boolean; getInstalledRelatedApps?():Promise<Related[]>};
const standalone = matchMedia('(display-mode: standalone)');
const appKey = 'cjp.pwa.installed';
const dismissed = 'cjp.install.dismissed';
const returning = 'cjp.install.reoffer';
const launched = new URLSearchParams(location.search).get('source') === 'pwa';
export const ios = /iPhone|iPad|iPod/i.test(browser.userAgent) ||
  (/Macintosh/.test(browser.userAgent) && browser.maxTouchPoints > 1);
const inApp = () => inNativeApp() || standalone.matches || !!browser.standalone;

function read(key: string) {
  try { return (key === appKey ? localStorage : sessionStorage).getItem(key) === '1'; }
  catch { return false; }
}
function remember(key: string, active: boolean) {
  try {
    const store = key === appKey ? localStorage : sessionStorage;
    if (active) store.setItem(key, '1');
    else store.removeItem(key);
  } catch { /* The in-memory state still works in private tabs. */ }
}

let request: InstallEvent | null = null;
let generation = 0;
let state = {
  installed: inApp() || launched || read(appKey),
  eligible: false, busy: false, closed: read(dismissed), reinstall: read(returning)
};
const subscribers = new Set<() => void>();
function update(patch: Partial<typeof state>) {
  state = {...state, ...patch};
  subscribers.forEach(notify => notify());
}
function subscribe(notify: () => void) {
  subscribers.add(notify);
  return () => { subscribers.delete(notify); };
}
export const useInstall = () => useSyncExternalStore(subscribe, () => state);
export const canPrompt = () => !!request && !state.busy && !state.installed;

// A first-party display hint only. Never use this cookie for authentication,
// authorization, or deciding eligibility on the actual installation origin.
function shareInstallHint(installed:boolean){
  if(location.origin!=='https://predict.cojam.app'||inNativeApp())return;
  try{
    document.cookie='cj_predict_installed=1; Domain=cojam.app; Path=/; SameSite=Lax; Secure; Max-Age='+(installed?2592000:0);
  }catch{ /* Storage is optional. */ }
}
function markInstalled() {
  shareInstallHint(true);
  generation++;
  request = null;
  remember(appKey, true);
  remember(dismissed, false);
  remember(returning, false);
  update({installed:true, eligible:false, busy:false, closed:false, reinstall:false});
}

export function dismissInstall() {
  remember(dismissed, true);
  remember(returning, false);
  update({closed:true, reinstall:false});
}

// Chromium issues a new, single-use event after uninstall. A missing event
// alone never tells us whether the user installed, dismissed or is offline.
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  if (inApp() || launched || state.busy) return;
  generation++;
  const wasInstalled = state.installed || read(appKey);
  request = event as InstallEvent;
  shareInstallHint(false);
  if (wasInstalled) {
    remember(appKey, false);
    remember(dismissed, false);
    remember(returning, true);
  }
  update({installed:false, eligible:true, closed:wasInstalled ? false : state.closed,
    reinstall:wasInstalled || state.reinstall});
});
window.addEventListener('appinstalled', markInstalled);
window.addEventListener('storage', event => {
  if (event.key !== appKey || inApp()) return;
  if (event.newValue === '1') markInstalled();
  else if (state.installed) {
    generation++;
    remember(dismissed, false);
    remember(returning, true);
    update({installed:false, closed:false, reinstall:true});
  }
});

async function checkInstalled() {
  if (inApp()) {
    if (!inNativeApp()) markInstalled();
    return;
  }
  if (!browser.getInstalledRelatedApps || document.hidden || state.busy) return;
  const version = ++generation;
  try {
    const apps = await browser.getInstalledRelatedApps();
    if (version !== generation) return;
    if (apps.some(app => app.platform === 'webapp' && (
      (app.url && new URL(app.url,location.origin).href === new URL('/manifest.webmanifest',location.origin).href) ||
      (app.id && new URL(app.id,location.origin).href === location.origin + '/')
    ))) markInstalled();
  } catch { /* No permission or unsupported. Wait for browser events. */ }
}
standalone.addEventListener?.('change',checkInstalled);
window.addEventListener('pageshow',checkInstalled);
document.addEventListener('visibilitychange',checkInstalled);
void checkInstalled();

export async function promptInstall(): Promise<Choice | undefined> {
  if (!request || !canPrompt() || inApp()) return;
  const current = request;
  request = null;
  const version = ++generation;
  update({busy:true, eligible:false});
  try {
    await current.prompt();
    const {outcome} = await current.userChoice;
    if (version === generation) {
      if (outcome === 'accepted') markInstalled();
      else dismissInstall();
    }
    return outcome;
  } catch { return undefined; }
  finally { if (version === generation) update({busy:false}); }
}
