import {afterEach,expect,it,vi} from 'vitest';
import {isReconnecting,recovered,requestWithRecovery} from '../src/api/mock/availability';

afterEach(()=>{recovered();vi.useRealTimers()});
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
