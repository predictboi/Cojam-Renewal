import test from 'node:test';
import assert from 'node:assert/strict';
import {votes,recessProof,scheduledSitting} from './commons.mjs';
import {observe,reader,H} from './topics.mjs';

const t=Date.UTC(2026,11,23);
const market={symbol:'commons',t,at:t+29*H,sourceUrl:votes(t)};
const latest='https://commonsvotes-api.parliament.uk/data/divisions.json/search?take=5';
const hansard='https://hansard.parliament.uk/commons/2026-12-23';
const diary='https://whatson.parliament.uk/commons/2026-12-23';
const row=d=>({DivisionId:123,Date:d+'T12:53:12',AyeCount:1,NoCount:2});
const record='The House did not sit on Wednesday 23 December 2026 due to Recess - Commons.';
const calendar='<a class="date-item visible selected sitting-none" title="Wednesday 23 December 2026" href="/commons/2026-12-23/">'+
  '<div class="house-sitting-indicator house-sitting-indicator-commons not-sitting" >The House of Commons is in recess.';
const read=(overrides={})=>reader(async url=>{
  const item=({[votes(t)]:[],[latest]:[row('2026-12-16')],[hansard]:record,[diary]:calendar,...overrides})[url];
  assert.notEqual(item,undefined,'unexpected_request');
  return typeof item==='string'?item:JSON.stringify(item);
});
const result=(overrides,opts)=>observe(market,market.at,read(overrides),opts);

test('a recess requires exact, independently dated confirmations and keeps all source digests',async()=>{
  const f=await result();
  assert.equal(f.value,0);
  assert.deepEqual(f.detail,{divisionIds:[],nonSittingDay:'2026-12-23'});
  assert.deepEqual(f.sources.map(s=>s.url),[votes(t),latest,hansard,diary]);
  assert.equal(recessProof(t,f),true);
  for(const patch of [{value:1},{sources:f.sources.slice(0,-1)},{detail:{divisionIds:[]}}]){
    assert.equal(recessProof(t,{...f,...patch}),false);
  }
  assert.equal(recessProof(t+24*H,f),false);
});
test('an empty feed, wrong date, different House or sitting calendar cannot settle a recess',async()=>{
  for(const overrides of [
    {[hansard]:''},{[diary]:''},{[hansard]:record.replace('23','24')},
    {[hansard]:record.replace('Commons','Lords')},{[diary]:calendar.replace('selected','adjacent')},
    {[diary]:calendar.replace('commons not-sitting','commons sitting')}
  ])await assert.rejects(result(overrides),/unconfirmed_empty/);
  await assert.rejects(result({[latest]:[row('2026-12-23')]}),/source_conflict/);
  await assert.rejects(result({[latest]:[{}]}),/incomplete_divisions/);
});
test('existing vote proofs remain valid but cannot reopen an archive without corroboration',async()=>{
  const later={[latest]:[row('2027-01-06')]};
  const f=await result(later);
  assert.deepEqual(f.sources.map(s=>s.url),[votes(t),latest]);
  assert.equal(recessProof(t,f),false);
  assert.equal(recessProof(t,await result(later,{requireRecess:true})),true);
  const live=await result({[votes(t)]:[row('2026-12-23')]});
  assert.equal(live.value,1);
  assert.equal(live.sources.length,1);
  await assert.rejects(result({[votes(t)]:[row('2026-12-22')]}),/incomplete_divisions/);
});
test('new questions require a scheduled Commons sitting on the selected date',async()=>{
  assert.equal(await scheduledSitting(t,read()),false);
  const sitting=calendar.replace('commons not-sitting','commons sitting').replace('sitting-none','sitting-both-houses');
  assert.equal(await scheduledSitting(t,read({[diary]:sitting})),true);
  assert.equal(await scheduledSitting(t,read({[diary]:sitting.replace('12-23','12-24')})),false);
});
