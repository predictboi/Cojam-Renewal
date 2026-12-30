import {PageSkeleton} from '../ui/PageSkeleton';
import { inlineText } from '../i18n/inline';
import { useEffect, useState } from 'react';
import { markVisit } from '../missions/visit';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useMe, useResults, useToday } from '../api';
import { call } from '../api/client';
import type { Localized } from '../api/types';
import { CONFIG } from '../config';
import { t, useLang } from '../i18n';
import { F } from '../lib/fmt';
import { useOffline, usePreset } from '../state/app';
import { Shell } from '../ui/kit';
import { reportFor, score, tiers, type PickResult } from '../insights/report';
import {briefingTopics, onBriefingRead} from '../insights/briefing';
import {PreviewBriefing} from '../insights/PreviewBriefing';
import '../insights/styles.css';
import {QA_ROUND} from '../api/mock/qaRound';
import {PersonalReport} from '../insights/PersonalReport';

type Evidence = { marketId: string; answer: string; summary: string; briefing?: Localized<string>; quote: string; url: string };
type Report = ReturnType<typeof reportFor>;
function useLabels() {
  const { lang } = useLang();
  return { lang, tr: inlineText(lang) };
}

function safeUrl(link?: string) {
  try {
    const url = new URL(link ?? '');
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch { return null; }
}

function EvidenceRow({ pick, item, expanded }: { pick: PickResult; item?: Evidence; expanded: boolean }) {
  const { lang, tr } = useLabels();
  const text = pick.text[lang] || pick.text.en;
  const label = (side: string) => side === 'l' ? text.left : text.right;
  const url = safeUrl(item?.url ?? pick.evidenceUrl);
  const summary = pick.briefing?.[lang] ?? item?.briefing?.[lang] ?? (lang === 'en' ? item?.summary : undefined);
  return <details open={expanded}>
    <summary>
      <span className="in-meta">{t('cat.' + pick.category)} · <b className={pick.hit ? 'in-hit' : ''}>{pick.hit ? tr('적중','Correct','的中','Đúng') : tr('빗나감','Incorrect','不的中','Sai')}</b></span>
      <span>{text.title}</span>
    </summary>
    <div className="in-body">
      <div className="in-pair">
        <div>{tr('내 예측','My pick','自分の予想','Tôi chọn')}<strong>{label(pick.choice)}</strong></div>
        <div>{tr('결과','Outcome','結果','Kết quả')}<strong>{label(pick.answer)}</strong></div>
      </div>
      {summary && <><strong>{tr('AI 판정 요약','AI results summary','AI判定の要約','Tóm tắt kết luận của AI')}</strong><p dir="auto">{summary}</p></>}
      {item && !summary && <details><summary>{tr('AI 요약 원문','Original summary','AI要約の原文','Bản tóm tắt gốc của AI')}</summary><p dir="auto">{item.summary}</p></details>}
      {item && <><strong>{tr('출처 원문','Original excerpt','出典の原文','Trích dẫn nguyên văn')}</strong><blockquote dir="auto">{item.quote}</blockquote></>}
      {text.rule && <><strong>{tr('판정 기준','How we check the result','判定基準','Tiêu chí xác định kết quả')}</strong><p>{text.rule}</p></>}
      {url && <a href={url.href} rel="noopener noreferrer" target="_blank">{tr('출처','Source','出典','Nguồn')} · {url.hostname.replace(/^www\./,'')}</a>}
    </div>
  </details>;
}

function ReadReceipt({ fromMissions }: { fromMissions: boolean }) {
  const {tr} = useLabels();
  const offline = useOffline();
  const [saved, setSaved] = useState<boolean>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (offline || saved === true) return;
    let active = true;
    const cancel = onBriefingRead(document, () => {
      void markVisit('briefing').then(ok => { if (active) setSaved(ok); });
    });
    return () => { active = false; cancel(); };
  }, [attempt, offline, saved === true]);
  if (!fromMissions) return null;
  return <div className="in-receipt in-row">
    <span role="status">{saved ? tr('브리핑 읽기 완료','Briefing read','既読にしました','Đã đọc bản tin')
      : offline || saved === false ? tr('읽음 표시를 저장하지 못했어요','Couldn’t save your progress','既読にできませんでした','Chưa lưu được tiến độ')
      : tr('브리핑 읽기','Read the briefing','分析を読む','Đọc bản tin')}</span>
    {!offline && saved === false ? <button type="button" onClick={() => {setSaved(undefined); retry(x=>x+1);}}>{t('common.retry')}</button>
      : <Link to="/missions">{t('tab.missions')} →</Link>}
  </div>;
}

