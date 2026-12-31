import {useSyncExternalStore} from 'react';
import {subscribeAvailability,isReconnecting,recovered} from '../api/mock/availability';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import type {Localized,Market,QText,Today} from '../api/types';
import {useWalletStore} from '../wallet/wallet';
import {account,applyBalance,post,journal,type Balance} from '../api/mock/extraClient';
import {qaRoundId,archived} from '../api/mock/qaRound';
import {useLang} from '../i18n';
import {inlineText} from '../i18n/inline';
import {toast} from '../state/ui';
import {getHomeView} from '../state/homeView';
import {artwork,illustrationFrame} from '../ui/editorial';

type Comment={n:number;body:string;at:number;mine:boolean;author:string;choice:number;likes:number;liked:boolean};
export type Detail={id:string;count:number;yes:number;series:[number,number][];comments?:Comment[];
  opinion:(Localized<string>&{side:'yes'|'no'|'even';yes?:number})|null};
export type Item=Detail&{text:Localized<QText>;category:Market['category'];symbol:string;source:string;key?:string;coin?:string;c?:string;variant?:number;
  opened:number;picked:number;closes:number;due:number;choice:number|null;reward:number;answer:null|number;amount:number;value?:number;winner?:string;goals?:number;homeScore?:number;awayScore?:number};
type Feed={extraPolicy?:{limit:number;tiers:number[];enabled:boolean};points:number;now:number;next:number;enabled:boolean;daily:Detail[];items:Item[];
  stats:{today:number;total:number;decided:number;hits:number;earned:number;nextReward:number}};


// ExtraSync owns polling. Passive readers share the same account-scoped snapshot.
export function useQAInfo(){
  const key=useWalletStore(()=>account());
  return useQuery<Balance>({queryKey:['extraBalance',key],enabled:false,
    queryFn:({signal})=>post<Balance>(key,{action:'balance'},signal)}).data;
}
export function ExtraSync(){
  const auth=useWalletStore(s=>s.authenticated);
  const key=useWalletStore(()=>account());
  const client=useQueryClient();
  const tr=inlineText(useLang().lang);
  const down=useSyncExternalStore(subscribeAvailability,isReconnecting);
  useEffect(()=>{
    if(!down)return;
    const controller=new AbortController();
    let timer:number,attempt=0;
    async function check(){
      try{
        const response=await fetch('/healthz',{cache:'no-store',credentials:'omit',redirect:'error',
          signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4000)])});
        if(response.ok&&await response.text()==='COJAM daily staging'&&!controller.signal.aborted){
          recovered();
          for(const name of ['extraBalance','opsAlerts','today','results'])
            void client.invalidateQueries({queryKey:[name]});
          return;
        }
      }catch{/* Continue with one bounded health check, never resubmit a mutation. */}
      if(!controller.signal.aborted)timer=window.setTimeout(check,Math.min(12000,2000*2**attempt++)+Math.random()*800);
    }
    timer=window.setTimeout(check,2000);
    return ()=>{clearTimeout(timer);controller.abort()};
  },[client,down]);
  const last=useRef<{key:string;at:number}>();
  const {data}=useQuery({queryKey:['extraBalance',key],enabled:auth&&key!=='pending',
    queryFn:({signal})=>post<Balance>(key,{action:'balance'},signal),refetchInterval:30000,retry:1});
  useEffect(()=>{
    if(!data)return;
    if(applyBalance(key,data))for(const n of ['me','wallet','extraHistory','today','results'])void client.invalidateQueries({queryKey:[n]});
    if(data.enabled&&data.newest&&last.current?.key===key&&last.current.at<data.newest)
      toast(tr('새로 풀 수 있는 추가 예측이 있어요','A new extra prediction is open','新しい追加問題が届きました','Đã có câu dự đoán bổ sung mới'),{key:'extra-open'});
    last.current={key,at:data.newest??0};
  },[data,key,client]);
  return down?<div className="qa-reconnect" role="status">{tr(
    '서버에 다시 연결하고 있어요. 최신 정보가 아직 반영되지 않았을 수 있어요.',
    'Reconnecting. Some information may be out of date.',
    'サーバーに再接続しています。表示内容が最新でない場合があります。',
    'Đang kết nối lại với máy chủ. Dữ liệu có thể chưa cập nhật.'
  )}</div>:null;
}

