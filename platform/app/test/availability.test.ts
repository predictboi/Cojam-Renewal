import {afterEach,expect,it,vi} from 'vitest';
import {fetchRound,isReconnecting,recovered,requestWithRecovery} from '../src/api/mock/availability';

afterEach(()=>{recovered();vi.useRealTimers();vi.unstubAllGlobals()});
it('recovers a round read after a transient deployment error',async()=>{
  vi.useFakeTimers();
  const send=vi.fn().mockResolvedValueOnce(new Response('',{status:502})).mockResolvedValue(new Response('ok'));
  const result=requestWithRecovery(send,new AbortController().signal,'round');
  await vi.advanceTimersByTimeAsync(1500);
  expect((await result).ok).toBe(true);
  expect(send).toHaveBeenCalledTimes(2);
  expect(isReconnecting()).toBe(false);
});
it('does not replay a mutation, login rejection or invalid input',async()=>{
  for(const action of ['daily','join','pick','flashStart','flashFlip','opsSave','opsAck','opsReview','opsRestrict','submitAppeal','assetSend','weeklyCoach','future']){
    const send=vi.fn(async()=>new Response('',{status:502}));
    expect((await requestWithRecovery(send,new AbortController().signal,action)).status).toBe(502);
    expect(send).toHaveBeenCalledTimes(1);
  }
  for(const status of [400,401,403,409,429]){
    const send=vi.fn(async()=>new Response('',{status}));
    await requestWithRecovery(send,new AbortController().signal,'balance');
    expect(send).toHaveBeenCalledTimes(1);
  }
});
it('cancels a pending retry on account change',async()=>{
  const controller=new AbortController();
  const send=vi.fn(async()=>new Response('',{status:503}));
  const result=requestWithRecovery(send,controller.signal,'opsMember');
  await Promise.resolve();
  controller.abort();
  await expect(result).rejects.toHaveProperty('name','AbortError');
  expect(send).toHaveBeenCalledTimes(1);
});
it('recovers a stalled read once and leaves the second response body readable',async()=>{
  vi.useFakeTimers();
  const send=vi.fn().mockImplementationOnce((_url,{signal})=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  })).mockResolvedValue(new Response('fresh'));
  vi.stubGlobal('fetch',send);
  const read=fetchRound('/round.json',AbortSignal.timeout(10000));
  await vi.advanceTimersByTimeAsync(3200);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0][1].signal.aborted).toBe(true);
  expect(await (await read).text()).toBe('fresh');
});
it('stops the first-byte clock once the headers are in',async()=>{
  vi.useFakeTimers();
  const send=vi.fn().mockResolvedValue(new Response('ok'));
  vi.stubGlobal('fetch',send);
  await fetchRound('/round.json',new AbortController().signal);
  await vi.advanceTimersByTimeAsync(3100);
  expect(send.mock.calls[0][1].signal.aborted).toBe(false);
  expect(send).toHaveBeenCalledTimes(1);
});
