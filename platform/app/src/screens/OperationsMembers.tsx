import {PageSkeleton} from '../ui/PageSkeleton';
import { currentLang } from '../i18n';
import { op } from './opsCopy';
import {useState} from 'react';
import {useMutation,useQuery} from '@tanstack/react-query';
import {post} from '../api/mock/extraClient';
import './members.css';

const stamp=(time:number)=>new Date(time).toLocaleString(currentLang(),{timeZone:'Asia/Seoul',hour12:false});
const kinds={restrict:'참여 제한',lift:'제한 해제',submit:'이의 신청',accept:'이의 수용',deny:'이의 기각'};
type Kind=keyof typeof kinds;
type Member={
  ref:string;registered:number;revision:number;now:number;points:number;active:boolean;ends?:number;
  manageable:boolean;kind?:Kind;reason?:string;next:number[]|null;
  entries:{kind:string;amount:number;at:number}[];
  history:{kind:Kind;at:number;ends:number;revision:number;actor:string;note:string|null}[];
};
type Appeals={items:{ref:string;at:number;ends:number}[];more:boolean};
type Props={accountKey:string;access:'owner'|'viewer'};
type Body=Record<string,unknown>;
const failures:Record<string,string>={
  '403':'권한이 없습니다. 로그인 상태와 운영 권한을 확인하세요.',
  '404':'해당 회원을 찾지 못했어요. 코드를 다시 확인하세요.',
  '409':'상태가 바뀌었어요. 회원을 다시 조회한 뒤 검토해 주세요.',
  '422':'사유는 4~240자로 작성하고 개인정보, 링크, 긴 숫자나 코드는 제외해 주세요.'
};

export default function OperationsMembers(props:Props){
  return <Members key={props.accountKey+props.access} {...props}/>;
}
function Members({accountKey,access}:Props){
  const [input,setInput]=useState('');
  const [member,setMember]=useState<Member>();
  const [notice,say]=useState('');
  const queue=useQuery({queryKey:['opsAppeals',accountKey],retry:false,gcTime:0,
    queryFn:({signal})=>post<Appeals>(accountKey,{action:'opsAppeals'},signal)});
  const request=useMutation({
    retry:false,gcTime:0,
    mutationFn:(body:Body)=>post<Member>(accountKey,body),
    onSuccess:(result,body)=>{
      const changed=body.action!=='opsMember';
      const append=body.before&&member?.ref===result.ref&&member.revision===result.revision;
      setMember(append?{...result,entries:[...member!.entries,...result.entries]}:result);
      if(changed)void queue.refetch();
      say(changed?op('처리 결과를 저장했습니다.'):body.before&&!append?op('상태가 바뀌어 최신 내역을 표시합니다.'):'');
    },
    onError:(error)=>{
      if(error.message!=='422')setMember(undefined);
      say('');
    }
  });
  const busy=request.isPending;
  const lookup=(ref:string)=>{
    setInput(ref);
    setMember(undefined);
    say('');
    request.mutate({action:'opsMember',ref});
  };
  const failure=request.error&&(op(failures[request.error.message]??'요청 결과를 확인하지 못했어요. 다시 조회해 주세요.'));
  return <div className="ops-members">
    <section><h2>{op("회원 조회")}</h2>
      <form onSubmit={e=>{e.preventDefault();lookup(input)}}>
        <label>{op("회원 코드")}
          <input type="text" autoComplete="off" spellCheck={false} value={input} required pattern="P[A-F0-9]{7}"
            placeholder={op("P로 시작하는 8자리 코드")} onChange={e=>{setInput(e.target.value.trim().toUpperCase());setMember(undefined);say('');request.reset()}} disabled={busy}/>
        </label>
        <p>{op("프로필의 회원 코드로 조회하세요. 지갑 주소나 이메일은 받지 않습니다. 모든 시각은 한국 시간입니다.")}</p>
        <button disabled={busy||!/^P[A-F0-9]{7}$/.test(input)} className="ops-main">{op("조회")}</button>
      </form>
      <div role="status">{busy?op('확인 중…'):notice}</div>
      {failure&&!member&&<p role="alert">{failure}</p>}
    </section>
    {member&&<>
      <section>
        <h2>{member.ref} · {member.points.toLocaleString(currentLang())}P</h2>
        <p>{op("가입")} {stamp(member.registered)} {op("· 버전")} {member.revision}</p>
        {member.active?<p className="ops-danger">{op("새 예측 제한 중 ·")} {stamp(member.ends!)}{op("까지")}</p>:<p>{op("회원별 참여 제한 없음")}</p>}
        {member.kind==='submit'&&<p>{op("이의 신청 검토 대기")}</p>}
        {member.reason&&<p>{op("최근 제한 사유 ·")} {member.reason}</p>}
        {member.kind==='submit'&&member.history[0].note&&<p>{op("이의 신청 내용 ·")} {member.history[0].note}</p>}
        {member.manageable&&access==='owner'?
          <Review key={member.ref+member.revision} member={member} busy={busy} save={request.mutate} failure={failure}/>:
          <p>{op("조회만 가능합니다.")}</p>}
      </section>
      <section><h2>{op("포인트 내역")}</h2>
        <p>{op("포인트 원장의 지급과 차감만 표시합니다. 별도 미션 보너스는 제외합니다.")}</p>
        {!member.entries.length?<p>{op("거래 내역이 없습니다.")}</p>:
          member.entries.map((e,i)=><div key={i} className="ops-pair">
            <span>{op(e.kind)}<small>{stamp(e.at)}</small></span>
            <b>{e.amount>0?'+':''}{e.amount.toLocaleString(currentLang())}P</b>
          </div>)}
        {member.next&&<button disabled={busy} onClick={()=>request.mutate({action:'opsMember',ref:member.ref,before:member.next})}>{op("이전 내역 더 보기")}</button>}
      </section>
      <section><h2>{op("제한 및 이의 신청 이력 · 최근 20건")}</h2>
        {!member.history.length&&<p>{op("처리 이력이 없습니다.")}</p>}
        {member.history.map(item=><article key={item.revision}>
          <b>{op(kinds[item.kind])} · {stamp(item.at)}</b>
          <p>{item.note??op('신청 내용은 관리자만 볼 수 있어요.')}</p>
          {item.kind==='restrict'&&<p>{op("종료 예정 ·")} {stamp(item.ends)}</p>}
          <small>{op("버전")} {item.revision} · {item.kind==='submit'?op('회원'):op('담당자 ')+item.actor}</small>
        </article>)}
      </section>
    </>}
    <section>
      <footer><h2>{op("검토 대기 중인 이의 신청")}</h2><button disabled={busy||queue.isFetching} onClick={()=>void queue.refetch()}>{op("목록 새로고침")}</button></footer>
      {queue.isError?<p role="alert">{op("신청 목록을 불러오지 못했습니다.")}</p>:!queue.data?<PageSkeleton kind="rows" label={op("확인 중…")}/>:
        <>{!queue.data.items.length&&<p>{op("검토할 신청이 없습니다.")}</p>}
          {queue.data.more&&<p>{op("접수 순으로 50건씩 표시합니다.")}</p>}
          {queue.data.items.map(row=><div key={row.ref} className="ops-pair">
            <span>{op("접수")} {stamp(row.at)}<small>{op("제한 기한")} {stamp(row.ends)}</small></span>
            <button disabled={busy} onClick={()=>{lookup(row.ref);document.querySelector('.ops-members')?.scrollIntoView()}}>{row.ref} {op("조회")}</button>
          </div>)}
        </>}
    </section>
  </div>;
}

