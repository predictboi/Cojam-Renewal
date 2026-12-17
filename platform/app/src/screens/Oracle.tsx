import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { useMe, useResults } from '../api';
import { CONFIG } from '../config';
import { useLang, t as translate } from '../i18n';
import { Shell } from '../ui/kit';
import { appeal, report, safeLink, type Reason, type Report } from '../oracle/data';
import '../oracle/oracle.css';

function useCopy() {
  const {lang} = useLang();
  const t = (ko:string, en:string, ja:string) => lang === 'ko' ? ko : lang === 'ja' ? ja : en;
  const time = (value: string | number, dateOnly = false) => new Date(value).toLocaleString(
    t('ko-KR','en-US','ja-JP'), { timeZone:'Asia/Seoul', month:'short', day:'numeric',
      ...dateOnly ? {} : { hour:'2-digit',minute:'2-digit',hourCycle:'h23' } });
  return { lang, t, time };
}
export default function Oracle() {
  const { t, time } = useCopy();
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const results = useResults();
  const picks = results.data?.days.flatMap(d => d.rows.flatMap((row,i) => row.choice ? [{
    row, index:i+1, day:d.dayId, date:d.date, value:row.marketId + '.' + d.dayId,
  }] : [])) || [];
  const requested = params.get('market');
  const pick = requested ? picks.find(p => p.row.marketId === requested && (!params.has('day') || String(p.day) === params.get('day')))
    : picks.find(p => !['wait','none'].includes(p.row.outcome)) || picks[0];
  const id = requested || pick?.row.marketId;
  const pending = me.isPending || results.isPending;
  const failed = me.isError || results.isError;
  const key = ['cjp.oracle', me.data?.wallet, id, CONFIG.mockApi ? pick?.day : 'real'].join(':');
  return <Shell title={t('AI 오라클','AI Oracle','AIオラクル')} back="/insights" cls="oracle15">
    {pending ? <Loading/> : failed ? <Retry retry={() => {void me.refetch(); void results.refetch();}}/> : <>
      {picks.length > 0 && <label className="or-field">{t('내 예측','My predictions','自分の予測')}
        <select value={pick?.value || ''} onChange={e => {
          const next = picks.find(p => p.value === e.target.value);
          if (next) setParams({ ...Object.fromEntries(params), market:next.row.marketId, day:String(next.day) }, { replace:true });
        }}>
          {!pick && <option disabled value="">{t('최근 예측 선택','Choose a recent pick','最近の予測を選択')}</option>}
          {picks.map(p => <option key={p.value} value={p.value}>{time(p.date,true)} · {translate('cat.' + p.row.category)} · #{p.index}</option>)}
        </select>
      </label>}
      {id && (!CONFIG.mockApi || pick) ? <Review key={key} id={id} storage={key} row={pick?.row}/> :
        <section className="or-block"><h2>{t('확인할 예측이 없어요','No prediction to review','対象の予測がありません')}</h2>
          <Link className="or-action" to="/">{t('오늘의 예측 보기','See today’s predictions','今日の予測を見る')}</Link></section>}
    </>}
  </Shell>;
}

function Loading() {
  const { t } = useCopy();
  return <div className="or-loader" role="status" aria-label={t('불러오는 중','Loading','読み込み中')}><i/><i/><i/></div>;
}
function Retry({retry}:{retry:()=>void}) {
  const { t } = useCopy();
  return <div className="or-block" role="alert">
    {t('내 예측 기록을 불러오지 못했어요.','Couldn’t load your prediction.','予測を読み込めませんでした。')}
    <button className="or-action" onClick={retry}>{t('다시 시도','Retry','再試行')}</button>
  </div>;
}

function Review({id, storage, row}:{id:string; storage:string; row?:Parameters<typeof report>[2]}) {
  const { t, lang, time } = useCopy();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState('');
  const [reason, setReason] = useState<Reason>('source');
  const queryKey = ['oracle', storage];
  const q = useQuery({queryKey, queryFn:()=>report(id,storage,row), retry:1, refetchInterval:CONFIG.mockApi ? false : 60_000});
  const send = useMutation({
    mutationFn:()=>appeal(id,storage,reason,detail.trim()),
    onSuccess:async ticket=>{
      await qc.cancelQueries({queryKey});
      qc.setQueryData<Report>(queryKey, prev => prev && {...prev,appeal:ticket});
    },
  });
  if (q.isPending) return <Loading/>;
  if (!q.data) return <Retry retry={()=>void q.refetch()}/>;
  const r = q.data;
  const text = r.text[lang] || r.text.en;
  const label = (side:number) => side === 1 ? text.left : text.right;
  const status = !r.outcome ? t('판정 대기','Pending','判定待ち') : r.outcome === 3 ? t('무효','Void','無効')
    : r.status === 'corrected' ? t('판정 정정','Corrected','判定訂正')
    : r.outcome === r.choice ? t('적중','Correct','的中') : t('미적중','Missed','不的中');
  const evidence = r.evidence.map(safeLink).filter(x => x !== null);
  const sources = r.sources.map(safeLink).filter(x => x !== null).filter(x => !evidence.some(e => e.url === x.url));
  const ticket = r.appeal;
  const reasons = {source:t('출처·데이터 오류','Source or data error','出典・データの誤り'),
    rule:t('판정 기준 적용 오류','Rule applied incorrectly','判定基準の適用ミス'),other:t('기타','Other','その他')};
  const stages = [
    [t('예측 제출','Prediction submitted','予測を送信'),r.predictedAt],
    [t('참여 마감','Entries close','受付終了'),r.closesAt],
    [r.outcome ? t('판정 발표','Result posted','判定発表') : t('판정 예정','Expected result','判定予定'),r.outcome ? r.resolvedAt : r.expectedAt],
    [t('정산 시각','Settlement','精算時刻'),r.settlesAt],
  ].filter((stage):stage is string[]=>!!stage[1]);
  return <div className="or-review">
    <section className="or-verdict">
      <strong>{status}</strong>
      <h1>{text.title}</h1>
      <dl><div><dt>{t('내 선택','My pick','自分の選択')}</dt><dd>{label(r.choice)}</dd></div>
        <div><dt>{t('판정 결과','Result','判定結果')}</dt><dd>{r.outcome && r.outcome !== 3 ? label(r.outcome) : status}</dd></div></dl>
    </section>
    <section className="or-block">
      <h2>{t('판정 기준','Decision rule','判定基準')}</h2>
      <p>{text.rule || text.settle || t('등록된 기준이 없어요.','No rule published.','基準は未登録です。')}</p>
      {sources.map((s,i)=><a key={i} href={s.url} target="_blank" rel="noopener noreferrer">{t('참고 출처','Reference','参照元')} · {s.host} ↗</a>)}
      {r.via && <h2>{r.via === 'admin' ? t('운영자 판정','Operator decision','運営による判定') :
        r.via === 'adapter' ? t('데이터 연동 판정','Data feed decision','データ連携による判定') : t('AI 판정 근거','AI reasoning','AIの判定根拠')}</h2>}
      {r.summary && <p>{r.summary}</p>}
      {evidence.map((e,i)=><div className="or-evidence" key={i}>
        <a href={e.url} target="_blank" rel="noopener noreferrer">{t('근거 자료','Evidence','根拠資料')} · {e.host} ↗</a>
        {e.quote && <blockquote>{e.quote}</blockquote>}
        {e.observedAt && <small>{time(e.observedAt)} KST</small>}
        {e.hash && <details><summary>{t('원문 해시','Source hash','原文ハッシュ')} · SHA-256</summary><code>{e.hash}</code></details>}
      </div>)}
      {!evidence.length && <small>{!r.outcome ? t('결과가 나오면 여기서 판정 근거를 확인할 수 있어요.','Check back for evidence after the decision.','判定後に根拠を確認できます。')
        : t('공개된 근거 자료가 없어요.','No evidence published.','公開された根拠資料はありません。')}</small>}
    </section>
    {!!stages.length && <section className="or-block">
      <h2>{t('진행 기록','Timeline','進行状況')} · KST</h2>
      <ol>{stages.map(([name, stamp])=><li key={name}><span>{name}</span><time dateTime={stamp}>{time(stamp, CONFIG.mockApi && stamp === r.resolvedAt)}</time></li>)}</ol>
    </section>}
    {r.outcome !== null && <section className="or-block">
      {ticket ? <div className="or-ticket" role="status">
        <h2>{ticket.status === 'closed' ? t('검토 완료','Review complete','審査完了') : ticket.status === 'reviewing' ? t('검토 중','Under review','審査中') :
          CONFIG.mockApi ? t('기기에 저장했어요','Saved on this device','端末に保存しました') : t('이의 신청 접수 완료','Appeal received','異議申立てを受け付けました')}</h2>
        <small>{reasons[ticket.reason]} · {time(ticket.createdAt)} KST</small>
        <p>{ticket.detail}</p>{ticket.reply && <><strong>{t('운영자 답변','Reviewer reply','運営からの回答')}</strong><p>{ticket.reply}</p></>}
      </div> : !open ? <button className="or-action" onClick={()=>setOpen(true)}>{t('판정에 이의 신청하기','Appeal this decision','判定に異議を申し立てる')}</button>
      : <form className="or-form" onSubmit={e=>{e.preventDefault(); if (Array.from(detail.trim()).length>=10 && !send.isPending) send.mutate();}}>
        <h2>{t('판정 이의 신청','Appeal this decision','異議申立て')}</h2>
        <p>{t('문제당 한 번만 신청할 수 있어요. 접수해도 결과가 바로 바뀌지는 않아요.','One appeal per question. Filing an appeal does not change the result.','申立ては各問題につき1回です。申立てだけで結果は変わりません。')}</p>
        <label className="or-field">{t('신청 사유','Reason','理由')}
          <select value={reason} onChange={e=>setReason(e.target.value as Reason)}>{Object.entries(reasons).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="or-field">{t('검토할 내용','Details','内容')} · {t('10~500자','10–500 characters','10～500文字')}
          <textarea required rows={4} value={detail} maxLength={500} onChange={e=>setDetail(e.target.value)}
            placeholder={t('개인정보를 제외하고 근거와 출처를 적어 주세요.','Include your evidence and source. Leave out personal information.','個人情報を含めずに根拠と出典をご記入ください。')}/>
        </label>
        {send.isError && <p role="alert">{t('저장하지 못했어요. 다시 시도해 주세요.','Couldn’t save. Try again.','保存できませんでした。もう一度お試しください。')}</p>}
        <button className="or-action primary" disabled={send.isPending || Array.from(detail.trim()).length < 10}>{send.isPending ? t('저장 중…','Saving…','保存中…') :
          CONFIG.mockApi ? t('이 기기에 저장','Save on device','端末に保存') : t('이의 신청 제출','Submit appeal','送信する')}</button>
        <button className="or-action" type="button" disabled={send.isPending} onClick={()=>setOpen(false)}>{t('취소','Cancel','キャンセル')}</button>
      </form>}
      {CONFIG.mockApi && <small>{t('체험용 기록은 이 기기에만 저장되며 운영자에게 전송되지 않아요.','Demo appeals stay on this device. They are not sent for review.','体験版の申立てはこの端末にのみ保存され、運営には送信されません。')}</small>}
    </section>}
  </div>;
}
