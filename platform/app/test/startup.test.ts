import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { retryStartup, loadLogin } from '../src/pwa/startup';

const reload = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window',globalThis);
  vi.stubGlobal('location',{reload});
  vi.stubGlobal('navigator',{});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it('retries without a service worker or access to storage', async () => {
  await retryStartup();
  expect(reload).toHaveBeenCalledOnce();
});
it('activates an already waiting update and reloads only after activation', async () => {
  const waiting = Object.assign(new EventTarget(),{state:'installed',postMessage:vi.fn()});
  const update = vi.fn();
  vi.stubGlobal('navigator',{serviceWorker:{getRegistration:async()=>({waiting,update})}});
  const result=retryStartup();
  await vi.advanceTimersByTimeAsync(1);
  expect(waiting.postMessage).toHaveBeenCalledWith({type:'SKIP_WAITING'});
  expect(update).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
  waiting.state='activated';
  waiting.dispatchEvent(new Event('statechange'));
  await result;
  expect(reload).toHaveBeenCalledOnce();
});
it('does not activate an update that arrives after the retry deadline',async()=>{
  const waiting={postMessage:vi.fn()};
  let finish!: (r:unknown)=>void;
  vi.stubGlobal('navigator',{serviceWorker:{getRegistration:()=>new Promise(r=>{finish=r})}});
  const result=retryStartup();
  await vi.advanceTimersByTimeAsync(6100);
  await result;
  finish({waiting});
  await vi.advanceTimersByTimeAsync(1);
  expect(reload).toHaveBeenCalledOnce();
  expect(waiting.postMessage).not.toHaveBeenCalled();
});
function screen(){
  const parts:Record<string,any>={};
  vi.stubGlobal('document',{createElement:(tag:string)=>parts[tag]={append:vi.fn(),setAttribute:vi.fn()}});
  return {root:{replaceChildren:vi.fn()} as unknown as HTMLElement,parts};
}
it('replaces the round message with a retry when a login bundle is missing',async()=>{
  const {root,parts}=screen();
  const result=await loadLogin(root,'ko',async()=>{throw new TypeError('Failed to fetch dynamically imported module')});
  expect(result).toBeNull();
  expect(parts.p.textContent).toContain('로그인');
  expect(parts.button.hidden).toBe(false);
  expect(parts.button.textContent).toBe('다시 시도');
  await vi.advanceTimersByTimeAsync(22000);
  expect(reload).not.toHaveBeenCalled();
  expect(parts.p.textContent).toContain('다시 시도');
});
it('lets a slow login finish without an automatic navigation',async()=>{
  const {root,parts}=screen();
  const result=loadLogin(root,'en',()=>new Promise(resolve=>setTimeout(()=>resolve('mounted'),12000)));
  expect(parts.button.hidden).toBe(true);
  await vi.advanceTimersByTimeAsync(10500);
  expect(parts.button.hidden).toBe(false);
  await vi.advanceTimersByTimeAsync(2000);
  expect(await result).toBe('mounted');
  expect(reload).not.toHaveBeenCalled();
});
