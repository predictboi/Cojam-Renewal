import {Forecast,useForecast} from './Forecast';
import {revealAnalysis} from '../ui/revealAnalysis';
import { PickComparison } from '../ui/PickComparison';
import { Link } from 'react-router-dom';
import { Clock3, ExternalLink } from 'lucide-react';
import { QA_ROUND, qaSource } from '../api/mock/qaRound';
import { inlineText } from '../i18n/inline';
import { t, useLang } from '../i18n';
import { F } from '../lib/fmt';
import type { briefingTopics } from './briefing';

type Topics = ReturnType<typeof briefingTopics>;

function TopicDetail({ topic }: { topic: Topics[number] }) {
  const tr = inlineText(useLang().lang);
  const source = QA_ROUND ? qaSource(topic.id) : undefined;
  const delayed = (topic.at && topic.at <= Date.now()) || source?.decision === 'held';
  return <>
    <p>{topic.rule}</p>
    <div className="in-when">
      {(delayed || topic.at) && <span><Clock3 size={15} aria-hidden/>
        {delayed ? tr('공식 자료 확인 중','Checking the official source','公式発表を確認中','Đang kiểm tra nguồn chính thức')
          : tr('판정 예정','Expected','判定予定','Dự kiến')+' · '+F.date(topic.at!,true)}
      </span>}
      {source?.sourceUrl?.startsWith('https://') && <a href={source.sourceUrl} rel="noopener noreferrer" target="_blank">
        {source.source || tr('출처','Source','出典','Nguồn')} <ExternalLink size={14} aria-hidden/>
      </a>}
    </div>
  </>;
}

export function PreviewBriefing({ topics }: { topics: Topics }) {
  const tr = inlineText(useLang().lang);
  const [lead, ...rest] = topics;
  const get=useForecast(topics.filter(t=>t.picked).map(t=>t.id).join(','));
  const analysis=(topic:Topics[number])=>{
    const data=get(topic.id);
    if(!data)return <TopicDetail topic={topic}/>;
    return <><Forecast data={data} id={topic.id} picked={topic.picked}/>
      <details className="fc-rules" onToggle={e=>{if(e.currentTarget.open)revealAnalysis(e.currentTarget)}}>
        <summary>{tr('판정 기준과 출처','Rules and source','判定基準と出典','Tiêu chí và nguồn')}</summary>
        <TopicDetail topic={topic}/>
      </details></>;
  };
  const guide = tr('판정 기준 읽는 법','How to read the rules','判定基準の読み方','Cách đọc tiêu chí');
  if (!lead) return <>
    <section className="in-hero in-lead">
      <div className="in-row"><b>{guide}</b><span>{tr('예시','Example','例','Ví dụ')}</span></div>
      <h2>{tr('종가가 100이면 ‘100 초과’일까요?','Does a close of 100 count as “above 100”?','終値が100なら「100を超える」に当てはまる？','Giá đóng cửa bằng 100 có được tính là “trên 100” không?')}</h2>
      <p>{tr('‘100 초과’라면 아니요, ‘100 이상’이라면 예가 정답이에요. 장중에 100을 넘었어도 종가를 묻는 문제라면 마감 가격만 확인해요.',
        '“Above 100” excludes 100. “At least 100” includes it. If the question asks for the closing price, an earlier high doesn’t count.',
        '「100を超える」なら「いいえ」、「100以上」なら「はい」です。終値を問う場合、取引中に一時100を超えても終値だけで判定します。',
        '“Trên 100” không tính mức 100, còn “từ 100 trở lên” thì có. Nếu câu hỏi xét giá đóng cửa, mức giá cao hơn trong phiên không ảnh hưởng đến kết quả.')}</p>
    </section>
    <section className="in-list"><h2>{tr('판정이 늦어질 때','When results take longer','判定が遅れるとき','Khi kết quả về muộn')}</h2>
      <p>{tr('공식 발표가 늦어지면 해당 문제는 자료가 나올 때까지 기다려요. 먼저 확정된 문제의 결과는 따로 확인할 수 있어요.',
        'If a source publishes late, that question stays pending. You can still check each result as it comes in.',
        '公式発表が遅れた問題は判定を保留します。ほかの問題は結果が確定したものから確認できます。',
        'Nếu nguồn chính thức công bố muộn, câu đó sẽ chờ xác nhận. Bạn vẫn có thể xem kết quả từng câu khác ngay khi được xác nhận.')}</p>
      <Link to="/">{tr('오늘의 예측','Today’s picks','今日の予想','Dự đoán hôm nay')}</Link>
    </section>
  </>;
  return <>
    <section className="in-hero in-lead">
      <div className="in-row"><b>{tr('주목할 문제','What to watch','今日の注目ポイント','Điểm đáng chú ý')}</b><span>{t('cat.'+lead.category)}</span></div>
      <h2>{lead.title}</h2>
      {lead.pick && <PickComparison pick={lead.pick}/>}
      {analysis(lead)}
    </section>
    {rest.length > 0 && <section className="in-list in-upcoming">
      <h2>{tr('다른 문제 분석','More questions','他の問題の分析','Phân tích các câu khác')}</h2>
      {rest.map(topic => <details key={topic.id} onToggle={e=>{if(e.currentTarget.open)revealAnalysis(e.currentTarget)}}>
        <summary>
          <span className="in-meta">{t('cat.'+topic.category)}{topic.picked && !topic.pick && ' · '+tr('참여 완료','Picked','回答済み','Đã dự đoán')}</span>
          <span>{topic.title}</span>
          {topic.pick && <PickComparison pick={topic.pick}/>}
        </summary>
        <div className="in-body">{analysis(topic)}</div>
      </details>)}
    </section>}
    <p className="in-note">{tr('공식 발표가 늦어지면 판정 시각이 달라질 수 있어요. 결과는 문제별로 확정되는 대로 알려드려요.',
      'Times may change if sources publish late. Each result appears as soon as it’s confirmed.',
      '公式発表が遅れると判定時刻が変わることがあります。結果は問題ごとに確定次第、表示します。',
      'Thời gian có thể thay đổi nếu nguồn chính thức công bố muộn. Kết quả từng câu sẽ hiển thị ngay khi được xác nhận.')}</p>
  </>;
}
