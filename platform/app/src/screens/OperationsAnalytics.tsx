import { currentLang } from '../i18n';
import { op } from './opsCopy';
import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {post} from '../api/mock/extraClient';
import './analytics.css';

const scopes={verified:'인증 계정',demo:'데모 계정',all:'전체'};
type Scope=keyof typeof scopes;
type Day={day:string;active:number|null;first:number|null;started:number;finished:number;depth:number[];slots:number[]};
type Flow={
  issued:number;spent:number;net:number;ledgerNet:number;missions:number;mismatch:number;
  hits:number;completions:number;extra:number;referrals:number;reserved:number;refunds:number;
  principal:number;flashEarned:number;fees:number;losses:number;
};
type Report={
  now:number;started:string|null;days:Day[];
  retention:{offset:number;day:string;target:string;size:number;returned:number}[];
  month:{from:string;totals:Flow;projected:number|null;sampleDays:number};
  flow:(Flow&{day:string})[];
};
const number=(n:number|null)=>n===null?'—':n.toLocaleString(currentLang());
const percent=(n:number,base:number|null)=>base?(100*n/base).toLocaleString(currentLang(), {minimumFractionDigits:1,maximumFractionDigits:1})+'%':'—';
const points=(n:number|null)=>n===null?'—':number(n)+'P';
const signed=(n:number|null)=>n!==null&&n>0?'+'+points(n):points(n);
const short=(day:string)=>currentLang()==='vi'?day.slice(8)+'/'+day.slice(5,7):day.slice(5).replace('-','/');

export default function OperationsAnalytics({accountKey}:{accountKey:string}){
  const [scope,setScope]=useState<Scope>('verified');
  const q=useQuery({queryKey:['opsAnalytics',accountKey,scope],retry:false,gcTime:0,
    refetchOnWindowFocus:false,refetchOnReconnect:false,
    queryFn:({signal})=>post<Report>(accountKey,{action:'opsAnalytics',scope},signal)});
  const d=q.data;
  return <div className="ops-analytics">
    <div className="analytics-tools">
      <div role="group" aria-label={op("집계할 계정")}>
        {(Object.keys(scopes) as Scope[]).map(key=><button type="button" key={key}
          onClick={()=>setScope(key)} aria-pressed={scope===key}>{op(scopes[key])}</button>)}
      </div>
      {d&&!q.isError&&<small>{new Date(d.now+32400000).toISOString().slice(0,16).replace('T',' ')} {op("KST 기준")}</small>}
    </div>
    {q.isError?<p role="alert">{op("분석 자료를 불러오지 못했어요. 접근 권한을 확인한 뒤 새로고침해 주세요.")}</p>
    :!d?<p role="status">{op("참여와 포인트 내역을 집계하고 있어요.")}</p>:<>
      <Engagement d={d}/>
      <Daily days={d.days}/>
      <Supply d={d}/>
    </>}
  </div>;
}

function Engagement({d}:{d:Report}){
  const today=d.days[0];
  return <>
    <div className="ops-kpis">
      <section>{op("오늘 활성 계정")}<strong>{number(today.active)}</strong></section>
      <section>{op("오늘 첫 활동")}<strong>{number(today.first)}</strong></section>
      {d.retention.map(r=><section key={r.offset}>D{r.offset} {op("재방문율")}
        <strong>{percent(r.returned,r.size)}</strong>
        <span>{short(r.day)} {op("첫 활동 ·")} {number(r.returned)} / {number(r.size)}</span>
      </section>)}
    </div>
    <section>
      <h2>{op("첫 활동부터 데일리 완료까지")}</h2>
      <p>{op("앱에서 하루 한 번 이상 잔액을 동기화한 계정을 셉니다. 첫 활동은 집계를 시작한 뒤 처음 확인한 날로, 기존 회원도 포함됩니다. 가입 전 이탈은 측정하지 않습니다.")}</p>
      {d.started?<p>{d.started} {op("집계 시작 · 재방문율은 첫 활동 1일·7일 뒤인 어제 다시 활동한 비율입니다.")}</p>
        :<p>{op("아직 기록된 활동이 없습니다.")}</p>}
      <div className="ops-scroll">
        <table aria-label={op("첫 활동 당일 데일리 참여와 완료율")}>
          <thead><tr><th>{op("날짜")}</th><th>{op("활성")}</th><th>{op("첫 활동")}</th><th>{op("첫 예측")}</th><th>{op("5개 완료")}</th><th>{op("완료율")}</th></tr></thead>
          <tbody>{d.days.map(r=><tr key={r.day}><th scope="row">{short(r.day)}</th><td>{number(r.active)}</td>
            <td>{number(r.first)}</td><td>{number(r.first===null?null:r.started)}</td>
            <td>{number(r.first===null?null:r.finished)}</td><td>{percent(r.finished,r.first)}</td></tr>)}</tbody>
        </table>
      </div>
      <small>{op("첫 활동 계정 중 당일 데일리 5개를 모두 예측한 비율입니다. 오늘 수치는 집계 중입니다.")}</small>
    </section>
  </>;
}

