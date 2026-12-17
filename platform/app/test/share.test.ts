import { describe, it, expect } from 'vitest';
import type { ResultDay } from '../src/api/types';
import { mark, optInCode, publicScore, summary } from '../src/share/score';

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
    expect(summary(score, true)).toContain('2문제 중 1문제 적중');
    expect(summary(score, false)).toContain('1 of 2');
  });
  it('only includes a valid invite code on explicit opt-in and never on hold', () => {
    expect(optInCode(false, false, 'ABC123')).toBe('');
    expect(optInCode(true, true, 'ABC123')).toBe('');
    expect(optInCode(true, false, 'https://example.com')).toBe('');
    expect(optInCode(true, false, 'ABC123')).toBe('ABC123');
  });
});
