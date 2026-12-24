import { expect, test } from 'vitest';
import { creditLabel } from '../src/extra/creditLabel';

test('point history uses the prediction date, local calendar order and one-based question number', () => {
  const id = 'hit/world-2026-12-19#4';
  expect(creditLabel(id,'vi')).toBe('19/12 · Đoán đúng câu 5');
  expect(creditLabel(id,'ko')).toBe('12/19 · 5번 문제 적중');
  expect(creditLabel(id,'en')).toBe('12/19 · Correct pick #5');
  expect(creditLabel('hit/world-2026-12-19#0','ja')).toContain('1');
});

test('recognizes current and legacy credits and never labels an unknown entry as an extra win', () => {
  expect(creditLabel('ref/user/five/123/1','en')).toBe('5 picks by a friend');
  expect(creditLabel('ref/pick/user/id','en')).toBe('Friend’s pick');
  expect(creditLabel('ref/user/hit/id','en')).toBe('Friend’s correct pick');
  expect(creditLabel('x123456','en')).toBe('Correct extra pick');
  expect(creditLabel('flash/refund/abc','vi')).toBe('Hoàn điểm Flash');
  expect(creditLabel('flash/payout/abc','en')).toBe('Flash payout');
  expect(creditLabel('flash/stake/abc','ko')).toBe('플래시 참여');
  expect(creditLabel('unknown','en')).toBe('Points activity');
  expect(creditLabel('hit','en')).not.toContain('NaN');
});
