// Mission bonuses never enter the convertible prediction ledger.
// Mirror these rules in the demo, but compute all real claims on the server.
import { weekOf } from './time.ts';

export type VisitKind = 'results' | 'briefing';
export type MissionKind = VisitKind | 'week' | 'streak' | 'perfect';
export interface Participation { dayId: number; completed: boolean; hits: number }
export interface Mission {
  kind: MissionKind;
  key: string;
  goal: number;
  progress: number;
  reward: number;
  claimed: boolean;
}
export const streakAwards = [[3,30],[7,100],[14,200],[30,500]] as const;

export function missionState(day: number, history: Participation[], visits: VisitKind[], claims: Record<string, number>) {
  const done = new Set(history.filter(d=>d.completed && d.dayId<=day).map(d=>d.dayId));
  const monday = weekOf(day)*7-3;
  const week = Array.from({length:7},(_,i)=>done.has(monday+i));
  const count = week.filter(Boolean).length;
  const end = done.has(day) ? day : day-1;
  let start = end+1;
  while(done.has(start-1)) start--;
  const streak = end-start+1;
  const tasks: Mission[] = [];
  function task(kind: MissionKind, period: number, goal:number, progress:number, reward:number) {
    const key = [kind,period,goal].join(':');
    tasks.push({key,kind,goal,reward,progress:Math.min(progress,goal),claimed: Object.hasOwn(claims,key)});
  }
  for (const kind of ['briefing','results'] as const) task(kind,day,1,Number(visits.includes(kind)),10);
  task('week',monday,3,count,50);
  task('week',monday,5,count,100);
  for (const [goal,reward] of streakAwards) task('streak',start,goal,streak,reward);
  // Long predictions may settle weeks later. Keep perfect sets claimable after their original day.
  for (const d of history) if(d.dayId<=day && d.completed && d.hits===5) task('perfect',d.dayId,1,1,100);
  return {day,monday,week,streak,tasks,balance:Object.values(claims).reduce((sum,value)=>sum+value,0)};
}

export type MissionState = ReturnType<typeof missionState>;