function Review({member,busy,save,failure}:{member:Member;busy:boolean;save:(body:Body)=>void;failure:string|null}){
  const [note,setNote]=useState('');
  const [hours,setHours]=useState(24);
  const [decision,setDecision]=useState('accept');
  const [confirm,setConfirm]=useState(false);
  const {ref,revision,kind,active}=member;
  const pending=kind==='submit';
  const label=pending?(decision==='accept'?op('이의 수용'):op('이의 기각')):active?op('제한 해제'):hours+op('시간 참여 제한');
  const apply=()=>save({ref,revision,note:note.trim(),...(pending?
    {action:'opsReview',appealId:revision,decision}:{action:'opsRestrict',hours:active?0:hours})});
  return <form onSubmit={e=>{e.preventDefault();if(!confirm)setConfirm(true)}}>
    <p>{op("제한은 새 데일리·추가 예측과 플래시 참여에만 적용됩니다. 기존 참여, 정산, 보상 수령은 유지됩니다.")}</p>
    <fieldset disabled={busy||confirm}>
      {pending?<label>{op("검토 결과")}
        <select value={decision} onChange={e=>setDecision(e.target.value)}>
          <option value="accept">{op("수용")}{active?op(' · 즉시 제한 해제'):''}</option>
          <option value="deny">{op("기각")}{active?op(' · 기존 기한 유지'):op(' · 제한 재적용 없음')}</option>
        </select></label>:!active?<label>{op("제한 기간")}
        <select value={hours} onChange={e=>setHours(Number(e.target.value))}>
          {[1,24,72,168].map(n=><option key={n} value={n}>{n}{op("시간")}</option>)}
        </select></label>:null}
      <label>{pending?op('검토 결과 안내'):active?op('해제 사유'):op('제한 사유')} {op("· 회원에게 표시됩니다")}
        <input type="text" minLength={4} maxLength={240} required value={note} onChange={e=>setNote(e.target.value)}
          placeholder={op("4~240자, 개인정보 및 링크 제외")}/></label>
      {!confirm&&<button className="ops-main" type="submit" disabled={note.trim().length<4}>{currentLang()==='en'?'Review · '+label:<>{label} {op("검토")}</>}</button>}
    </fieldset>
    {confirm&&<><p className="ops-danger">{ref} {op("회원에게 적용할 내용을 확인하세요. 처리 이력이 남습니다.")}</p>
      <p>{label} · {note}</p>
      <footer>
        <button type="button" disabled={busy} onClick={()=>setConfirm(false)}>{op("다시 수정")}</button>
        <button type="button" disabled={busy} className="ops-main" onClick={apply}>{currentLang()==='en'?'Confirm · '+label:<>{label} {op("확정")}</>}</button>
      </footer></>}
    {failure&&<p role="alert">{failure}</p>}
  </form>;
}
