// The mock adapter's questions: the design's example texts broke the timing rule (an outcome known before the day
// ends, e.g. "close above $100,000 today"), so the mock uses the compliant dev sets from platform/shared (the same ones
// `npm run dev:seed` puts in the local API). Keys follow design-mock.json: q1..q5 today's set, p1..p7 past rows.
import { DEV_EARLIER, DEV_TODAY, DEV_YESTERDAY, type DevQuestion } from '../../../../shared/src/devQuestions.ts';
import { currentDayId } from '../../../../shared/src/time.ts';
import type { Lang, QText, Localized } from '../types';

// Local development sets predate Vietnamese. Keep the shared API fixtures intact
// and add display text using the same day and resolution offset as the source.
const dateVi = (iso: string) => iso.slice(8,10) + '/' + iso.slice(5,7);
function seedVi(q: DevQuestion, day: number): QText {
  const next = (day + 1) * 86400000;
  const d = dateVi(new Date(next).toISOString());
  const final = new Date(next + (540 + q.resolveAfterMin) * 60000).toISOString();
  const n = dateVi(final);
  const settle = n + ' ' + final.slice(11,16) + ' KST';
  const ask = (title: string, rule: string, left = 'Không', right = 'Có') => ({title, rule, left, right, settle});
  const prices: Record<string,[string,string]> = {
    'btc-100k':['BTC','100.000'], 'btc-98k':['BTC','98.000'], 'eth-3500':['ETH','3.500'],
    'kaia-015':['KAIA','0,15'], 'xrp-250':['XRP','2,50']
  };
  if (prices[q.key]) {
    const [coin,v] = prices[q.key];
    return ask(`Lúc 21:00 KST ngày ${d}, giá ${coin} có vượt ${v} USD không?`,
      `Giá ${coin}/USDT trên Binance lúc 21:00 KST`);
  }
  const high = (city: string, degrees: number, source: string) => ask(
    `Ngày ${d}, nhiệt độ cao nhất tại ${city} có đạt ít nhất ${degrees}°C không?`,
    `Nhiệt độ cao nhất trong ngày tại trạm ${city} của ${source}`);
  switch (q.key) {
    case 'usdkrw-1400': return ask(`Ngày ${d}, tỷ giá USD/KRW có đóng cửa trên 1.400 won không?`, 'Tỷ giá đóng cửa tại Seoul lúc 15:30 KST');
    case 'seoul-10': return high('Seoul', 10, 'KMA');
    case 'tokyo-15': return high('Tokyo', 15, 'JMA');
    case 'osaka-15': return high('Osaka', 15, 'JMA');
    case 'busan-15': return high('Busan', 15, 'KMA');
    case 'epl-3goals': return ask(`Trận Ngoại hạng Anh lúc 05:00 KST ngày ${n} có ít nhất 3 bàn thắng không?`,
      'Tổng số bàn thắng trong thời gian thi đấu chính thức', 'Tối đa 2 bàn', 'Từ 3 bàn');
    case 'kospi-up': return ask(`Ngày ${d}, KOSPI có đóng cửa cao hơn phiên trước không?`, 'So sánh giá đóng cửa chính thức của hai phiên theo KRX');
    case 'tokyo-rain': return ask(`Ngày ${d}, Tokyo có mưa không?`, 'Trạm Tokyo của JMA ghi nhận lượng mưa từ 0,5 mm trong ngày');
    case 'vleague-home': return ask(`Đội chủ nhà có thắng trận bóng chuyền V-League ngày ${d} không?`, 'Kết quả chính thức của KOVO');
    case 'boxoffice-change': return ask(`Ngày ${d}, ngôi đầu phòng vé Hàn Quốc có đổi chủ không?`, 'So sánh bảng xếp hạng hằng ngày của KOBIS với ngày trước đó');
    case 'nikkei-40k': return ask(`Ngày ${d}, Nikkei 225 có đóng cửa trên 40.000 điểm không?`, 'Điểm đóng cửa chính thức của Nikkei 225');
    case 'seoul-below0': return ask(`Ngày ${d}, nhiệt độ tại Seoul có xuống dưới 0°C không?`, 'Nhiệt độ thấp nhất trong ngày tại trạm Seoul của KMA');
    case 'epl-btts': return ask(`Cả hai đội có ghi bàn trong trận Ngoại hạng Anh lúc 05:00 KST ngày ${n} không?`,
      'Số bàn thắng của mỗi đội khi kết thúc thời gian thi đấu chính thức');
    default: return q.text.en;
  }
}
export function mockText(q: DevQuestion, day: number): Localized<QText> {
  return {...q.text,vi:seedVi(q,day)};
}

export type MockQuestion = { n?: number; img?: string; cat: string } & Record<Lang, QText>;
const day = currentDayId();
const asMock = (q: DevQuestion, dayId: number, n?: number): MockQuestion => ({
  ...(n ? { n } : {}),
  ...(q.img ? { img: '/assets/img/' + q.img } : {}),
  cat: q.category, ...mockText(q, dayId),
});

export const MOCK_QUESTIONS: Record<string, MockQuestion> = {
  ...Object.fromEntries(DEV_TODAY.map((q, i) => ['q' + (i + 1), asMock(q, day, i + 1)])),
  ...Object.fromEntries(DEV_YESTERDAY.map((q, i) => ['p' + (i + 1), asMock(q, day - 1)])),
  p6: asMock(DEV_EARLIER[1], day - 2),
  p7: asMock(DEV_EARLIER[2], day - 2),
};

/** Today's set has no outcome before the day ends: every row of day 0 waits (times follow each question's rule). */
export const MOCK_RESULTS_DAY0 = [
  { q: 'q1', c: 'r', out: 'wait', exp: '21:00' },
  { q: 'q2', c: 'r', out: 'wait', exp: '16:00' },
  { q: 'q3', c: 'l', out: 'wait', exp: '18:00' },
  { q: 'q4', c: 'r', out: 'wait', exp: '07:00' },
  { q: 'q5', c: 'r', out: 'wait', exp: '21:00' },
] as const;
