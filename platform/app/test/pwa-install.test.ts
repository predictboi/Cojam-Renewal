import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

function storage() {
  const entries = new Map<string,string>();
  return {
    getItem: (key:string) => entries.get(key) ?? null,
    setItem: (key:string, value:string) => entries.set(key,value),
    removeItem: (key:string) => entries.delete(key)
  };
}
function installable(outcome='accepted') {
  const prompt = vi.fn().mockResolvedValue(undefined);
  const event = Object.assign(new Event('beforeinstallprompt', {cancelable:true}), {
    prompt, userChoice:Promise.resolve({outcome})
  });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  return prompt;
}
describe('PWA installation signals', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('window',new EventTarget());
    vi.stubGlobal('document',new EventTarget());
    vi.stubGlobal('location',new URL('https://example.org/login'));
    vi.stubGlobal('localStorage',storage());
    vi.stubGlobal('sessionStorage',storage());
    vi.stubGlobal('navigator',{userAgent:'Android'});
    vi.stubGlobal('matchMedia',()=>Object.assign(new EventTarget(),{matches:false}));
  });
  afterEach(()=>vi.unstubAllGlobals());

  it('opens the native prompt only on request, once, and reoffers after a fresh eligibility signal',async()=>{
    const pwa=await import('../src/pwa/install');
    expect(pwa.canPrompt()).toBe(false);
    const prompt=installable();
    expect(prompt).not.toHaveBeenCalled();
    expect(pwa.canPrompt()).toBe(true);
    const first=pwa.promptInstall();
    expect(await pwa.promptInstall()).toBeUndefined();
    expect(await first).toBe('accepted');
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(pwa.canPrompt()).toBe(false);
    expect(localStorage.getItem('cjp.pwa.installed')).toBe('1');
    installable();
    expect(pwa.canPrompt()).toBe(true);
    expect(sessionStorage.getItem('cjp.install.reoffer')).toBe('1');
    expect(localStorage.getItem('cjp.pwa.installed')).toBeNull();
  });

  it('respects a dismissal until a real installation and subsequent uninstall',async()=>{
    const pwa=await import('../src/pwa/install');
    installable('dismissed');
    await pwa.promptInstall();
    installable();
    expect(sessionStorage.getItem('cjp.install.dismissed')).toBe('1');
    window.dispatchEvent(new Event('appinstalled'));
    expect(pwa.canPrompt()).toBe(false);
    installable();
    expect(sessionStorage.getItem('cjp.install.dismissed')).toBeNull();
    expect(pwa.canPrompt()).toBe(true);
  });

  it.each(['standalone','source','native'])('stays silent inside %s',async(mode)=>{
    if(mode==='standalone') vi.stubGlobal('navigator',{userAgent:'iPhone',standalone:true});
    if(mode==='source') vi.stubGlobal('location',new URL('https://example.org/login?source=pwa'));
    if(mode==='native') vi.stubGlobal('navigator',{userAgent:'CojamAndroid/1'});
    const pwa=await import('../src/pwa/install');
    const prompt=installable();
    expect(pwa.canPrompt()).toBe(false);
    await pwa.promptInstall();
    expect(prompt).not.toHaveBeenCalled();
  });

  it('invalidates a pending prompt when a matching web app is found on resume',async()=>{
    const pwa=await import('../src/pwa/install');
    installable();
    Object.assign(navigator,{getInstalledRelatedApps:async()=>[{platform:'webapp',url:'/manifest.webmanifest'}]});
    document.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    expect(pwa.canPrompt()).toBe(false);
  });
});