function Briefing({ report }: { report: Report }) {
  const { tr } = useLabels();
  const me = useMe(!CONFIG.mockApi);
  const [selected, select] = useState<number>();
  const { day, picks } = report.settled.find(d => d.day.dayId === selected) ?? report.settled[0];
  const evidence = useQuery({
    queryKey: ['briefing', me.data?.wallet],
    queryFn: () => call<{ items: Evidence[] }>('GET','/v1/briefing'),
    enabled: !CONFIG.mockApi && !!me.data?.wallet,
    retry: false,
  });
  const details = picks.map(pick => ({ pick, item: evidence.data?.items.find(it => it.marketId === pick.marketId && it.answer === pick.answer && safeUrl(it.url)) }));
  const verified = details.findIndex(d => d.item || d.pick.briefing);
  const { count, hits } = score(picks);
  const missed = picks.filter(p => !p.hit).map(p => t('cat.' + p.category));
  const headline = missed.length === 0 ? tr('모든 예측을 맞혔어요.','You got every prediction right.','すべての予想が的中しました。','Bạn đã dự đoán đúng tất cả các câu.')
    : tr(`${missed.join(' · ')} 예측이 빗나갔어요. 판정 기준을 다시 살펴보세요.`,
      `Review the rules for your missed picks in ${missed.join(', ')}.`,missed.join('・')+'の予想が外れました。判定基準を確認してみましょう。','Xem lại tiêu chí của các câu bạn dự đoán sai ở '+missed.join(', ')+'.');
  return <>
    <section className="in-hero" key={day.dayId}>
      <div className="in-row">
        {report.settled.length > 1 ? <select aria-label={tr('예측 날짜','Prediction date','予想日','Ngày dự đoán')} value={day.dayId} onChange={e => select(Number(e.target.value))}>
          {report.settled.map(d => <option key={d.day.dayId} value={d.day.dayId}>{F.date(d.day.date)}</option>)}
        </select> : <b>{F.date(day.date)}</b>}
        <span>{verified >= 0 ? tr('AI 오라클','AI oracle','AIオラクル','Oracle AI') : CONFIG.mockApi ? tr('브리핑 예시','Sample briefing','分析の例','Bản tin mẫu') : tr('결과 집계','Results summary','結果集計','Thống kê kết quả')}</span>
      </div>
      <h2>{tr(`${count}개 중 ${hits}개 적중`,`${hits} of ${count} correct`,count+'問中'+hits+'問的中','Đúng '+hits+'/'+count+' câu')}</h2>
      <div className="in-markers" aria-hidden>{picks.map(p => <i key={p.marketId} className={p.hit ? 'is-hit' : ''}>{p.hit ? '✓' : '×'}</i>)}</div>
      <p>{headline}</p>
    </section>
    <section className="in-list">
      <h2>{tr('문제별 판정 근거','How we verified each result','各問題の判定根拠','Căn cứ cho từng kết quả')}</h2>
      {!CONFIG.mockApi && verified < 0 && <p className="in-note">{evidence.isFetching ? tr('AI가 판정한 근거를 불러오고 있어요.','Loading the AI’s reasoning…','AIの判定根拠を読み込んでいます…','Đang tải kết luận của AI…') : tr('AI 요약이 없어 확정된 결과만 표시해요.','The AI summary is unavailable. Only confirmed results are shown.','AIの要約がないため、確定結果のみ表示しています。','Chưa có tóm tắt của AI. Chỉ hiển thị kết quả đã xác nhận.')}</p>}
      {details.map((d,i) => <EvidenceRow key={day.dayId + '-' + d.pick.marketId} {...d} expanded={i === Math.max(0, verified)}/>)}
    </section>
  </>;
}

