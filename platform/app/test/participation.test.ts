import {expect,it} from 'vitest';
import {scores,majority,type QuestionStat} from '../src/lib/participation';
it('keeps ties, small samples, unanswered questions and pending results separate',()=>{
  const q:QuestionStat={title:'',labels:['No','Yes'],players:1000,right:501,mine:2,answer:2};
  expect(majority(q)).toBe(2);
  const markets=[q,{...q,right:500},{...q,answer:null,right:499},{...q,mine:null,answer:1},{...q,right:null,answer:1}];
  expect(scores([{day:'2027-01-01',players:1000,completed:0,closed:true,markets}])).toEqual({
    group:{n:2,hits:1},mine:{n:3,hits:2},agree:{n:2,hits:1}
  });
  expect(scores([]).group.n).toBe(0);
});
