import {expect, test} from 'vitest';
import {orderedAssets} from '../src/flash/asset-order';

const feed=[{id:'a',price:10},{id:'b',price:20},{id:'new',price:30}];
const saved=['b','removed','a','b'];
test('the default order ignores saved preferences when switched off',()=>{
  expect(orderedAssets(feed,{enabled:false,ids:saved})).toBe(feed);
});
test('custom order preserves current quotes, drops unavailable IDs and appends new symbols once',()=>{
  const result=orderedAssets(feed,{enabled:true,ids:saved});
  expect(result.map(a=>a.id)).toEqual(['b','a','new']);
  expect(result[0]).toBe(feed[1]);
  expect(feed[0].id).toEqual('a');
  const update=feed.map(a=>({...a,price:a.price+2}));
  expect(orderedAssets(update,{enabled:true,ids:saved})[0].price).toBe(22);
});
