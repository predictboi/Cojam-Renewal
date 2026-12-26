import assert from 'node:assert/strict';
import test from 'node:test';
import {unavailableError} from './client.mjs';
import {backoff} from './supervise.mjs';

test('only connection failures trigger a fresh DB process',()=>{
  for(const code of ['ECONNREFUSED','ETIMEDOUT','ENOENT','57P01','57P03','08006','53300']){
    assert(unavailableError({code}));
  }
  assert(unavailableError(Error('Connection terminated unexpectedly')));
  for(const code of ['23505','42601','28P01','40001','55P03','57014','42P01']){
    assert(!unavailableError({code}));
  }
  assert(!unavailableError(Error('database_required')));
});
test('database startup retries have bounded exponential backoff',()=>{
  for(const attempt of [0,1,2,3,4,5,10000]){
    const center=500*2**Math.min(attempt,4),delay=backoff(attempt);
    assert(delay>=center*.75&&delay<=center*1.25);
    assert(delay<=10000);
  }
});
