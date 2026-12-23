import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

test('Flash chime and vibration are independent, saved and silent in the background', async () => {
  const store = new Map();
  vi.stubGlobal('localStorage', {getItem: store.get.bind(store), setItem: store.set.bind(store)});
  const vibrate = vi.fn();
  vi.stubGlobal('navigator', {vibrate});
  const page = {hidden:false};
  vi.stubGlobal('document', page);
  const start = vi.fn();
  vi.stubGlobal('AudioContext', class {
    state = 'running';
    currentTime = 0;
    createOscillator() {
      return {frequency:{value:0}, start, stop:vi.fn(), connect:(node:unknown)=>node};
    }
    createGain() {
      return {gain:{setValueAtTime:vi.fn(), linearRampToValueAtTime:vi.fn(), exponentialRampToValueAtTime:vi.fn()}, connect:vi.fn()};
    }
  });
  const {prepareWinSound, setWinEffect, playWinFeedback} = await import('../src/flash/win-feedback');
  prepareWinSound();
  expect(start).not.toHaveBeenCalled();
  playWinFeedback();
  expect(start).toHaveBeenCalledTimes(2);
  expect(vibrate).toHaveBeenCalledWith(16);
  setWinEffect('sound', false);
  playWinFeedback();
  expect(start).toHaveBeenCalledTimes(2);
  expect(vibrate).toHaveBeenCalledTimes(2);
  setWinEffect('sound', true);
  setWinEffect('vibration', false);
  playWinFeedback();
  page.hidden = true;
  playWinFeedback();
  expect(start).toHaveBeenCalledTimes(4);
  expect(vibrate).toHaveBeenCalledTimes(2);
  vi.resetModules();
  const reloaded = await import('../src/flash/win-feedback');
  expect(reloaded.useWinFeedback.getState()).toEqual({sound:true,vibration:false});
});

test('missing browser APIs and denied storage do not block a win', async () => {
  vi.stubGlobal('document', {hidden:false});
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', undefined);
  vi.stubGlobal('AudioContext', undefined);
  const fx = await import('../src/flash/win-feedback');
  fx.setWinEffect('sound', true);
  expect(() => fx.playWinFeedback()).not.toThrow();
  fx.setWinEffect('vibration', false);
  expect(fx.useWinFeedback.getState().vibration).toBe(false);
});
