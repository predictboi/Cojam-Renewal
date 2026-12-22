import {expect, test} from 'vitest';
import {fillHistory} from '../src/flash/flash-motion';
import {capacity, latestSnapshot, position, type Snapshot} from '../src/flash/flash-state';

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
