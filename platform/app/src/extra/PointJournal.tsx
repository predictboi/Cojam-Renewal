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
  const label=(id:string)=>id.startsWith('ref/')&&id.includes('/five/')?tr('친구 예측 5개','5 picks by a friend','友達の予想5問','Bạn bè trả lời 5 câu'):
    id.startsWith('ref/pick/')?tr('친구 예측 참여','Friend’s pick','友達の予想','Bạn bè dự đoán'):
    id.startsWith('ref/')?(id.includes('/hit/')?tr('친구 데일리 적중','Friend’s correct pick','友達の的中','Bạn bè dự đoán đúng'):tr('친구 데일리 완료','Friend’s daily completion','友達のデイリー完了','Bạn bè hoàn thành 5 câu')):
    id.startsWith('welcome/')?tr('초대 환영 보너스','Welcome bonus','招待特典','Thưởng chào mừng'):
    id.startsWith('complete/')?tr('오늘의 예측 완료','Daily completion','デイリー予想完了','Hoàn thành dự đoán ngày'):
    id.startsWith('hit/')?(id.startsWith('hit/world-')?id.slice(15,20).replace('-','/')+' · ':'')+tr('데일리 적중','Correct daily pick','デイリー予想的中','Đúng dự đoán ngày')+' · '+(Number(id.split('#')[1])+1):
    id.startsWith('flash/stake/')?tr('라이브 마켓 참여','Live Market entry','ライブ参加','Tham gia trực tiếp'):
    id.startsWith('flash/payout/')?tr('라이브 마켓 적중','Live Market payout','ライブ的中','Thưởng trực tiếp'):
    id.startsWith('flash/refund/')?tr('라이브 마켓 환급','Live Market refund','ライブ返却','Hoàn điểm trực tiếp'):
    id.startsWith('convert/')?tr('테스트 CT 전환','Test CT conversion','テストCTに交換','Đổi CT thử nghiệm'):
    tr('추가 예측 적중','Correct extra pick','追加予想的中','Đúng dự đoán thêm');
  return <details className="ex-journal">
    <summary>{tr('예측 포인트 내역','Prediction points','予想ポイント履歴','Lịch sử điểm dự đoán')}</summary>
    {isError?<button className="ex-retry" onClick={()=>void refetch()}>{tr('다시 시도','Try again','再試行','Thử lại')}</button>:
      data?.entries.length?<ul>{data.entries.map(e=><li key={e.id}>
        <div className="ex-line"><b>{label(e.id)}</b><strong>{e.amount>0?'+':''}{F.int(e.amount)}P</strong></div>
        <time dateTime={new Date(e.at).toISOString()}>{F.date(e.at,true)}</time>
      </li>)}</ul>:<p>{tr('아직 내역이 없어요.','No entries yet.','まだ履歴はありません。','Chưa có giao dịch.')}</p>}
  </details>;
}
