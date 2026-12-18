import { expect, test, vi } from 'vitest';
import { currentDayId, weekOf } from '../../shared/src/time';
import { F } from '../src/lib/fmt';

vi.mock('../src/i18n', () => ({ currentLang: () => 'en' }));

const previousWeek = (at: string) => F.rankingWeek(weekOf(currentDayId(Date.parse(at))) - 1);

test('the last ranking covers Monday to Sunday, even across a year boundary', () => {
  expect(previousWeek('2027-01-06T15:00:00Z')).toBe('Dec 28 – Jan 3');
});

test('the previous ranking changes at Monday 09:00 KST', () => {
  expect(previousWeek('2026-12-21T08:59:59+09:00')).toBe('Dec 7 – Dec 13');
  expect(previousWeek('2026-12-21T09:00:00+09:00')).toBe('Dec 14 – Dec 20');
});
