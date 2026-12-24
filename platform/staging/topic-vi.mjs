import {editorial} from './editorial-topics.mjs';
// Shared by the public snapshot and older cached rounds in the app. Read only
// the published predicate, never the observed price, result or generated title.
const wikiNames = {
  ...Object.fromEntries(editorial.filter(m=>m.key).map(m=>[m.key,m.vi])),
  'Son_Heung-min':'Son Heung-min',Donald_Trump:'Donald Trump',Xi_Jinping:'Tập Cận Bình',Vladimir_Putin:'Vladimir Putin',
  United_Nations:'Liên Hợp Quốc', Climate_change:'Biến đổi khí hậu', European_Union:'Liên minh châu Âu',
  White_House:'Nhà Trắng', European_Parliament:'Nghị viện châu Âu', United_States_Congress:'Quốc hội Mỹ',
  FIFA_World_Cup:'World Cup', Formula_One:'Đua xe F1', International_Monetary_Fund:'IMF',
  Federal_Reserve:'Fed', Artificial_intelligence:'Trí tuệ nhân tạo', SpaceX:'SpaceX', ChatGPT:'ChatGPT',
  Taylor_Swift:'Taylor Swift', BTS:'BTS', Netflix:'Netflix',
};
const kst = t => new Date(t + 9 * 3600000).toISOString();
const hm = t => kst(t).slice(11,16);
const date = iso => iso.slice(8,10) + '/' + iso.slice(5,7);
const vi = (title, rule, settle) => ({title, rule, left:'Không', right:'Có', settle});
const tie = ' · Nếu bằng mốc này, đáp án là “Không”';

// Unlike a binary float conversion, this also preserves trailing zeroes of the published level.
function decimal(m) {
  const level = String(m.level ?? m.threshold);
  return (Number(level) === m.threshold ? level : String(m.threshold)).replace('.', ',');
}

export function priceVi(m, candleStart) {
  const close = hm(candleStart + 60000) + ' KST';
  return vi(`${close} · Giá đóng cửa của ${m.symbol} có vượt ${decimal(m)} USDT không?`,
    `OKX · Giá đóng cửa nến 1 phút lúc ${hm(candleStart)} KST trên thị trường giao ngay` + tie, close);
}

export function topicVi(m) {
  if (m.text?.vi?.title) return m.text.vi;
  if (!Number.isFinite(m.at) || !Number.isFinite(m.t) || !Number.isFinite(m.threshold)) return;
  const settle = date(kst(m.at)) + ' ' + hm(m.at) + ' KST';
  // Reference days for rates, parliamentary votes and page views are civil dates.
  // Sports, Kp and candle timestamps denote instants displayed in KST.
  const day = date(new Date(m.t).toISOString());
  const start = hm(m.t) + ' KST ngày ' + date(kst(m.t));
  const v = decimal(m);
  const ask = (title, rule) => vi(title, rule, settle);
  if (m.symbol?.startsWith('views-') && m.key) {
    const topic = Object.hasOwn(wikiNames, m.key) ? wikiNames[m.key] : m.key.replaceAll('_',' ');
    return ask(`Ngày ${day}, bài “${topic}” trên Wikipedia tiếng Anh có vượt ${m.threshold.toLocaleString('vi-VN')} lượt xem không?`,
      'Wikimedia · Tính theo ngày UTC, loại trừ lượt xem của bot');
  }
  switch (m.symbol) {
    case 'ecb':
      return ask(`Ngày ${day}, theo tỷ giá của ECB, 1 EUR có vượt ${v} ${m.c} không?`, 'Tỷ giá tham chiếu của ECB' + tie);
    case 'fed':
      return ask(`Fed có thay đổi lãi suất tại cuộc họp ngày ${day} không?`, 'Thay đổi biên độ lãi suất mục tiêu của Fed · Theo ngày ở Mỹ');
    case 'commons':
      return ask(`Ngày ${day}, Hạ viện Anh có tổ chức ít nhất ${m.threshold + 1} cuộc biểu quyết không?`,
        'Chỉ tính các cuộc bỏ phiếu có ghi danh theo ngày ở Anh');
    case 'whitehouse':
      return ask(`Ngày ${day}, Nhà Trắng có công bố văn bản mới của Tổng thống Mỹ không?`,
        'Mục Presidential Actions của Nhà Trắng · Theo ngày UTC');
    case 'kp':
      return ask(`Chỉ số địa từ Kp trong 3 giờ kể từ ${start} có vượt ${v} không?`, 'Số liệu quan trắc của NOAA' + tie);
    case 'okx':
      return ask(`Lúc ${hm(m.at)} KST ngày ${date(kst(m.at))}, giá đóng cửa của ${m.coin} có vượt ${v} USDT không?`,
        `OKX · Nến 1 phút giao ngay lúc ${hm(m.t)} KST` + tie);
    case 'EPL': case 'NBA': case 'NHL': case 'MLB':
      return ask(`${m.symbol} · ${start}, đội chủ nhà ${m.home} có thắng ${m.away} không?`,
        m.symbol === 'EPL' ? `${m.source} · Hòa tính là “Không”` :
        m.symbol === 'MLB' ? 'MLB · Kết quả chung cuộc, kể cả hiệp phụ' :
        m.symbol === 'NHL' ? 'NHL · Tính cả hiệp phụ và loạt luân lưu' : 'NBA · Tính cả hiệp phụ');
  }
}
