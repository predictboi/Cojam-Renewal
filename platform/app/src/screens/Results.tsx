import {revealAnalysis} from '../ui/revealAnalysis';
import {ExtraArchive} from '../extra/Extra';
import { QA_ROUND, qaRewards, qaRoundId, qaSource } from '../api/mock/qaRound';
import { QaArchive } from '../api/mock/QaStage';
import { useEffect, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CONFIG } from '../config';
import { markVisit } from '../missions/visit';
import { api, useResults, useToday, useConfig } from '../api';
import { currentLang, t } from '../i18n';
import { F } from '../lib/fmt';
import { btn, count as countCell, empty, errorNote } from '../ui/h';
import { Link } from 'react-router-dom';
import { Html, Icon, Shell, Seg } from '../ui/kit';
import { usePreset } from '../state/app';
import type { ResultDay, ResultRow } from '../api/types';
import { saysText, shareText, splitView, topView } from '../lib/dataLine';

import {ChevronDown, ExternalLink} from 'lucide-react';
import {inlineText} from '../i18n/inline';
import {usePerformance,useHasShareableDay} from '../insights/usePerformance';
import {evidenceLink,resultKind} from '../insights/resultView';
import {resolvedPick} from '../insights/report';
import {PickComparison} from '../ui/PickComparison';
import {RecentRows} from '../ui/RecentRows';
import {PageSkeleton} from '../ui/PageSkeleton';
import '../styles/results.css';

function ResultItem({row,points,dayId,canVerify,expanded}:{row:ResultRow;points:number;dayId:number;canVerify:boolean;expanded:boolean}){
  const [open, toggle]=useState(expanded);
  const id=useId();
  const rowRef=useRef<HTMLLIElement>(null);
  const wasOpen=useRef(open);
  useEffect(()=>{
    const opening=open && !wasOpen.current;
    wasOpen.current=open;
    if(opening && rowRef.current) return revealAnalysis(rowRef.current);
  },[open]);
  const lang=currentLang(), tr=inlineText(lang);
  const tx=row.text[lang] || row.text.en;
  const words={l:tx.left,r:tx.right};
  const choice=row.choice && words[row.choice];
  const kind=resultKind(row);
  const [resolved]=resolvedPick(row);
  const answer=resolved && words[resolved.answer];
  const source=evidenceLink(row.evidenceUrl || (QA_ROUND ? qaSource(row.marketId)?.sourceUrl : undefined));
  const waiting=row.outcome==='wait';
  const due=row.expectedAt;
  const summary=row.briefing?.[lang];
  const reward=row.hitPoints??points;
  const status=waiting ? due && due>Date.now()
    ? tr('판정 예정','Expected','判定予定','Dự kiến')+' · '+F.date(due,true)
    : tr('결과 확인 중','Checking the result','結果を確認中','Đang xác minh')
    : kind==='hit'||kind==='miss' ? t('r.o.'+kind) : t('r.o.'+row.outcome);
  const split=row.choice && row.split;
  const top=split && topView(split);
  const more=!!(summary||source||tx.rule||row.choice||row.outcome==='void');
  const inner=<>
    <span className="rs-main">
      <span className="rrow-q">{tx.title}</span>
      <span className="rs-answer">
        {choice && <PickComparison pick={choice} answer={answer}/>}
        <strong data-kind={kind}>{status}{kind==='hit'&&reward>0&&row.outcome!=='pend' && ' +'+F.pts(reward)}</strong>
      </span>
      {row.outcome==='pend' && <span className="rs-note">{row.landsAt && row.landsAt>Date.now()
        ? t('r.o.pend',{time:F.date(row.landsAt,true),hitPoints:reward})
        : t('r.g.pending',{q:reward})}</span>}
    </span>
    {more&&<ChevronDown size={17} aria-hidden/>}
  </>;
  return <li ref={rowRef} data-out={waiting?'wait':kind==='other'?'other':'set'}>
    {more?<button type="button" className="rrow" data-row aria-expanded={open} aria-controls={id} onClick={()=>toggle(v=>!v)}>{inner}</button>
      : <div className="rrow">{inner}</div>}
    {more&&<div className="rs-more" hidden={!open} id={id}>
      {answer && row.setAt!=null && <span><b>{tr('판정 시각','Resolved','判定日時','Thời điểm có kết quả')}</b> · {F.date(row.setAt,true)}</span>}
      {row.outcome==='corr' && <span>{row.correctedAt?t('r.o.corr.line',{date:F.date(row.correctedAt)}):t('r.o.corr')}</span>}
      {row.outcome==='pend' && <span>{t('r.o.pend.help')}</span>}
      {row.outcome==='void' && <span>{t('r.o.void.line')}</span>}
      {answer && summary && <p className="rs-reason"><b>{tr('판정 요약','Decision summary','判定の要約','Tóm tắt kết quả')}</b>{summary}</p>}
      {tx.rule && <p><b>{tr('판정 기준','Rule','判定基準','Tiêu chí')}</b> · {tx.rule}</p>}
      {split&&<span>{t('dr.x.players')} {F.int(split.players)} · <span className="rs-split">{saysText(splitView(split),words,t)}</span></span>}
      {top && split && splitView(split).kind!=='counting' && <span>{t('dr.x.top')} · {shareText(top,words,t)}</span>}
      <div className="rs-actions">
        {source&&<a className="linkish" href={source.href} rel="noopener noreferrer" target="_blank">{source.hostname.replace(/^www\./,'')} <ExternalLink size={14} aria-hidden/></a>}
        {row.choice&&canVerify&&<Link to={'/oracle?market='+encodeURIComponent(row.marketId)+'&day='+dayId}>
          {tr('오라클 상세','Oracle details','判定の詳細','Chi tiết xác minh')} →</Link>}
      </div>
    </div>}
  </li>;
}

