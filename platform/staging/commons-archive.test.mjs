import {test} from 'node:test';
import assert from 'node:assert/strict';
import {corroborateCommons} from './commons-archive.mjs';
import archive from './commons-2026-12-23.json' with {type:'json'};
import {reader} from './topics.mjs';
import {votes,recessProof} from './commons.mjs';

const t=Date.UTC(2026,11,23),m={symbol:'commons',sourceUrl:votes(t),t,at:t+29*3600000};
const now=Date.parse(archive.capturedAt)+60000;
const read=(day=[],recent=archive.records.recent)=>reader(async url=>{
  assert(archive.sources.slice(0,2).some(x=>x.url===url));
  return JSON.stringify(url===m.sourceUrl?day:recent);
});
test('dated corroboration still requires current Parliament data and retains both source digests',async()=>{
  const f=await corroborateCommons(m,now,read());
  assert.equal(f.value,0);assert(recessProof(t,f));
  assert.deepEqual(f.sources.slice(2),archive.sources.slice(2));
  assert.equal(f.detail.capturedAt,archive.capturedAt);
  assert.equal(f.at,new Date(now).toISOString());
});
test('no archive-only verdict for changed, unavailable or inconsistent records',async()=>{
  const changed={...archive,records:{...archive.records,calendar:'changed'}};
  await assert.rejects(corroborateCommons(m,now,read(),changed),/changed_archive/);
  await assert.rejects(corroborateCommons(m,now,read([{}])),/source_conflict/);
  await assert.rejects(corroborateCommons(m,now,read([],[])),/incomplete_divisions/);
  await assert.rejects(corroborateCommons(m,now,read([],[{Date:'2026-12-23T01:00:00',DivisionId:1}])),/source_conflict/);
  await assert.rejects(corroborateCommons(m,now,reader(async()=>{throw Error('offline')})),/offline/);
  await assert.rejects(corroborateCommons({...m,t:t+86400000},now,read()),/wrong_market/);
  await assert.rejects(corroborateCommons(m,now-100000,read()),/wrong_observation_window/);
});
