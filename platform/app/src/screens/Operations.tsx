import {PageSkeleton} from '../ui/PageSkeleton';
import { currentLang } from '../i18n';
import { op, incidentText } from './opsCopy';
import {useEffect,useRef,useState} from 'react';
import {ArrowLeft, Bell, ChartColumn, ChartPie, Clock3, Coins, History, LayoutDashboard,
  RefreshCw, Settings2, Users, CircleCheck, TriangleAlert, Server} from 'lucide-react';
import {Link} from 'react-router-dom';
import {useQuery,useMutation,useQueryClient} from '@tanstack/react-query';
import {account,post} from '../api/mock/extraClient';
import {useWalletStore} from '../wallet/wallet';
import './operations.css';
import OperationsMembers from './OperationsMembers';
import OperationsAnalytics from './OperationsAnalytics';
import OperationsAlerts,{useAlerts} from './OperationsAlerts';

type Value=number|boolean;
type Spec={label:string;group:string;value:Value;min?:number;max?:number;step?:number};
type Diff={key:string;before:Value;after:Value};
type Snapshot={
  coachReady?:boolean;access:'viewer'|'owner';revision:number;now:number;
  settings:Record<string,Spec>;values:Record<string,Value>;
  audit:{at:number;rev:number;note:string;actor:string;diff:Diff[]}[];
  daily:{date:string;participants:number;completed:number;users:number;picks:number;issued:number;spent:number;net:number;supply:number;flashNet:number;missions:number}[];
  ai:{used:number;generated:number};policy:{completionPoints:number;hitPoints:number;flashMission:number};
  ledgers:{legacy?:boolean;round:string;settled:number|null;submissions:number;hitPoints:number;completionPoints:number;rewardedHits:number;
    expectedCompletions?:number;matchedCompletions?:number;completionCount?:number;
    markets:{slot:number;rewardedHits:number;eligibleHits:number;matchedHits:number;hitPoints:number}[]}[];
  ledgerIssues?:string[];blocked:string[];marketIssues:string[];unsettled:{waiting:number;late:number};
};
const fmt=(v:Value)=>typeof v==='boolean'?(v?op('켜짐'):op('꺼짐')):v.toLocaleString(currentLang());
const stamp=(t:number)=>new Date(t+32400000).toISOString().slice(0,19).replace('T',' ');
const tabs=['운영 현황','알림센터','회원 관리','서비스 분석','시스템 설정','변경 이력'] as const;

const tabIcons=[LayoutDashboard,Bell,Users,ChartColumn,Settings2,History];

function OperatorAccess({accountKey}:{accountKey:string}){
  const [copied,setCopied]=useState(false);
  const demo=accountKey==='demo';
  const identity=useQuery({queryKey:['opsIdentity',accountKey],enabled:!demo&&accountKey!=='pending',
    queryFn:({signal})=>post<{code:string}>(accountKey,{action:'opsIdentity'},signal),retry:false,gcTime:0});
  if(demo||identity.isError)return <section>
    <h2>{op("로그인이 필요해요")}</h2><p>{op("운영자로 사용할 코잼 계정으로 로그인하세요.")}</p>
    <a className="btn btn-block" href="/operations?topics=1&auth=privy">{op("코잼 계정으로 로그인")}</a>
  </section>;
  const code=identity.data?.code;
  return <section>
    <h2>{op("운영자 등록 코드")}</h2>
    <p>{op("이 계정은 아직 운영자로 등록되지 않았어요. 권한을 요청할 때 아래 코드만 전달하세요. 비밀번호나 로그인 인증번호는 필요하지 않아요.")}</p>
    {code?<><p><code style={{userSelect:'all'}}>{code}</code></p>
      <button type="button" onClick={async()=>{
        try{await navigator.clipboard.writeText(code);setCopied(true)}
        catch{setCopied(false)}
      }}>{copied?op('복사했어요'):op('등록 코드 복사')}</button>
      <p>{op("복사가 안 되면 코드를 길게 눌러 복사하세요. 등록이 끝나면 위의 새로고침을 눌러 주세요.")}</p></>:<p>{op("등록 코드 확인 중…")}</p>}
  </section>;
}