function PreviousDays(){
  const {query}=usePerformance();
  const lang=currentLang(),tr=inlineText(lang);
  const rows=query.data?.report?.days?.filter(day=>day.date!==qaRoundId.slice(6)) ?? [];
  return <details className="rs-archive">
    <summary>{tr('지난 예측','Past picks','過去の予想','Dự đoán trước đây')}</summary>
    {query.isPending ? <PageSkeleton kind="rows"/> : !rows.length ?
      query.isError ? <button type="button" className="history-more" onClick={()=>void query.refetch()}>{t('common.retry')}</button>
        : <p>{tr('최근 30일 동안 이전 예측 기록이 없어요.','No earlier picks in the last 30 days.','過去30日間に以前の予想はありません。','Bạn chưa có dự đoán nào trước đó trong 30 ngày qua.')}</p>
      : <section>
      <h2>{tr('최근 30일 내 기록','My last 30 days','直近30日の成績','Thành tích 30 ngày qua')}</h2>
      <RecentRows items={rows}>{day=>{
        const hits=day.marks.filter(x=>x==='hit').length;
        const resolved=hits+day.marks.filter(x=>x==='miss').length;
        const pending=day.marks.filter(x=>x==='wait').length;
        return <div key={day.date}><time>{day.date}</time>
          <span>{[resolved?t('r.sum.hits',{a:hits,b:resolved}):'',pending?t('r.f.wait')+' '+pending:''].filter(Boolean).join(' · ')}</span>
        </div>;
      }}</RecentRows>
    </section>}
    <QaArchive/>
  </details>;
}

type Filter = 'all' | 'wait' | 'set';

