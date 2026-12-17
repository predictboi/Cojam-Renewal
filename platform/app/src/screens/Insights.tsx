import { useEffect, useState } from 'react';
import { markVisit } from '../missions/visit';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useMe, useResults } from '../api';
import { call } from '../api/client';
import { CONFIG } from '../config';
import { t, useLang } from '../i18n';
import { F } from '../lib/fmt';
import { usePreset } from '../state/app';
import { Shell } from '../ui/kit';
import { reportFor, score, tiers, type PickResult } from '../insights/report';
import '../insights/styles.css';

type Evidence = { marketId: string; answer: string; summary: string; quote: string; url: string };
type Report = ReturnType<typeof reportFor>;
function useLabels() {
  const { lang } = useLang();
  return { lang, tr: (ko: string, en: string) => lang === 'ko' ? ko : en };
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
  return <details open={expanded}>
    <summary>
      <span className="in-meta">{t('cat.' + pick.category)} · <b className={pick.hit ? 'in-hit' : ''}>{pick.hit ? tr('적중','Hit') : tr('빗나감','Miss')}</b></span>
      <span>{text.title}</span>
    </summary>
    <div className="in-body">
      <div className="in-pair">
        <div>{tr('내 예측','My pick')}<strong>{label(pick.choice)}</strong></div>
        <div>{tr('결과','Outcome')}<strong>{label(pick.answer)}</strong></div>
      </div>
      {item && <><strong>{tr('AI 판정 요약','AI decision summary')}</strong><p dir="auto">{item.summary}</p><blockquote dir="auto">{item.quote}</blockquote></>}
      {text.rule && <><strong>{tr('판정 기준','Decision rule')}</strong><p>{text.rule}</p></>}
      {url && <a href={url.href} rel="noopener noreferrer" target="_blank">{tr('출처','Source')} · {url.hostname.replace(/^www\./,'')} ↗</a>}
    </div>
  </details>;
}

function Briefing({ report }: { report: Report }) {
  const { tr } = useLabels();
  useEffect(() => { void markVisit('briefing'); }, []);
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
  const verified = details.findIndex(d => d.item);
  const { count, hits } = score(picks);
  const missed = picks.filter(p => !p.hit).map(p => t('cat.' + p.category));
  const headline = missed.length === 0 ? tr('모든 예측을 맞혔어요.','Every pick was right.')
    : tr(`${missed.join(' · ')} 예측이 빗나갔어요. 판정 기준을 다시 살펴보세요.`,
      `Review the rules for your missed picks in ${missed.join(', ')}.`);
  return <>
    <section className="in-hero" key={day.dayId}>
      <div className="in-row">
        {report.settled.length > 1 ? <select aria-label={tr('예측 날짜','Prediction date')} value={day.dayId} onChange={e => select(Number(e.target.value))}>
          {report.settled.map(d => <option key={d.day.dayId} value={d.day.dayId}>{F.date(d.day.date)}</option>)}
        </select> : <b>{F.date(day.date)}</b>}
        <span>{CONFIG.mockApi ? tr('브리핑 예시','Sample briefing') : verified >= 0 ? tr('AI 오라클','AI oracle') : tr('결과 집계','Result stats')}</span>
      </div>
      <h2>{tr(`${count}개 중 ${hits}개 적중`,`${hits} of ${count} correct`)}</h2>
      <div className="in-markers" aria-hidden>{picks.map(p => <i key={p.marketId} className={p.hit ? 'is-hit' : ''}>{p.hit ? '✓' : '×'}</i>)}</div>
      <p>{headline}</p>
    </section>
    <section className="in-list">
      <h2>{tr('예측별 판정 근거','How each pick was decided')}</h2>
      {!CONFIG.mockApi && verified < 0 && <p className="in-note">{evidence.isFetching ? tr('AI 판정 근거를 불러오는 중이에요.','Loading AI decisions…') : tr('AI 요약이 없어 확정된 결과만 표시해요.','AI summary unavailable. Showing recorded outcomes.')}</p>}
      {details.map((d,i) => <EvidenceRow key={day.dayId + '-' + d.pick.marketId} {...d} expanded={i === Math.max(0, verified)}/>)}
    </section>
  </>;
}

