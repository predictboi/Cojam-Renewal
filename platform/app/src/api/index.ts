// The app's API: the HTTP client, or the mock adapter when VITE_API_MOCK=1. Reads go through TanStack Query.
import { QueryClient, skipToken, useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { useWalletStore } from '../wallet/wallet';
import { presetOf } from '../lib/preset';
import { CONFIG } from '../config';
import { httpApi, type Api } from './client';
import { mockApi } from './mock';
import { QA_ROUND, qaRefresh, qaRoundId } from './mock/qaRound';
import { setKrwPerCt } from '../lib/fmt';
import type { AppConfig } from './types';

export const api: Api = CONFIG.mockApi ? mockApi : httpApi;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { ...(QA_ROUND ? {networkMode:'always' as const} : {}), staleTime: 15_000, retry: (n, e) => n < 2 && (e as { status?: number }).status !== 401, refetchOnWindowFocus: true },
  },
});

/* In mock mode the preset is part of the key, so opening another preset (or dropping it) reads again. */
function useKey(name: string, ...rest: unknown[]) {
  const loc = useLocation();
  const owner=useWalletStore(s=>QA_ROUND?s.kind+':'+s.address:'');
  // Ordinary QA reads belong to the account and round. Keep filters (e.g. week)
  // separate, and never reuse a path-specific development preset on another screen.
  if (QA_ROUND && !presetOf(loc.search)) return [name, qaRoundId, owner, ...rest];
  return CONFIG.mockApi ? [name, loc.pathname, loc.search, owner, ...rest] : [name, ...rest];
}

export function useConfig() {
  return useQuery({
    queryKey: ['config'],
    queryFn: async (): Promise<AppConfig> => { const c = await api.config(); setKrwPerCt(c.krwPerCt); return c; },
    staleTime: 5 * 60_000,
  });
}
export const useMe = (enabled = true) => useQuery({ queryKey: useKey('me'), queryFn: api.me, enabled });
export const useToday = (enabled = true) => useQuery({ queryKey: useKey('today'), queryFn: api.today, refetchInterval: q => QA_ROUND && q.state.data?.completed && q.state.data.state === 'open' ? 15_000 : 60_000, enabled });
export const useWallet = (enabled = true) => useQuery({ queryKey: useKey('wallet'), queryFn: api.wallet, refetchInterval: 30_000, enabled });
export const useResults = (enabled = true) => useQuery({ queryKey: useKey('results'), queryFn: () => api.results(), enabled, ...(QA_ROUND ? {refetchInterval:qaRefresh} : {}) });
export const useRanking = (week: 'current' | number | undefined) => useQuery({
  queryKey: useKey('ranking', week),
  queryFn: week === undefined ? skipToken : () => api.ranking(week),
  refetchInterval: week === 'current' ? 30_000 : 300_000,
});
/** The server's quote for an amount and lock (capacity: the caps and the interest the contract can still cover). */
export const useQuote = (amount: number, lock: number, enabled: boolean) =>
  useQuery({ queryKey: useKey('quote', amount, lock), queryFn: () => api.stakingQuote(amount, lock), enabled, staleTime: 30_000, retry: 0 });
export const usePositions = (enabled = true) => useQuery({ queryKey: useKey('positions'), queryFn: api.positions, enabled });
/** The public data room (no sign in): the first page; earlier days are read with api.getDataRoom(cursor). */
export const useDataRoom = () => useQuery({ queryKey: useKey('data'), queryFn: () => api.getDataRoom(), staleTime: 60_000, ...(QA_ROUND ? {refetchInterval:qaRefresh} : {}) });
export const useInvite = () => useQuery({ queryKey: useKey('invite'), queryFn: api.invite, ...(QA_ROUND?{staleTime:0,refetchInterval:15000}:{}) });
