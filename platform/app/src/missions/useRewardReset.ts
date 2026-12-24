import { useEffect } from 'react';
import { queryClient } from '../api';
import { qaRoundId } from '../api/mock/qaRound';
import { rewardResetAt } from '../lib/attendance';
import { useOffline } from '../state/app';

// Both the reward guide and missions follow the reward day, even when voting closes earlier.
export function useRewardReset(nextOpenAt?: number) {
  const offline = useOffline();
  const resetAt = nextOpenAt && rewardResetAt(nextOpenAt, qaRoundId);
  useEffect(() => {
    if (!resetAt || offline) return;
    const delay = resetAt - Date.now();
    if (delay < 0) return;
    const timer = setTimeout(() => {
      for (const key of ['today', 'missions', 'results'])
        void queryClient.invalidateQueries({ queryKey: [key] });
    }, delay + 1000);
    return () => clearTimeout(timer);
  }, [resetAt, offline]);
  return resetAt;
}
