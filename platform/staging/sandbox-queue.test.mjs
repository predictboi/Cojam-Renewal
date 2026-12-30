import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';
import {serialSandbox} from './world.mjs';

test('cross-day EVM jobs never overlap, even after a failed replay',async()=>{
  let active=0,peak=0;
  const started=[];
  const run=serialSandbox(async day=>{
    started.push(day);
    peak=Math.max(peak,++active);
    try{
      await setImmediate();
      if(day===25)throw Error('sandbox_failed');
      return day;
    }finally{active--}
  });
  const results=await Promise.allSettled([24,25,26,27].map(run));
  assert.deepEqual(started,[24,25,26,27]);
  assert.equal(peak,1);
  assert.deepEqual(results.map(x=>x.reason?.message??x.value),[24,'sandbox_failed',26,27]);
  assert.equal(active,0);
});
