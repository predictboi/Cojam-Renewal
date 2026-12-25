import {useQuery} from '@tanstack/react-query';
import {useWalletStore} from '../wallet/wallet';
import {account,post} from '../api/mock/extraClient';
import {QA_ROUND} from '../api/mock/qaRound';
import {useLang} from '../i18n';
import type {Bundle} from './performance';

export function usePerformance(){
  const {lang}=useLang();
  const key=useWalletStore(()=>account());
  const queryKey=['performance',key,lang];
  const query=useQuery({queryKey,enabled:QA_ROUND&&key!=='pending',staleTime:10000,refetchInterval:60000,retry:1,
    queryFn:({signal})=>post<Bundle>(key,{action:'performance',lang},signal)});
  return {query,key,queryKey};
}
