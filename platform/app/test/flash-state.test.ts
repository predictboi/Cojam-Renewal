import {flashRules} from '../src/flash/flash-copy';
import {expect, test} from 'vitest';
import {chartMinute, fillHistory} from '../src/flash/flash-motion';
import {capacity, latestSnapshot, newWins, position, type Snapshot} from '../src/flash/flash-state';

const now=Date.parse('2026-12-22T01:00:00Z');
const iso=(ms=0)=>new Date(now+ms).toISOString();
const round={direction:'UP',status:'OPEN',startPrice:100,referenceAt:iso(-10000),endAt:iso(10000)} as const;
const quote={price:101,priceAt:iso()};
test('a live card compares the quote against the current direction and reset price',()=>{
  expect(position(round,quote,now)).toBe('ahead');
  expect(position({...round,direction:'DOWN'},quote,now)).toBe('behind');
  expect(position({...round,direction:'DOWN',startPrice:102},quote,now)).toBe('ahead');
  expect(position({...round,startPrice:102},quote,now)).toBe('behind');
  expect(position({...round,startPrice:101},quote,now)).toBe('even');
});
test('missing or delayed data, a pre-switch quote and the settlement window are not ties',()=>{
  expect(position(round,{...quote,price:null},now)).toBe('delayed');
  expect(position(round,quote,now,true)).toBe('delayed');
  expect(position(round,{...quote,priceAt:iso(-8000)},now)).toBe('delayed');
  expect(position({...round,referenceAt:iso()},{...quote,priceAt:iso(-1)},now)).toBe('delayed');
  expect(position(round,quote,now+10000)).toBe('settling');
});
test('final states ignore later market movements',()=>{
  for(const status of ['WON','LOST','REFUNDED','VOID'] as const){
    expect(position({...round,status},quote,now,true)).toBe(status.toLowerCase());
  }
});
const state={revision:2,points:90,config:{serverNow:iso(),maxConcurrentPerUser:10},rounds:[{status:'OPEN',asset:'btc'}]} as Snapshot;
test('in-flight debits are reserved once across ten assets even when their responses arrive out of order',()=>{
  const pending=['btc','eth','bnb','sol','nvda','skhynix','tsla','nasdaq100','gold','wti'].map(asset=>({asset,stake:10}));
  const room=capacity(state,pending);
  expect(room.activeCount).toBe(1);
  expect(room.full).toBe(true);
  expect(room.balance).toBe(0);
  expect(capacity(state,[{asset:'btc',stake:0}]).balance).toBe(90);
  expect(capacity(state,pending.slice(0,-1)).balance).toBe(10);
});
test('older replies cannot roll back a debit, flip or price refresh',()=>{
  expect(latestSnapshot(state,{...state,revision:1})).toBe(state);
  expect(latestSnapshot(state,{...state,config:{...state.config,serverNow:iso(-1)}})).toBe(state);
  const newer={...state,sequence:5};
  expect(latestSnapshot(newer,{...state,sequence:4})).toBe(newer);
  expect(latestSnapshot(state,newer)).toBe(newer);
});


test('late chart history extends the left edge without redrawing the live trail',()=>{
  const trail=[{t:59000,p:90},{t:59100,p:93},{t:62100,p:95}];
  const history=[{t:1000,p:88},{t:59000,p:92},{t:60000,p:94},{t:63000,p:100}];
  expect(fillHistory(trail,history,62100)).toEqual([history[0],trail[0],trail[1],history[2],trail[2]]);
  expect(fillHistory([],history,59000)).toEqual(history.slice(0,2));
  expect(fillHistory(trail,[],62100)).toEqual(trail);
});

test('the first multi snapshot shows a rolling minute per asset, even before a tradable quote',()=>{
  const history=Array.from({length:10},(_,id)=>Array.from({length:22},(_,i)=>({t:now-62000+i*3000,p:100*id+10+i*3})));
  for(const [id,series] of history.entries()){
    const minute=chartMinute(series,now);
    expect(minute[0]).toEqual({t:now-60000,p:100*id+12});
    expect(minute.at(-1)).toBe(series.at(-2));
    expect(chartMinute(series,now+1000)).toEqual(series.slice(1));
    expect(series).toHaveLength(22);
  }
});
test('a cold or closed market has no invented prehistory',()=>{
  const ticks=[{t:now-5000,p:90},{t:now,p:101}];
  expect(chartMinute([{t:now-62000,p:60},...ticks],now)).toEqual(ticks);
  expect(chartMinute(ticks,now+61000)).toEqual([]);
  expect(chartMinute([],now)).toEqual([]);
});

test('only newly confirmed wins for watched open IDs trigger a celebration',()=>{
  const results=['WON','WON','LOST','REFUNDED','VOID','OPEN','WON'].map((status,i)=>({
    id:String(i),status,settledAt:iso(-250),payout:50,initialStake:25
  })) as Snapshot['rounds'];
  const watched=new Set(['0','1','2','3','4','5']);
  expect(newWins(watched,results,now-1000,now)).toEqual(results.slice(0,2));
  expect(newWins(new Set(['1']),results,now-1000,now)).toEqual([results[1]]);
  expect(newWins(new Set(),results,now-1000,now)).toEqual([]);
  expect(newWins(new Set(['5']),results,now-1000,now)).toEqual([]);
  expect(newWins(watched,results,now-100,now)).toEqual([]);
  expect(newWins(watched,results,now-1000,now+9000)).toEqual([]);
});


test('flash terms follow the server values in all four languages', () => {
  const config = {durationSec: 90, lockBeforeEndSec: 20, maxChanges: 2, changeFeeBps: 750, payoutMultiplierBps: 18500};
  for (const lang of ['ko','en','ja','vi'] as const) {
    const {hint, rules} = flashRules(lang,config);
    expect(hint).toContain('70');
    expect(rules).toContain('90');
    for (const text of [hint, rules]) {
      expect(text).toContain(lang==='vi' ? '1,85' : '1.85');
      expect(text).toContain(lang==='vi' ? '7,5%' : '7.5%');
      expect(text).not.toMatch(/\{\w+\}/);
    }
  }
});

import {settledMove} from '../src/flash/flash-math';
test('history shows the actual move independently of success and ignores pending or refunded prices',()=>{
  const prices={startPrice:100,settlePrice:101};
  expect(settledMove({...prices,status:'LOST'})).toBe('UP');
  expect(settledMove({...prices,status:'WON',settlePrice:99})).toBe('DOWN');
  expect(settledMove({...prices,status:'WON',settlePrice:null})).toBeNull();
  expect(settledMove({...prices,status:'LOST',settlePrice:100})).toBeNull();
  for(const status of ['OPEN','VOID','REFUNDED'] as const)expect(settledMove({...prices,status})).toBeNull();
});
