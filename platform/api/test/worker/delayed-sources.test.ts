import {it,expect} from 'vitest';
import {resolutionDomains,verifiedForDecision,decide,DELAY_SEC} from '../../src/ai/resolve.ts';
const p={marketId:1,dayId:1,category:'sports',resolvesAt:1000,criteria:'Regular time',
  en:{title:'Home win?',left:'No',right:'Yes',rule:'Regular time'},
  primary:{name:'League',url:'https://league.example/a'},secondary:{name:'Club',url:'https://club.example/a'}};
const doc=(host:string)=>({url:'https://'+host+'/match',text:'Full time',retrievedAt:null});
it('expands a delayed search only after 30 min and only on the fixed list',()=>{
  expect(resolutionDomains(p,2799)).toEqual(['league.example','club.example']);
  expect(resolutionDomains(p,1000+DELAY_SEC)).toContain('espn.com');
  expect(resolutionDomains({...p,category:'crypto'},2800)).not.toContain('espn.com');
});
it('does not replace named sources with news or let disputed results pay',()=>{
  expect(verifiedForDecision(p,[doc('reuters.com'),doc('espn.com')])).toBe(0);
  expect(verifiedForDecision(p,[doc('club.example.evil.example'),doc('league.example')])).toBe(1);
  const ok={outcome:'A',verifiedQuotes:1,confidence:1,eventCancelled:false} as const;
  expect(decide([ok,{...ok,outcome:'B'}],undefined,2800,1,1000).action).toBe('wait');
});
