import { afterEach, expect, it, vi } from 'vitest';
import { post, readBalance, syncJournal } from '../src/api/mock/extraClient';

const state=vi.hoisted(()=>({address:'0xa',kind:'privy',authenticated:true}));
vi.mock('../src/wallet/wallet',()=>({
  useWalletStore:{getState:()=>state},walletApi:()=>({getAccessToken:async()=>'test-only'})
}));
vi.mock('../src/api/mock/qaRound',()=>({QA_ROUND:true,ACTIVITY_ENABLED:false,qaRoundId:'today',marketId:String}));
function stub(){
  const fetcher=vi.fn(async()=>Response.json({verified:true,revision:1,points:3,answers:[]}));
  vi.stubGlobal('fetch',fetcher);
  return fetcher;
}
afterEach(()=>{state.address='0xa';vi.unstubAllGlobals()});
it('coalesces overlapping screen reads but neither completed nor post-write refreshes',async()=>{
  const fetcher=stub();
  await Promise.all([readBalance('0xa'),syncJournal(undefined,true),readBalance('0xa')]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await Promise.all([readBalance('0xa'),syncJournal()]);
  expect(fetcher).toHaveBeenCalledTimes(3);
  await Promise.all([readBalance('0xa'),post('0xa',{action:'daily'}),readBalance('0xa')]);
  expect(fetcher).toHaveBeenCalledTimes(6);
});
it('drops failed requests and never returns a previous account’s pending read',async()=>{
  const fetcher=stub();
  fetcher.mockResolvedValueOnce(new Response(null,{status:401}));
  await expect(readBalance('0xa')).rejects.toThrow('401');
  const stale=readBalance('0xa');
  state.address='0xb';
  await expect(stale).rejects.toThrow();
  await expect(readBalance('0xa')).rejects.toThrow();
  await expect(readBalance('0xb')).resolves.toMatchObject({points:3});
});