function Performance({ report }: { report: Report }) {
  const { tr } = useLabels();
  const { totals, groups } = report;
  const tier = tiers[totals.tier];
  return <>
    <section className="in-hero">
      <div className="in-row"><b>{tr('최근 참여일 기준 · 최대 7일','Last 7 days played')}</b><span>{tr(tier.name[0],tier.name[1])}</span></div>
      <h2>{tr('적중률','Accuracy')} {totals.rate}%</h2>
      <div className="in-track" aria-hidden><i style={{ width: totals.rate + '%' }}/></div>
      <p>{tr(`결과가 나온 예측 ${totals.count}개 중 ${totals.hits}개를 맞혔어요.`,`You got ${totals.hits} of ${totals.count} resolved picks right.`)}</p>
    </section>
    <section className="in-list">
      <h2>{tr('분야별 적중률','Accuracy by category')}</h2>
      {groups.map(g => <div className="in-chart" key={g.category}>
        <div className="in-row"><b>{t('cat.' + g.category)}</b><span>{g.hits}/{g.count} · <b>{g.rate}%</b></span></div>
        <div className="in-track" aria-hidden><i style={{width:g.rate+'%'}}/></div>
      </div>)}
      <details>
        <summary>{tr('예측 등급 산정 기준','How tiers work')}</summary>
        <div className="in-body">
          <p>{tr('최근 참여한 7일 동안의 예측 중 결과가 나온 것만 집계해요. 무효 처리된 예측은 빼고, 정정된 결과는 최종 판정을 따라요. 두 조건을 모두 충족하는 가장 높은 등급이 적용돼요.', 'Only resolved picks from your last seven days played count. Void picks are excluded and corrections replace earlier outcomes. You earn the highest tier where you meet both minimums.')}</p>
          {tiers.map((v,i) => <div key={v.count} className="in-row">
            <b className={i === totals.tier ? 'in-hit' : ''}>{tr(v.name[0], v.name[1])}</b>
            <span>{i === 0 ? tr('기본 등급','Starting tier') : tr(`${v.count}개 이상 · ${v.rate}% 이상`,`${v.count}+ picks · ${v.rate}%+`)}</span>
          </div>)}
        </div>
      </details>
    </section>
  </>;
}

export default function Insights() {
  const { tr } = useLabels();
  const [params] = useSearchParams();
  const showReport = params.get('view') === 'report';
  const results = useResults();
  const loading = usePreset() === 'loading' || results.isPending;
  const report = reportFor(results.data?.days ?? []);
  const title = tr('인사이트','Insights');
  const path = (view: string) => {
    const search = new URLSearchParams(params);
    if (view) search.set('view',view); else search.delete('view');
    return { pathname: '/insights', search: search.toString() };
  };
  return <Shell tab="insights" cls="is-insights" noDateline docTitle={title} head={<div className="ph-top"><h1>{title}</h1><Link to="/results">{tr('결과 내역','History')} →</Link></div>}>
    <nav className="in-nav" aria-label={title}>
      <Link to={path('')} aria-current={!showReport ? 'page' : undefined}>{tr('AI 브리핑','AI briefing')}</Link>
      <Link to={path('report')} aria-current={showReport ? 'page' : undefined}>{tr('내 성적표','My report')}</Link>
    </nav>
    {loading ? <div className="in-load" role="status" aria-label={tr('불러오는 중','Loading')}><i/><i/><i/></div>
      : results.isError && !results.data ? <section className="in-list"><p>{tr('결과를 불러오지 못했어요.','Unable to load results.')}</p><button onClick={() => void results.refetch()}>{tr('다시 시도','Try again')}</button></section>
      : !report.settled.length ? <section className="in-list"><h2>{tr('아직 확정된 결과가 없어요','No results yet')}</h2><p>{tr('참여한 예측의 결과가 나오면 여기서 확인할 수 있어요.','Your picks will appear here once resolved.')}</p><Link to="/">{tr('오늘의 예측','Today’s picks')} →</Link></section>
      : showReport ? <Performance report={report}/> : <Briefing report={report}/>}
    <nav className="in-links" aria-label={tr('더 보기','Explore')}>
      {(showReport ? [['/share',tr('결과 공유','Share results')],['/friends',tr('친구 순위','Friend rankings')]] : [['/oracle',tr('AI 오라클','AI oracle')],['/data',tr('참여 통계','Data room')]]).map(([url,label]) => <Link to={url} key={url}>{label} →</Link>)}
    </nav>
  </Shell>;
}