export default function Results() {
  const st = usePreset();
  const q = useResults();
  const canShare = useHasShareableDay(q.data?.days);
  const hitPoints = useConfig().data?.params.hitPoints ?? qaRewards().hitPoints;
  const today = useToday(!QA_ROUND);
  const [filter, setFilter] = useState<Filter>(st === 'nowaiting' ? 'wait' : st === 'noset' ? 'set' : 'all');
  const [more, setMore] = useState<ResultDay[]>([]);
  const L = currentLang();
  const loading = st === 'loading' || q.isPending;

  // opening Results clears the tab badge (PATCH /v1/me resultsSeen), once per visit
  const qc = useQueryClient();
  const visited = useRef(false);
  useEffect(() => {
    if (visited.current || loading || q.isError || !q.data || st === 'error') return;
    visited.current = true;
    void markVisit('results');
  }, [loading,q.isError,q.data,st]);
  const seen = useRef(false);
  useEffect(() => {
    if (seen.current || st || CONFIG.mockApi || !q.data) return;
    seen.current = true;
    void api.patchMe({ resultsSeen: true }).then(() => qc.invalidateQueries({ queryKey: ['me'] })).catch(() => { seen.current = false; });
  }, [q.data, st]);

  const tr=inlineText(L);
  const s=q.data?.summary;
  const settled=s && (s.week.settled ?? s.week.answered);
  const rate=s?.all.hitRate;
  const cells=s && (QA_ROUND ? [
    [tr('획득 포인트','Earned','獲得ポイント','Điểm nhận'), F.pts(s.week.points)],
    [tr('확정','Resolved','判定済み','Đã xác nhận'),(settled??0)+' / '+s.week.answered],
    [tr('적중률','Accuracy','的中率','Tỷ lệ đúng'),rate==null?'—':rate+'%'],
  ] : [
    [t('r.week'),F.pts(s.week.points),settled?t('r.sum.hits',{a:s.week.hits,b:settled}):''],
    [t('r.all'),F.pts(s.all.points),rate==null?'':t('r.sum.rate',{n:rate})],
    [t('r.pending'),F.pts(s.pending.points),s.pending.landsAt&&s.pending.landsAt>Date.now()?F.date(s.pending.landsAt,true):''],
  ]);
  const [cursor,setCursor]=useState<string|null>();
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  useEffect(() => { setMore([]); setCursor(undefined); setFailed(false); }, [q.data?.days[0]?.dayId]);
  const nextCursor=cursor===undefined?q.data?.nextCursor:cursor;
  const loadMore=async()=>{
    if(!nextCursor || busy)return;
    setBusy(true);
    try {
      const r=await api.results(nextCursor);
      setMore(m=>[...m,...r.days]);
      setCursor(r.nextCursor===nextCursor?null:r.nextCursor);
      setFailed(false);
    }catch{setFailed(true)}
    finally{setBusy(false)}
  };
  const days=[...new Map([...(q.data?.days??[]),...more].map(day=>[day.dayId,day])).values()];
  const visible=days.map((d,idx)=>({d,idx,rows:d.rows.filter(row=>{
    const kind=resultKind(row);
    return filter==='all'||(filter==='wait'?kind==='wait':kind==='hit'||kind==='miss');
  })})).filter(x=>x.rows.length);
  const next=today.data?.nextOpenAt;
  const error=st==='error'||q.isError&&!q.data;
  return (
    <Shell tab="insights" back="/insights" title={t('daily.history')} cls="sc-results"
      headerAction={canShare && !loading && !error ? <Link className="history-share" to="/share?from=results" aria-label={t('daily.share')}><Icon name="share" size={18}/><span>{t('daily.share')}</span></Link> : undefined}
      badges={{ results: 0 }}>
      {!QA_ROUND && !!next && <Html className="history-next" html={countCell('d.next',next)} />}
      {error?<Html as="div" html={errorNote()}/>:loading?<PageSkeleton kind="report"/>:
        !days.length ? <Html as="div" html={empty({ icon:'list',title:t('r.empty.h'),body:t('r.empty.b'),action:btn(t('r.empty.btn'),{kind:'primary',href:'/'}) })}/> : <>
          <section className="rs-totals" aria-label={t('r.sum.sr')}>
            {cells?.map(([label,value,note])=><div key={label}><span>{label}</span><b>{value}</b>{note&&<small>{note}</small>}</div>)}
          </section>
          <Seg<Filter> label={t('r.filter')} value={filter} onChange={setFilter} items={[{label:t('r.f.all'),value:'all'},{label:t('r.f.wait'),value:'wait'},{label:t('r.f.set'),value:'set'}]}/>
          {!visible.length&&<p role="status">{t(filter==='wait'?'r.fe.wait':'r.fe.set')}</p>}
          {visible.map(({d,idx,rows})=><section className="rs-day" key={d.dayId}>
            <header><h2>{F.weekday(d.date)}</h2>
              {QA_ROUND ? <span>{tr('참여','Answered','回答済み','Đã trả lời')} {d.answered}/5</span> : <b>+{F.pts(d.points-d.pendingPoints)}</b>}
            </header>
            {d.inviteBonus && <Link className="rs-inv" to="/invite">{t('r.inv')} +{F.pts(d.inviteBonus.points)}</Link>}
            <ul>{rows.map((row,i)=><ResultItem key={row.marketId} row={row} points={hitPoints}
              dayId={d.dayId} expanded={st==='open'&&idx===0&&i===0} canVerify={idx<(q.data?.days.length??0)}/>)}</ul>
          </section>)}
          {nextCursor&&<button className="history-more" disabled={busy} onClick={loadMore}>{busy?t('common.loading'):failed?t('common.retry'):t('r.more')}</button>}
        </>}
      {QA_ROUND && <><ExtraArchive/><PreviousDays/></>}
    </Shell>
  );
}
