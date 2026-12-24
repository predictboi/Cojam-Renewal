import {creditLabel} from './creditLabel';
import {useQuery} from '@tanstack/react-query';
import {account,post,type Balance} from '../api/mock/extraClient';
import {useWalletStore} from '../wallet/wallet';
import {inlineText} from '../i18n/inline';
import {useLang} from '../i18n';
import {F} from '../lib/fmt';

export function PointJournal(){
  const key=useWalletStore(()=>account());
  const {lang}=useLang(),tr=inlineText(lang);
  const {data,isError,refetch}=useQuery({queryKey:['extraBalance',key],enabled:key!=='pending',
    queryFn:({signal})=>post<Balance>(key,{action:'balance'},signal),refetchOnMount:'always'});
  return <details className="ex-journal">
    <summary>{tr('예측 포인트 내역','Prediction points','予想ポイント履歴','Lịch sử điểm dự đoán')}</summary>
    {isError?<button className="ex-retry" onClick={()=>void refetch()}>{tr('다시 시도','Try again','再試行','Thử lại')}</button>:
      data?.entries.length?<ul>{data.entries.map(e=><li key={e.id}>
        <div className="ex-line"><b>{creditLabel(e.id,lang)}</b><strong>{e.amount>0?'+':''}{F.int(e.amount)}P</strong></div>
        <time dateTime={new Date(e.at).toISOString()}>{F.date(e.at,true)}</time>
      </li>)}</ul>:<p>{tr('아직 내역이 없어요.','No entries yet.','まだ履歴はありません。','Chưa có giao dịch.')}</p>}
  </details>;
}
