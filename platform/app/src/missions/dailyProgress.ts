import type {MissionState} from '../../../shared/src/missions.ts';
import type {Today} from '../api/types';

// The server still owns the optional bonus and its one-time claim key.
// The first five picks already earned the daily reward, independently.
export function dailyProgress(state?:MissionState, today?:Today) {
  const bonus=state?.tasks.find(t=>t.kind==='ten');
  const saved=today && today.dayId===state?.day
    ? today.markets.filter(m=>m.choice.chain===1 || m.choice.chain===2).length : 0;
  const complete=!!state && (state.week[state.day-state.monday] ||
    (saved===5 && !!today?.completed) || (bonus?.progress??0)>=5);
  const daily=complete ? 5 : Math.min(5,Math.max(saved,bonus?.progress??0));
  const extra=bonus ? Math.min(5,Math.max(0,bonus.progress-5)) : 0;
  return {complete,daily,extra};
}
