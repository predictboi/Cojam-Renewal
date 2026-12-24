// Result text is assembled from the same confirmed observation as the oracle.
// No generative text, opinions, raw source excerpts or unconfirmed data enter this path.
const copy = (ko,en,ja,vi) => ({ko,en,ja,vi});
export function resultBriefing(m, evidence, outcome) {
  const value=evidence?.value, d=evidence?.detail, yes=outcome===2;
  if (!Number.isFinite(value) || !Number.isFinite(m.threshold) || ![1,2].includes(outcome) ||
      yes!==(value>m.threshold)) return;
  const answer=copy(yes?'예':'아니요',yes?'Yes':'No',yes?'はい':'いいえ',yes?'Có':'Không');
  if(m.symbol==='flare') return yes
    ? copy('관측 시간에 태양 X선 강도가 C1 이상을 기록했어요.','Solar X-ray flux reached C1 or higher during the observation window.','観測時間内に太陽のX線強度がC1以上になりました。','Trong thời gian theo dõi, cường độ tia X từ Mặt Trời đã đạt mức C1 trở lên.')
    : copy('관측 시간 내내 태양 X선 강도가 C1 미만이었어요.','Solar X-ray flux stayed below C1 throughout the observation window.','観測時間中、太陽のX線強度はC1を下回っていました。','Trong suốt thời gian theo dõi, cường độ tia X từ Mặt Trời luôn dưới mức C1.');
  if(m.symbol==='quake') return copy(
    `관측 시간에 규모 5.0 이상으로 기록된 지진은 ${value}건이에요.`,
    `USGS recorded ${value} ${value===1?'earthquake':'earthquakes'} of magnitude 5.0 or higher during the observation window.`,
    `観測時間内に記録されたマグニチュード5.0以上の地震は${value}件でした。`,
    `USGS ghi nhận ${value} trận động đất có độ lớn từ 5,0 trở lên trong thời gian theo dõi.`);
  if(m.symbol==='whitehouse') return copy(
    `해당 시간에 백악관이 ‘대통령 조치’에 올린 새 글은 ${value}건이에요.`,
    `The White House published ${value} new ${value===1?'entry':'entries'} under Presidential Actions during that period.`,
    `対象期間中、米ホワイトハウスの「大統領措置」欄には${value}件の新規掲載がありました。`,
    `Trong khoảng thời gian này, Nhà Trắng đăng ${value} bài mới trong mục Presidential Actions.`);
  if(m.symbol==='commons') return copy(
    `영국 하원의 기명 표결은 ${value}건이었어요. ‘예’가 되려면 최소 ${m.threshold+1}건이 필요했어요.`,
    `The House of Commons held ${value} recorded ${value===1?'vote':'votes'}. Yes required at least ${m.threshold+1}.`,
    `英下院の記名投票は${value}件でした。「はい」の条件は${m.threshold+1}件以上です。`,
    `Hạ viện Anh có ${value} cuộc biểu quyết ghi danh. Đáp án “Có” cần ít nhất ${m.threshold+1} cuộc.`);
  if(['okx','ecb','kp','nasdaq','sp500','netflix-top','jobs','cpi'].includes(m.symbol)){
    const unit=m.symbol==='okx'?' USDT':m.symbol==='ecb' && m.c?' '+m.c:'';
    const fact=String(value)+unit;
    const target=(Number(m.level)===m.threshold?m.level:String(m.threshold))+unit;
    const vi=x=>x.replace('.',',');
    const tie=value===m.threshold;
    return copy(
      `${m.source}에서 확인한 값은 ${fact}입니다. 기준값(${target})${tie?'과 같아':yes?'보다 높아':'보다 낮아'} ‘${answer.ko}’로 확정됐어요.`,
      `${m.source} reported ${fact}, ${yes?'above':tie?'equal to':'below'} the target of ${target}. The answer is “${answer.en}”.`,
      `${m.source}の発表値は${fact}で、基準値の${target}${yes?'を上回った':tie?'と同じだった':'を下回った'}ため、結果は「${answer.ja}」です。`,
      `${m.source} ghi nhận ${vi(fact)}, ${yes?'cao hơn':tie?'bằng':'thấp hơn'} mốc ${vi(target)}. Vì vậy, đáp án là “${answer.vi}”.`);
  }
  if(m.home && m.away && Number.isInteger(d?.homeScore) && Number.isInteger(d?.awayScore)
      && d.homeScore-d.awayScore===value && m.threshold===0){
    const score=`${m.home} ${d.homeScore}–${d.awayScore} ${m.away}`;
    return copy(`${score}. ${yes?'홈팀이 이겼어요.':value===0?'두 팀이 비겼어요.':'원정팀이 이겼어요.'}`,
      `${score}. ${yes?'The home team won.':value===0?'The match ended in a draw.':'The away team won.'}`,
      `最終スコアは${score}で、${yes?'ホームチームの勝利':value===0?'引き分け':'アウェーチームの勝利'}でした。`,
      `${score}. ${yes?'Đội chủ nhà thắng.':value===0?'Hai đội hòa nhau.':'Đội khách thắng.'}`);
  }
  return copy(`${m.source} 공식 자료에 따라 ‘${answer.ko}’로 확정됐어요.`,
    `The official result from ${m.source} confirms “${answer.en}”.`,
    `${m.source}の公式発表に基づき、結果は「${answer.ja}」に確定しました。`,
    `Theo kết quả chính thức từ ${m.source}, đáp án là “${answer.vi}”.`);
}
