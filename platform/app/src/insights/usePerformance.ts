import {useQuery} from '@tanstack/react-query';
import {useWalletStore} from '../wallet/wallet';
import {account,post} from '../api/mock/extraClient';
import {QA_ROUND} from '../api/mock/qaRound';
import {useLang} from '../i18n';
import type {Bundle} from './performance';

import type {ResultDay} from '../api/types';
import {publicScore} from '../share/score';

export function useHasShareableDay(days?:ResultDay[], enabled=true){
  const {query}=usePerformance(enabled);
  if (!enabled) return false;
  return QA_ROUND ? !query.isError && !!query.data?.report.days.some(d =>
    d.marks.length===5 && d.marks.some(m=>m==='hit'||m==='miss'))
    : !!days?.some(d=>d.rows.length>0 && d.rows.length<=5 && publicScore(d).decided>0);
}

export function usePerformance(enabled=true){
  const {lang}=useLang();
  const key=useWalletStore(()=>account());
  const queryKey=['performance',key,lang];
  const query=useQuery({queryKey,enabled:enabled&&QA_ROUND&&key!=='pending',staleTime:10000,refetchInterval:60000,retry:1,
    queryFn:({signal})=>post<Bundle>(key,{action:'performance',lang},signal)});
  return {query,key,queryKey};
}
