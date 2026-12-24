import {describe,it,expect} from 'vitest';
import {attendance,dailyCalendar,rewardResetAt} from '../src/lib/attendance';
import type {Today} from '../src/api/types';
const day = (dayId:number,completed:boolean): Today => ({
  dayId,completed,opensAt:dayId*86400000,nextOpenAt:(dayId+1)*86400000,
  markets:[],state:'open',welcomePaid:false,inviterName:null
});
describe('Daily completion calendar',()=>{
  it('keeps an absent day distinct from an unfinished one',()=>{
    const a=attendance(day(20,false),[{dayId:19,completed:false},{dayId:17,completed:true}]);
    expect(a.map(d=>d.done)).toEqual([undefined,undefined,undefined,true,undefined,false,false]);
  });
  it('lets the current chain result override stale history',()=>{
    expect(attendance(day(20,true),[{dayId:20,completed:false}]).at(-1)?.done).toBe(true);
    expect(attendance(day(20,false),[{dayId:20,completed:true}]).at(-1)?.done).toBe(false);
  });
  it('moves the completed day to yesterday when a new set opens',()=>{
    const a=attendance(day(21,false),[day(20,true),day(14,true)]);
    expect(a[5].done).toBe(true);expect(a[6].done).toBe(false);expect(a).toHaveLength(7);
    expect(a[0].id).toBe(15);
  });
  it('crosses a year boundary at 09:00 KST',()=>{
    const a=attendance(day(Date.UTC(2027,0,1)/86400000,false),[]);
    expect(a.slice(-2).map(d=>d.date)).toEqual([31,1]);
  });
  it('exports a daily alarm at the actual next UTC open',()=>{
    const s=dailyCalendar(Date.UTC(2027,0,1),'ko');
    expect(s).toContain('DTSTART:20270101T000000Z\r\n');
    expect(s).toContain('RRULE:FREQ=DAILY');
    expect(s).toContain('BEGIN:VALARM');
    expect(s).not.toContain('undefined');
  });
});

it('reminds at midnight KST for world QA while preserving replays and live schedules', () => {
  const cutoff = Date.UTC(2026, 11, 31, 14, 59);
  const next = rewardResetAt(cutoff, 'world-2026-12-31');
  expect(dailyCalendar(next, 'vi')).toContain('DTSTART:20261231T150000Z');
  expect(rewardResetAt(next, 'world-2026-12-31')).toBe(next);
  expect(rewardResetAt(cutoff, 'replay-2026-12-31')).toBe(cutoff);
  expect(rewardResetAt(cutoff, '')).toBe(cutoff);
});
