import { describe, it, expect, vi } from 'vitest';
import type { ResultDay } from '../src/api/types';
import { mark, optInCode, publicScore, summary, shareText, xIntent } from '../src/share/score';

import {challengeLink,challengeReturn,codeFromLink} from '../src/friends/challenge';
vi.mock('../src/config',()=>({CONFIG:{}}));
vi.mock('../src/api/mock/extraClient',()=>({}));
vi.mock('../src/api/mock/qaRound',()=>({QA_ROUND:true}));
vi.mock('../src/api/client',()=>({}));

describe('shareable daily result', () => {
  it('ignores unpublished answers, voided and skipped picks', () => {
    expect(mark({ choice: 'l', outcome: 'wait', answer: 'l' })).toBe('wait');
    expect(mark({ choice: 'l', outcome: 'void', answer: 'l' })).toBe('void');
    expect(mark({ choice: null, outcome: 'hit', answer: 'r' })).toBe('none');
  });
  it('uses the corrected oracle answer and distinguishes pending credit from pending outcomes', () => {
    expect(mark({ choice: 'l', outcome: 'corr', answer: 'r' })).toBe('miss');
    expect(mark({ choice: 'l', outcome: 'corr' })).toBe('wait');
    expect(mark({ choice: 'l', outcome: 'pend', answer: 'l' })).toBe('hit');
  });
  it('only counts decided picks and only serializes public fields', () => {
    const score = publicScore({ dayId: 1, points: 444, rows: [
      { choice: 'l', outcome: 'hit', marketId: 'private-id' },
      { choice: 'r', outcome: 'miss' },
      { choice: 'l', outcome: 'wait' },
      { choice: 'r', outcome: 'void' },
      { choice: null, outcome: 'none' },
    ] } as ResultDay);
    expect(score).toEqual({ date: '1970-01-02', correct: 1, decided: 2, waiting: 1, marks: ['hit','miss','wait','void','none'] });
    expect(summary(score, 'ko')).toContain('2문제 중 1문제 적중');
    expect(summary(score, 'en')).toContain('1 of 2');
  });
  it('only includes a valid invite code on explicit opt-in and never on hold', () => {
    expect(optInCode(false, false, 'ABC123')).toBe('');
    expect(optInCode(true, true, 'ABC123')).toBe('');
    expect(optInCode(true, false, 'https://example.com')).toBe('');
    expect(optInCode(true, false, 'ABC123')).toBe('ABC123');
  });
});

describe('private invitation and public score links',()=>{
  const base='https://qa.example/friends?wallet=private&round=previous#old';
  const code='ABC1234567';
  it('uses only this origin, the correct QA mode and a fragment for the room',()=>{
    expect(challengeLink(base,code,'privy')).toBe('https://qa.example/friends?topics=1&auth=privy#challenge='+code);
    expect(challengeLink(base,code,'demo')).toBe('https://qa.example/friends?topics=1&demo=1#challenge='+code);
    expect(challengeLink(base,code,'app')).toBe('https://qa.example/friends#challenge='+code);
    expect(challengeLink(base,code+'&extra','privy')).toBe('');
  });
  it('allows only a known return route, prefills validated codes and accepts legacy links',()=>{
    expect(challengeReturn('/friends#challenge='+code.toLowerCase())).toBe('/friends?topics=1#challenge='+code);
    expect(challengeReturn('//other.example/friends#challenge='+code)).toBeUndefined();
    expect(challengeReturn('/friends#challenge='+code+'&bad')).toBeUndefined();
    expect(codeFromLink('#challenge='+code,null)).toBe(code);
    expect(codeFromLink('',code)).toBe(code);
    expect(codeFromLink('#challenge='+code+'1',null)).toBe('');
  });
  it('only includes the date and localized summary in text shares',()=>{
    const score=Object.assign(publicScore({dayId:1,rows:[{choice:'r',outcome:'hit'}]} as ResultDay),{wallet:'private',code});
    for(const lang of ['ko','en','ja','vi'] as const){
      const url=new URL(xIntent(score,lang));
      expect([...url.searchParams.keys()]).toEqual(['text']);
      expect(url.searchParams.get('text')).toBe(shareText(score,lang));
      expect(url.href).not.toContain(code);
      expect(url.href).not.toContain('private');
    }
  });
});
