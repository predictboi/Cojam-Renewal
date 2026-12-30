import { expect, test, vi } from 'vitest';
import { briefingTopics, onBriefingRead } from '../src/insights/briefing';
import type { ResultDay, Today } from '../src/api/types';

const text = Object.fromEntries(['ko','en','ja','vi'].map(lang => [lang,{title:lang+' question',rule:lang+' rule'}]));
const markets = [2,1,3].map(n=>({marketId:String(n),category:'sports',resolvesAt:n*1000,text}));
const today = {markets,state:'open'} as unknown as Today;
const days = [{rows:[{...markets[1], choice:'l',outcome:'wait',expectedAt:1000,answer:'r'},{...markets[2], choice:'r',outcome:'void'}]}] as unknown as ResultDay[];

test('readable before participation in each language, sorted by expected result, with no answer or split',()=>{
  for (const lang of ['ko','en','ja','vi'] as const) {
    const list = briefingTopics(today,[],lang);
    expect(list.map(x=>x.id)).toEqual(['1','2','3']);
    expect(list[0]).toEqual({id:'1',category:'sports',title:lang+' question',rule:lang+' rule',at:1000,picked:false});
  }
});
test('unconfirmed picks survive a missing daily feed, while voids and duplicates stay out',()=>{
  expect(briefingTopics(today,days,'ko').map(x=>x.id)).toEqual(['1','2']);
  expect(briefingTopics(undefined,days,'ko')).toEqual([{id:'1',category:'sports',title:'ko question',rule:'ko rule',at:1000,picked:true}]);
  expect(briefingTopics(undefined,[],'ko')).toEqual([]);
});
test('only a continuously visible briefing records a visit, once per mount',()=>{
  vi.useFakeTimers();
  try {
    const doc=Object.assign(new EventTarget(),{visibilityState:'hidden'});
    const mark=vi.fn();
    const mount=()=>onBriefingRead(doc as unknown as Document,mark);
    const show=(state:string)=>{doc.visibilityState=state;doc.dispatchEvent(new Event('visibilitychange'));};
    const stop=mount();
    vi.advanceTimersByTime(1500);
    show('visible');
    vi.advanceTimersByTime(900);
    show('hidden');
    vi.advanceTimersByTime(1500);
    show('visible');
    stop();
    vi.advanceTimersByTime(1500);
    expect(mark).not.toHaveBeenCalled();
    mount();
    vi.advanceTimersByTime(1500);
    show('hidden');show('visible');
    vi.advanceTimersByTime(1500);
    expect(mark).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});

test('a pending preview labels only my pick even if an early answer exists',()=>{
  const row = {...days[0].rows[0],text:{ko:{title:'문제',rule:'기준',left:'아니요',right:'예'}}};
  const [topic] = briefingTopics(undefined,[{rows:[row]}] as unknown as ResultDay[],'ko');
  expect(topic.pick).toBe('아니요');
  expect(topic).not.toHaveProperty('answer');
});
