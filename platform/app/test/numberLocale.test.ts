import { expect, test, vi } from 'vitest';
import { F, parseAmount } from '../src/lib/fmt';
const state=vi.hoisted(()=>({language:'en'}));
vi.mock('../src/i18n',()=>({currentLang:()=>state.language}));
test('formatted Vietnamese and English wallet amounts round-trip at the app precision',()=>{
  for (const lang of ['en','ko','ja','vi']) {
    state.language=lang;
    for (const n of [0,0.0001,1.2345,1234,1234.5678,1234567.01]) expect(parseAmount(F.dec(n)).value).toBe(n);
  }
  expect(F.int(1234)).toBe('1.234');
  expect(parseAmount('0,125 CT').value).toBe(0.125);
  expect(parseAmount('1.2,34').bad).toBe(true);
});

test('earnings and vault charts honor their respective day boundaries and Vietnamese date order', () => {
  const at = Date.UTC(2026, 11, 31, 15);
  state.language = 'vi';
  expect(F.chartDate(at, 'UTC')).toBe('31/12');
  expect(F.chartDate(at, 'KST')).toBe('01/01');
  expect(F.chartDate(at, 'KST', true)).toBe('01/2027');
  expect(F.dec(.0021, 8)).toBe('0,0021');
  state.language = 'ja';
  expect(F.chartDate(at, 'UTC')).toBe('12/31');
  expect(F.chartDate(at, 'KST', true)).toBe('2027/01');
});
