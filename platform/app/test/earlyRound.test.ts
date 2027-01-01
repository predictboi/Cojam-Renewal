import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {warmRound,initialRound} from '../src/pwa/earlyRound';
const url='/topics/round.json';
const get=vi.fn(async()=>new Response('round'));
beforeEach(()=>{vi.stubGlobal('window',{});vi.stubGlobal('fetch',get);});
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();});
it('shares only one pending public request and never caches later reads',async()=>{
  warmRound(url);
  warmRound(url);
  expect(await (await initialRound(url)).text()).toBe('round');
  expect(get).toHaveBeenCalledTimes(1);
  await initialRound(url);
  expect(get).toHaveBeenCalledTimes(2);
});
it('ignores late launch scripts, old data and different round routes',async()=>{
  window.cojamAppStarted=true;
  warmRound(url);
  expect(get).not.toHaveBeenCalled();
  window.cojamAppStarted=false;
  warmRound(url);
  await initialRound('/round.json');
  warmRound(url);
  window.cojamFirstRound!.at-=6000;
  await initialRound(url);
  expect(get).toHaveBeenCalledTimes(4);
});
it('does not get stuck if the initial GET failed',async()=>{
  get.mockRejectedValueOnce(new Error('offline'));
  warmRound(url);
  expect(await (await initialRound(url)).text()).toBe('round');
  expect(get).toHaveBeenCalledTimes(2);
});
