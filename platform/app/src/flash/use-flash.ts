import {useEffect,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {account,post,journal} from '../api/mock/extraClient';
import {useWalletStore} from '../wallet/wallet';
import {clockOffset} from './flash-math';
import type {FlashConfig,FlashDirection,FlashRound} from './flash-types';

type Snapshot={config:FlashConfig;points:number;revision:number;rounds:FlashRound[]};
type Pick={asset:string;direction:FlashDirection};
type View={kind:'active'|'result';round:FlashRound};
export type FlashGame=ReturnType<typeof useFlash>;
export function useFlash(selected:string,watch:boolean){
  const key=useWalletStore(()=>account());
  const client=useQueryClient();
  const queryKey=['flash',key];
  const offset=useRef(0),lock=useRef(false);
  const [busy,setBusy]=useState<null|'place'|'flip'>(null);
  const [failure,setFailure]=useState('');
  const [seen,mark]=useState<Record<string,string>>({});
  async function request(body:Record<string,unknown>,signal?:AbortSignal){
    const sent=Date.now();
    const value=await post<Snapshot>(key,body,signal);
    if(!signal?.aborted)offset.current=clockOffset(value.config.serverNow,sent,Date.now());
    return value;
  }
  const q=useQuery({queryKey,enabled:key!=='pending'&&!busy,staleTime:0,gcTime:0,
    refetchInterval:watch?1000:5000,retry:1,
    queryFn:({signal})=>request({action:'flash',selected},signal)});
  useEffect(()=>{
    if(q.data&&q.data.revision!==journal()?.revision)
      void client.invalidateQueries({queryKey:['extraBalance',key]});
  },[key,q.data?.revision,client]);
  useEffect(()=>{if(key!=='pending'&&!lock.current)void q.refetch()},[selected,key]);
  const views:Record<string,View>={};
  const rounds=q.data?.rounds??[];
  for(const round of rounds){
    if(views[round.asset])continue;
    if(round.status==='OPEN')views[round.asset]={kind:'active',round};
    else if(Date.parse(round.settledAt!)>Date.now()+offset.current-300000)
      views[round.asset]={kind:'result',round};
  }
  for(const [asset,id] of Object.entries(seen))if(views[asset]?.round.id===id)delete views[asset];
  const activeCount=Object.values(views).filter(view=>view.kind==='active').length;
  async function send(kind:'place'|'flip',body:Record<string,unknown>){
    if(lock.current)return false;
    lock.current=true;setBusy(kind);setFailure('');
    try{
      await client.cancelQueries({queryKey});
      const data=await request(body);
      client.setQueryData(queryKey,data);
      return true;
    }catch(e){
      setFailure((e as Error).message);
      void client.invalidateQueries({queryKey});
      return false;
    }finally{lock.current=false;setBusy(null)}
  }
  return {config:q.data?.config,balance:q.data?.points??null,configError:q.isError,
    offset,views,activeCount,rounds,key,busy,failure,clearFailure:()=>setFailure(''),retry:q.refetch,
    dismiss:(asset:string)=>mark({...seen,[asset]:views[asset].round.id}),
    placeMany:(picks:Pick[],stake:number)=>send('place',{action:'flashStart',picks,stake,requestId:crypto.randomUUID()}),
    flip:(asset:string)=>send('flip',{action:'flashFlip',id:views[asset].round.id})};
}
