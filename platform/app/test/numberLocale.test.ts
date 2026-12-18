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
