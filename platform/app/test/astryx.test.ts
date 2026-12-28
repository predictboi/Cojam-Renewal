import { describe, expect, it } from 'vitest';
import { sheetOffset, shouldDismiss, springTiming } from '../src/ui/astryx/motion';

describe('Astryx motion', () => {
  it('samples a finite spring, landing exactly on the next selection', () => {
    const timing = springTiming(0.4, 0.85);
    expect(timing).toMatch(/^\d+ms linear\(0, .*, 1\)$/);
    expect(timing).not.toMatch(/NaN|Infinity/);
  });
  it('follows downward pulls and resists upward overscroll', () => {
    expect(sheetOffset(130, 400)).toBe(130);
    expect(sheetOffset(-100, 400)).toBeGreaterThan(-55);
    expect(sheetOffset(-100, 400)).toBeLessThan(0);
    expect(sheetOffset(-2000, 400)).toBeGreaterThan(-400);
  });
  it('keeps taps, short pulls, and upward flicks open', () => {
    expect(shouldDismiss(8, 400, 1200)).toBe(false);
    expect(shouldDismiss(90, 400, 0)).toBe(false);
    expect(shouldDismiss(210, 400, -500)).toBe(false);
    expect(shouldDismiss(380, 400, -1100)).toBe(false);
  });
  it('distinguishes slow releases, projected landings and fast flicks', () => {
    expect(shouldDismiss(200, 400, 0)).toBe(true);
    expect(shouldDismiss(190, 400, 200)).toBe(false);
    expect(shouldDismiss(180, 400, 300)).toBe(true);
    expect(shouldDismiss(60, 400, 1008)).toBe(true);
  });
});

import {generatePageRange} from '../src/ui/astryx/pageRange';
it('uses five page slots for one-handed navigation, with reachable first and last pages',()=>{
  expect(generatePageRange(1,10,0)).toEqual([1,2,3,'...',10]);
  expect(generatePageRange(50,100,0)).toEqual([1,'...',50,'...',100]);
  expect(generatePageRange(100,100,0)).toEqual([1,'...',98,99,100]);
  expect(generatePageRange(3,3,0)).toEqual([1,2,3]);
});
