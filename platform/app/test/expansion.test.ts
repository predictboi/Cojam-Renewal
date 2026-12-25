import {expect,test} from 'vitest';
import {review,rate,type Bundle} from '../src/insights/performance';
import {scoreForMarks} from '../src/share/score';
import {resolvedPick} from '../src/insights/report';
import type {ResultRow} from '../src/api/types';

test('calendar window, streaks and categories use only confirmed picks',()=>{
  const report:Bundle['report']={today:'2026-12-26',pending:1,days:[],instruments:[],
    picks:[19,20,21,22,23,24,25,26].map((n,i)=>({day:'2026-12-'+n,kind:'daily',group:i===7?'crypto':'sports',hit:i!==5,side:true}))};
  const week=review(report,7);
  expect(week).toMatchObject({count:7,hits:6,run:2,best:4,strong:{category:'sports',count:6}});
  expect(review(report,30).best).toBe(5);
  expect(rate(0,0)).toBe('—');
  expect(rate(1,3)).toBe('33%');
  expect(resolvedPick({outcome:'corr',choice:'l'} as ResultRow)).toEqual([]);
});
test('share card discloses only the selected day and its score',()=>{
  const card=scoreForMarks('2026-12-21',['hit','miss','wait','void','none']);
  expect(Object.keys(card).sort()).toEqual(['correct','date','decided','marks','waiting']);
  expect(card).toMatchObject({correct:1,decided:2,waiting:1});
});

test('trend leaves gaps on days without confirmed picks and distinguishes misses',()=>{
  const report:Bundle['report']={today:'2027-01-02',pending:1,days:[],instruments:[],
    picks:['2026-12-19','2026-12-20','2026-12-26','2026-12-27','2027-01-01','2027-01-01','2027-01-03']
      .map((day,i)=>({day,kind:'extra',group:'crypto',hit:i%2===0,side:true}))};
  const week=review(report,7);
  expect(week.prior).toEqual({count:2,hits:1});
  expect(week.recent).toEqual({count:3,hits:1});
  expect(week.trend).toHaveLength(7);
  expect(week.trend[0]).toEqual({day:'2026-12-27',count:1,hits:0});
  expect(week.trend[5]).toEqual({day:'2027-01-01',count:2,hits:1});
  expect(week.trend[6]).toEqual({day:'2027-01-02',count:0,hits:0});
});

test('30-day comparison is confined to two complete 15-day spans',()=>{
  const report:Bundle['report']={today:'2026-12-30',pending:0,days:[],instruments:[],
    picks:['2026-11-30','2026-12-01','2026-12-15','2026-12-16','2026-12-30']
      .map((day,i)=>({day,kind:'daily',group:'sports',hit:i>=3,side:true}))};
  const month=review(report,30);
  expect(month.prior).toEqual({count:2,hits:0});
  expect(month.recent).toEqual({count:2,hits:2});
  expect(month.trend).toHaveLength(30);
  expect(month.trend[0].day).toBe('2026-12-01');
  expect(month.count).toBe(4);
});
