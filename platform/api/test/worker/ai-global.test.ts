import { expect, it } from 'vitest';
import { fakeDraft } from '../../src/ai/fake.ts';
import { bannedTopics, bannedInText } from '../../src/ai/validate.ts';
import { verifiedForDecision } from '../../src/ai/resolve.ts';
import { CHECKLIST, failedChecks, type Validation } from '../../src/ai/schemas.ts';
import { selectFive } from '../../src/ai/select.ts';
import { dayEnd } from '../../../shared/src/time.ts';

function election() {
  const d = fakeDraft(21000,'Culture',1);
  d.kind = 'discrete';
  d.en.title = 'Will X win the national presidential election?';
  d.ko.title = '이번 대선에서 X가 당선될까요?';
  d.ja.title = '大統領選でXが勝つ？';
  d.criteria = 'B only if certified final results confirm X as winner';
  d.primarySource = {name:'National Election Commission',url:'https://election.example.gov/results'};
  return d;
}
it('permits only the specific election exception, preserves unrelated exclusions', () => {
  const d=election();
  expect(bannedTopics(d)).toEqual([]);
  expect(bannedInText(d.en.title)).toContain('elections and politics');
  for (const patch of [{criteria:'exit poll'},{outsideSlug:'example'},{kind:'continuous' as const},{entities:['war']},{entities:['senate']}]) {
    expect(bannedTopics({...d,...patch})).not.toHaveLength(0);
  }
});
it('requires an official Fed decision and an unambiguous benchmark', () => {
  const d=fakeDraft(21000,'Markets',1);
  d.kind='discrete';
  d.en.title='Will the FOMC cut rates?';
  d.criteria='Compare the upper bound of the new and previous target ranges';
  d.primarySource={name:'Fed',url:'https://www.federalreserve.gov/monetarypolicy.htm'};
  expect(bannedTopics(d)).toEqual([]);
  expect(bannedTopics({...d,criteria:'Will a speech be dovish?'})).not.toHaveLength(0);
  d.primarySource.url='https://federalreserve.gov.example.com/';
  expect(bannedTopics(d)).not.toHaveLength(0);
});
it('does not fill spare slots with extra elections',()=>{
  const cands=['Brazil presidential election winner','Presidential election turnout in Peru'].map((titleEn,id)=>({titleEn,id,category:'Culture' as const,resolvesAt:dayEnd(21000)+3600,quality:1}));
  expect(selectFive(cands,{Culture:1,Crypto:2,Markets:1,Sports:1,Weather:0},21000)).toHaveLength(1);
});
it('requires matched quotes on both domains on every high impact run',()=>{
  const d=election();
  const pm={marketId:1,dayId:21000,category:d.category,en:d.en,criteria:d.criteria,primary:d.primarySource,secondary:d.secondarySource,resolvesAt:1};
  const [a,b]=[pm.primary,pm.secondary].map(x=>({url:x.url,text:'example',retrievedAt:null}));
  for (const title of [d.en.title,'Will the Federal Reserve cut rates?']){
    const market={...pm,en:{...d.en,title}};
    expect(verifiedForDecision(market,[a,null,a])).toBe(0);
    expect(verifiedForDecision(market,[b,a])).toBe(2);
    expect(verifiedForDecision({...market,secondary:market.primary},[a,a])).toBe(0);
  }
});
it('requires a complete global review, including missing or contradictory checks',()=>{
  const v: Validation={checks:CHECKLIST.map(id=>({id,pass:true,note:'ok'})),verdict:'accept',summary:'',qualityScore:1};
  expect(failedChecks(v)).toEqual([]);
  expect(failedChecks({...v,checks:v.checks.filter(x=>x.id!=='global_relevance')})).toEqual(['global_relevance']);
  v.checks.push({id:'global_relevance',pass:false,note:'local'});
  expect(failedChecks(v)).toEqual(['global_relevance']);
});
