import {Link} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {useToday} from '../api';
import {post,account} from '../api/mock/extraClient';
import {useWalletStore} from '../wallet/wallet';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {Shell,Icon} from '../ui/kit';
import {PageSkeleton} from '../ui/PageSkeleton';
import {ExtraProvider} from './useExtra';
import {Extra} from './Extra';
import '../insights/trends.css';
import './activity.css';

export function ActivityPoints({compact=false,amount}:{compact?:boolean;amount?:number|null}){
  const {lang}=useLang(),tr=inlineText(lang);
  const key=useWalletStore(()=>account());
  const query=useQuery({queryKey:['activity',key],enabled:amount===undefined&&key!=='pending',
    queryFn:({signal})=>post<{points:number}>(key,{action:'balance'},signal),staleTime:0,refetchInterval:15000});
  const points=amount===undefined?query.data?.points:amount;
  const label=tr('참여 포인트','Play points','参加ポイント','Điểm tham gia');
  return <section className={'play-points'+(compact?' is-compact':'')} aria-label={label}>
    <div><span>{label}</span><b>{points==null?'—':points.toLocaleString(lang)+'P'}</b></div>
    {query.isError&&amount===undefined&&<button onClick={()=>void query.refetch()}>{tr('다시 확인','Retry','再試行','Thử lại')}</button>}
    {!compact&&<><small>{tr('미션과 추가 예측으로 모아 플래시에 사용해요. CT로 전환할 수 없어요.',
      'Use mission and extra pick rewards in Flash. These points can’t be converted to CT.',
      'ミッションや追加予想で獲得してフラッシュで使えます。CTには交換できません。',
      'Dùng điểm từ nhiệm vụ và dự đoán thêm để chơi Flash. Không thể đổi sang CT.')}</small>
      <nav><Link to="/extra">{tr('추가 예측','Extra picks','追加予想','Dự đoán thêm')}</Link><Link to="/live">{tr('플래시','Flash','フラッシュ','Flash')}</Link></nav></>}
  </section>;
}

export function ActivityExtra(){
  const {lang}=useLang(),tr=inlineText(lang),day=useToday();
  const label=tr('추가 예측','Extra picks','追加予想','Dự đoán thêm');
  return <Shell tab="home" cls="trend-home" docTitle={label}>
    <ActivityPoints compact/>
    {!day.data?day.isError?<button className="btn" onClick={()=>void day.refetch()}>{tr('다시 확인','Retry','再試行','Thử lại')}</button>:<PageSkeleton kind="rows"/>:
      <>{!day.data.completed&&<Link className="activity-link" to="/">{tr('오늘의 예측 5문제를 먼저 풀어 주세요','Complete the daily five first','まず今日の5問に答えてください','Hãy trả lời 5 câu hôm nay trước')}<Icon name="chev"/></Link>}
      <ExtraProvider day={day.data}><Extra/></ExtraProvider></>}
  </Shell>;
}
