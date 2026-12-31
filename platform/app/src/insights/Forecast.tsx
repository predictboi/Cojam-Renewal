import {useQuery} from '@tanstack/react-query';
import {ExternalLink} from 'lucide-react';
import {account,post} from '../api/mock/extraClient';
import {archived,marketId,QA_ROUND,qaRoundId,qaSource} from '../api/mock/qaRound';
import {useWalletStore} from '../wallet/wallet';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import type {Lang} from '../api/types';
import './forecast.css';

type Quote={venue:'Polymarket'|'Kalshi';yes:number;at:number;url:string};
type Estimate={slot:number;ai?:Record<Lang,string>&{yes:number;at:number;source:string};
  quotes:Quote[];others?:{n:number;yes?:number}};
type Batch={roundId:string;rows:Estimate[]};
const time=(n:number)=>new Date(n+32400000).toISOString().slice(5,16).replace('T',' ')+' KST';

export function useForecast(picked:string) {
  const key=useWalletStore(()=>account());
  const enabled=QA_ROUND&&!archived&&key!=='pending'&&qaRoundId.startsWith('world-');
  const query=useQuery({queryKey:['forecast',key,qaRoundId,picked],enabled,staleTime:60000,refetchInterval:120000,retry:1,
    queryFn:({signal})=>post<Batch>(key,{action:'forecast'},signal)});
  return (id:string)=>enabled&&qaSource(id)?{
    estimate:query.data?.roundId===qaRoundId?query.data.rows?.find(x=>marketId(x.slot)===id):undefined,
    pending:query.isLoading,
  }:undefined;
}
type Data=NonNullable<ReturnType<ReturnType<typeof useForecast>>>;
export function Forecast({data,id,picked}:{data:Data;id:string;picked:boolean}){
  const {lang}=useLang(),tr=inlineText(lang);
  const {ai,others,quotes=[]}=data.estimate||{};
  const source=qaSource(id);
  const sample=source?.votes;
  const choice=ai&&(ai.yes>50?tr('예','Yes','はい','Có'):ai.yes<50?tr('아니요','No','いいえ','Không'):tr('반반','Even','五分五分','Ngang nhau'));
  const row=(name:string,value:number,quote?:Quote)=><div className="fc-row" key={name}>
    {quote?<a href={quote.url} target="_blank" rel="noopener noreferrer">{name} <ExternalLink size={12} aria-hidden/></a>:<span>{name}</span>}
    <i aria-hidden><i style={{width:value+'%'}}/></i><b>{value}%</b>
  </div>;
  const live=quotes.filter(q=>Date.now()-q.at<1800000);
  return <div className="fc">
    {ai?<><div className="fc-pick"><b>{tr('AI 예상','AI forecast','AI予想','AI dự đoán')}</b>
      <strong>{choice} {Math.max(ai.yes,100-ai.yes)}%</strong></div>
      <p>{ai[lang]||ai.en}</p>
      <small>{ai.source==='market'?tr('외부 시장 가격 기준','Market-based estimate','市場価格を参考に算出','Dựa trên giá thị trường'):ai.source} · {time(ai.at)}</small>
    </>:<p role="status">{data.pending?tr('분석을 불러오고 있어요.','Loading analysis…','分析を読み込み中です。','Đang tải phân tích…'):
      tr('아직 이 문제의 AI 예상은 없어요.','No AI estimate yet.','AI予想はまだありません。','Chưa có dự đoán từ AI.')}</p>}
    <div className="fc-compare">
      <b>{tr('‘예’ 기준으로 비교해요','Comparing Yes','「はい」で比較','So sánh tỷ lệ “Có”')}</b>
      {ai&&row(tr('AI 확률','AI probability','AI確率','Xác suất AI'),ai.yes)}
      {others?.yes!=null?row(tr('다른 참여자','Other players','他の参加者','Người khác')+' ('+others.n+')',others.yes):
        <small>{!picked?tr('답을 고르면 다른 참여자의 선택을 볼 수 있어요.','Pick first to see how others voted.','回答後に他の参加者の選択を確認できます。','Chọn đáp án để xem lựa chọn của người khác.'):
        tr('다른 참여자 30명부터 선택률을 공개해요.','Vote share appears after 30 other players pick.','他の30人が回答すると割合を表示します。','Tỷ lệ sẽ hiện khi có 30 người khác trả lời.')}</small>}
      {picked&&others?.yes==null&&sample&&sample[0]+sample[1]===30&&row(tr('테스트 지갑 30개','30 test wallets','テスト用30件','30 ví thử nghiệm'),Math.round(sample[1]*100/30))}
      {live.map(q=>row(q.venue,q.yes,q))}
      {!data.pending&&<small>{live.length?tr('외부 시장은 매수·매도 호가의 중간값이에요.','Market prices are bid–ask midpoints.','市場価格は売買気配値の中間値です。','Giá thị trường là trung điểm giữa giá mua và bán.')+' '+time(live[0].at):
        tr('같은 조건으로 비교할 외부 시세가 없어요.','No matching market quote available.','同じ条件の市場価格はありません。','Không có giá thị trường cùng điều kiện.')}</small>}
    </div>
  </div>;
}
