import {useEffect,useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {account,post} from '../api/mock/extraClient';
import {useWalletStore} from '../wallet/wallet';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import './members.css';

type Support={
  ref:string;revision:number;now:number;active:boolean;ends?:number;reason?:string;
  kind?:'restrict'|'lift'|'submit'|'accept'|'deny';response?:string;
};

export default function MemberSupport(){
  const key=useWalletStore(()=>account());
  return key==='pending'||key==='demo'?null:<SupportCard key={key} accountKey={key}/>;
}
function SupportCard({accountKey}:{accountKey:string}){
  const {lang}=useLang();
  const l=inlineText(lang);
  const client=useQueryClient();
  const queryKey=['mySupport',accountKey];
  const [note,setNote]=useState('');
  const [copied,setCopied]=useState(false);
  const query=useQuery({queryKey,gcTime:0,retry:false,
    queryFn:({signal})=>post<Support>(accountKey,{action:'mySupport'},signal),
    refetchInterval:q=>q.state.data?.kind==='submit'?60000:false});
  const data=query.data;
  const refresh=query.refetch;
  useEffect(()=>{
    if(!data?.active||!data.ends)return;
    const timer=setTimeout(()=>void refresh(),Math.max(1000,data.ends-data.now+200));
    return ()=>clearTimeout(timer);
  },[data,refresh]);
  const submit=useMutation({
    retry:false,gcTime:0,
    mutationFn:(revision:number)=>post<Support>(accountKey,{action:'submitAppeal',revision,note:note.trim()}),
    onSuccess:async result=>{
      if(accountKey!==account())return;
      await client.cancelQueries({queryKey});
      client.setQueryData(queryKey,result);
      setNote('');
    },
    onError:error=>{if(error.message!=='422')void refresh()}
  });
  const invalid=l('4~240자로 작성해 주세요. 개인정보나 링크는 넣지 마세요.',
    'Use 4–240 characters. Leave out personal details and links.',
    '4〜240文字で入力してください。個人情報やリンクは含めないでください。',
    'Viết từ 4 đến 240 ký tự. Đừng gửi thông tin cá nhân hay đường dẫn.');
  if(!data&&!query.isError)return null;
  const date=data?.ends?new Date(data.ends).toLocaleString(lang,{dateStyle:'medium',timeStyle:'short'}):'';
  return <section className="sec member-support">
    <h2>{l('회원 코드','Member code','会員コード','Mã thành viên')}</h2>
    {query.isError?<><p role="alert">{l('회원 정보를 불러오지 못했어요.','We couldn’t load your account details.','会員情報を読み込めませんでした。','Không tải được thông tin tài khoản.')}</p>
      <button className="btn btn-block" disabled={query.isFetching} onClick={()=>void refresh()}>{l('다시 시도','Try again','再試行','Thử lại')}</button></>:
      data&&<>
        <div className="member-code"><b translate="no">{data.ref}</b>
          <button type="button" className="btn" onClick={async()=>{
            try{await navigator.clipboard.writeText(data.ref);setCopied(true)}
            catch{setCopied(false)}
          }}>{copied?l('복사했어요','Copied','コピーしました','Đã sao chép'):l('복사','Copy','コピー','Sao chép')}</button></div>
        <p className="small">{l('문의할 때 이 코드를 알려 주세요.','Share this code when you contact support.','お問い合わせの際はこのコードをお伝えください。','Khi cần hỗ trợ, hãy gửi mã này cho chúng tôi.')}</p>
        <div role="status">
          {data.active&&<><b>{l(date+'까지 새 예측에 참여할 수 없어요.','You can make new predictions again on '+date+'.',date+'まで新しい予想はできません。','Bạn có thể dự đoán trở lại từ '+date+'.')}</b>
            <p>{l('이미 참여한 예측은 정상적으로 정산되고 보상도 받을 수 있어요.',
              'Your existing predictions will still settle, and you can claim your rewards.',
              '参加済みの予想は通常どおり精算され、報酬も受け取れます。',
              'Các dự đoán trước đó vẫn được tính kết quả và bạn vẫn có thể nhận thưởng.')}</p>
            <p>{l('제한 사유','Reason','制限の理由','Lý do hạn chế')} · {data.reason}</p></>}
          {data.kind==='submit'&&<b>{l('이의 신청을 검토 중이에요.','Your appeal is under review.','異議申し立てを審査中です。','Chúng tôi đang xem xét khiếu nại của bạn.')}</b>}
          {data.kind==='accept'&&<b>{l('이의 신청이 받아들여졌어요.','Your appeal was approved.','異議申し立てが認められました。','Khiếu nại của bạn đã được chấp nhận.')}</b>}
          {data.kind==='deny'&&<b>{l('이의 신청이 받아들여지지 않았어요.','Your appeal was declined.','異議申し立ては認められませんでした。','Khiếu nại của bạn không được chấp nhận.')}</b>}
          {data.kind==='lift'&&<b>{l('참여 제한이 해제됐어요.','Your restriction has been lifted.','参加制限が解除されました。','Tài khoản của bạn đã được gỡ hạn chế.')}</b>}
          {!data.active&&!!data.ends&&<p>{l('참여 제한 기간이 끝났어요.','Your restriction has expired.','参加制限の期間が終了しました。','Thời hạn hạn chế đã kết thúc.')}</p>}
          {data.response&&<p>{data.response}</p>}
        </div>
        {data.active&&data.kind==='restrict'&&<form onSubmit={e=>{e.preventDefault();if(!submit.isPending)submit.mutate(data.revision)}}>
          <label>{l('이의 신청 사유','Why should we reconsider?','異議申し立ての理由','Lý do khiếu nại')}
            <textarea required rows={3} minLength={4} maxLength={240} disabled={submit.isPending}
              value={note} onChange={e=>{setNote(e.target.value);submit.reset()}}/></label>
          <p className="small">{invalid}</p>
          <button className="btn btn-primary btn-block" disabled={note.trim().length<4||submit.isPending||query.isFetching}>
            {l('이의 신청하기','Submit appeal','異議を申し立てる','Gửi khiếu nại')}</button>
          {submit.isError&&<p role="alert">{submit.error.message==='422'?l('개인정보와 긴 숫자, 링크를 빼고 다시 작성해 주세요.','Remove personal details, long numbers and links, then try again.','個人情報や長い数字、リンクを削除して再度お試しください。','Hãy bỏ thông tin cá nhân, dãy số dài và đường dẫn rồi thử lại.'):
            l('접수 여부를 확인할 수 없어요. 잠시 후 다시 확인해 주세요.','We couldn’t confirm your submission. Check again in a moment.','受付状況を確認できません。しばらくしてからご確認ください。','Chưa thể xác nhận khiếu nại. Vui lòng kiểm tra lại sau.')}</p>}
        </form>}
      </>}
  </section>;
}