function Daily({days}:{days:Day[]}){
  const [selected,select]=useState('');
  const row=days.find(d=>d.day===selected)??days[0];
  return <section>
    <div className="analytics-tools">
      <h2>{op("데일리 진행률")}</h2>
      <select aria-label={op("진행률 집계일")} value={row.day} onChange={e=>select(e.target.value)}>
        {days.map((d,i)=><option key={d.day} value={d.day}>{i===0?op('오늘 · '):''}{short(d.day)}</option>)}
      </select>
    </div>
    {!row.depth[0]?<p>{op("이날은 아직 데일리 예측이 없습니다.")}</p>:<>
      <p>{op("참여 계정")} {number(row.depth[0])} · {op("5개 완료")} {number(row.depth[4])} · {op("완료율")} {percent(row.depth[4],row.depth[0])}</p>
      <ol className="ops-trend">{row.depth.map((value,i)=><li key={i}>
        <span>{i+1}{op("개")}{ i<4?op(' 이상'):op(' 완료')}</span>
        <div aria-hidden="true" className="ops-track"><span style={{width:(100*value/row.depth[0])+'%'}}/></div>
        <b>{number(value)}{i<4?' · '+number(value-row.depth[i+1])+op(' 중단'):''}</b>
      </li>)}</ol>
      <small>{op("중단은 그 단계까지만 예측한 계정 수입니다. 목록에서 문제를 건너뛸 수 있어 문항별 응답은 따로 셉니다.")}</small>
      <div className="analytics-slots">{row.slots.map((n,i)=><div key={i}>{currentLang()==='en'?'Q'+(i+1)+' answers':<>{i+1}{op("번 응답")}</>}<b>{number(n)}</b></div>)}</div>
    </>}
  </section>;
}

function Supply({d}:{d:Report}){
  const {from,totals:t,projected,sampleDays}=d.month;
  const other=t.issued-t.completions-t.hits-t.extra-t.referrals-t.flashEarned;
  const items:[string,number][]=[
    [op('데일리 완료'),t.completions],[op('데일리 적중'),t.hits],[op('추가 예측 적중'),t.extra],[op('초대·가입 보너스'),t.referrals],
    [op('플래시 적중 순이익'),t.flashEarned],[op('기타 발행'),other],[op('플래시 미적중'),-t.losses],
    [op('방향 변경 수수료'),-t.fees],[op('전환 등 기타 차감'),-(t.spent-t.losses-t.fees)],
  ];
  const separate:[string,number][]=[
    [op('플래시 참여 원금'),t.reserved],[op('적중 시 원금 반환'),t.principal],[op('무승부·시세 누락 환급'),t.refunds],
    [op('가용 잔액 증감'),t.ledgerNet],[op('미션 보너스'),t.missions],
  ];
  return <section>
    <h2>{op("이번 달 포인트 수급")}</h2>
    <p>{from}{op("부터 현재까지 · 플래시 원금 이동과 별도 미션 보너스 제외")}</p>
    {t.mismatch?<p role="alert">{op("플래시 정산과 원장이 일치하지 않는 날이 있어 월간 합계와 전망을 표시하지 않습니다.")}</p>:<>
      <div className="ops-kpis">
        <section>{op("발행")}<strong>{points(t.issued)}</strong></section>
        <section>{op("소진")}<strong>{points(t.spent)}</strong></section>
        <section>{op("순발행")}<strong>{signed(t.net)}</strong></section>
        <section>{op("월말 예상 순발행")}<strong>{signed(projected)}</strong></section>
      </div>
      <p>{projected===null?op('이번 달 온전한 원장 기록이 3일 이상 쌓이면 월말 순발행을 예상합니다.'):
        op('이번 달 최근 ')+sampleDays+op('일의 일평균 순발행이 남은 시간 동안 이어진다고 가정했습니다. 오늘은 평균에서 제외하며, 참여율과 지급 정책에 따라 달라집니다.')}</p>
      <details><summary>{op("발행·소진 내역")}</summary>
        {items.map(([label,n])=><div key={label} className="ops-pair"><span>{label}</span><b>{signed(n)}</b></div>)}
      </details>
      <details><summary>{op("원금·환급과 별도 보너스")}</summary>
        <p>{op("참여 원금은 일시적으로 묶입니다. 정산 시 적중 순이익만 발행하고, 미적중 금액과 방향 변경 수수료만 소진으로 잡습니다. 미션 보너스는 별도 장부에 기록됩니다.")}</p>
        {separate.map(([label,n])=><div key={label} className="ops-pair"><span>{label}</span><b>{points(n)}</b></div>)}
      </details>
    </>}
    <div className="ops-scroll">
      <table aria-label={op("최근 7일 포인트 수급")}><thead><tr><th>{op("날짜")}</th><th>{op("발행")}</th><th>{op("소진")}</th><th>{op("순발행")}</th><th>{op("미션 보너스")}</th></tr></thead>
        <tbody>{d.flow.map(r=><tr key={r.day}><th scope="row">{short(r.day)}</th>
          {r.mismatch?<td colSpan={3}>{op("원장 확인 필요")}</td>:<><td>{points(r.issued)}</td><td>{points(r.spent)}</td><td>{signed(r.net)}</td></>}
          <td>{points(r.missions)}</td></tr>)}</tbody>
      </table>
    </div>
  </section>;
}