export default function Operations(){
  const key=useWalletStore(()=>account());
  const client=useQueryClient();
  const [tab,select]=useState<typeof tabs[number]>(tabs[0]);
  const shell=useRef<HTMLDivElement>(null);
  const [notice,say]=useState('');
  const [dirty,setDirty]=useState(false);
  const canLeave=()=>!dirty||window.confirm(op('저장하지 않은 설정을 버릴까요?'));
  useEffect(()=>{
    if(!dirty)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
  const queryKey=['operations',key];
  const q=useQuery<Snapshot>({queryKey,enabled:key!=='pending',retry:false,gcTime:0,refetchOnWindowFocus:false,refetchOnReconnect:!dirty,
    refetchInterval:q=>!q.state.data&&q.state.status==='error'&&!['401','403'].includes(q.state.error?.message??'')?15000:false,
    queryFn:({signal})=>post<Snapshot>(key,{action:'operations'},signal)});
  const store=useMutation({
    mutationFn:(input:object)=>post<Snapshot>(key,{action:'opsSave',...input}),
    onSuccess:d=>{
      setDirty(false);
      client.setQueryData(queryKey,d);
      say(op('버전 ')+d.revision+op(' 저장 완료'));
      select('변경 이력');
      for(const name of ['extra','performance','extraBalance'])void client.invalidateQueries({queryKey:[name]});
    },
    onError:e=>say(e.message==='409'?op('다른 변경이 먼저 저장됐어요. 새로고침 후 다시 확인해 주세요.'):
      e.message==='400'?op('설정 범위와 변경 사유를 확인해 주세요.'):op('저장 결과를 확인할 수 없어요. 새로고침 후 이력을 확인해 주세요.')),
  });
  const d=q.data;
  const alerts=useAlerts(key,!!d&&!q.isError);
  const denied=[q.error,alerts.error].some(e=>['401','403'].includes(e?.message??''));
  const unread=alerts.data?.open.filter(a=>!a.ack).length??0;
  async function refresh(){
    if(!canLeave())return;
    say('');
    const result=await q.refetch();
    if(result.isSuccess){
      setDirty(false);
      for(const name of ['opsAlerts','opsAnalytics','opsAppeals','opsRelease'])void client.invalidateQueries({queryKey:[name,key]});
    }
  }
  const loaded=!!d&&!denied;
  useEffect(()=>{
    const root=shell.current;
    if(!root)return;
    root.scrollTop=0;
    const nav=root.querySelector('nav');
    const current=nav?.querySelector('button[aria-pressed=true]');
    if(nav&&current&&nav.scrollWidth>nav.clientWidth){
      nav.scrollLeft+=current.getBoundingClientRect().left-nav.getBoundingClientRect().left-(nav.clientWidth-current.clientWidth)/2;
    }
  },[tab,loaded]);
  return <div className="ops" ref={shell}>
    <aside className="ops-side">
      <div className="ops-brand">
        <img src="/assets/cojam-mark.svg" width="28" height="28" alt=""/>
        <b>{op("COJAM · 스테이징")}</b>
      </div>
      <Link to="/profile" onClick={e=>{if(!canLeave())e.preventDefault()}}><ArrowLeft/>{op("설정으로 돌아가기")}</Link>
      {loaded&&<nav aria-label={op("운영자 대시보드")}>{tabs.map((t,i)=>{
        const Icon=tabIcons[i];
        return <button key={t} disabled={store.isPending} aria-pressed={tab===t}
          onClick={()=>{select(t);say('')}}><Icon/>{op(t)}
          {t==='알림센터'&&unread>0&&<span className="ops-count">{unread}</span>}
        </button>;
      })}</nav>}
    </aside>
    <main>
    <header className="ops-head">
      <div><h1>{op("운영자 대시보드")}</h1>{loaded&&<span>{op(tab)}</span>}</div>
      <button disabled={store.isPending||q.isFetching} onClick={()=>void refresh()}><RefreshCw/>{op("새로고침")}</button>
      {loaded&&<p><b>{d.access==='owner'?op('관리자'):op('조회 전용')}</b> {op("· 버전")} {d.revision} · {stamp(d.now)} KST</p>}
    </header>
    {q.isError&&!(denied && key==='demo')&&<p role="alert">{denied?op('접근 권한이 없습니다.'):d?op('새로고침에 실패해 이전 자료를 표시합니다.'):op('현황을 불러오지 못했습니다.')}</p>}
    {denied?<OperatorAccess key={key} accountKey={key}/>:!d?q.isError?null:<PageSkeleton kind="access" label={op("접근 권한 확인 중…")}/>:<>
      <div role="status">{notice}</div>
      {tab===tabs[0]&&<Overview d={d} accountKey={key}/>}
      {alerts.isError&&<p role="alert">{op("알림센터 연결이 끊겼어요. 30초마다 다시 연결합니다.")}</p>}
      {tab==='알림센터'&&(alerts.data?<OperationsAlerts key={key} accountKey={key} owner={d.access==='owner'} data={alerts.data}/>:!alerts.isError&&<PageSkeleton kind="rows" label={op("알림을 불러오는 중…")}/>)}
      {tab==='회원 관리'&&<OperationsMembers accountKey={key} access={d.access}/>}
      {tab==='서비스 분석'&&<OperationsAnalytics key={key} accountKey={key}/>}
      <div hidden={tab!=='시스템 설정'}>
        <Editor key={key+d.revision+d.now} d={d} setDirty={setDirty} busy={store.isPending||q.isFetching} save={store.mutate} notice={notice}/>
      </div>
      {tab==='변경 이력'&&<section><h2>{op("최근 변경 20건")}</h2>
        {!d.audit.length&&<p>{op("아직 변경 이력이 없어요.")}</p>}
        {d.audit.map(a=><article key={a.rev}><b>{op("버전")} {a.rev} · {stamp(a.at)}</b>
          <p>{a.note} {op("· 담당자")} {a.actor}</p><Diffs d={d} diff={a.diff}/></article>)}</section>}
    </>}
  </main></div>;
}

const releaseLabels={
  ready:'정상',bundled:'기본 버전',starting:'연결 중',verifying:'새 버전 검사 중',retained:'기존 버전 유지',
};
type Release={web:string;engine:string;state:keyof typeof releaseLabels};
function ReleaseStatus({accountKey}:{accountKey:string}){
  const q=useQuery<Release>({queryKey:['opsRelease',accountKey],refetchInterval:30000,retry:false,gcTime:0,
    queryFn:async({signal})=>{
      const response=await fetch('/qa/release.json',{cache:'no-store',credentials:'omit',redirect:'error',
        signal:AbortSignal.any([signal,AbortSignal.timeout(6000)])});
      if(!response.ok)throw Error('release');
      const info=await response.json() as Release;
      if(!info.web||!info.engine||!Object.hasOwn(releaseLabels,info.state))throw Error('release');
      return info;
    }});
  const release=q.data;
  return <section className="ops-release">
    <header><h2><Server/>{op("배포 상태")}</h2>
      {release&&!q.isError&&<span data-state={release.state}>{op(releaseLabels[release.state])}</span>}
    </header>
    {q.isError?<p role="alert">{op("배포 상태를 확인할 수 없어요. 30초 뒤에 다시 확인해요.")}</p>:!release?<PageSkeleton kind="access" label={op("배포 상태 확인 중…")}/>:<>
      <div><span>{op("웹 앱")} <code>{release.web.slice(0,8)}</code></span><span>{op("원장 서버")} <code>{release.engine.slice(0,8)}</code></span></div>
      {release.state==='ready'&&<p>{op("확인 시각")} {new Date(q.dataUpdatedAt).toLocaleTimeString(currentLang(),{timeZone:'Asia/Seoul',hour12:false})} {op("KST · 30초마다 확인")}</p>}
      {release.state==='retained'&&<p role="alert">{op("새 버전을 확인하지 못해 기존 앱을 계속 제공하고 있어요. 배포 기록을 확인하세요.")}</p>}
      {release.state==='verifying'&&<p>{op("모든 파일을 검증한 뒤 새 버전으로 전환해요.")}</p>}
    </>}
  </section>;
}

function Overview({d,accountKey}:{d:Snapshot;accountKey:string}){
  const today=d.daily[0];
  const warnings=[...(d.ledgerIssues??[]).map(incidentText),...d.blocked.map(r=>r+op(' 정산 보류')),...d.marketIssues.map(r=>incidentText(r)+op(' 지급 불일치')),
    ...d.daily.filter(r=>r.supply>=Number(d.values.warnPoints)).map(r=>r.date+op(' 순발행 기준 도달'))];
  if(d.unsettled.late)warnings.push(op('추가 문제 관측 지연 ')+d.unsettled.late+op('건'));
  const metrics=[
    {Icon:Coins,label:op('오늘 순발행'),value:today?fmt(today.supply)+'P':'—',
      detail:today&&<>{op('발행')} {fmt(today.issued)}P · {op('소진')} {fmt(today.spent)}P</>},
    {Icon:Users,label:op('예측 참여자'),value:today?fmt(today.users)+op('명'):'—',
      detail:today&&<>{op('예측 수')} {fmt(today.picks)}{op('건')}</>},
    {Icon:ChartPie,label:op('데일리 완료율'),value:today?.participants?Math.round(today.completed/today.participants*100)+'%':'—',
      detail:today&&<>{op('5개 완료')} {fmt(today.completed)} / {fmt(today.participants)}</>},
    {Icon:Clock3,label:op('추가 문제 대기'),value:d.unsettled.waiting+op('건'),
      detail:<>{op('추가 문제 관측 지연 ')}{d.unsettled.late}{op('건')}</>},
  ];
  return <>
    <div className="ops-kpis ops-today">
      {metrics.map(({Icon,label,value,detail})=><section key={label}>
        <div><Icon/>{label}</div><strong>{value}</strong>{detail&&<small>{detail}</small>}
      </section>)}
    </div>
    <div className="ops-board">
      <section className="ops-review">
        <h2>{warnings.length?<TriangleAlert/>:<CircleCheck/>}{op("확인할 항목 ·")} {warnings.length}</h2>
        {warnings.length?<ul>{warnings.map((w,i)=><li key={i}>{w}</li>)}</ul>:<p>{op("현재 집계에서 경보 기준에 해당하는 항목이 없어요.")}</p>}
        {d.coachReady===false&&<p>{op("AI 제공자 연결이 필요해요. 연결 전에는 집계 기반 리포트만 제공돼요.")}</p>}
        <p>{op("오늘 AI 리포트 요청")} {d.ai.used} / {d.values.aiDailyCap}{op("건 · 생성")} {d.ai.generated}{op("건")}</p>
        {Number(d.values.aiDailyCap)>0&&<progress aria-label={op("오늘 AI 리포트 요청")} value={d.ai.used} max={Number(d.values.aiDailyCap)}/>}
      </section>
    <section className="ops-chart"><h2>{op("최근 7일 순발행")}</h2>
      <p>{op("하루 주의 기준")} {fmt(d.values.warnPoints)}{op("P · 오늘은 현재 시각까지 집계합니다.")}</p>
      {today?<NetTrend rows={d.daily} limit={Number(d.values.warnPoints)}/>:<p>{op("집계할 기록이 없어요.")}</p>}
    </section>
      <ReleaseStatus accountKey={accountKey}/>
    </div>
    <section><h2>{op("최근 7일 포인트와 참여")}</h2>
      <div className="ops-scroll" role="region" tabIndex={0} aria-label={op("7일 포인트와 참여 내역, 가로로 스크롤 가능")}><table><thead><tr>{[op('날짜'),op('참여자'),op('예측 수'),op('완료 / 데일리 참여'),op('입금 P'),op('출금 P'),op('잔액 증감 P'),op('플래시 잔액 증감 P'),op('순발행 P'),op('별도 미션 P')].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{d.daily.map(r=><tr key={r.date}><td>{currentLang()==='vi'?r.date.slice(8)+'/'+r.date.slice(5,7):r.date.slice(5)}</td><td>{fmt(r.users)}</td><td>{fmt(r.picks)}</td><td>{fmt(r.completed)} / {fmt(r.participants)}</td>
          {[r.issued,r.spent,r.net,r.flashNet,r.supply,r.missions].map((n,i)=><td key={i}>{fmt(n)}</td>)}</tr>)}</tbody></table></div>
      <p>{op("참여자는 데일리·추가 예측 기준입니다. 잔액 증감에는 플래시 참여 원금이 포함돼요. 순발행은 정산된 손익만 반영하고 미션 보너스는 따로 집계해요.")}</p>
    </section>
    <section><h2>{op("데일리 정산")}</h2><p>{op("오늘 정책 · 5문제 완료")} {d.policy.completionPoints}{op("P · 적중당")} {d.policy.hitPoints}P</p>
      {!d.ledgers.length&&<p>{op("집계할 기록이 없어요.")}</p>}
      {d.ledgers.map(r=><details key={r.round}><summary>{r.round.slice(6)} · {r.settled?op('정산 완료'):r.markets.length+op('/5 확정')} {op("· 적중")} {fmt(r.hitPoints)}P</summary>
        <p>{op("제출")} {fmt(r.submissions)}{op("건 · 완료 보너스")} {fmt(r.completionPoints)}{op("P · 적중 지급")} {fmt(r.rewardedHits)}{op("건")}</p>
        {r.expectedCompletions!=null&&<p>{op("완료 대상")} {fmt(r.expectedCompletions)}{op("명 · 금액 일치")} {fmt(r.matchedCompletions??0)}{op("명 · 지급")} {fmt(r.completionCount??0)}{op("건")}</p>}
        {r.legacy&&<p>{op("일괄 정산 라운드 · 당시 판정과 지급 원장으로 검산했어요. 문제별 영수증은 없어요.")}</p>}
        <p>{op("문제별 적중 대상 / 금액 일치 / 지급 건수")}</p>
        {r.markets.map(m=><div className="ops-pair" key={m.slot}><b>{op("문제")} {m.slot+1}</b><span>{m.eligibleHits} / {m.matchedHits} / {m.rewardedHits} · {fmt(m.hitPoints)}P</span></div>)}
      </details>)}</section>
  </>;
}
function NetTrend({rows,limit}:{rows:Snapshot['daily'];limit:number}){
  const max=Math.max(0,...rows.map(r=>r.supply));
  const min=Math.min(0,...rows.map(r=>r.supply));
  const span=max-min||1;
  const zero=-min/span*100;
  return <ol className="ops-trend">
    {[...rows].reverse().map(r=><li key={r.date} data-limit={r.supply>=limit}>
      <time dateTime={r.date}>{currentLang()==='vi'?r.date.slice(8)+'/'+r.date.slice(5,7):r.date.slice(5)}</time>
      <span className="ops-track" aria-hidden="true">
        <i style={{left:zero+'%'}}/>
        {r.supply!==0&&<span style={{left:Math.min(zero,(r.supply-min)/span*100)+'%',width:Math.abs(r.supply)/span*100+'%'}}/>}
      </span>
      <b>{r.supply>=limit?op('주의 · '):''}{fmt(r.supply)}P</b>
    </li>)}
  </ol>;
}

function Diffs({d,diff}:{d:Snapshot;diff:Diff[]}){
  return <>{diff.map(x=><div key={x.key} className="ops-pair"><span>{op(d.settings[x.key]?.label??x.key)}</span><b>{fmt(x.before)} → {fmt(x.after)}</b></div>)}</>;
}

function Editor({d,save,busy,notice,setDirty}:{d:Snapshot;setDirty:(dirty:boolean)=>void;save:(v:object)=>void;busy:boolean;notice:string}){
  const [values,set]=useState(d.values);
  const [note,why]=useState('');
  const [review,show]=useState(false);
  const readonly=d.access!=='owner';
  const specs=Object.entries(d.settings);
  const diff=specs.filter(([k])=>values[k]!==d.values[k]).map(([key])=>({key,before:d.values[key],after:values[key]}));
  const unsaved=diff.length>0||note.length>0;
  useEffect(()=>setDirty(unsaved),[unsaved,setDirty]);
  const invalid=values.minStake>values.maxStake||!!values.dailyStakeCapPerUser&&values.dailyStakeCapPerUser<values.maxStake
    ||values.extraFirst<values.extraNext||values.extraNext<values.extraTail;
  const preview=(patch:Record<string,Value>)=>{set({...d.values,...patch});show(false);why('')};
  return <form onSubmit={e=>{e.preventDefault();if(!invalid&&diff.length)show(true)}}>
    <p>{op("변경은 저장 후 신규 참여에 적용됩니다. 진행 중인 플래시와 확정된 보상 조건은 유지됩니다. 로그인 권한, 결제 키, 데일리 지급 정책은 여기서 변경할 수 없습니다.")}</p>
    <fieldset disabled={busy||readonly||review}>
      {[...new Set(specs.map(([,s])=>s.group))].map(group=><section key={group}><h2>{op(group)}</h2>
        {specs.filter(([,s])=>s.group===group).map(([key,s])=><label className="ops-pair" key={key}>
          <span>{op(s.label)}{s.min!=null&&<small>{fmt(s.min)} ~ {fmt(s.max!)} {op("· 단위")} {s.step}</small>}</span>
          {typeof s.value==='boolean'?<input type="checkbox" role="switch" checked={!!values[key]} onChange={e=>set({...values,[key]:e.target.checked})}/>
           :<input type="number" required min={s.min} max={s.max} step={s.step} value={Number.isNaN(values[key])?'':Number(values[key])} onChange={e=>set({...values,[key]:e.target.valueAsNumber})}/>}
        </label>)}</section>)}
      {!readonly&&<footer>
        <button type="button" onClick={()=>preview({})}>{op("수정 취소")}</button>
        {d.audit[0]&&<button type="button" onClick={()=>preview(Object.fromEntries(d.audit[0].diff.map(x=>[x.key,x.before])))}>{op("직전 버전 불러오기")}</button>}
        <button type="button" onClick={()=>preview(Object.fromEntries(specs.map(([key,s])=>[key,s.value])))}>{op("기본값 불러오기")}</button>
        {invalid&&<p role="alert">{op("최소·최대·일일 한도와 추가 예측 보상 내림차순을 확인해 주세요.")}</p>}
        <button type="submit" className="ops-main" disabled={invalid||!diff.length}>{op("변경")} {diff.length}{op("건 검토")}</button>
      </footer>}
    </fieldset>
    {review&&!readonly&&<section><h2>{op("적용할 설정 확인")}</h2><Diffs d={d} diff={diff}/>
      <label>{op("변경 사유")}<input autoFocus type="text" maxLength={140} value={note} placeholder={op("4자 이상, 개인정보 제외")} onChange={e=>why(e.target.value)}/></label>
      <p role="status">{notice}</p>
      <footer><button type="button" disabled={busy} onClick={()=>show(false)}>{op("다시 수정")}</button>
        <button type="button" className="ops-main" disabled={busy||note.trim().length<4} onClick={()=>save({
          revision:d.revision,note:note.trim(),changes:Object.fromEntries(diff.map(x=>[x.key,x.after]))})}>{op("변경 적용")}</button></footer>
    </section>}
  </form>;
}
