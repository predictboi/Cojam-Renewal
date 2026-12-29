import { op, incidentText } from './opsCopy';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {post} from '../api/mock/extraClient';

type Incident={id:number;title:string;level:'critical'|'warning';opened:number;seen:number;closed:number|null;ack:number|null;actor:string|null};
type Alerts={now:number;checked:number|null;open:Incident[];recent:Incident[]};
const stamp=(t:number)=>new Date(t+32400000).toISOString().slice(5,16).replace('T',' ');
export function useAlerts(key:string,enabled:boolean){
  return useQuery({queryKey:['opsAlerts',key],enabled,refetchInterval:30000,retry:false,gcTime:0,
    queryFn:({signal})=>post<Alerts>(key,{action:'opsAlerts'},signal)});
}
export default function OperationsAlerts({accountKey,owner,data}:{accountKey:string;owner:boolean;data:Alerts}){
  const client=useQueryClient();
  const queryKey=['opsAlerts',accountKey];
  const ack=useMutation({
    mutationFn:(id:number)=>post<Alerts>(accountKey,{action:'opsAck',id}),
    onMutate:()=>client.cancelQueries({queryKey}),
    onSuccess:d=>client.setQueryData(queryKey,d),
    onError:()=>void client.invalidateQueries({queryKey}),
  });
  const row=(r:Incident)=><article className="ops-incident" key={r.id} data-level={r.closed?'closed':r.level}>
    <div><span>{r.closed?op('해소'):r.level==='critical'?op('긴급'):op('주의')}</span><b>{incidentText(r.title)}</b></div>
    <p>{op("발생")} {stamp(r.opened)} · {r.closed?op('해소 ')+stamp(r.closed):op('최근 감지 ')+stamp(r.seen)}</p>
    {r.ack?<p>{op("담당자")} {r.actor} · {stamp(r.ack)} {op("확인")}</p>:!r.closed&&owner&&
      <button disabled={ack.isPending} onClick={()=>ack.mutate(r.id)}>{op("확인 표시")}</button>}
  </article>;
  const stale=!data.checked||data.now-data.checked>75000;
  return <>
    <section>
      <h2>{op("진행 중인 알림 ·")} {data.open.length}{op("건")}</h2>
      <p>{op("30초마다 점검 · 한국 시간")}<br/>{data.checked?op('마지막 점검 ')+stamp(data.checked):''}</p>
      {stale&&<p role="alert">{op("서버 점검 결과가 늦어지고 있어요. 최근 기록을 확인하세요.")}</p>}
      {owner&&!!data.open.length&&<p>{op("확인 표시를 해도 문제가 해소될 때까지 여기에 남아요.")}</p>}
      {ack.isError&&<p role="alert">{ack.error.message==='409'?op('이미 확인했거나 해소된 알림이에요.'):op('표시를 저장하지 못했어요. 새로고침 후 상태를 확인하세요.')}</p>}
      {data.open.map(row)}
      {!data.open.length&&!stale&&<p>{op("최근 점검에서 이상이 감지되지 않았어요.")}</p>}
    </section>
    <section><h2>{op("최근 해소 내역")}</h2><p>{op("최근 90일 중 최대 30건 · 점검 공백에는 재시작 시간도 포함돼요.")}</p>
      {data.recent.length?data.recent.map(row):<p>{op("아직 해소된 알림이 없어요.")}</p>}
    </section>
  </>;
}