function Performance({ report }: { report: Report }) {
  const { tr } = useLabels();
  const { totals, groups } = report;
  const tier = tiers[totals.tier];
  const tierJA = ['ルーキー', 'シルバー', 'ゴールド', 'マスター'];
  const tierVI = ['Tân binh', 'Bạc', 'Vàng', 'Cao thủ'];
  return <>
    <section className="in-hero">
      <div className="in-row"><b>{tr('최근 참여한 날 기준 · 최대 7일','Last 7 days you played','直近の参加日から最大7日分','Tối đa 7 ngày tham gia gần nhất')}</b><span>{tr(tier.name[0],tier.name[1],tierJA[totals.tier],tierVI[totals.tier])}</span></div>
      <h2>{tr('적중률','Accuracy','的中率','Tỷ lệ đúng')} {totals.rate}%</h2>
      <div className="in-track" aria-hidden><i style={{ width: totals.rate + '%' }}/></div>
      <p>{tr(`결과가 나온 예측 ${totals.count}개 중 ${totals.hits}개를 맞혔어요.`,`You got ${totals.hits} of ${totals.count} resolved picks right.`,'判定済みの'+totals.count+'問中、'+totals.hits+'問が的中しました。','Bạn dự đoán đúng '+totals.hits+'/'+totals.count+' câu đã có kết quả.')}</p>
    </section>
    <section className="in-list">
      <h2>{tr('분야별 적중률','Accuracy by category','カテゴリ別の的中率','Tỷ lệ đúng theo chủ đề')}</h2>
      {groups.map(g => <div className="in-chart" key={g.category}>
        <div className="in-row"><b>{t('cat.' + g.category)}</b><span>{g.hits}/{g.count} · <b>{g.rate}%</b></span></div>
        <div className="in-track" aria-hidden><i style={{width:g.rate+'%'}}/></div>
      </div>)}
      <details>
        <summary>{tr('예측 등급 산정 기준','How tiers work','ランクの決まり方','Cách xếp hạng')}</summary>
        <div className="in-body">
          <p>{tr('최근 참여한 7일 동안의 예측 중 결과가 확정된 것만 집계해요. 무효 처리된 예측은 빼고, 정정된 결과는 최종 판정을 따라요. 두 조건을 모두 충족하는 가장 높은 등급이 적용돼요.', 'Only resolved picks from your last seven days played count. Void picks are excluded and corrections replace earlier outcomes. You earn the highest tier where you meet both minimums.','直近の参加7日間のうち、判定済みの予想だけを集計します。無効な予想は除外し、訂正があれば最新の判定を使います。両方の条件を満たす最も高いランクが適用されます。','Chỉ tính các dự đoán đã có kết quả trong 7 ngày tham gia gần nhất. Câu bị hủy không được tính. Kết quả đính chính sẽ thay thế kết quả cũ. Bạn được xếp vào hạng cao nhất mà bạn đạt cả hai điều kiện.')}</p>
          {tiers.map((v,i) => <div key={v.count} className="in-row">
            <b className={i === totals.tier ? 'in-hit' : ''}>{tr(v.name[0], v.name[1],tierJA[i],tierVI[i])}</b>
            <span>{i === 0 ? tr('기본 등급','Starting tier','初期ランク','Hạng khởi đầu') : tr(`${v.count}개 이상 · ${v.rate}% 이상`,`${v.count}+ picks · ${v.rate}%+`,v.count+'問以上 · '+v.rate+'%以上','Từ '+v.count+' câu · ≥ '+v.rate+'%')}</span>
          </div>)}
        </div>
      </details>
    </section>
  </>;
}

