import type { Lang, Localized, QText } from '../api/types';

// Display only. Never parse a threshold as a float or change its precision.
function group(value: string, separator = ',') {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

export function displayTitle(title: string, lang: Lang): string {
  if (lang === 'ko') {
    return title
      .replace(/^(\d{4})-(\d\d)-(\d\d) Nasdaq Composite 종가가 (\d+)(\.\d+)?[을를] 넘을까요\?$/,
        (_, y, m, d, whole, decimal = '') =>
          y + '년 ' + Number(m) + '월 ' + Number(d) + '일 나스닥 종합지수 종가가 ' + group(whole) + decimal + '포인트를 넘을까요?')
      .replace(/(종가가 )(\d{4,})(\.\d+)?( USDT를 넘을까요\?)$/, (_, head, whole, decimal = '', tail) =>
        head + group(whole) + decimal + tail)
      .replace(/( · )([A-Z])\.([A-Z][^,]+), ([^,]+)전에서 골을 넣을까요\?$/, '$1$2. $3 선수가 $4전에서 골을 넣을까요?');
  }
  if (lang === 'ja') {
    return title
      .replace(/Nasdaq Compositeの終値は/, 'ナスダック総合指数の終値は')
      .replace(/(終値は)(\d{4,})(\.\d+)?( USDT)?を超え(?:る|ますか)？$/, (_, head, whole, decimal = '', unit = '') =>
        head + group(whole) + decimal + unit + 'を超えますか？')
      .replace(/( · )([A-Z])\.([A-Z][^、]+)は(.+)戦でゴールを決める？$/, '$1$2. $3は$4戦でゴールを決めますか？');
  }
  if (lang === 'vi') {
    return title
      .replace(/(có vượt )(\d{4,})(,\d+)?( USDT không\?)$/, (_, head, whole, decimal = '', tail) =>
        head + group(whole, '.') + decimal + tail)
      .replace(/( · )([A-Z])\.([A-Z][^,]+) có ghi bàn/, '$1$2. $3 có ghi bàn');
  }
  return title;
}

export function displayQuestions(text: Localized<QText>): Localized<QText> {
  const copy = {...text};
  for (const lang of ['ko', 'ja', 'vi'] as const) {
    const original = text[lang];
    if (original?.title) copy[lang] = {...original, title: displayTitle(original.title, lang)};
  }
  return copy;
}
