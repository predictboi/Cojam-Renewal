import { expect, test } from 'vitest';
import { reportFor, resolvedPick, score } from '../src/insights/report';
import type { ResultRow, ResultDay } from '../src/api/types';

const pick = { category: 'sports', choice: 'l', outcome: 'hit' } as ResultRow;
const day = { rows: [pick] } as ResultDay;

test('only latest seven participation days and resolved picks count', () => {
  const history = [{ rows: [{ ...pick, choice: null }, ...['wait','none','void'].map(outcome => ({ ...pick, outcome }))] } as ResultDay, ...Array(7).fill(day)];
  expect(reportFor(history).totals.count).toBe(6);
  expect(reportFor([]).settled).toEqual([]);
});

test('final corrections and pending credits count toward per-category accuracy', () => {
  const report = reportFor([{ ...day, rows: [
    { ...pick, outcome:'pend' }, { ...pick, outcome:'miss', answer:'l' }, { ...pick, outcome:'corr', answer:'r' }
  ] }]);
  expect(report.groups[0]).toMatchObject({ category:'sports', count:3, hits:2, rate:66.6 });
});

test('tier requires both minimum accuracy and minimum count', () => {
  const tier = (hits:number, count:number) => score([
    ...Array(hits).fill(resolvedPick(pick)[0]),
    ...Array(count-hits).fill(resolvedPick({ ...pick, outcome:'miss' })[0])
  ]).tier;
  expect(tier(9,9)).toBe(0);
  expect(tier(11,20)).toBe(1);
  expect(tier(13,20)).toBe(2);
  expect(tier(15,20)).toBe(3);
});
