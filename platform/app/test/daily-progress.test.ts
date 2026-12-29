import {describe,it,expect} from 'vitest';
import {missionState} from '../../shared/src/missions.ts';
import {dailyProgress} from '../src/missions/dailyProgress';
import type {Today} from '../src/api/types';

const state=(daily:number,extra:number)=>missionState(30,
  [{dayId:30,completed:daily===5,hits:0}],[],{},
  {daily,extra,flash:false,insight:false,referred:false});
describe('daily completion and extra bonus',()=>{
  it('separates progress without minting a second daily or extra claim',()=>{
    expect(dailyProgress(state(4,0))).toEqual({complete:false,daily:4,extra:0});
    expect(dailyProgress(state(5,0))).toEqual({complete:true,daily:5,extra:0});
    expect(dailyProgress(state(5,3))).toEqual({complete:true,daily:5,extra:3});
    expect(dailyProgress(state(5,9))).toEqual({complete:true,daily:5,extra:5});
    expect(state(5,5).tasks.filter(t=>t.kind==='ten')).toMatchObject([{key:'ten:30:10',reward:20,progress:10}]);
  });
  it('accepts a fifth saved answer before the mission refresh, only for this day',()=>{
    const today={dayId:30,completed:true,markets:Array.from({length:5},()=>({choice:{chain:2}}))} as Today;
    expect(dailyProgress(state(0,0),today).complete).toBe(true);
    expect(dailyProgress(state(0,0),{...today,completed:false}).complete).toBe(false);
    expect(dailyProgress(state(0,0),{...today,dayId:29}).daily).toBe(0);
  });
});
