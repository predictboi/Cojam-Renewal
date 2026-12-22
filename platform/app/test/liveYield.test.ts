import {describe,expect,it} from 'vitest';
import {extraDigits,liveYield,maxEstimateAge,splitYield} from '../src/wallet/liveYield';
import type {Book} from '../src/wallet/assetBook';

const book={invested:7580000,rate:.0871,earnings:{total:123456,microFraction:.75}} as Book;
describe('personal yield counter',()=>{
  it('uses applied APY and elapsed time rather than the number of frames',()=>{
    expect(liveYield(book,0)).toBe(123456.75);
    const value=liveYield(book,30000);
    expect(value).toBeCloseTo(123456.75+7580000.75*((1.0871)**(30/31536000)-1),7);
    expect(liveYield(book,30001)).toBeGreaterThan(value);
    expect(liveYield(book,90000)).toBe(liveYield(book,maxEstimateAge));
    expect(liveYield(book,-500)).toBe(liveYield(book,0));
  });
  it('keeps the first six decimals exact across a carry',()=>{
    expect(splitYield(999999.99999,3)).toEqual({whole:0,decimals:'999999',tail:'999'});
    expect(splitYield(1000000.125,4)).toEqual({whole:1,decimals:'000000',tail:'1250'});
    expect(splitYield(1.000001,2)).toEqual({whole:0,decimals:'000001',tail:'00'});
  });
  it('adds precision for smaller deposits without changing the rate',()=>{
    expect(extraDigits(book)).toBe(3);
    expect(extraDigits({...book,invested:10000})).toBe(6);
    expect(extraDigits({...book,invested:1e9})).toBe(2);
    expect(liveYield({...book,rate:0},1000)).toBe(123456.75);
  });
});
