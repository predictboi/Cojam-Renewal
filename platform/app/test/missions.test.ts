import {describe,it,expect} from 'vitest';
import {missionState} from '../../shared/src/missions.ts';

const days=(first:number,last:number)=>Array.from({length:last-first+1},(_,i)=>({dayId:first+i,completed:true,hits:0}));
describe('Mission calendar',()=>{
  it('resets weekly on Monday while a streak remains claimable until missed',()=>{
    const sunday=missionState(10,days(4,10),[],{});
    const monday=missionState(11,days(4,10),[],{'streak:4:7':100});
    expect(sunday.week.every(Boolean)).toBe(true);
    expect(monday.week.some(Boolean)).toBe(false);
    expect(monday.streak).toBe(7);
    expect(monday.tasks.find(m=>m.key==='streak:4:7')?.claimed).toBe(true);
    expect(missionState(12,days(4,10),[],{}).streak).toBe(0);
  });
  it('ignores unfinished days and preserves the streak start after today is completed',()=>{
    const a=missionState(40,[...days(9,39),{dayId:40,completed:false,hits:0}],[],{});
    const b=missionState(40,days(9,40),[],{});
    expect(a.streak).toBe(31);
    expect(b.streak).toBe(32);
    expect(a.tasks.map(m=>m.key)).toEqual(b.tasks.map(m=>m.key));
    expect(b.tasks.find(m=>m.key==='streak:9:30')?.reward).toBe(500);
  });
  it('does not transfer visit rewards to a new day, and keeps past balances',()=>{
    const a=missionState(11,[],['results'],{'results:10:1':10});
    expect(a.balance).toBe(10);
    expect(a.tasks.find(m=>m.kind==='results')).toMatchObject({progress:1,claimed:false});
    expect(a.tasks.find(m=>m.kind==='briefing')?.progress).toBe(0);
  });
});
