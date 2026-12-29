import {expect, test} from 'vitest';
import {displayTitle, displayQuestions} from '../src/i18n/questionText';

test('localized daily titles keep the threshold, including trailing zeros', () => {
  expect(displayTitle('2026-12-30 Nasdaq Composite 종가가 25187.15을 넘을까요?', 'ko'))
    .toBe('2026년 12월 30일 나스닥 종합지수 종가가 25,187.15포인트를 넘을까요?');
  expect(displayTitle('BTC 종가가 49204.20 USDT를 넘을까요?', 'ko')).toBe('BTC 종가가 49,204.20 USDT를 넘을까요?');
  expect(displayTitle('BTCの終値は49204.20 USDTを超える？', 'ja')).toBe('BTCの終値は49,204.20 USDTを超えますか？');
  expect(displayTitle('BTC có vượt 49204,20 USDT không?', 'vi')).toBe('BTC có vượt 49.204,20 USDT không?');
});

test('does not change published questions, resolution rules, or unknown formats', () => {
  const original=Object.freeze({title:'Nasdaq Compositeの終値は25000.00を超えますか？',rule:'25000.00',left:'L',right:'R'});
  const localized=Object.freeze({en:original, ko:original, ja:original, vi:original});
  const rendered=displayQuestions(localized);
  expect(rendered.ja.title).toBe('ナスダック総合指数の終値は25,000.00を超えますか？');
  expect(rendered.ja.rule).toBe(original.rule);
  expect(rendered.en).toBe(original);
  expect(displayQuestions(rendered)).toEqual(rendered);
  expect(original.title).toContain('25000.00');
  expect(displayTitle('1.0710 USD以下？','ja')).toBe('1.0710 USD以下？');
});
