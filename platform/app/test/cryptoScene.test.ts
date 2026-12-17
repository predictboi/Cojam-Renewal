import { describe, expect, it } from 'vitest';
import { cryptoSubject } from '../src/ui/cryptoScene';
import { scene } from '../src/ui/scene';

describe('deck artwork', () => {
  const examples = [
    ['btc', '비트코인', 'Bitcoin', 'ビットコイン'],
    ['eth', '이더리움', 'Ethereum', 'イーサリアム'],
    ['sol', '솔라나', 'Solana', 'ソラナ'],
    ['xrp', '리플', 'XRP', 'リップル'],
    ['doge', '도지코인', 'Dogecoin', 'ドージコイン'],
  ];
  for (const [subject, ko, en, ja] of examples) {
    it('selects ' + subject + ' in every language even with generic image URLs', () => {
      for (const title of [ko + '은', 'Will ' + en + ' exceed $15?', ja + 'は？', subject.toUpperCase() + 'USDT']) {
        expect(cryptoSubject(title, '/assets/img/q1-bitcoin.svg')).toBe(subject);
        expect(scene('crypto', null, title)).toBe(scene('crypto', '/coins/' + subject + '.svg'));
      }
    });
  }
  it('keeps ambiguous assets neutral and never inserts user data', () => {
    expect(cryptoSubject('ETH/BTC', '/img/btc.svg')).toBe('neutral');
    expect(cryptoSubject('KAIA', '/assets/img/q1-bitcoin.svg')).toBe('neutral');
    expect(cryptoSubject('Absolute', '/art?sol')).toBe('neutral');
    const svg = scene('crypto', 'javascript:alert(1)', '<script/>');
    expect(svg).not.toMatch(/script|alert|<text|<image|<use/);
    expect(new Set([svg, ...examples.map(([c]) => scene('crypto', null, c))]).size).toBe(6);
  });
});