export default function Insights() {
  const { tr, lang } = useLabels();
  const [params] = useSearchParams();
  const showReport = params.get('view') === 'report';
  const results = useResults();
  const days = results.data?.days ?? [];
  const report = reportFor(days);
  const preview = !showReport && !report.settled.length;
  const today = useToday(preview);
  const loading = usePreset() === 'loading' || (results.isPending && !results.isPaused)
    || (preview && today.isPending && !today.isPaused);
  const title = tr('인사이트','Insights','インサイト','Phân tích');
  const path = (view: string) => {
    const search = new URLSearchParams(params);
    if (view) search.set('view',view); else search.delete('view');
    return { pathname: '/insights', search: search.toString() };
  };
  return <Shell tab="insights" cls="is-insights" noDateline docTitle={title} head={<div className="ph-top"><h1>{title}</h1><Link to="/results">{tr('결과 내역','History','結果履歴','Lịch sử')}</Link></div>}>
    <nav className="in-nav" aria-label={title}>
      <Link to={path('')} aria-current={!showReport ? 'page' : undefined}>{tr('AI 브리핑','AI briefing','AI分析','Bản tin AI')}</Link>
      <Link to={path('report')} aria-current={showReport ? 'page' : undefined}>{tr('내 성적표','My report','成績表','Thành tích')}</Link>
    </nav>
    {showReport && QA_ROUND ? <PersonalReport/> : loading ? <PageSkeleton kind="briefing"/>
      : !showReport ? <>
        <ReadReceipt fromMissions={params.get('from') === 'missions'}/>
        {preview ? <PreviewBriefing topics={briefingTopics(today.data, days, lang)}/> : <Briefing report={report}/>}
        {((results.isError && !results.data) || (preview && today.isError && !today.data)) &&
          <section className="in-list"><p>{tr('최신 자료를 불러오지 못했어요.','Couldn’t load the latest data.','最新情報を取得できませんでした。','Không tải được dữ liệu mới nhất.')}</p>
            <button onClick={() => {void results.refetch(); if (preview) void today.refetch();}}>{t('common.retry')}</button></section>}
      </> : results.isError && !results.data ? <section className="in-list"><p>{tr('결과를 불러오지 못했어요.','Unable to load results.','結果を読み込めませんでした。','Không thể tải kết quả.')}</p><button onClick={() => void results.refetch()}>{tr('다시 시도','Try again','再試行','Thử lại')}</button></section>
      : !report.settled.length ? <section className="in-list"><h2>{tr('아직 확정된 결과가 없어요','No results yet','確定した結果はまだありません','Chưa có kết quả chính thức')}</h2><p>{tr('참여한 예측의 결과가 나오면 여기서 확인할 수 있어요.','You’ll see your results here as soon as they’re confirmed.','予想の結果が確定すると、ここで確認できます。','Bạn có thể xem kết quả dự đoán tại đây sau khi có kết quả chính thức.')}</p><Link to="/">{tr('오늘의 예측','Today’s picks','今日の予想','Dự đoán hôm nay')}</Link></section>
      : <Performance report={report}/>}
    <nav className="in-links" aria-label={tr('더 보기','Explore','もっと見る','Xem thêm')}>
      {(showReport ? [['/share',tr('결과 공유','Share results','結果をシェア','Chia sẻ kết quả')],['/friends',tr('친구 순위','Friends leaderboard','友だちランキング','Xếp hạng bạn bè')]] : [['/oracle',tr('AI 오라클','AI oracle','AIオラクル','Oracle AI')],['/data',tr('참여 통계','Participation stats','参加データ','Số liệu tham gia')]]).map(([url,label]) => <Link to={url} key={url}>{label}</Link>)}
    </nav>
  </Shell>;
}
