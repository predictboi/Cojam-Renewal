import {it,expect} from 'vitest';
import {minOut,redemptionState,profile} from '../../scripts/superearn-readiness.ts';
it('uses 6-decimal raw amounts with positive explicit minimums',()=>{
  expect(minOut(94041902n,50n)).toBe(93571692n);
  for(const [q,b] of [[0n,0n],[1n,50n],[5n,-1n],[500n,10000n]])expect(()=>minOut(q,b)).toThrow();
});
it('requires actual payment on this queue and permits early funding',()=>{
  const r={chainId:8217,queue:profile.cooldown,id:7n,status:'pending',funded:false,paid:0n};
  expect(redemptionState(r)).toBe('waiting');
  expect(redemptionState({...r,funded:true})).toBe('funded');
  expect(redemptionState({...r,funded:null})).toBe('unknown');
  expect(redemptionState({...r,status:'claimed'})).toBe('reconcile');
  expect(redemptionState({...r,status:'claimed',paid:1n})).toBe('paid');
  expect(()=>redemptionState({...r,queue:profile.vault})).toThrow();
});
