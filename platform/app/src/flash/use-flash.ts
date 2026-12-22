import {useEffect,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {account,post,journal} from '../api/mock/extraClient';
import {useWalletStore} from '../wallet/wallet';
import {clockOffset} from './flash-math';
import {capacity,latestSnapshot,type Snapshot,type Pending} from './flash-state';
import type {FlashDirection,FlashRound} from './flash-types';

type View={kind:'active'|'result';round:FlashRound};
export type FlashGame=ReturnType<typeof useFlash>;
export function useFlash(selected:string,watch:boolean,multi:boolean){
  const key=useWalletStore(()=>account());
  const client=useQueryClient();
  const queryKey=['flash',key];
  const offset=useRef(0);
  // Lock synchronously, before React renders the disabled button. Other markets stay interactive.
  const locks=useRef(new Map<string,Pending>());
  const [pending,setPending]=useState(locks.current);
  const [failure,setFailure]=useState('');
  const [seen,mark]=useState<Record<string,string>>({});
  async function request(body:Record<string,unknown>,signal?:AbortSignal){
    const sent=Date.now();
    const value=await post<Snapshot>(key,body,signal);
    if(!signal?.aborted && body.action==='flash')offset.current=clockOffset(value.config.serverNow,sent,Date.now());
    return value;
  }
  const q=useQuery({queryKey,enabled:key!=='pending',staleTime:0,gcTime:0,
    refetchInterval:watch?1000:5000,retry:1,
    structuralSharing:(current,next)=>latestSnapshot(current as Snapshot|undefined,next as Snapshot),
    queryFn:({signal})=>request({action:'flash',selected,multi},signal)});
  useEffect(()=>{
    if(q.data&&q.data.revision!==journal()?.revision)
      void client.invalidateQueries({queryKey:['extraBalance',key]});
  },[key,q.data?.revision,client]);
  useEffect(()=>{if(key!=='pending')void q.refetch()},[selected,key,multi]);
  const views:Record<string,View>={};
  const rounds=q.data?.rounds??[];
  for(const round of rounds){
    if(views[round.asset])continue;
    if(round.status==='OPEN')views[round.asset]={kind:'active',round};
    else if(Date.parse(round.settledAt!)>Date.now()+offset.current-300000)
      views[round.asset]={kind:'result',round};
  }
  for(const [asset,id] of Object.entries(seen))if(views[asset]?.round.id===id)delete views[asset];
  const own=(items:Map<string,Pending>)=>Array.from(items).filter(([id])=>id.startsWith(key+'/')).map(([,item])=>item);
  const room=q.data && capacity(q.data,own(pending));
  async function send(item:Pending,body:Record<string,unknown>){
    const id=key+'/'+item.asset;
    const current=client.getQueryData<Snapshot>(queryKey);
    if(!current||locks.current.has(id))return false;
    if(item.direction){
      const {balance,full,open}=capacity(current,own(locks.current));
      if(full||open.has(item.asset)||!current.config.enabled||item.stake>balance)return false;
    }
    locks.current=new Map(locks.current).set(id,item);
    setPending(locks.current);
    setFailure('');
    try{
      const data=await request(body);
      client.setQueryData<Snapshot>(queryKey,old=>latestSnapshot(old,data));
      return true;
    }catch(e){
      setFailure((e as Error).message);
      void client.invalidateQueries({queryKey});
      return false;
    }finally{
      locks.current=new Map(locks.current);
      locks.current.delete(id);
      setPending(locks.current);
    }
  }
  return {config:q.data?.config,balance:room?.balance??null,configError:q.isError,
    offset,views,activeCount:room?.activeCount??0,full:room?.full??false,rounds,key,
    pending:(asset:string)=>pending.get(key+'/'+asset),
    failure,clearFailure:()=>setFailure(''),retry:q.refetch,
    dismiss:(asset:string)=>mark(prev=>({...prev,[asset]:views[asset].round.id})),
    place:(asset:string,direction:FlashDirection,stake:number)=>send({asset,direction,stake},
      {action:'flashStart',picks:[{asset,direction}],stake,requestId:crypto.randomUUID()}),
    flip:(asset:string)=>send({asset,stake:0},{action:'flashFlip',id:views[asset].round.id})};
}
