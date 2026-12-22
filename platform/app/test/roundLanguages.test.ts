import { expect, test, vi } from 'vitest';
import { connectRound, qaToday, qaResults, qaData } from '../src/api/mock/qaRound';
import { priceVi, topicVi } from '../../staging/topic-vi.mjs';
import { devQuestionsForDay } from '../../shared/src/devQuestions';
import { mockText } from '../src/api/mock/questions';

const t = Date.UTC(2026,11,19);
const hour = 3600000;
const event = { t, at: t + 17 * hour, threshold: 0 };
const ask = (symbol: string, rest: Record<string, unknown> = {}) => topicVi({ ...event, symbol, ...rest })!;

test('Vietnamese preserves exchange rate precision, local calendar order and the strict threshold', () => {
  const q = ask('ecb', { level: '1.0710', threshold: 1.071, c: 'USD' });
  expect(q.title).toContain('19/12');
  expect(q.title).toContain('vượt 1,0710 USD');
  expect(q.rule).toContain('“Không”');
  expect(q.settle).toEqual('20/12 02:00 KST');
  expect(ask('commons', { threshold: 3 }).title).toContain('ít nhất 4');
  expect(ask('views-tech', { key: 'Artificial_intelligence', threshold: 4221 }).title).toContain('“Trí tuệ nhân tạo”');
  expect(ask('views-tech', { key: 'ChatGPT', threshold: 4221 }).title).toContain('4.221');
});

test('the home team, draw rule, KST kickoff date and settlement date match the event', () => {
  const game = { home: 'A', away: 'B', t: t - 8 * hour, at: t - 4 * hour, source: 'Premier League' };
  const q = ask('EPL', game);
  expect(q.title).toContain('01:00 KST ngày 19/12');
  expect(q.title).toContain('đội chủ nhà A có thắng B');
  expect(q.rule).toContain('Hòa');
  expect(q.settle).toEqual('19/12 05:00 KST');
  for (const sport of ['NHL','MLB','NBA']) expect(ask(sport,game).rule).toContain('hiệp phụ');
});

test('the 3-hour Kp window, OKX candle and its close refer to different instants', () => {
  expect(ask('kp',{ t:t+3*hour }).title).toContain('3 giờ kể từ 12:00 KST');
  const price = { threshold: 0.123, level: '0.12300' };
  const q = ask('okx',{ ...price, t:t+9*hour, at:t+9*hour+60000, coin:'SOL' });
  expect(q.rule).toContain('18:00 KST');
  expect(q.title).toContain('18:01 KST');
  expect(q.title).toContain('0,12300 USDT');
  const old = priceVi({ ...price, symbol: 'DOGE' }, t + 15 * hour - 60000);
  expect(old.title).toContain('00:00 KST');
  expect(old.rule).toContain('23:59 KST');
});

test('all development questions, including weekend swaps, have a Vietnamese choice and result time', () => {
  const day = t / 86400000;
  for (const q of Object.values(devQuestionsForDay(day)).flat()) {
    const text = mockText(q, day);
    expect(text.vi.title).not.toEqual(text.en.title);
    expect(text.vi.title).toContain('không?');
    expect(text.vi.settle).toMatch(/^(20|21)\/12 \d\d:\d\d KST$/);
    expect(text.vi.rule).toBeTruthy();
  }
});

test('each published topic has complete Vietnamese copy without using the eventual observation', () => {
  for (const symbol of ['fed','whitehouse','commons','kp','views-world','views-politics','views-sports','views-markets','views-tech','views-culture']) {
    const vi = ask(symbol,{key:'United_Nations'});
    expect(vi).toMatchObject({ left:'Không', right:'Có' });
    expect(vi.title).toMatch(/không\?$/);
    expect(vi.rule).toBeTruthy();
    expect(ask(symbol, {key:'United_Nations', outcome:2, price:999})).toEqual(vi);
  }
});

test('a three-language archive is localized on cards, results and the data page without rewriting it', async () => {
  const en = { title:'Published title', rule:'Published rule', left:'No', right:'Yes', settle:'09:00 KST' };
  const markets = ['sports','markets','politics','world','tech'].map((category, i) => ({
    ...event, category, symbol:'views-' + category, key:'United_Nations', threshold: 4221,
    source:'Wikimedia', sourceUrl:'https://wikimedia.org/', votes:[15,15],
    text:{en,ko:en,ja:en,...(i===0 ? {vi:{}} : {})},
  }));
  const old = { source:'MULTI', stage:'closed', stagingOnly:true, markets,
    openedAt:new Date(t-86400000).toISOString(), closesAt:new Date(t).toISOString(), resolvesAt:new Date(event.at).toISOString() };
  const before = JSON.stringify(old);
  vi.useFakeTimers();
  vi.setSystemTime(t+hour);
  vi.stubGlobal('fetch',async () => ({ok:true,status:200,json:async()=>old}));
  try {
    expect(await connectRound()).toEqual('connected');
    const today = qaToday({},false);
    const title = today.markets[0].text.vi.title;
    expect(title).toContain('Liên Hợp Quốc');
    expect(qaResults({[today.markets[0].marketId]:2},false).days[0].rows[0].text.vi.title).toEqual(title);
    expect(qaData().days[0].markets[0].text.vi?.title).toEqual(title);
    expect(JSON.stringify(old)).toEqual(before);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

test.each([['2026-12-22',100,50],['2026-12-23',75,40]] as const)('daily totals follow the publication date %s',async (date,complete,hit)=>{
  const start=Date.parse(date+'T00:00:00+09:00');
  const en={title:'Daily',left:'No',right:'Yes',rule:'Strictly greater',settle:'00:00 KST'};
  const markets=['sports','markets','politics','world','crypto'].map((category,i)=>({
    category,symbol:'okx',threshold:10,at:start+86400000+i*1000,text:{en,ko:en,ja:en,vi:en},
    votes:[15,15],source:'OKX',sourceUrl:'https://www.okx.com/',price:11,outcome:2,
  }));
  const round={id:'world-'+date,source:'MULTI',stage:'settled',stagingOnly:true,markets,
    openedAt:new Date(start).toISOString(),closesAt:new Date(start+86340000).toISOString(),
    resolvesAt:new Date(start+86404000).toISOString()};
  vi.stubGlobal('fetch',async()=>({ok:true,status:200,json:async()=>round}));
  try{
    await connectRound();
    const picks=qaToday({},false).markets.map(m=>[m.marketId,2]);
    expect(qaResults(Object.fromEntries(picks.slice(0,1)),false).days[0].points).toBe(hit);
    expect(qaResults(Object.fromEntries(picks),true).days[0].points).toBe(complete+5*hit);
  }finally{vi.unstubAllGlobals()}
});