const feedKey=(key:string)=>['extra',qaRoundId,key];

// A read only, after confirmation. The feed reuses this request even if it
// hasn't resolved by the end of the reward animation.
export function useWarmExtra(confirmed:boolean){
  const key=useWalletStore(()=>account());
  const client=useQueryClient();
  useEffect(()=>{
    if(!confirmed || archived || !qaRoundId || key==='pending')return;
    void client.prefetchQuery({
      queryKey:feedKey(key),retry:false,
      queryFn:async({signal})=>{
        const feed=await post<Feed>(key,{action:'feed',thread:''},signal);
        if(getHomeView()==='card' && feed.stats.nextReward){
          const first=feed.items.find(q=>!q.choice && q.closes>feed.now);
          const frame=first && illustrationFrame(artwork(first.category,first));
          if(frame) new Image().src=frame.src;
        }
        return feed;
      },
    });
  },[confirmed,key,client]);
}

function useFeed(day:Today){
  const key=useWalletStore(()=>account());
  const tr=inlineText(useLang().lang);
  const client=useQueryClient();
  const [thread,open]=useState('');
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const queryKey=feedKey(key);
  const q=useQuery({queryKey,enabled:!archived&&key!=='pending',retry:1,refetchInterval:15000,
    queryFn:({signal})=>post<Feed>(key,key==='demo'?{action:'join',answers:day.markets.map(m=>m.choice.chain),thread}:{action:'feed',thread},signal)});
  const linked=useRef(false);
  useEffect(()=>{
    if(linked.current||!q.data)return;
    const target=new URLSearchParams(location.search).get('mission');
    if(target!=='insight'&&target!=='extra')return;
    if(target==='insight' && !q.data.daily.length)return;
    linked.current=true;
    if(target==='insight')open(q.data.daily[0].id);
    const frame=requestAnimationFrame(()=>{
      const el=document.querySelector(target==='insight'?'.trend-list li':'.trend-home .ex');
      el?.scrollIntoView({block:'start'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[q.data]);
  useEffect(()=>{if(thread)void q.refetch()},[thread]);
  useEffect(()=>{
    if(q.data&&q.data.points!==journal()?.points)void client.invalidateQueries({queryKey:['extraBalance',key]});
  },[q.data?.points,key,client]);
  async function send(action:string,fields:Record<string,unknown>={}){
    if(lock.current)return false;
    lock.current=true;setBusy(true);
    try{
      await client.cancelQueries({queryKey});
      const data=await post<Feed>(key,{action,id:thread,thread,...fields});
      await client.cancelQueries({queryKey});
      client.setQueryData(queryKey,data);
      if(action==='pick')void client.invalidateQueries({queryKey:['extraHistory']});
      if(action==='notice'||action==='pick')void client.invalidateQueries({queryKey:['extraBalance']});
      return data;
    }catch(e){
      const status=(e as Error).message;
      toast(status==='429'?tr('잠시 후 다시 시도해 주세요. 같은 의견은 한 번만 남길 수 있어요.','Wait a moment. Duplicate comments are blocked.','連投や重複投稿はできません。','Vui lòng chờ và không đăng trùng.'):
        status==='422'?tr('링크 없이 200자 이내로 작성해 주세요.','Use up to 200 characters without links.','リンクなしで200文字以内で入力してください。','Tối đa 200 ký tự, không kèm liên kết.'):
        status==='409'?tr('참여 상태가 바뀌었어요. 다시 확인해 주세요.','Entry status changed. Check your picks.','受付状況が変わりました。ご確認ください。','Trạng thái đã thay đổi. Hãy kiểm tra lại.'):
        tr('저장하지 못했어요. 다시 시도해 주세요.','Couldn’t save. Try again.','保存できませんでした。もう一度お試しください。','Không lưu được. Hãy thử lại.'));
      void q.refetch();return false;
    }finally{lock.current=false;setBusy(false)}
  }
  return {feed:q.data,failed:q.isError,retry:q.refetch,send,thread,open,busy};
}
const Context=createContext<ReturnType<typeof useFeed>|null>(null);
export function ExtraProvider({day,children}:{day:Today;children:ReactNode}){
  const state=useFeed(day);
  return <Context.Provider value={state}>{children}</Context.Provider>;
}
export const useExtra=()=>useContext(Context)!;
