export function stamp(t, lang) {
  const local = new Date(t + 9 * 3600000).toISOString();
  const month = local.slice(5,7), day = local.slice(8,10), time = local.slice(11,16);
  if (lang==='vi') return time+' KST ngày '+day+'/'+month;
  if (lang==='ja') return Number(month)+'月'+Number(day)+'日 '+time+' KST';
  return month+'/'+day+' '+time+' KST';
}

export function natureTitle(symbol, t, lang) {
  const start = stamp(t, lang);
  if (symbol === 'quake') return lang === 'ja'
    ? `${start}から6時間以内に、世界のどこかでマグニチュード5.0以上の地震が起きますか？`
    : `Trong 6 giờ kể từ ${start}, trên thế giới có xảy ra trận động đất nào có độ lớn từ 5,0 trở lên không?`;
  if (symbol === 'flare') return lang === 'ja'
    ? `${start}から3時間以内に、太陽のX線強度はC1以上になりますか？`
    : `Trong 3 giờ kể từ ${start}, cường độ tia X từ Mặt Trời có đạt mức C1 trở lên không?`;
}

// Only recognize our two older templates. Preserve custom wording and the published record.
const legacy = {
  quake: { ja: 'から6時間以内に世界でM5.0以上の地震が起きる？',
           vi: ' · Trong 6 giờ tiếp theo, thế giới có động đất từ 5,0 độ trở lên không?' },
  flare: { ja: 'から3時間以内に太陽X線がC1以上になる？',
           vi: ' · Tia X Mặt Trời có đạt mức C1 trong 3 giờ tiếp theo không?' },
};
export function displayMetric(market, text) {
  const {symbol, t, at} = market;
  if (!Object.hasOwn(legacy, symbol) || !Number.isFinite(t) || !Number.isFinite(at)) return text;
  const start = stamp(t);
  const copy = {...text};
  for (const lang of ['ja','vi']) {
    const original = text[lang];
    if (original?.title !== start + legacy[symbol][lang]) continue;
    copy[lang] = {...original, title: natureTitle(symbol, t, lang),
      settle: original.settle === stamp(at) ? stamp(at, lang) : original.settle};
  }
  return copy;
}
