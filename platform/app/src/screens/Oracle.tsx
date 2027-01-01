import { PickComparison } from '../ui/PickComparison';
import { BookOpen, Clock3, ExternalLink, FileText } from 'lucide-react';
import {PageSkeleton} from '../ui/PageSkeleton';
import { inlineText } from '../i18n/inline';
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
  const t = inlineText(lang);
  const time = (value: string | number, dateOnly = false) => new Date(value).toLocaleString(
    t('ko-KR','en-US','ja-JP','vi-VN'), { timeZone:'Asia/Seoul', month:'short', day:'numeric',
      ...dateOnly ? {} : { hour:'2-digit',minute:'2-digit',hourCycle:'h23' } });
  return { lang, t, time };
}
export default function Oracle() {
  const { t, time, lang } = useCopy();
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
  return <Shell title={t('AI 오라클','AI oracle','AIオラクル','Oracle AI')} back="/insights" cls="oracle15">
    {pending ? <PageSkeleton kind="oracle"/> : failed ? <Retry retry={() => {void me.refetch(); void results.refetch();}}/> : <>
      {picks.length > 0 && <label className="or-field">{t('내 예측','My predictions','自分の予想','Dự đoán của tôi')}
        <select value={pick?.value || ''} onChange={e => {
          const next = picks.find(p => p.value === e.target.value);
          if (next) setParams({ ...Object.fromEntries(params), market:next.row.marketId, day:String(next.day) }, { replace:true });
        }}>
          {!pick && <option disabled value="">{t('확인할 예측 선택','Choose a recent pick','確認する予想を選択','Chọn dự đoán để xem')}</option>}
          {picks.map(p => <option key={p.value} value={p.value}>{time(p.date,true)} · {translate('cat.' + p.row.category)} · #{p.index} · {(p.row.text[lang] || p.row.text.en).title}</option>)}
        </select>
      </label>}
      {id && (!CONFIG.mockApi || pick) ? <Review key={key} id={id} storage={key} row={pick?.row}/> :
        <section className="studio-empty">
          <span className="studio-symbol"><BookOpen size={26} aria-hidden="true"/></span>
          <h2>{picks.length ? t('위에서 예측을 선택해 주세요','Choose a prediction above','上から予想を選んでください','Chọn một dự đoán ở trên') : t('확인할 예측이 없어요','No predictions to review','対象の予想がありません','Chưa có dự đoán để xem lại')}</h2>
          <p>{t('참여한 예측의 판정 기준과 출처를 여기서 확인할 수 있어요.','See the rules and sources used to settle your predictions here.','参加した予想の判定基準と出典をここで確認できます。','Bạn có thể xem tiêu chí và nguồn xác định kết quả cho các dự đoán của mình tại đây.')}</p>
          {!picks.length && <Link className="or-action" to="/">{t('오늘의 예측 보기','See today’s predictions','今日の予想を見る','Xem dự đoán hôm nay')}</Link>}</section>}
    </>}
  </Shell>;
}

function Retry({retry}:{retry:()=>void}) {
  const { t } = useCopy();
  return <div className="or-block" role="alert">
    {t('내 예측 기록을 불러오지 못했어요.','Couldn’t load your prediction.','予想を読み込めませんでした。','Không thể tải dự đoán của bạn.')}
    <button className="or-action" onClick={retry}>{t('다시 시도','Retry','再試行','Thử lại')}</button>
  </div>;
}

function Review({id, storage, row}:{id:string; storage:string; row?:Parameters<typeof report>[2]}) {
  const { t, lang, time } = useCopy();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState('');
  const [reason, setReason] = useState<Reason>('source');
  const queryKey = ['oracle', storage, row?.outcome, row?.answer, row?.correctedAt, CONFIG.mockApi ? row : null];
  const q = useQuery({queryKey, queryFn:()=>report(id,storage,row), retry:1, refetchInterval:CONFIG.mockApi ? false : 60_000});
  const send = useMutation({
    mutationFn:()=>appeal(id,storage,reason,detail.trim()),
    onSuccess:async ticket=>{
      await qc.cancelQueries({queryKey});
      qc.setQueryData<Report>(queryKey, prev => prev && {...prev,appeal:ticket});
    },
  });
  if (q.isPending) return <PageSkeleton kind="oracle"/>;
  if (!q.data) return <Retry retry={()=>void q.refetch()}/>;
  const r = q.data;
  const text = r.text[lang] || r.text.en;
  const label = (side:number) => side === 1 ? text.left : text.right;
  const status = !r.outcome ? t('판정 대기','Pending','判定待ち','Chờ kết quả') : r.outcome === 3 ? t('무효','Void','無効','Đã hủy')
    : r.status === 'corrected' ? t('판정이 정정됐어요','Corrected','判定を訂正しました','Đã điều chỉnh kết quả')
    : r.outcome === r.choice ? t('적중','Correct','的中','Đúng') : t('미적중','Missed','不的中','Sai');
  const evidence = r.evidence.map(safeLink).filter(x => x !== null);
  const sources = r.sources.map(safeLink).filter(x => x !== null).filter(x => !evidence.some(e => e.url === x.url));
  const ticket = r.appeal;
  const decided = r.outcome === 1 || r.outcome === 2;
  const summary = r.outcome && (r.briefing?.[lang] || r.summary);
  const basis = r.via === 'admin' ? t('운영자 판정','Operator decision','運営による判定','Kết luận của ban quản trị')
    : r.via === 'adapter' ? t('데이터 판정','Data feed decision','データに基づく判定','Xác định theo dữ liệu')
    : r.via ? t('AI 판정 근거','AI reasoning','AIの判定根拠','Căn cứ của AI')
    : t('판정 요약','Decision summary','判定の要約','Tóm tắt kết quả');
  const reasons = {source:t('출처나 데이터가 잘못됐어요','Source or data error','出典・データの誤り','Lỗi nguồn hoặc dữ liệu'),
    rule:t('판정 기준을 잘못 적용했어요','Rule applied incorrectly','判定基準の適用ミス','Áp dụng sai quy tắc'),other:t('기타','Other','その他','Khác')};
  const stages = [
    [t('예측 제출','Prediction submitted','予想を送信','Đã gửi dự đoán'),r.predictedAt],
    [t('참여 마감','Entries close','受付終了','Đóng dự đoán'),r.closesAt],
    [r.outcome ? t('판정 발표','Result posted','判定発表','Công bố kết quả') : t('판정 예정','Expected result time','判定予定','Dự kiến có kết quả'),r.outcome ? r.resolvedAt : r.expectedAt],
    [t('정산 시각','Settlement','精算時刻','Thời điểm quyết toán'),r.settlesAt],
  ].filter((stage):stage is string[]=>!!stage[1]);
  return <div className="or-review">
    <section className="or-verdict">
      <h2>{text.title}</h2>
      <div className="or-compare">
        <PickComparison pick={label(r.choice)} answer={decided ? label(r.outcome!) : undefined}/>
        <strong data-result={!decided ? 'other' : r.outcome === r.choice ? 'hit' : 'miss'}>{status}</strong>
      </div>
      {!r.outcome && r.expectedAt && <small><Clock3 size={15} aria-hidden/>
        {Date.parse(r.expectedAt) <= Date.now() ? t('공식 자료 확인 중','Checking the source','公式発表を確認中','Đang kiểm tra nguồn chính thức')
          : t('판정 예정','Expected','判定予定','Dự kiến')+' · '+time(r.expectedAt)+' KST'}</small>}
    </section>
    {summary && <section className="or-block or-summary">
      <h2><FileText size={17} aria-hidden/>{basis}</h2>
      <p dir="auto">{summary}</p>
    </section>}
    <section className="or-block or-rule">
      <h2><BookOpen size={17} aria-hidden/>{t('판정 기준','Decision rule','判定基準','Tiêu chí xác định kết quả')}</h2>
      <p>{text.rule || text.settle || t('등록된 기준이 없어요.','No rule published.','基準は未登録です。','Chưa công bố tiêu chí.')}</p>
    </section>
    <section className="or-block or-references">
      <h2>{t('출처와 근거','Sources and evidence','出典と根拠','Nguồn và căn cứ')}</h2>
      {evidence.map((e,i)=><div className="or-evidence" key={i}>
        <a href={e.url} target="_blank" rel="noopener noreferrer">{e.host} <ExternalLink size={15} aria-hidden/></a>
        {e.quote && <blockquote dir="auto">{e.quote}</blockquote>}
        {e.observedAt && <small>{time(e.observedAt)} KST</small>}
        {e.hash && <details><summary>{t('원문 해시','Source hash','原文ハッシュ','Mã băm tài liệu gốc')} · SHA-256</summary><code>{e.hash}</code></details>}
      </div>)}
      {sources.map((s,i)=><a className="or-reference" key={i} href={s.url} target="_blank" rel="noopener noreferrer">{s.host} <ExternalLink size={15} aria-hidden/></a>)}
      {!evidence.length && <small>{!r.outcome ? t('결과가 나오면 여기서 판정 근거를 확인할 수 있어요.','You can review the evidence once the result is posted.','判定後に根拠を確認できます。','Bạn có thể xem bằng chứng khi có kết quả.')
        : t('공개된 근거 자료가 없어요.','No evidence published.','公開された根拠資料はありません。','Chưa công bố bằng chứng.')}</small>}
    </section>
    {!!stages.length && <section className="or-block or-timeline"><details>
      <summary>{t('진행 기록','Timeline','進行状況','Các mốc thời gian')} · KST</summary>
      <ol>{stages.map(([name, stamp])=><li key={name}><span>{name}</span><time dateTime={stamp}>{time(stamp, CONFIG.mockApi && stamp === r.resolvedAt)}</time></li>)}</ol>
      </details>
    </section>}
    {r.outcome !== null && <section className="or-block">
      {ticket ? <div className="or-ticket" role="status">
        <h2>{ticket.status === 'closed' ? t('검토 완료','Review complete','審査完了','Đã xem xét') : ticket.status === 'reviewing' ? t('검토 중','Under review','審査中','Đang xem xét') :
          CONFIG.mockApi ? t('이 기기에 저장했어요','Saved on this device','端末に保存しました','Đã lưu trên thiết bị này') : t('이의 신청 접수 완료','Appeal received','異議申立てを受け付けました','Đã nhận khiếu nại')}</h2>
        <small>{reasons[ticket.reason]} · {time(ticket.createdAt)} KST</small>
        <p>{ticket.detail}</p>{ticket.reply && <><strong>{t('운영자 답변','Reviewer reply','運営からの回答','Phản hồi của người xét duyệt')}</strong><p>{ticket.reply}</p></>}
      </div> : !open ? <button className="or-action" onClick={()=>setOpen(true)}>{t('판정에 이의 신청하기','Appeal this decision','判定に異議を申し立てる','Khiếu nại kết quả')}</button>
      : <form className="or-form" onSubmit={e=>{e.preventDefault(); if (Array.from(detail.trim()).length>=10 && !send.isPending) send.mutate();}}>
        <h2>{t('판정 이의 신청','Appeal this decision','異議申立て','Khiếu nại kết quả')}</h2>
        <p>{t('이의 신청은 문제당 한 번만 할 수 있어요. 신청해도 결과가 바로 바뀌지는 않아요.','One appeal per question. Filing an appeal does not automatically change the result.','異議申し立ては1問につき1回までです。申し立てただけでは結果は変わりません。','Mỗi câu chỉ được khiếu nại một lần. Kết quả không tự động thay đổi khi bạn gửi khiếu nại.')}</p>
        <label className="or-field">{t('신청 사유','Reason','理由','Lý do')}
          <select value={reason} onChange={e=>setReason(e.target.value as Reason)}>{Object.entries(reasons).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="or-field">{t('검토할 내용','Details','内容','Chi tiết')} · {t('10~500자','10–500 characters','10～500文字','10–500 ký tự')}
          <textarea required rows={4} value={detail} maxLength={500} onChange={e=>setDetail(e.target.value)}
            placeholder={t('근거와 출처를 적어 주세요. 개인정보는 빼 주세요.','Include your evidence and source. Leave out personal information.','個人情報を含めずに根拠と出典をご記入ください。','Nêu bằng chứng và nguồn tham khảo. Không ghi thông tin cá nhân.')}/>
        </label>
        {send.isError && <p role="alert">{t('저장하지 못했어요. 다시 시도해 주세요.','Couldn’t save. Try again.','保存できませんでした。もう一度お試しください。','Không thể lưu. Vui lòng thử lại.')}</p>}
        <button className="or-action primary" disabled={send.isPending || Array.from(detail.trim()).length < 10}>{send.isPending ? t('저장 중…','Saving…','保存中…','Đang lưu…') :
          CONFIG.mockApi ? t('이 기기에 저장','Save on device','端末に保存','Lưu trên thiết bị') : t('이의 신청 제출','Submit appeal','送信する','Gửi khiếu nại')}</button>
        <button className="or-action" type="button" disabled={send.isPending} onClick={()=>setOpen(false)}>{t('취소','Cancel','キャンセル','Hủy')}</button>
      </form>}
      {CONFIG.mockApi && <small>{t('체험 모드에서는 신청 내용이 이 기기에만 저장돼요. 운영자에게는 전달되지 않아요.','Demo appeals stay on this device. They are not sent for review.','体験モードでは申し立て内容をこの端末だけに保存します。運用者には送信しません。','Trong chế độ dùng thử, khiếu nại chỉ được lưu trên thiết bị này và không gửi đến quản trị viên.')}</small>}
    </section>}
  </div>;
}
